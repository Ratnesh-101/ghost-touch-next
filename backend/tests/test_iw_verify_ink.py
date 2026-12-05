"""Unit tests for server-side ink witness (IW-A)."""

from __future__ import annotations

import time

import cv2
import numpy as np
import pytest

from app.schema import DiagramScene, Polyline
from app.verify_ink import (
    MISMATCH_MAX,
    check_ink,
    edge_map,
    ink_enabled,
    score_fit,
)


@pytest.fixture(autouse=True)
def _ink_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", "1")


def _sine_points(n: int = 200) -> list[list[float]]:
    ts = np.linspace(0.0, 1.0, n)
    ys = 0.5 - 0.4 * np.sin(2.0 * np.pi * ts)
    return [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]


def _draw_curve_png(
    points: list[list[float]],
    width: int = 1000,
    height: int = 700,
    box: tuple[int, int, int, int] = (80, 60, 920, 640),
) -> bytes:
    x0, y0, x1, y1 = box
    bw = x1 - x0
    bh = y1 - y0
    img = np.full((height, width), 255, dtype=np.uint8)
    pts = np.array(
        [[int(round(x0 + x * bw)), int(round(y0 + y * bh))] for x, y in points],
        dtype=np.int32,
    )
    cv2.polylines(img, [pts], isClosed=False, color=0, thickness=3)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_matching_sine_returns_match() -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=840.0 / 580.0,
    )
    assert check_ink(img_bytes, scene) == "match"


def test_mismatching_straight_line_returns_mismatch() -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)
    near = edge_map(img_bytes)
    assert near is not None

    line_samples = np.column_stack((np.linspace(0.0, 1.0, 200), np.full(200, 0.5)))
    score = score_fit(near, line_samples, (80.0, 60.0, 840.0, 580.0))
    assert score < MISMATCH_MAX

    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=[[0.0, 0.5], [1.0, 0.5]])],
        aspect=840.0 / 580.0,
    )
    assert check_ink(img_bytes, scene) == "mismatch"


def test_shifted_and_scaled_sine_still_matches() -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)
    shifted = [
        [
            min(1.0, max(0.0, 0.03 + 0.5 + (x - 0.5) * 1.05)),
            min(1.0, max(0.0, 0.5 + (y - 0.5) * 1.05)),
        ]
        for x, y in pts
    ]
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=shifted)],
        aspect=840.0 / 580.0,
    )
    assert check_ink(img_bytes, scene) == "match"


def test_blank_noise_and_invalid_bytes_return_none() -> None:
    pts = _sine_points()
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=840.0 / 580.0,
    )

    blank = np.full((700, 1000), 255, dtype=np.uint8)
    ok, blank_buf = cv2.imencode(".png", blank)
    assert ok
    assert check_ink(blank_buf.tobytes(), scene) is None

    rng = np.random.default_rng(42)
    noise = rng.integers(0, 256, size=(700, 1000), dtype=np.uint8)
    ok, noise_buf = cv2.imencode(".png", noise)
    assert ok
    assert check_ink(noise_buf.tobytes(), scene) is None

    assert check_ink(b"not an image at all", scene) is None
    assert check_ink(b"", scene) is None


def test_geometry_scene_and_disabled_env_return_none(monkeypatch: pytest.MonkeyPatch) -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)

    geom_scene = DiagramScene(
        version=1,
        kind="geometry",
        polylines=[Polyline(id="c1", points=pts)],
    )
    assert check_ink(img_bytes, geom_scene) is None

    graph_scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=840.0 / 580.0,
    )
    monkeypatch.setenv("INK_CHECK_ENABLED", "0")
    assert not ink_enabled()
    assert check_ink(img_bytes, graph_scene) is None


def test_timing_under_budget_on_1600x1100() -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts, width=1600, height=1100, box=(120, 90, 1480, 1010))
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=1360.0 / 920.0,
    )

    timings: list[float] = []
    for _ in range(3):
        t0 = time.perf_counter()
        verdict = check_ink(img_bytes, scene)
        timings.append(time.perf_counter() - t0)
        assert verdict == "match"

    assert min(timings) < 0.4


def test_old_scene_without_ink_check_loads_as_none() -> None:
    old_scene_dict = {
        "version": 1,
        "kind": "function_graph",
        "title": "y = sin(x)",
        "points": [],
        "segments": [],
        "polylines": [{"id": "c1", "points": [[0.0, 0.5], [1.0, 0.5]]}],
        "bars": [],
        "axes": None,
        "facts": [],
        "aspect": 1.5,
    }
    scene = DiagramScene.model_validate(old_scene_dict)
    assert "ink_check" not in scene.model_dump()


@pytest.mark.parametrize("value", [None, "", "0", "false", "off", "no", "yes"])
def test_ink_disabled_unless_explicitly_on(
    monkeypatch: pytest.MonkeyPatch, value: str | None
) -> None:
    if value is None:
        monkeypatch.delenv("INK_CHECK_ENABLED", raising=False)
    else:
        monkeypatch.setenv("INK_CHECK_ENABLED", value)
    assert not ink_enabled()


@pytest.mark.parametrize("value", ["1", "true", "ON", " on "])
def test_ink_enabled_values(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", value)
    assert ink_enabled()


def test_default_off_returns_none_on_matching_sine(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("INK_CHECK_ENABLED", raising=False)
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=840.0 / 580.0,
    )
    assert check_ink(img_bytes, scene) is None
