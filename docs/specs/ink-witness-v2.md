# Ink Witness v2 Spec

## Goal
Fix `verify_ink.check_ink` so it reliably distinguishes matching vs. mismatching curves on `function_graph` photos without locking onto paper margins, mis-scaling to axis ranges, or failing on small rotations.

## Changes

### 1. Vision extraction (same call, no extra paid call)
Update `backend/app/vision/prompts.py` so that for `function_graph` scenes, the vision model also returns:
- `plot_box` (optional): normalised `[x0, y0, x1, y1]` in `[0, 1]` (top-left origin) bounding the plot area (axes and curve region, excluding outer paper margins).
- `axis_ticks` (optional): when axes and tick labels are visible, pixel positions of 2 known ticks per axis:
  `{"x": [{"val": float, "px": [x_px, y_px]}, ...], "y": [{"val": float, "px": [x_px, y_px]}, ...]}`.

### 2. Backwards compatibility
- `plot_box` and `axis_ticks` are OPTIONAL fields so old cached scenes and the frontend (`frontend/src/api/scene.ts`) keep working without changes.
- Note for Kiro (`backend/app/schema.py`, `backend/app/validate.py`): add optional `plot_box` and `axis_ticks` fields to `DiagramScene` and validate/clamp `plot_box`. Until then, `check_ink` accepts `plot_box` and `axis_ticks` via optional keyword arguments and `getattr(scene, ...)`.

### 3. `verify_ink.check_ink` pipeline
1. **Fail-safe gate**: If `plot_box` is missing or implausible (not 4 finite numbers, out of `[0, 1]`, `x1 <= x0`, `y1 <= y0`, or width/height `< 0.05`), log the reason via `logger.info(...)` and return `None` (emit NO warning).
2. **Crop**: Crop the EXIF-oriented, downscaled image to `plot_box` before edge matching so paper borders are excluded.
3. **Deskew**: Estimate rotation within `[-10, +10]` degrees from axis lines in the cropped plot area and deskew the crop.
4. **Coordinate mapping**:
   - When valid `axis_ticks` (2 ticks on an axis) are present, map curve points to pixels using the linear pixel-to-tick mapping.
   - Otherwise, map curve points using `plot_box` (and axis ranges / `scene.axes` if present) with a tight local search.
5. **Verdict**: Return `"match"`, `"mismatch"`, or `None` using the threshold tuned on the TUNING set.

## Evaluation Gate
- Synthetic photo-like dataset: `>= 30` graphs (~1/3 with a wrong curve), rotation `0-8` degrees, paper margins, mild noise.
- Fixed-seed split into `TUNING` and `HELD-OUT` sets; threshold chosen on `TUNING` only.
- Pass criteria on `HELD-OUT`: `<= 10%` false warnings on correct graphs AND `>= 80%` of wrong curves caught.
- `INK_CHECK_ENABLED` remains `0` unless the evaluation gate passes.
