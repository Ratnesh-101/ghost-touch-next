"""Server-side ink witness for function_graph scenes (IW-A).

Compares the drawn polylines of a ``function_graph`` scene against the ink
edges in the uploaded photo. Sets ``ink_check = "mismatch"`` only when the
curve clearly does not follow the ink; returns ``None`` whenever unsure.

Known limitation:
    This check ships OFF by default because on real photos it warned on
    correct curves (13 of 17 in the IW-E evaluation) for three reasons: (1) the
    1%-99% Canny ink rect locks onto the paper sheet edge rather than the plot
    box; (2) scene coordinates are normalised to axis ranges rather than the
    drawn curve or a uniform aspect; and (3) photos rotated 2-5 degrees with
    mild perspective drop below ``MISMATCH_MAX`` at ``TOL_PX = 4``.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Literal

import cv2
import numpy as np

from app.image_utils import get_exif_orientation
from app.raw_mode import apply_exif_orientation
from app.schema import DiagramScene

logger = logging.getLogger(__name__)

InkVerdict = Literal["match", "mismatch"] | None

TOL_PX = 4
MATCH_MIN = 0.55
MISMATCH_MAX = 0.25
MIN_SAMPLES = 30
MAX_SAMPLES = 400
MIN_INK_PIXELS = 500
MAX_DIM = 1600

_DENSITY_MAX = 0.35
_AXIS_SKIP_TOL = 0.02
_SCALES = (0.85, 0.92, 1.0, 1.08, 1.15)
_OFFSETS = (-0.06, -0.03, 0.0, 0.03, 0.06)


def ink_enabled() -> bool:
    """Return True only when INK_CHECK_ENABLED is explicitly turned on (default off).

    Off by default: on real photos the fit locks onto the paper edge, scene
    coordinates are normalised to axis ranges, and photos are rotated, so the
    check warned on correct curves (13 of 17 in the IW-E evaluation).
    """
    raw = os.environ.get("INK_CHECK_ENABLED", "0").strip().lower()
    return raw in ("1", "true", "on")


def _extract_edges(image_bytes: bytes) -> tuple[np.ndarray, np.ndarray] | None:
    """Decode image bytes, downscale, run Canny, and return (undilated, dilated) maps."""
    if not image_bytes:
        return None
    try:
        decoded = cv2.imdecode(
            np.frombuffer(image_bytes, np.uint8),
            cv2.IMREAD_GRAYSCALE | cv2.IMREAD_IGNORE_ORIENTATION,
        )
        if decoded is None or decoded.size == 0:
            return None

        orientation = get_exif_orientation(image_bytes)
        if orientation is not None and orientation != 1:
            decoded = apply_exif_orientation(decoded, orientation)

        h, w = decoded.shape[:2]
        if h < 5 or w < 5:
            return None

        max_side = max(h, w)
        if max_side > MAX_DIM:
            scale = MAX_DIM / max_side
            new_w = max(1, int(round(w * scale)))
            new_h = max(1, int(round(h * scale)))
            gray = cv2.resize(decoded, (new_w, new_h), interpolation=cv2.INTER_AREA)
        else:
            gray = decoded

        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(blurred, 50, 150)
        if cv2.countNonZero(edges) < MIN_INK_PIXELS:
            return None

        k = 2 * TOL_PX + 1
        kernel = np.ones((k, k), dtype=np.uint8)
        near = cv2.dilate(edges, kernel, iterations=1)
        return edges, near
    except Exception:
        return None


def edge_map(image_bytes: bytes) -> np.ndarray | None:
    """Return a dilated uint8 Canny edge map for ``image_bytes``, or None on failure."""
    extracted = _extract_edges(image_bytes)
    if extracted is None:
        return None
    return extracted[1]


def score_fit(
    edges: np.ndarray,
    samples: np.ndarray,
    box: tuple[float, float, float, float],
    tol_px: int = 4,  # kept in public signature; callers pass pre-dilated map
) -> float:
    """Fraction of normalized ``samples`` landing on non-zero pixels of ``edges``."""
    del tol_px
    if samples.size == 0 or edges.size == 0:
        return 0.0
    h, w = edges.shape[:2]
    bx, by, bw, bh = box
    px = np.rint(bx + samples[:, 0] * bw).astype(np.intp)
    py = np.rint(by + samples[:, 1] * bh).astype(np.intp)
    inside = (px >= 0) & (px < w) & (py >= 0) & (py < h)
    if not np.any(inside):
        return 0.0
    hits = np.count_nonzero(edges[py[inside], px[inside]])
    return float(hits / len(samples))


def _resample_polyline(pts: np.ndarray, n: int) -> np.ndarray:
    """Resample an (M, 2) polyline to ``n`` points uniformly by arc length."""
    diffs = np.diff(pts, axis=0)
    seg_lens = np.hypot(diffs[:, 0], diffs[:, 1])
    cum = np.concatenate(([0.0], np.cumsum(seg_lens)))
    total = cum[-1]
    if total <= 0.0:
        return pts[:1]
    target = np.linspace(0.0, total, n)
    xs = np.interp(target, cum, pts[:, 0])
    ys = np.interp(target, cum, pts[:, 1])
    return np.column_stack((xs, ys))


def _sample_scene_polylines(scene: DiagramScene) -> np.ndarray | None:
    """Concatenate and arc-length resample polylines, skipping points near axes."""
    raw_polys: list[tuple[np.ndarray, float]] = []
    total_len = 0.0
    for poly in scene.polylines:
        if len(poly.points) < 2:
            continue
        arr = np.asarray(poly.points, dtype=np.float64)
        diffs = np.diff(arr, axis=0)
        length = float(np.sum(np.hypot(diffs[:, 0], diffs[:, 1])))
        if length > 0.0:
            raw_polys.append((arr, length))
            total_len += length

    if total_len <= 0.0 or not raw_polys:
        return None

    chunks = [
        _resample_polyline(arr, max(2, int(round(MAX_SAMPLES * (length / total_len)))))
        for arr, length in raw_polys
    ]
    samples = np.vstack(chunks)
    if len(samples) > MAX_SAMPLES:
        idx = np.linspace(0, len(samples) - 1, MAX_SAMPLES, dtype=int)
        samples = samples[idx]

    if scene.axes is not None:
        mask = np.ones(len(samples), dtype=bool)
        if scene.axes.x_axis_y is not None:
            mask &= np.abs(samples[:, 1] - scene.axes.x_axis_y) > _AXIS_SKIP_TOL
        if scene.axes.y_axis_x is not None:
            mask &= np.abs(samples[:, 0] - scene.axes.y_axis_x) > _AXIS_SKIP_TOL
        samples = samples[mask]

    if len(samples) < MIN_SAMPLES:
        return None
    return samples


def _verdict_from_score(best: float) -> InkVerdict:
    if best >= MATCH_MIN:
        return "match"
    if best <= MISMATCH_MAX:
        return "mismatch"
    return None


def check_ink(
    image_bytes: bytes,
    scene: DiagramScene,
    *,
    budget_s: float = 0.4,
) -> InkVerdict:
    """Compare function_graph polylines against ink edges in ``image_bytes``."""
    try:
        if not ink_enabled() or scene.kind != "function_graph" or not scene.polylines:
            return None

        samples = _sample_scene_polylines(scene)
        if samples is None:
            return None

        extracted = _extract_edges(image_bytes)
        if extracted is None:
            return None
        edges, near = extracted

        density = cv2.countNonZero(near) / near.size
        if density > _DENSITY_MAX:
            return None

        # np.nonzero, not cv2.findNonZero: OpenCV 5 returns (N, 2), OpenCV 4 (N, 1, 2).
        ys_idx, xs_idx = np.nonzero(edges)
        if xs_idx.size == 0:
            return None
        xs = xs_idx.astype(np.float64)
        ys = ys_idx.astype(np.float64)
        x0, x1 = np.percentile(xs, [1.0, 99.0])
        y0, y1 = np.percentile(ys, [1.0, 99.0])
        rect_w = float(x1 - x0)
        rect_h = float(y1 - y0)
        if rect_w < 1.0 or rect_h < 1.0:
            return None

        cx = float(x0 + rect_w / 2.0)
        cy = float(y0 + rect_h / 2.0)
        aspect = float(scene.aspect)

        # Two hypotheses for where the scene box sits on the ink:
        #   A. the ink rect IS the scene box (photo shows axes/frame around the curve);
        #   B. the ink rect is the CURVE's own extent (photo shows little but the curve).
        # Each anchor is (box_w, box_h, u, v): normalized point (u, v) lands on (cx, cy).
        anchors: list[tuple[float, float, float, float]] = []
        if rect_w >= rect_h:
            anchors.append((rect_w, rect_w / aspect, 0.5, 0.5))
        else:
            anchors.append((rect_h * aspect, rect_h, 0.5, 0.5))
        sx0, sy0 = samples.min(axis=0)
        sx1, sy1 = samples.max(axis=0)
        dx = float(sx1 - sx0)
        dy = float(sy1 - sy0)
        fits = []
        if dx > 0.05:
            fits.append(rect_w / dx)
        if dy > 0.05:
            fits.append(rect_h * aspect / dy)
        if fits:
            bw_b = min(fits)
            anchors.append((bw_b, bw_b / aspect, float(sx0 + dx / 2.0), float(sy0 + dy / 2.0)))

        deadline = time.monotonic() + max(0.0, budget_s)
        best = 0.0
        for base_w, base_h, au, av in anchors:
            for s in _SCALES:
                bw = base_w * s
                bh = base_h * s
                for ox in _OFFSETS:
                    bx = cx - au * bw + ox * base_w
                    for oy in _OFFSETS:
                        if time.monotonic() > deadline:
                            # Out of time: a partial search may only ever say "match".
                            return "match" if best >= MATCH_MIN else None
                        by = cy - av * bh + oy * base_h
                        score = score_fit(near, samples, (bx, by, bw, bh), tol_px=TOL_PX)
                        if score > best:
                            best = score
                        if best >= MATCH_MIN:
                            return "match"

        return _verdict_from_score(best)
    except Exception as exc:
        logger.info("ink check failed: %s", exc)
        return None
