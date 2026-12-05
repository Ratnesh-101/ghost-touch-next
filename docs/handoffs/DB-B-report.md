# DB-B Report: Draw It Back, commands, i18n and Explore UI

## Files touched
- [drawBack.ts](frontend/src/flow/drawBack.ts) (new): `drawBackSpeech` and `drawBackPhrases`
- [commands.ts](frontend/src/flow/commands.ts): `draw_back`, `draw_done`, `draw_cancel` in `CommandType`, `isDrawActive` option in `parseExploreCommand`, no-op `{ speech: '' }` in `executeExploreCommand`
- [index.ts](frontend/src/i18n/index.ts): `// Draw It Back` block in `en`, `hi`, and `gu` right after `hunt.start`
- [Explore.tsx](frontend/src/screens/Explore.tsx): draw-mode state, `startDrawBack`/`finishDrawBack`/`cancelDrawBack`, pointer branches (`pitchForY` tone, no vibration, 5000-point cap, second finger ignored), Back cancellation, `visibilitychange` tone stop, offscreen blank/stroke render, Done/Cancel `AccessibleButton`s (>= 48 px)
- [drawBack.flow.test.ts](frontend/tests/drawBack.flow.test.ts) (new)
- [explore.drawBack.test.tsx](frontend/tests/explore.drawBack.test.tsx) (new)

## Existing tests that pushed back
- `frontend/tests/explore.highlight.test.tsx` (`draws vertex A label at the same (x, y) in base pass and highlight pass`) initially failed when our `[drawActive]` `useEffect` ran on mount before `updateDimensions()`. Guarded the effect with `prevDrawActiveRef` so it only runs when `drawActive` actually changes.

## Verification
- `npm --prefix frontend exec -- tsc -p frontend --noEmit`: exited with code 0 (clean).
- `npm --prefix frontend test`: started and ran past `explore.highlight.test.tsx` with no failures printed, then cancelled before full-suite completion (full suite takes ~7 minutes; per Second run note, the reviewer runs the full suite).

## Phone checklist
1. Open the Triangle sample, trace it, say "draw it back", draw the triangle from memory, tap Done, and hear "Corners: 3, same as the diagram. No big errors. The diagram is back."
2. Say "draw it back", draw a triangle with one corner clearly misplaced, tap Done, and hear the corner name and direction (e.g. "Corner C should be further left.").
3. Open the Sine wave sample, say "draw it back", draw a wave, tap Done, and hear the peak count feedback.
4. Say "draw it back", press Android system Back, and verify drawing cancels, the diagram is restored, and Explore remains open.
5. Verify there is no vibration during draw mode (only pitch-mapped audio tone).
