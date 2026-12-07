# NIGHT-angle: "what is the angle at B" (offline)

Branch `night/angle` (worktree `ghost-touch-next-angle`). Built by Claude Code. Nothing is committed.

## What it does
On a geometry diagram, typing or saying "angle at B" speaks the angle at that corner, with no network:
- **Printed angle first.** If a fact gives it (`angle B = 40°`, `angle ABC = 40°`, `angle B is a right angle`), the app speaks that value and says it is printed on the diagram. If two facts give different values for the same corner, the app does not use either.
- **Otherwise it measures the angle** between the corner's two segments. x distances are multiplied by `scene.aspect`, the same way `core/verify` does it (18.6). The app says "about", rounds to the nearest 5 degrees, and says whether the angle is acute, right, obtuse or a straight line.
- **It refuses out loud** (error earcon) in these cases: Raw Mode (`isRaw` or `kind: "unknown"`), a scene that is not geometry, an unknown corner, a corner with fewer or more than 2 segments, a "not to scale" diagram with no printed angle, and a missing aspect when it would change the answer. For a missing aspect, the angle is measured at 3:4, 1:1 and 4:3. If the three rounded values differ, the app refuses.

Phrases (the whole phrase must match, so questions still go to Ask):
- en: `angle B`, `angle at B`, `the angle at corner B`, `what is / what's / how big is the angle at B`
- hi: `कोण B`, `B पर कोण`, `B का कोण`, each optionally ending in `कितना है`
- gu: `ખૂણો B`, `B પરનો ખૂણો`, `B નો ખૂણો`, each optionally ending in `કેટલો છે`
- hi and gu also accept the loan word `एंगल` / `એંગલ`

Corner names can be one letter with up to two digits, or three letters (`ABC` means the middle corner). A spoken letter such as `बी` is understood as `b`.

## Files
- `frontend/src/core/angle.ts` (new, pure): `angleAtCorner`, `cornerAngleDeg`, `roundAngle5`, `angleKind`. It uses `parseFacts` from `core/verify`. The angle comes from `atan2(cross, dot)`, because `acos` lost precision near 0 degrees and failed the property test.
- `frontend/src/flow/commands.ts`: new `angle_at` command type, `matchAngleCommand`, an executor case, and an optional `isRaw` in the context. The angle check runs after landmarks and before Guide/Walk, so it works in every mode.
- `frontend/src/screens/Explore.tsx`: one line, `isRaw: isRawScene` passed to `executeExploreCommand`. This is the existing `runLocalCommand` path for both voice and typed commands.
- `frontend/src/i18n/index.ts`: 13 `angle.*` keys in en, hi and gu.
- `docs/user-test/translation-review.{csv,md}`: 14 rows (13 spoken strings and the phrase list), marked machine, needs review.
- Tests: `frontend/tests/angle.core.test.ts` and `frontend/tests/angle.commands.test.ts` (47 tests). The properties check that rotation, translation and uniform scale (in true proportions, any aspect) leave the angle unchanged, and that the answer is a multiple of 5 with the matching kind.

## Verified
- `tsc --noEmit` is clean.
- The angle tests pass, including a run with `FC_RUNS_MULT=10`.
- These existing tests pass unchanged: `commands.parse`, `commands.table`, `flow.commands`, `landmarks.commands`, `t123.typedCommands`, `guide.ui.commands`, `walk.commands.table`, `i18n.languages`, `k8.i18n`, `kiro.hooks`, `verify`.
- The full suite has not been run; the orchestrator runs it.

## Notes and decisions for the owner
- **The brief said the sample triangle has 90° at B. It has 90° at C** (`angle C = 90 degrees`, drawn square at C). The tests check 90 at C (printed, and also measured with the facts removed) and about 55° (acute) at B.
- No new vibration patterns, no UI change, no new dependency, no `.kiro` edits, and no old test edited.
- `commands.help` does not mention the new command yet. I left it alone because changing it is a wording decision.
- A three-letter word after "angle" (for example "angle sum") is read as a corner name. The app then says there is no such corner, instead of passing it to Ask.
- In Gujarati, ખૂણો means both corner and angle, so "ખૂણો B" speaks the angle at B. A bare `ખૂણો` still means "next corner".
- The Hindi and Gujarati strings are machine translations and need native review (rows added).
- Phone check: on the triangle sample, say "angle at C" and then "angle B", in en, hi and gu.
