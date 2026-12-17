"""Unit tests for server-side ink witness (IW-A)."""

from __future__ import annotations

import logging
import time

import cv2
import numpy as np
import pytest

from app.schema import Axes, DiagramScene, Polyline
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


_DEFAULT_PLOT_BOX = [80.0 / 1000.0, 60.0 / 700.0, 920.0 / 1000.0, 640.0 / 700.0]


def test_matching_sine_returns_match() -> None:
    pts = _sine_points()
    img_bytes = _draw_curve_png(pts)
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=840.0 / 580.0,
    )
    assert check_ink(img_bytes, scene, plot_box=_DEFAULT_PLOT_BOX) == "match"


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
    assert check_ink(img_bytes, scene, plot_box=_DEFAULT_PLOT_BOX) == "mismatch"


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
    assert check_ink(img_bytes, scene, plot_box=_DEFAULT_PLOT_BOX) == "match"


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

    plot_box_1600 = [120.0 / 1600.0, 90.0 / 1100.0, 1480.0 / 1600.0, 1010.0 / 1100.0]
    timings: list[float] = []
    for _ in range(3):
        t0 = time.perf_counter()
        verdict = check_ink(img_bytes, scene, plot_box=plot_box_1600)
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
    assert check_ink(img_bytes, scene, plot_box=_DEFAULT_PLOT_BOX) is None


# ---------------------------------------------------------------------------
# Ink Witness v2 tests (01a-01d): fail-safe, crop, deskew, tick mapping
# ---------------------------------------------------------------------------


def _info_reasons(caplog: pytest.LogCaptureFixture) -> list[str]:
    """Non-empty INFO-level log messages: the recorded why behind a skip."""
    reasons: list[str] = []
    for record in caplog.records:
        if record.levelno == logging.INFO:
            message = record.getMessage().strip()
            if message:
                reasons.append(message)
    return reasons


def _tiny_chart_png() -> bytes:
    canvas = np.full((64, 64, 3), fill_value=255, dtype=np.uint8)
    cv2.line(canvas, (8, 56), (56, 8), (0, 0, 0), thickness=2)
    ok, buffer = cv2.imencode(".png", canvas)
    assert ok
    return buffer.tobytes()


def _legacy_graph_scene() -> DiagramScene:
    return DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[Polyline(id="c1", points=[[0.0, 0.0], [0.5, 0.5], [1.0, 1.0]])],
    )


def test_missing_plot_box_fails_safe_with_info_log(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """No plot_box: skip (None) and log why at INFO instead of crashing or guessing."""
    caplog.set_level(logging.INFO)
    result = check_ink(_tiny_chart_png(), _legacy_graph_scene())
    assert result is None
    reasons = _info_reasons(caplog)
    assert reasons, f"expected an INFO log explaining the skip; captured: {caplog.text!r}"


@pytest.mark.parametrize(
    "plot_box",
    [
        pytest.param([0.8, 0.2, 0.3, 0.9], id="inverted"),
        pytest.param([-0.2, 0.1, 0.9, 0.9], id="out-of-range"),
        pytest.param([0.4, 0.4, 0.42, 0.42], id="too-small"),
        pytest.param([0.1, 0.2, 0.8], id="wrong-length"),
        pytest.param([0.1, float("nan"), 0.9, 0.9], id="non-finite"),
    ],
)
def test_implausible_plot_box_fails_safe_with_info_log(
    caplog: pytest.LogCaptureFixture,
    plot_box: list[float],
) -> None:
    """Implausible plot_box: skip (None) and log why at INFO for every failure mode."""
    caplog.set_level(logging.INFO)
    result = check_ink(_tiny_chart_png(), _legacy_graph_scene(), plot_box=plot_box)
    assert result is None
    reasons = _info_reasons(caplog)
    assert reasons, f"expected an INFO log explaining the skip; captured: {caplog.text!r}"


def test_legacy_scene_dict_without_v2_keys_still_validates_and_skips() -> None:
    """Old payloads without plot_box/axis_ticks keep validating and skip cleanly."""
    legacy: dict[str, object] = _legacy_graph_scene().model_dump()
    legacy.pop("plot_box", None)
    legacy.pop("axis_ticks", None)
    assert "plot_box" not in legacy
    assert "axis_ticks" not in legacy

    scene = DiagramScene.model_validate(legacy)
    assert isinstance(scene, DiagramScene)
    assert check_ink(_tiny_chart_png(), scene) is None


def _render_paper_margin_png(
    points: list[list[float]],
    plot_box: list[float],
    width: int = 600,
    height: int = 800,
) -> bytes:
    """White plot area inside plot_box, dark paper margin outside, black axes + polyline."""
    img = np.full((height, width, 3), 60, dtype=np.uint8)
    fx0, fy0, fx1, fy1 = (float(v) for v in plot_box)
    x0 = int(round(fx0 * width))
    x1 = int(round(fx1 * width))
    y0 = int(round(fy0 * height))
    y1 = int(round(fy1 * height))
    img[y0:y1, x0:x1] = (255, 255, 255)

    cv2.line(img, (x0, y0), (x0, y1), (10, 10, 10), 2)
    cv2.line(img, (x0, y1), (x1, y1), (10, 10, 10), 2)

    pixel_points = np.array(
        [
            (
                int(round(x0 + (x1 - x0) * xd)),
                int(round(y0 + (y1 - y0) * yd)),
            )
            for xd, yd in points
        ],
        dtype=np.int32,
    )
    cv2.polylines(
        img,
        [pixel_points.reshape(-1, 1, 2)],
        isClosed=False,
        color=(10, 10, 10),
        thickness=3,
    )
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_check_ink_match_sine_inside_plot_box_with_dark_paper_margins() -> None:
    plot_box = [0.20, 0.20, 0.80, 0.80]
    sine = _sine_points(257)
    img_bytes = _render_paper_margin_png(sine, plot_box)
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[Polyline(id="c1", points=sine)],
    )
    assert check_ink(img_bytes, scene, plot_box=plot_box) == "match"


@pytest.mark.parametrize(
    "wrong_points",
    [
        [[float(t), 0.5] for t in np.linspace(0.0, 1.0, 257)],
        [[float(t), 0.2] for t in np.linspace(0.0, 1.0, 257)],
        [
            [float(t), float(0.5 + 0.4 * np.sin(2.0 * np.pi * t))]
            for t in np.linspace(0.0, 1.0, 257)
        ],
    ],
    ids=["flat-y-0.5", "flat-y-0.2", "phase-flipped-sine"],
)
def test_check_ink_mismatch_wrong_polyline_inside_plot_box_with_dark_paper_margins(
    wrong_points: list[list[float]],
) -> None:
    plot_box = [0.20, 0.20, 0.80, 0.80]
    sine = _sine_points(257)
    img_bytes = _render_paper_margin_png(sine, plot_box)
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[Polyline(id="c1", points=wrong_points)],
    )
    assert check_ink(img_bytes, scene, plot_box=plot_box) == "mismatch"


def _render_rotated_plot(angle_deg: float) -> tuple[bytes, list[float]]:
    img_w, img_h = 480, 360
    x0, y0, x1, y1 = 90, 70, 390, 290
    img = np.full((img_h, img_w, 3), 255, dtype=np.uint8)
    cv2.rectangle(img, (x0, y0), (x1, y1), color=(0, 0, 0), thickness=2)

    pts = _sine_points(128)
    curve = np.array(
        [[int(round(x0 + t * (x1 - x0))), int(round(y0 + y * (y1 - y0)))] for t, y in pts],
        dtype=np.int32,
    ).reshape(-1, 1, 2)
    cv2.polylines(img, [curve], isClosed=False, color=(0, 0, 0), thickness=2)

    center = ((x0 + x1) / 2.0, (y0 + y1) / 2.0)
    matrix = cv2.getRotationMatrix2D(center, angle_deg, 1.0)
    rotated = cv2.warpAffine(
        img,
        matrix,
        (img_w, img_h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(255, 255, 255),
    )
    ok, encoded = cv2.imencode(".png", rotated)
    assert ok
    norm_box = [x0 / img_w, y0 / img_h, x1 / img_w, y1 / img_h]
    return encoded.tobytes(), norm_box


@pytest.mark.parametrize("angle_deg", [5.0, -7.0])
def test_check_ink_rotation_deskew(angle_deg: float) -> None:
    img_bytes, norm_box = _render_rotated_plot(angle_deg)
    sine_scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[Polyline(id="c1", points=_sine_points(128))],
    )
    flat_scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[
            Polyline(
                id="c1",
                points=[[float(t), 0.5] for t in np.linspace(0.0, 1.0, 128)],
            )
        ],
    )
    assert check_ink(img_bytes, sine_scene, plot_box=norm_box) == "match"
    assert check_ink(img_bytes, flat_scene, plot_box=norm_box) == "mismatch"


def test_tick_based_curve_mapping() -> None:
    img_w, img_h = 640, 480
    plot_box = [0.15, 0.15, 0.85, 0.85]
    ax_x0, ax_x1 = 160, 480
    ax_y0, ax_y1 = 340, 120  # bottom row 340 (val=0), top row 120 (val=1)
    n_samples = 200

    img = np.full((img_h, img_w, 3), 255, dtype=np.uint8)
    cv2.line(img, (ax_x0, ax_y0), (ax_x1, ax_y0), (0, 0, 0), thickness=2)
    cv2.line(img, (ax_x0, ax_y1), (ax_x0, ax_y0), (0, 0, 0), thickness=2)

    xs = np.linspace(0.0, 1.0, n_samples + 1)
    math_ys = 0.5 + 0.45 * np.sin(2.0 * np.pi * xs)
    curve_px = np.asarray(
        [
            (
                int(round(ax_x0 + x * (ax_x1 - ax_x0))),
                int(round(ax_y0 + y * (ax_y1 - ax_y0))),
            )
            for x, y in zip(xs, math_ys, strict=True)
        ],
        dtype=np.int32,
    ).reshape(-1, 1, 2)
    cv2.polylines(img, [curve_px], isClosed=False, color=(0, 0, 0), thickness=2)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    img_bytes = buf.tobytes()

    axis_ticks = {
        "x": [
            {"val": 0.0, "px": [ax_x0, ax_y0]},
            {"val": 1.0, "px": [ax_x1, ax_y0]},
        ],
        "y": [
            {"val": 0.0, "px": [ax_x0, ax_y0]},
            {"val": 1.0, "px": [ax_x0, ax_y1]},
        ],
    }

    # DiagramScene coordinates are top-down [0, 1], so scene_y = 1.0 - math_y.
    sine_scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[
            Polyline(
                id="c1",
                points=[[float(x), float(1.0 - y)] for x, y in zip(xs, math_ys, strict=True)],
            )
        ],
    )
    flat_scene = DiagramScene(
        version=1,
        kind="function_graph",
        axes=Axes(),
        polylines=[Polyline(id="c1", points=[[float(x), 0.5] for x in xs])],
    )

    assert check_ink(img_bytes, sine_scene, plot_box=plot_box, axis_ticks=axis_ticks) == "match"
    assert check_ink(img_bytes, flat_scene, plot_box=plot_box, axis_ticks=axis_ticks) == "mismatch"
