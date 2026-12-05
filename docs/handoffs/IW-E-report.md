# IW-E Report — Ink Witness: ship switched OFF by default

## Changed files
- `backend/app/verify_ink.py`:
  - Updated `ink_enabled()` to default to `"0"` and return `True` only when `INK_CHECK_ENABLED` (stripped, case-insensitive) is in `("1", "true", "on")`.
  - Added a "Known limitation" paragraph to the module docstring documenting the three causes from the IW-E evaluation (paper-sheet Canny box lock, axis-range-normalised coordinates, and 2–5° photo rotation/perspective).
- `backend/tests/test_iw_verify_ink.py`:
  - Added autouse `_ink_on` fixture setting `INK_CHECK_ENABLED=1`.
  - Added `test_ink_disabled_unless_explicitly_on`, `test_ink_enabled_values`, and `test_default_off_returns_none_on_matching_sine`.
- `backend/tests/test_iw_verify_ink_props.py`:
  - Imported `pytest` and added autouse `_ink_on` fixture setting `INK_CHECK_ENABLED=1`.
- `backend/tests/test_iw_pipeline.py`:
  - Added autouse `_ink_on` fixture setting `INK_CHECK_ENABLED=1`.
  - Added `test_scene_pipeline_default_off_returns_ink_check_none`.
- `backend/.env.example`: **Not edited or opened** (per the runner note / env-file rule; left for the reviewer).

## Verification
- `backend/.venv/Scripts/python -m pytest backend` exited with code `127` (`zsh:1: no such file or directory: backend/.venv/Scripts/python` on macOS; other python paths are outside the allowed command list).
- `ruff check` and `ruff format --check` were not run for the same reason.
- `git status --short` confirmed only the four intended code/test files (plus pre-existing untracked `backend/scripts/` and `docs/briefs/IW-E-accuracy.md`) and `docs/handoffs/IW-E-report.md` were modified/created.

## Not in scope (for future work)
- Re-enabling the check requires: plot-box detection from the scene's own drawn x/y axis lines, rotation/perspective correction from those axes, and an evaluation set of 30+ real photos with deliberately wrong curves (half held out).
- The frontend phrase `"This curve may not match the page."` remains wired and will not fire while `INK_CHECK_ENABLED` defaults to off.
