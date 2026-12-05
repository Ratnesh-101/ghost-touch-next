"""Property-based tests for server-side ink witness (IW-A)."""

from __future__ import annotations

import cv2
import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.schema import DiagramScene, Polyline
from app.verify_ink import check_ink, score_fit


@pytest.fixture(autouse=True)
def _ink_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", "1")


@settings(max_examples=50, deadline=None)
@given(
    raw_bytes=st.binary(max_size=4096),
    xs=st.lists(st.floats(min_value=0.0, max_value=1.0, allow_nan=False), min_size=2, max_size=20),
    ys=st.lists(st.floats(min_value=0.0, max_value=1.0, allow_nan=False), min_size=2, max_size=20),
)
def test_p_iw1_check_ink_never_raises(
    raw_bytes: bytes,
    xs: list[float],
    ys: list[float],
) -> None:
    n = min(len(xs), len(ys))
    pts = [[xs[i], ys[i]] for i in range(n)]
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=1.4,
    )
    result = check_ink(raw_bytes, scene)
    assert result in ("match", "mismatch", None)


@settings(max_examples=50, deadline=None)
@given(
    is_sine=st.booleans(),
    amp=st.floats(min_value=0.15, max_value=0.4, allow_nan=False),
    freq=st.floats(min_value=0.5, max_value=2.5, allow_nan=False),
)
def test_p_iw2_honesty_same_curve_never_mismatch(
    is_sine: bool,
    amp: float,
    freq: float,
) -> None:
    ts = np.linspace(0.0, 1.0, 150)
    if is_sine:
        ys = 0.5 - amp * np.sin(2.0 * np.pi * freq * ts)
    else:
        ys = 0.1 + 4.0 * amp * (ts - 0.5) ** 2
    ys = np.clip(ys, 0.05, 0.95)
    pts = [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]

    width, height = 600, 400
    x0, y0, bw, bh = 60, 40, 480, 320
    img = np.full((height, width), 255, dtype=np.uint8)
    px_pts = np.array(
        [[int(round(x0 + x * bw)), int(round(y0 + y * bh))] for x, y in pts],
        dtype=np.int32,
    )
    cv2.polylines(img, [px_pts], isClosed=False, color=0, thickness=3)
    ok, buf = cv2.imencode(".png", img)
    assert ok

    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=pts)],
        aspect=bw / bh,
    )
    assert check_ink(buf.tobytes(), scene) != "mismatch"


@settings(max_examples=50, deadline=None)
@given(
    coords=st.lists(
        st.tuples(
            st.floats(min_value=0.0, max_value=1.0, allow_nan=False),
            st.floats(min_value=0.0, max_value=1.0, allow_nan=False),
        ),
        min_size=1,
        max_size=100,
    ),
    seed=st.integers(min_value=0, max_value=10_000),
)
def test_p_iw3_score_fit_bounds_and_monotonicity(
    coords: list[tuple[float, float]],
    seed: int,
) -> None:
    h, w = 80, 100
    samples = np.asarray(coords, dtype=np.float64)
    box = (0.0, 0.0, float(w - 1), float(h - 1))

    ones = np.full((h, w), 255, dtype=np.uint8)
    zeros = np.zeros((h, w), dtype=np.uint8)
    assert score_fit(ones, samples, box) == 1.0
    assert score_fit(zeros, samples, box) == 0.0

    rng = np.random.default_rng(seed)
    map_a = (rng.random((h, w)) > 0.5).astype(np.uint8) * 255
    extra = (rng.random((h, w)) > 0.5).astype(np.uint8) * 255
    map_b = np.maximum(map_a, extra)

    score_a = score_fit(map_a, samples, box)
    score_b = score_fit(map_b, samples, box)
    assert 0.0 <= score_a <= 1.0
    assert 0.0 <= score_b <= 1.0
    assert score_a <= score_b
