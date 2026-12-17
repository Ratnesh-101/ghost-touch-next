"""Synthetic evaluation runner for Ink Witness v2.

Generates a deterministic 36-sample photo-like function_graph dataset
(24 correct, 12 wrong), performs a fixed-seed stratified TUNING / HELD-OUT
split, sweeps the mismatch threshold on TUNING only, evaluates on HELD-OUT,
prints confusion tables as JSON, and writes the docs numbers JSON file.

Usage:
    cd backend && python scripts/run_iw_v2_eval.py
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import cv2
import numpy as np

BACKEND = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND.parent
sys.path.insert(0, str(BACKEND))

from app.schema import Axes, DiagramScene, Polyline  # noqa: E402
from app.verify_ink import (  # noqa: E402
    _DENSITY_MAX,
    _V2_OFFSETS,
    _V2_SCALES,
    MIN_INK_PIXELS,
    TOL_PX,
    _decode_and_crop_plot,
    _deskew_plot,
    _sample_scene_polylines,
    _score_with_ticks,
    _validate_plot_box,
    score_fit,
)

DEFAULT_NUMBERS_PATH = REPO_ROOT / "docs" / "stem" / "ink_witness_v2_numbers.json"


def _eval_curve(kind: str, ts: np.ndarray, amp: float, freq: float) -> np.ndarray:
    """Evaluate a normalised top-down y(t) curve in [0.08, 0.92] for t in [0, 1]."""
    if kind == "sine":
        ys = 0.5 - amp * np.sin(2.0 * np.pi * freq * ts)
    elif kind == "cosine":
        ys = 0.5 - amp * np.cos(2.0 * np.pi * freq * ts)
    elif kind == "parabola":
        ys = 0.15 + 0.7 * (2.0 * (ts - 0.5)) ** 2
    elif kind == "inv_parabola":
        ys = 0.85 - 0.7 * (2.0 * (ts - 0.5)) ** 2
    elif kind == "cubic":
        ys = 0.5 - 0.38 * (2.0 * (ts - 0.5)) ** 3
    else:
        ys = np.full_like(ts, 0.5)
    return np.clip(ys, 0.06, 0.94)


def _rotate_point(pt: tuple[float, float], matrix: np.ndarray) -> list[float]:
    x, y = pt
    nx = float(matrix[0, 0] * x + matrix[0, 1] * y + matrix[0, 2])
    ny = float(matrix[1, 0] * x + matrix[1, 1] * y + matrix[1, 2])
    return [nx, ny]


def generate_dataset(seed: int = 42) -> list[dict[str, Any]]:
    """Generate 36 deterministic photo-like function_graph samples (24 correct, 12 wrong)."""
    rng = np.random.default_rng(seed)
    n_total = 36
    n_wrong = 12
    n_pts = 160
    ts = np.linspace(0.0, 1.0, n_pts)

    wrong_indices = set(rng.choice(n_total, size=n_wrong, replace=False).tolist())
    curve_kinds = ("sine", "cosine", "parabola", "inv_parabola", "cubic")
    wrong_alternatives = {
        "sine": "flat",
        "cosine": "parabola",
        "parabola": "inv_parabola",
        "inv_parabola": "flat",
        "cubic": "sine",
    }

    samples: list[dict[str, Any]] = []
    for idx in range(n_total):
        is_wrong = idx in wrong_indices
        img_w = int(rng.integers(720, 961))
        img_h = int(rng.integers(540, 721))

        # Paper margins around the plot_box.
        mx0 = float(rng.uniform(0.10, 0.18))
        my0 = float(rng.uniform(0.10, 0.18))
        mx1 = float(rng.uniform(0.82, 0.90))
        my1 = float(rng.uniform(0.82, 0.90))
        plot_box = [mx0, my0, mx1, my1]

        px0 = int(round(mx0 * img_w))
        py0 = int(round(my0 * img_h))
        px1 = int(round(mx1 * img_w))
        py1 = int(round(my1 * img_h))

        # Inner axes rectangle inside plot_box.
        pad_x = int(round(0.08 * (px1 - px0)))
        pad_y = int(round(0.08 * (py1 - py0)))
        ax_x0 = px0 + pad_x
        ax_x1 = px1 - pad_x
        ax_y1 = py0 + pad_y  # top (max y val)
        ax_y0 = py1 - pad_y  # bottom (min y val)

        kind = curve_kinds[idx % len(curve_kinds)]
        amp = float(rng.uniform(0.28, 0.40))
        freq = float(rng.uniform(0.8, 1.5))

        img_ys = _eval_curve(kind, ts, amp, freq)
        if is_wrong:
            alt_kind = wrong_alternatives[kind]
            scene_ys = _eval_curve(alt_kind, ts, amp, freq)
        else:
            scene_ys = img_ys

        # Render paper margin (light gray) + white plot area.
        margin_gray = int(rng.integers(175, 215))
        canvas = np.full((img_h, img_w, 3), margin_gray, dtype=np.uint8)
        canvas[py0:py1, px0:px1] = (255, 255, 255)

        ink_color = (15, 15, 15)
        # Axes inside plot_box.
        cv2.line(canvas, (ax_x0, ax_y0), (ax_x1, ax_y0), ink_color, thickness=2)
        cv2.line(canvas, (ax_x0, ax_y1), (ax_x0, ax_y0), ink_color, thickness=2)

        # Tick marks along both axes.
        tick_len = 6
        for frac in (0.0, 0.5, 1.0):
            tx = int(round(ax_x0 + frac * (ax_x1 - ax_x0)))
            cv2.line(canvas, (tx, ax_y0 - tick_len), (tx, ax_y0 + tick_len), ink_color, 2)
            ty = int(round(ax_y0 + frac * (ax_y1 - ax_y0)))
            cv2.line(canvas, (ax_x0 - tick_len, ty), (ax_x0 + tick_len, ty), ink_color, 2)

        # Curve in image pixels.
        curve_px = np.array(
            [
                [
                    int(round(ax_x0 + float(x) * (ax_x1 - ax_x0))),
                    int(round(ax_y1 + float(y) * (ax_y0 - ax_y1))),
                ]
                for x, y in zip(ts, img_ys, strict=True)
            ],
            dtype=np.int32,
        ).reshape(-1, 1, 2)
        cv2.polylines(canvas, [curve_px], isClosed=False, color=ink_color, thickness=3)

        # Rotate around plot_box center uniformly in [-8, 8] degrees.
        angle_deg = float(rng.uniform(-8.0, 8.0))
        center = ((px0 + px1) / 2.0, (py0 + py1) / 2.0)
        rot_m = cv2.getRotationMatrix2D(center, angle_deg, 1.0)
        rotated = cv2.warpAffine(
            canvas,
            rot_m,
            (img_w, img_h),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(margin_gray, margin_gray, margin_gray),
        )

        # Mild Gaussian sensor noise.
        noise = rng.normal(0.0, 4.0, size=rotated.shape)
        noisy = np.clip(rotated.astype(np.float32) + noise, 0.0, 255.0).astype(np.uint8)

        ok, buf = cv2.imencode(".png", noisy)
        if not ok:
            raise RuntimeError(f"cv2.imencode failed for sample {idx}")

        axis_ticks = {
            "x": [
                {"val": 0.0, "px": _rotate_point((float(ax_x0), float(ax_y0)), rot_m)},
                {"val": 10.0, "px": _rotate_point((float(ax_x1), float(ax_y0)), rot_m)},
            ],
            "y": [
                {"val": 0.0, "px": _rotate_point((float(ax_x0), float(ax_y0)), rot_m)},
                {"val": 10.0, "px": _rotate_point((float(ax_x0), float(ax_y1)), rot_m)},
            ],
        }

        scene = DiagramScene(
            version=1,
            kind="function_graph",
            axes=Axes(),
            polylines=[
                Polyline(
                    id="c1",
                    points=[[float(x), float(y)] for x, y in zip(ts, scene_ys, strict=True)],
                )
            ],
            aspect=(px1 - px0) / float(max(py1 - py0, 1)),
            plot_box=plot_box,
            axis_ticks=axis_ticks,
        )

        samples.append(
            {
                "id": f"synth_{idx:02d}",
                "image_bytes": buf.tobytes(),
                "scene": scene,
                "plot_box": plot_box,
                "axis_ticks": axis_ticks,
                "is_wrong": is_wrong,
            }
        )

    return samples


def split_dataset(
    samples: list[dict[str, Any]], seed: int = 42
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Deterministically split samples into stratified tuning / held_out sets.

    tuning receives 15 graphs (10 with is_wrong=False, 5 with is_wrong=True)
    and held_out receives 21 graphs (14 with is_wrong=False, 7 with
    is_wrong=True). Selection is seeded and independent of input ordering;
    any surplus samples beyond the required 24 False / 12 True are appended
    to held_out.
    """
    tuning_false, tuning_true = 10, 5
    held_out_false, held_out_true = 14, 7
    required_false = tuning_false + held_out_false
    required_true = tuning_true + held_out_true

    false_pool = [s for s in samples if not bool(s["is_wrong"])]
    true_pool = [s for s in samples if bool(s["is_wrong"])]

    if len(false_pool) < required_false or len(true_pool) < required_true:
        raise ValueError(
            "cannot build stratified split: need at least "
            f"{required_false} samples with is_wrong=False "
            f"(got {len(false_pool)}) and at least {required_true} samples "
            f"with is_wrong=True (got {len(true_pool)})"
        )

    def _stable_key(sample: dict[str, Any]) -> str:
        return str(sample.get("id", "")) or repr(
            sorted((str(k), repr(v)) for k, v in sample.items())
        )

    rng = random.Random(seed)
    false_pool.sort(key=_stable_key)
    true_pool.sort(key=_stable_key)
    rng.shuffle(false_pool)
    rng.shuffle(true_pool)

    tuning = false_pool[:tuning_false] + true_pool[:tuning_true]
    held_out = (
        false_pool[tuning_false : tuning_false + held_out_false]
        + true_pool[tuning_true : tuning_true + held_out_true]
        + false_pool[tuning_false + held_out_false :]
        + true_pool[tuning_true + held_out_true :]
    )

    rng.shuffle(tuning)
    rng.shuffle(held_out)
    return tuning, held_out


def sweep_mismatch_threshold(
    tuning: list[dict[str, Any]],
    score_sample: Callable[[dict[str, Any]], float | None],
) -> float:
    """Select the best mismatch_max threshold from tuning data only."""
    thresholds = [float(t) for t in np.linspace(0.10, 0.55, 46)]
    scores = [score_sample(sample) for sample in tuning]
    labels = [bool(sample["is_wrong"]) for sample in tuning]
    n_negatives = sum(1 for is_mismatch in labels if not is_mismatch)

    max_false_warning_rate = 0.10
    best_threshold: float | None = None
    best_f1 = -1.0
    best_rate = float("inf")
    fallback_threshold: float | None = None
    fallback_rate = float("inf")

    for threshold in thresholds:
        true_positives = false_positives = false_negatives = 0
        for score, is_mismatch in zip(scores, labels, strict=True):
            predicted_mismatch = score is not None and score <= threshold
            if predicted_mismatch and is_mismatch:
                true_positives += 1
            elif predicted_mismatch:
                false_positives += 1
            elif is_mismatch:
                false_negatives += 1

        false_warning_rate = false_positives / n_negatives if n_negatives else 0.0
        f1_denominator = 2 * true_positives + false_positives + false_negatives
        f1 = 2.0 * true_positives / f1_denominator if f1_denominator else 0.0

        if false_warning_rate < fallback_rate:
            fallback_rate = false_warning_rate
            fallback_threshold = threshold

        if (
            false_warning_rate <= max_false_warning_rate
            and (f1 > best_f1 or (f1 == best_f1 and false_warning_rate < best_rate))
        ):
            best_f1 = f1
            best_rate = false_warning_rate
            best_threshold = threshold

    if best_threshold is not None:
        return best_threshold
    assert fallback_threshold is not None
    return fallback_threshold


def score_sample_fit(sample: dict[str, Any]) -> float | None:
    """Run the v2 Ink Witness preprocessing + fit and return the raw fit score."""
    scene: DiagramScene = sample["scene"]
    image_bytes: bytes = sample["image_bytes"]
    box = _validate_plot_box(sample.get("plot_box"))
    if box is None:
        return None
    samples = _sample_scene_polylines(scene)
    if samples is None:
        return None
    cropped = _decode_and_crop_plot(image_bytes, box)
    if cropped is None:
        return None
    gray, scale, crop_origin = cropped
    deskewed, rot_matrix, _ = _deskew_plot(gray)

    blurred = cv2.GaussianBlur(deskewed, (5, 5), 0)
    edges = cv2.Canny(blurred, 50, 150)
    edge_count = cv2.countNonZero(edges)
    if edge_count < MIN_INK_PIXELS:
        return None
    ch, cw = deskewed.shape[:2]
    if edge_count / float(max(ch * cw, 1)) > _DENSITY_MAX:
        return None
    near = cv2.dilate(edges, np.ones((2 * TOL_PX + 1, 2 * TOL_PX + 1), np.uint8))

    raw_ticks = sample.get("axis_ticks")
    if isinstance(raw_ticks, dict):
        tick_score = _score_with_ticks(near, samples, raw_ticks, scale, crop_origin, rot_matrix)
        if tick_score is not None:
            return tick_score

    best: float | None = None
    for s in _V2_SCALES:
        for dy in _V2_OFFSETS:
            for dx in _V2_OFFSETS:
                cand = score_fit(near, samples, (dx * cw, dy * ch, cw * s, ch * s))
                if best is None or cand > best:
                    best = cand
    return best


def _confusion_metrics(
    split: list[dict[str, Any]],
    threshold: float,
) -> dict[str, Any]:
    tp = fp = tn = fn = 0
    for sample in split:
        score = score_sample_fit(sample)
        warns = score is not None and score <= threshold
        is_wrong = bool(sample["is_wrong"])
        if is_wrong and warns:
            tp += 1
        elif not is_wrong and warns:
            fp += 1
        elif not is_wrong and not warns:
            tn += 1
        else:
            fn += 1

    false_warn_rate = fp / (fp + tn) if (fp + tn) else 0.0
    caught_rate = tp / (tp + fn) if (tp + fn) else 0.0
    return {
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "false_warning_rate": round(false_warn_rate, 4),
        "caught_rate": round(caught_rate, 4),
        "false_warn_pct": round(false_warn_rate * 100.0, 1),
        "caught_pct": round(caught_rate * 100.0, 1),
    }


def run_eval(seed: int = 42, numbers_out: Path | None = DEFAULT_NUMBERS_PATH) -> dict[str, Any]:
    """Run the full v2 evaluation and return the structured results dictionary."""
    dataset = generate_dataset(seed=seed)
    tuning, held_out = split_dataset(dataset, seed=seed)
    threshold = sweep_mismatch_threshold(tuning, score_sample_fit)

    tuning_metrics = _confusion_metrics(tuning, threshold)
    held_out_metrics = _confusion_metrics(held_out, threshold)
    gate_passed = (
        held_out_metrics["false_warning_rate"] <= 0.10
        and held_out_metrics["caught_rate"] >= 0.80
    )

    report: dict[str, Any] = {
        "seed": seed,
        "dataset_size": len(dataset),
        "tuning_threshold": round(threshold, 4),
        "tuning": tuning_metrics,
        "held_out": held_out_metrics,
        "gate_status": "PASS" if gate_passed else "FAIL",
        "placeholders": {
            "TUNING_THRESHOLD": f"{threshold:.2f}",
            "TUNING_TP": tuning_metrics["tp"],
            "TUNING_FN": tuning_metrics["fn"],
            "TUNING_FP": tuning_metrics["fp"],
            "TUNING_TN": tuning_metrics["tn"],
            "HELD_OUT_TP": held_out_metrics["tp"],
            "HELD_OUT_FN": held_out_metrics["fn"],
            "HELD_OUT_FP": held_out_metrics["fp"],
            "HELD_OUT_TN": held_out_metrics["tn"],
            "HELD_OUT_FALSE_WARN_PCT": f"{held_out_metrics['false_warn_pct']:.1f}",
            "HELD_OUT_CAUGHT_PCT": f"{held_out_metrics['caught_pct']:.1f}",
            "GATE_STATUS": "PASS" if gate_passed else "FAIL",
        },
    }

    if numbers_out is not None:
        numbers_out.parent.mkdir(parents=True, exist_ok=True)
        numbers_out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Ink Witness v2 synthetic evaluation.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--numbers-out", type=Path, default=DEFAULT_NUMBERS_PATH)
    args = parser.parse_args()

    report = run_eval(seed=args.seed, numbers_out=args.numbers_out)
    sys.stdout.write(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
