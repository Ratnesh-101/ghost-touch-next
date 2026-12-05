# IW-D — Ink Witness Fix Report

## Files changed
- `backend/app/verify_ink.py`: Replaced `cv2.findNonZero(edges)` with `np.nonzero(edges)` for OpenCV 5 `(N, 2)` compatibility, added the second curve-extent anchor hypothesis (`anchors`), added early return when `best >= MATCH_MIN`, and restricted the timeout path to return `"match"` if `best >= MATCH_MIN` or `None` otherwise.
- `backend/app/schema.py`: Removed `ink_check` from `DiagramScene`.
- `backend/app/ask.py`: Removed `compact.pop("ink_check", None)` from `compact_scene`.
- `backend/app/main.py`: Updated `ai_payload` to attach `ink_check` to the `/api/v1/scene` response dict (`{"scene": scene.model_dump(), "mode": "ai", **ink}`) for `function_graph` scenes instead of setting it on `DiagramScene`.
- `backend/tests/test_iw_pipeline.py`: Added `strict=True` to `zip(ts, ys)`, updated `/api/v1/scene` and `/api/v1/validate` assertions to verify `ink_check` is on the response and absent from `scene`, and removed `ink_check="mismatch"` from `DiagramScene(...)` in `test_ask_compact_scene_excludes_ink_check`.
- `backend/tests/test_iw_verify_ink.py`: Added `strict=True` to `zip(ts, ys)` and updated `test_old_scene_without_ink_check_loads_as_none` to assert `"ink_check" not in scene.model_dump()`.
- `backend/tests/test_iw_verify_ink_props.py`: Added `strict=True` to `zip(ts, ys)`.
- `frontend/src/api/scene.ts`: Updated `parseSceneResponse` to copy `data['ink_check'] === 'mismatch'` onto the returned `scene` object.

## Verification
- `npm --prefix frontend exec -- tsc -p frontend --noEmit`: passed (exit code 0).
- `npm --prefix frontend test`: launched (`task-24`), reported `tests/t121.logoHome.test.tsx (12 tests | 1 failed)` on test 6 (`6. App flow: sample -> Explore -> click Home -> Capture shown, host.capture.next spoken once, history.back called once`), then remained running with no new output and was cancelled.
- `backend/.venv/Scripts/python -m pytest backend`: exited with code 127 (`zsh:1: no such file or directory: backend/.venv/Scripts/python` on macOS).
- `backend/.venv/Scripts/python -m ruff check backend`: exited with code 127 (`zsh:1: no such file or directory: backend/.venv/Scripts/python` on macOS).
- `backend/.venv/Scripts/python -m ruff format --check backend`: exited with code 127 (`zsh:1: no such file or directory: backend/.venv/Scripts/python` on macOS).

## Deviations
- Did not regenerate `frontend/src/types/scene.gen.ts` or run `npm --prefix frontend run build` per the Runner note ("do not regenerate scene.gen.ts (the reviewer does), do not commit, do not run builds").
- Did not edit `docs/BUILD_LOG.md` per the Runner note ("Edit only the files on the FILES line plus docs/handoffs/IW-D-report.md.").

## Open questions
- Reviewer should run `backend/.venv/bin/python -m pytest backend`, `backend/.venv/bin/python -m ruff check backend`, `backend/.venv/bin/python -m ruff format --check backend`, and `export_schema` / `gen:types` on macOS.
