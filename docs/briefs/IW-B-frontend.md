# IW-B — Ink Witness, frontend (agy)

FILES: frontend/src/flow/navigation.ts, frontend/src/i18n/index.ts, frontend/src/App.tsx, frontend/tests/iw.inkWarning.test.ts, frontend/tests/iw.inkWarning.explore.test.tsx

Branch ink-witness. Do not commit, push or switch. Never open .env. No new dependencies, no .kiro/ edits, no haptic or vibration changes, do not weaken existing tests. You may run `npm test` and `npx tsc --noEmit` in frontend/. Runs in parallel with IW-A.

## Shared contract (identical in IW-A and IW-C)
Backend adds an optional scene field: `ink_check?: "match" | "mismatch" | null`. Only `"mismatch"` triggers speech. `"match"` and null say nothing (never claim "verified" or "checked").

Until the reviewer regenerates `src/types/scene.gen.ts` (never hand-edit it), read the field through a helper so tsc passes before and after:
```ts
// flow/navigation.ts
export function inkMismatch(scene: DiagramScene): boolean {
  return (scene as { ink_check?: unknown }).ink_check === 'mismatch';
}
```

## Changes
1. i18n/index.ts: key `'ink.mismatch'` in en/hi/gu:
   - en: "This curve may not match the page."
   - hi: "यह वक्र शायद पेज से मेल न खाए।"
   - gu: "આ વક્ર કદાચ પાના સાથે મેળ ન ખાય."
   Keep the existing key-parity tests passing.
2. navigation.ts `exploreAnnouncement`: when `inkMismatch(scene)` and mode is `'ai'` (not raw, not shared), put `t('ink.mismatch')` right after the scene name/lead and before the overview details and hints, in the SAME single utterance. Being part of the entry announcement means it is spoken once per opening, cannot be cancelled by the entry announcement, and comes in the first seconds before a corner label can cut it. It also shows in the visible status text. No new speak calls, no vibration, no earcons.
3. App.tsx `handleSaveCorrect` (around line 929): drop `ink_check` from the corrected scene before announcing/saving (teacher edits make the old check meaningless). Use a spread without the key, no other App changes.
4. Ask: no change. Do not add the warning to Ask answers or say "verified" anywhere.

## Tests
`iw.inkWarning.test.ts` (unit on exploreAnnouncement, for each of en/hi/gu):
- mismatch + 'ai' -> contains t('ink.mismatch') exactly once and before t('explore.backHint').
- 'match', null, missing field -> contains neither the warning nor the words "verified"/"matches the page".
- mismatch + 'raw' and + 'shared' -> no warning.
- keys exist in all three languages and are non-empty.
`iw.inkWarning.explore.test.tsx` (render Explore with a mismatch sine scene like existing explore tests do, mock speech driver):
- the warning is spoken exactly once on entry inside the entry utterance; status text shows it.
- no extra `navigator.vibrate`/haptic driver calls versus the same scene without the field.

## After the reviewer regenerates types
Optionally replace the cast with `scene.ink_check === 'mismatch'`; behaviour unchanged.

## Report
Write docs/reports/verify/agy-iw-b-report.md: files changed, test results, deviations.

## Runner note
You may edit only the files on the FILES line, plus your report docs/handoffs/IW-B-report.md. Do not open any env file (skip backend/.env.example; the reviewer adds that line). Another agent is editing the other half at the same time. Do not run builds. Do not commit.
