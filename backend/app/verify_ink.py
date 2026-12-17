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
import math
import os
import time
from typing import Any, Literal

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
_V2_SCALES: tuple[float, ...] = (0.94, 1.0, 1.06)
_V2_OFFSETS: tuple[float, ...] = (-0.04, 0.0, 0.04)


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


def _validate_plot_box(plot_box: object) -> tuple[float, float, float, float] | None:
    """Validate a normalized plot box (x0, y0, x1, y1); return floats or None."""
    if plot_box is None:
        logger.info("ink_check skipped: missing plot_box")
        return None

    if not isinstance(plot_box, (list, tuple)):
        logger.info("ink_check skipped: plot_box is not a list or tuple")
        return None

    if len(plot_box) != 4:
        logger.info("ink_check skipped: plot_box must contain exactly 4 values")
        return None

    for value in plot_box:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            logger.info("ink_check skipped: plot_box values must be int or float (bool excluded)")
            return None
        if not math.isfinite(value):
            logger.info("ink_check skipped: plot_box values must be finite")
            return None

    x0, y0, x1, y1 = map(float, plot_box)

    if not (0.0 <= x0 < x1 <= 1.0):
        logger.info("ink_check skipped: x coordinates violate 0.0 <= x0 < x1 <= 1.0")
        return None

    if not (0.0 <= y0 < y1 <= 1.0):
        logger.info("ink_check skipped: y coordinates violate 0.0 <= y0 < y1 <= 1.0")
        return None

    if (x1 - x0) < 0.05:
        logger.info("ink_check skipped: plot box width below 0.05 minimum")
        return None

    if (y1 - y0) < 0.05:
        logger.info("ink_check skipped: plot box height below 0.05 minimum")
        return None

    return (x0, y0, x1, y1)


def _decode_and_crop_plot(
    image_bytes: bytes,
    plot_box: tuple[float, float, float, float],
) -> tuple[np.ndarray, float, tuple[int, int]] | None:
    """Decode image bytes to grayscale, apply EXIF orientation, downscale if needed,
    and crop to the normalised plot box so downstream Canny runs on the crop only."""
    if not image_bytes:
        return None

    try:
        decoded = cv2.imdecode(
            np.frombuffer(image_bytes, np.uint8),
            cv2.IMREAD_GRAYSCALE | cv2.IMREAD_IGNORE_ORIENTATION,
        )
    except Exception:
        return None
    if decoded is None:
        return None

    try:
        orientation = get_exif_orientation(image_bytes)
        if orientation is not None and orientation != 1:
            decoded = apply_exif_orientation(decoded, orientation)
        if decoded is None or decoded.ndim < 2:
            return None

        h, w = decoded.shape[:2]
        if h < 5 or w < 5:
            return None

        if max(h, w) > MAX_DIM:
            scale = MAX_DIM / max(h, w)
            new_w = max(1, int(round(w * scale)))
            new_h = max(1, int(round(h * scale)))
            gray = cv2.resize(decoded, (new_w, new_h), interpolation=cv2.INTER_AREA)
        else:
            gray = decoded
            scale = 1.0

        h, w = gray.shape[:2]

        x0, y0, x1, y1 = plot_box
        cx0 = min(max(int(round(x0 * w)), 0), w)
        cx1 = min(max(int(round(x1 * w)), 0), w)
        cy0 = min(max(int(round(y0 * h)), 0), h)
        cy1 = min(max(int(round(y1 * h)), 0), h)

        if (cx1 - cx0) < 5 or (cy1 - cy0) < 5:
            return None

        return gray[cy0:cy1, cx0:cx1], scale, (cx0, cy0)
    except Exception:
        return None


def _deskew_plot(gray: np.ndarray) -> tuple[np.ndarray, np.ndarray | None, float]:
    """Correct small skew in a grayscale plot image.

    Detects dominant near-horizontal / near-vertical line segments, derives
    the median skew angle, and rotates the image to cancel it.
    Returns ``(rotated_gray, rotation_matrix_or_None, applied_angle_deg)``.
    """
    h, w = gray.shape[:2]

    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(blurred, 50, 150)
    lines = cv2.HoughLinesP(
        edges,
        1,
        np.pi / 180.0,
        threshold=40,
        minLineLength=max(20, min(h, w) // 5),
        maxLineGap=10,
    )

    angles: list[float] = []
    if lines is not None:
        for x1, y1, x2, y2 in lines.reshape(-1, 4):
            theta = math.degrees(math.atan2(float(y2 - y1), float(x2 - x1)))
            if -10.0 <= theta <= 10.0:
                angles.append(theta)
            elif theta >= 170.0 or theta <= -170.0:
                angles.append(theta - 180.0 if theta > 0.0 else theta + 180.0)
            elif 80.0 <= abs(theta) <= 100.0:
                angles.append(theta - 90.0 if theta > 0.0 else theta + 90.0)

    if not angles:
        return gray, None, 0.0

    angle_deg = float(np.median(angles))
    if abs(angle_deg) <= 0.25 or abs(angle_deg) > 10.0:
        return gray, None, 0.0

    M = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle_deg, 1.0)
    rotated_gray = cv2.warpAffine(gray, M, (w, h), borderValue=255)
    return rotated_gray, M, angle_deg


def _score_with_ticks(
    near_edges: np.ndarray,
    samples: np.ndarray,
    axis_ticks: dict[str, Any],
    scale: float,
    crop_origin: tuple[int, int],
    rot_matrix: np.ndarray | None,
) -> float | None:
    """Fraction of normalised ``samples`` that land on ink in ``near_edges``.

    Tick pixel anchors are transformed into the cropped (and optionally
    deskewed) frame, per-axis linear val->pixel maps are fitted from the
    ticks, the ``[0, 1] x [0, 1]`` samples are pushed through those fits,
    and the fraction of mapped points hitting ink is returned. ``None``
    is returned when the ticks (or other required inputs) are invalid.
    """

    def _parse_ticks(ticks: Any) -> tuple[np.ndarray, np.ndarray] | None:
        if not isinstance(ticks, (list, tuple)) or len(ticks) < 2:
            return None
        vals: list[float] = []
        pxs: list[list[float]] = []
        for tick in ticks:
            if not isinstance(tick, dict):
                return None
            raw_val = tick.get("val")
            raw_px = tick.get("px")
            if raw_val is None or raw_px is None:
                return None
            try:
                val = float(raw_val)
                px = np.asarray(raw_px, dtype=float)
            except (TypeError, ValueError):
                return None
            if px.size != 2 or not np.isfinite(val) or not bool(np.all(np.isfinite(px))):
                return None
            px = px.reshape(2)
            vals.append(val)
            pxs.append([float(px[0]), float(px[1])])
        return np.asarray(vals, dtype=float), np.asarray(pxs, dtype=float)

    def _transform_px(px: np.ndarray) -> np.ndarray | None:
        try:
            origin = np.asarray(crop_origin, dtype=float).reshape(2)
            pts = px.astype(float) * float(scale) - origin
        except (TypeError, ValueError):
            return None
        if rot_matrix is not None:
            try:
                rot = np.asarray(rot_matrix, dtype=float)
            except (TypeError, ValueError):
                return None
            if rot.shape != (2, 3):
                return None
            hom = np.hstack([pts, np.ones((pts.shape[0], 1), dtype=float)])
            pts = hom @ rot.T
        return pts

    def _fit_line(vals: np.ndarray, px: np.ndarray) -> tuple[float, float] | None:
        design = np.stack([vals, np.ones_like(vals)], axis=1)
        try:
            coef, *_ = np.linalg.lstsq(design, px, rcond=None)
        except np.linalg.LinAlgError:
            return None
        return float(coef[0]), float(coef[1])

    if not isinstance(axis_ticks, dict):
        return None
    parsed_x = _parse_ticks(axis_ticks.get("x"))
    parsed_y = _parse_ticks(axis_ticks.get("y"))
    if parsed_x is None or parsed_y is None:
        return None
    vals_x, px_x = parsed_x
    vals_y, px_y = parsed_y

    pts_x = _transform_px(px_x)
    pts_y = _transform_px(px_y)
    if pts_x is None or pts_y is None:
        return None

    v_min_x = float(np.min(vals_x))
    v_max_x = float(np.max(vals_x))
    v_min_y = float(np.min(vals_y))
    v_max_y = float(np.max(vals_y))
    if v_max_x <= v_min_x or v_max_y <= v_min_y:
        return None

    fit_x = _fit_line(vals_x, pts_x[:, 0])
    fit_y = _fit_line(vals_y, pts_y[:, 1])
    if fit_x is None or fit_y is None:
        return None
    a_x, b_x = fit_x
    a_y, b_y = fit_y

    try:
        s = np.asarray(samples, dtype=float)
    except (TypeError, ValueError):
        return None
    if s.ndim == 1 and s.size == 2:
        s = s.reshape(1, 2)
    if s.ndim != 2 or s.shape[1] != 2 or s.shape[0] == 0:
        return None
    n = int(s.shape[0])

    val_x = v_min_x + s[:, 0] * (v_max_x - v_min_x)
    sample_px = a_x * val_x + b_x
    val_y = v_max_y - s[:, 1] * (v_max_y - v_min_y)
    sample_py = a_y * val_y + b_y

    edges = np.asarray(near_edges)
    if edges.ndim < 2:
        return None
    h = int(edges.shape[0])
    w = int(edges.shape[1])

    px_f = np.rint(sample_px)
    py_f = np.rint(sample_py)
    inside = (
        np.isfinite(px_f)
        & np.isfinite(py_f)
        & (px_f >= 0.0)
        & (px_f < float(w))
        & (py_f >= 0.0)
        & (py_f < float(h))
    )
    px = px_f[inside].astype(np.int64)
    py = py_f[inside].astype(np.int64)
    hits = int(np.count_nonzero(edges[py, px]))
    return hits / n


def check_ink(
    image_bytes: bytes,
    scene: DiagramScene,
    *,
    plot_box: tuple[float, float, float, float] | list[float] | None = None,
    axis_ticks: dict[str, Any] | None = None,
    axis_ranges: dict[str, tuple[float, float]] | None = None,
    budget_s: float = 0.4,
) -> InkVerdict:
    """Verify that rendered ink in the plot image matches the scene's polylines."""
    try:
        if not ink_enabled() or scene.kind != "function_graph":
            return None
        del axis_ranges  # unused by this verifier

        t0 = time.perf_counter()

        raw_box = plot_box if plot_box is not None else getattr(scene, "plot_box", None)
        raw_ticks = axis_ticks if axis_ticks is not None else getattr(scene, "axis_ticks", None)

        box = _validate_plot_box(raw_box)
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
        density = edge_count / float(max(ch * cw, 1))
        if density > _DENSITY_MAX:
            return None
        near = cv2.dilate(edges, np.ones((2 * TOL_PX + 1, 2 * TOL_PX + 1), np.uint8))

        if isinstance(raw_ticks, dict):
            tick_score = _score_with_ticks(
                near, samples, raw_ticks, scale, crop_origin, rot_matrix
            )
            if tick_score is not None:
                return _verdict_from_score(tick_score)

        best: float | None = None
        for s in _V2_SCALES:
            if time.perf_counter() - t0 > budget_s:
                break
            for dy in _V2_OFFSETS:
                if time.perf_counter() - t0 > budget_s:
                    break
                for dx in _V2_OFFSETS:
                    if time.perf_counter() - t0 > budget_s:
                        break
                    cand = score_fit(near, samples, (dx * cw, dy * ch, cw * s, ch * s))
                    if best is None or cand > best:
                        best = cand
        if best is None:
            return None
        return _verdict_from_score(best)
    except Exception as exc:
        logger.info("ink check failed: %s", exc)
        return None
