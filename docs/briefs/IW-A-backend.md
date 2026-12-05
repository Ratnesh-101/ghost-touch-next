# IW-A — Ink Witness, backend (agy)

FILES: backend/app/verify_ink.py, backend/app/schema.py, backend/app/main.py, backend/app/validate.py, backend/app/ask.py, backend/tests/test_iw_verify_ink.py, backend/tests/test_iw_verify_ink_props.py, backend/tests/test_iw_pipeline.py, backend/.env.example

Branch ink-witness. Do not commit, push or switch. Never open .env. No new dependencies, no .kiro/ edits, do not weaken or delete existing tests. You may only edit files and run npm test / tsc; the reviewer runs pytest, ruff and the schema export. Write tests precisely as below even though you cannot run them.

## Goal
For function_graph scenes the server compares the drawn polylines with the ink in the uploaded photo. When clearly different it sets `scene.ink_check = "mismatch"`; the app then says "This curve may not match the page." When unsure, say nothing (field stays null).

## Shared contract (identical in IW-B and IW-C)
In `schema.py`, `DiagramScene`, after `aspect`:
```python
ink_check: Literal["match", "mismatch"] | None = Field(
    default=None,
    description="Server-only ink check of function_graph curves against the photo. "
    "'mismatch' = the drawn curve does not follow the ink; null = not checked or unsure. "
    "Never a claim that the diagram is correct.",
)
```
Optional with default, so old saved scenes load. Do not touch scene.schema.json or scene.gen.ts; the reviewer runs `python -m app.export_schema` and `npm run gen:types`.

## verify_ink.py (new)
```python
InkVerdict = Literal["match", "mismatch"] | None
def ink_enabled() -> bool          # env INK_CHECK_ENABLED, default "1"; "0"/"false"/"off" (case-insensitive) disables
def edge_map(image_bytes: bytes) -> np.ndarray | None   # uint8 Canny map or None on any failure
def score_fit(edges: np.ndarray, samples: np.ndarray, box: tuple[float,float,float,float], tol_px: int = 4) -> float
def check_ink(image_bytes: bytes, scene: DiagramScene, *, budget_s: float = 0.4) -> InkVerdict
```
Constants at module top: `TOL_PX = 4`, `MATCH_MIN = 0.55`, `MISMATCH_MAX = 0.25`, `MIN_SAMPLES = 30`, `MAX_SAMPLES = 400`, `MIN_INK_PIXELS = 500`, `MAX_DIM = 1600`.

### Algorithm
1. `check_ink` wraps everything in `try/except Exception: return None` (log at info). Return None if `not ink_enabled()`, `scene.kind != "function_graph"`, or no polylines.
2. `edge_map`: decode like raw_mode (cv2.imdecode IMREAD_GRAYSCALE; apply `apply_exif_orientation(get_exif_orientation(bytes))` from raw_mode/image_utils), downscale with INTER_AREA so long side <= MAX_DIM, GaussianBlur((5,5),0), Canny(50,150). If `count_nonzero < MIN_INK_PIXELS` return None. Then dilate once with a `(2*TOL_PX+1)` square kernel -> `near` mask; nearness lookups become one indexed read (fast). Return the dilated map.
3. Samples: concatenate all polyline points, resample by arc length to at most MAX_SAMPLES; skip points lying within 0.02 of `scene.axes` lines (axes are ink too and would inflate matches). If fewer than MIN_SAMPLES remain, return None.
4. Start box: bounding rect of the main ink (`cv2.findNonZero` on the undilated edges, drop the outer 1% by x and y percentiles to ignore specks/borders) -> (x0,y0,w,h). Adjust to scene aspect: keep the larger side, set the other from `scene.aspect` (w/h), centred in the rect.
5. Bounded search: scale s in {0.85, 0.92, 1.0, 1.08, 1.15} applied to w and h around the centre, offset dx, dy in {-0.06, -0.03, 0, 0.03, 0.06} * (w, h). That is 125 candidates; vectorise per candidate with numpy (`px = bx + x*bw`, `py = by + y*bh`, rounded, clipped; points outside the image count as misses). Stop and return best-so-far if `time.monotonic()` exceeds the budget.
6. `score_fit` = fraction of samples whose pixel is set in the dilated map. best = max over candidates.
7. Verdict: best >= MATCH_MIN -> "match"; best <= MISMATCH_MAX -> "mismatch"; otherwise None (unsure). Also None if the whole edge map is so dense that a random curve would score high: compute `density = count_nonzero(near)/near.size`; if `density > 0.35` return None.

## Pipeline (main.py)
In `ai_payload`, only when `scene.kind == "function_graph"`: `verdict = await asyncio.to_thread(check_ink, image_bytes, scene)`, then `scene = scene.model_copy(update={"ink_check": verdict})`. Do not run on raw mode, ask, validate or the improve pass (improve-pass scenes keep ink_check null). Log the verdict and ms. Any exception -> unchanged scene.

## validate.py
Pop `ink_check` from incoming dicts so clients (teacher correct, shared links, the model) can never set it; only the server sets it after validation.

## ask.py
Make sure the compact scene sent to the model never contains `ink_check` (whitelist already likely excludes it; add an explicit exclusion) and nothing in the Ask prompt says checked/verified.

## .env.example
Add `INK_CHECK_ENABLED=1` with a one-line comment.

## Tests
`test_iw_verify_ink.py` (synthetic images via cv2: white 1000x700, black 3 px polyline):
- draw sin over the box (80,60)-(920,640); scene polyline is the same curve normalised -> "match".
- same image, scene polyline is a straight line y=0.5 -> "mismatch" (sine image has few pixels on a straight midline; assert score < MISMATCH_MAX).
- scene shifted 3% right and scaled 1.05 -> still "match" (search works).
- blank image -> None; random noise image (density high) -> None; non-image bytes -> None, no raise.
- geometry scene -> None; `INK_CHECK_ENABLED=0` (monkeypatch) -> None.
- timing: 1600x1100 sine image, `check_ink` < 0.4 s (measure with time.perf_counter, best of 3).
- `DiagramScene.model_validate(old_scene_dict_without_field).ink_check is None`.
`test_iw_verify_ink_props.py` (Hypothesis, max_examples=50, deadline=None):
- P-IW1 never raises: arbitrary `st.binary(max_size=4096)` and arbitrary valid function_graph scenes -> result in {"match","mismatch",None}.
- P-IW2 honesty: for random sine/parabola curves drawn on the image and the SAME curve in the scene, result is never "mismatch".
- P-IW3 score_fit is in [0,1] and monotone: an all-ones map gives 1.0, all-zeros gives 0.0.
`test_iw_pipeline.py` (use the fake chain pattern from test_k4_scene_pipeline.py / test_chain.py):
- function_graph AI scene + matching image -> response scene has ink_check "match"; mismatching -> "mismatch".
- check_ink monkeypatched to raise -> 200, ink_check null.
- POST /api/v1/validate with ink_check "match" in body -> returned scene ink_check null.
- ask compact scene contains no "ink_check" key.

## Report
Write docs/reports/verify/agy-iw-a-report.md: files changed, any deviation, open questions.

## Runner note
You may edit only the files on the FILES line, plus your report docs/handoffs/IW-A-report.md. Do not open any env file (skip backend/.env.example; the reviewer adds that line). Another agent is editing the other half at the same time. Do not run builds. Do not commit.
