"""Evaluate the ink witness (app.verify_ink.check_ink) on saved eval scenes.

Usage: cd backend && python scripts/eval_ink_witness.py <evaldir>

Ground truth counts (peaks, troughs) come from truth*.json. A polyline "differs"
when its extremum counts (ignoring wiggles under 2% of its height) differ from
truth. Convention: y is top-down, so a math peak is a local minimum of y and a
math trough is a local maximum of y. Ends of the curve are not counted.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from app.schema import DiagramScene  # noqa: E402
from app.verify_ink import check_ink  # noqa: E402

WIGGLE = 0.02


def count_extrema(ys: list[float]) -> tuple[int, int]:
    """Return (peaks, troughs) from a zigzag over y values (y top-down)."""
    if len(ys) < 3:
        return 0, 0
    thr = WIGGLE * (max(ys) - min(ys))
    if thr <= 0:
        return 0, 0
    peaks = troughs = 0
    mode = 0  # 0 undecided, 1 rising (tracking max y), -1 falling (tracking min y)
    hi = lo = ys[0]
    for v in ys[1:]:
        if mode == 0:
            if v > lo + thr:
                mode, hi = 1, v
            elif v < hi - thr:
                mode, lo = -1, v
            else:
                lo, hi = min(lo, v), max(hi, v)
        elif mode == 1:
            if v > hi:
                hi = v
            elif v < hi - thr:
                troughs += 1  # local max of y = math trough
                mode, lo = -1, v
        else:
            if v < lo:
                lo = v
            elif v > lo + thr:
                peaks += 1  # local min of y = math peak
                mode, hi = 1, v
    return peaks, troughs


def load_scene(path: Path) -> dict | None:
    data = json.loads(path.read_text())
    scene = data.get("scene", data) if isinstance(data, dict) else None
    return scene if isinstance(scene, dict) else None


def main(evaldir: Path) -> None:
    truth: dict = {}
    for name in ("truth.json", "truth2.json", "truth8.json"):
        p = evaldir / name
        if p.exists():
            truth.update(json.loads(p.read_text()))

    rows = []
    for set_name in ("scenes", "scenes2", "scenes3"):
        for path in sorted((evaldir / set_name).glob("*.json")):
            stem = path.stem.removesuffix(".r2")
            img = next(
                (
                    p
                    for d in ("img2", "img")
                    for p in [evaldir / d / f"{stem}.jpg", evaldir / d / f"{stem}.png"]
                    if p.exists()
                ),
                None,
            )
            raw = load_scene(path)
            if img is None or raw is None or raw.get("kind") != "function_graph":
                continue
            scene = DiagramScene.model_validate({k: v for k, v in raw.items() if k != "ink_check"})
            poly = max(scene.polylines, key=lambda p: len(p.points))
            ys = [p[1] for p in poly.points]
            peaks, troughs = count_extrema(ys)
            t = truth.get(stem)
            if t is None:
                continue
            differs = (peaks, troughs) != (t["peaks"], t["troughs"])
            t0 = time.perf_counter()
            verdict = check_ink(
                img.read_bytes(),
                scene,
                plot_box=raw.get("plot_box"),
                axis_ticks=raw.get("axis_ticks"),
            )
            ms = (time.perf_counter() - t0) * 1000
            rows.append(
                (
                    set_name,
                    path.name,
                    "differs" if differs else "same",
                    verdict,
                    ms,
                    peaks,
                    troughs,
                    t,
                )
            )

    print("| set | stem | truth | polyline p/t | verdict | ms |")
    print("|---|---|---|---|---|---|")
    for s, name, label, verdict, ms, p, tr, t in rows:
        shown = "none" if verdict is None else verdict
        print(
            f"| {s} | {name} | {label} | {p}/{tr} (truth {t['peaks']}/{t['troughs']}) | {shown} | {ms:.0f} |"  # noqa: E501
        )

    same = [r for r in rows if r[2] == "same"]
    diff = [r for r in rows if r[2] == "differs"]
    print()
    print(f"graphs: {len(rows)}")
    print(
        f"false warnings (same -> mismatch): {sum(r[3] == 'mismatch' for r in same)} of {len(same)}"
    )
    print(f"caught (differs -> mismatch): {sum(r[3] == 'mismatch' for r in diff)} of {len(diff)}")
    print(f"silent (None): {sum(r[3] is None for r in rows)}")
    print(f"max ms: {max((r[4] for r in rows), default=0):.0f}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
