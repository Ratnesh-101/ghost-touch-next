# IW-B — Ink Witness, frontend Report

## Files changed
- `frontend/src/i18n/index.ts`: Added `'ink.mismatch'` translation key to `en`, `hi`, and `gu` tables.
- `frontend/src/flow/navigation.ts`: Added `inkMismatch(scene)` helper and updated `exploreAnnouncement` to insert `t('ink.mismatch')` right after the scene name and before overview details and hints when `inkMismatch(scene)` is true and mode is `'ai'` (not raw, not shared).
- `frontend/src/App.tsx`: Updated `handleSaveCorrect` to drop `ink_check` from the corrected scene via spread before announcing and saving.
- `frontend/tests/iw.inkWarning.test.ts`: Added unit tests covering `ink.mismatch` i18n keys in `en`/`hi`/`gu`, `inkMismatch`, `exploreAnnouncement` with `'mismatch'` + `'ai'`, `'match'`/`null`/missing field, and `'raw'`/`'shared'` modes.
- `frontend/tests/iw.inkWarning.explore.test.tsx`: Added Explore screen tests verifying `ink.mismatch` is shown in `.gt-explore__status` once, spoken once inside the entry utterance, and produces no extra `navigator.vibrate` or `drivers.haptics.vibrate` calls compared to the same scene without `ink_check`.

## Verification
- `npm --prefix frontend exec -- tsc -p frontend --noEmit`: passed (exit code 0).
- `npm --prefix frontend test`: launched (`task-113`), remained running with no new output after >3m28s, and was cancelled; full Vitest run was not completed in this headless run.

## Deviations
- Wrote report to `docs/handoffs/IW-B-report.md` per the Runner note ("You may edit only the files on the FILES line, plus your report docs/handoffs/IW-B-report.md"), rather than `docs/reports/verify/agy-iw-b-report.md`.
- Did not run `npm --prefix frontend run build` per the Runner note ("Do not run builds").
