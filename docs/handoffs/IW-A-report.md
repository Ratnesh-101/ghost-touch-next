# IW-A — Ink Witness, backend Report

## Files changed
- `backend/app/schema.py`: Added optional `ink_check: Literal["match", "mismatch"] | None = Field(default=None, ...)` to `DiagramScene` after `aspect`.
- `backend/app/verify_ink.py`: Implemented `ink_enabled`, `edge_map`, `score_fit`, and `check_ink` with OpenCV Canny + dilation, arc-length resampling, axis-line exclusion, 1%-99% bounding rect with aspect adjustment, 125-candidate bounded search, and density guard.
- `backend/app/main.py`: Updated `ai_payload` (and its 4 call sites in `attempt_ai`) to run `check_ink` via `asyncio.to_thread` only when `scene.kind == "function_graph"`, logging verdict and elapsed ms, and leaving `scene` unchanged on exception. Raw mode, ask, validate, and background improve pass are untouched.
- `backend/app/validate.py`: Popped `ink_check` from incoming `data` dict in `validate_scene` so clients/models cannot set it.
- `backend/app/ask.py`: Added explicit `compact.pop("ink_check", None)` in `compact_scene`.
- `backend/tests/test_iw_verify_ink.py`: Added unit tests for matching sine, mismatching straight line, shifted/scaled sine, blank/noise/invalid bytes, geometry/disabled env, 1600x1100 timing budget, and backwards compatibility with old scenes.
- `backend/tests/test_iw_verify_ink_props.py`: Added Hypothesis property tests P-IW1, P-IW2, and P-IW3.
- `backend/tests/test_iw_pipeline.py`: Added pipeline integration tests for `/api/v1/scene` (`match`/`mismatch` and exception fallback), `/api/v1/validate` stripping `ink_check`, and `compact_scene` excluding `ink_check`.

## Deviations
- Skipped `backend/.env.example` per the runner note ("skip backend/.env.example; the reviewer adds that line").
- Did not run `pytest`, `ruff`, `export_schema`, or `gen:types` per the headless run instructions ("the reviewer runs pytest, ruff and the schema export").

## Open questions
- None.
