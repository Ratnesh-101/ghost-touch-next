# NIGHT2: Draw It Back grading (taps, overshoot, wrong drawings)

Tool: Claude Code. Not committed. Nothing tried on a phone. Files: `frontend/src/core/drawBack.ts`, new `frontend/tests/drawBack.night2.prop.test.ts` (no existing assertion changed). Tests were written first and failed before the fix.

| Case | Before | After | Test |
|---|---|---|---|
| (a) Tap / TalkBack double-tap during a correct triangle | "Corners you drew: 4" (the tap was a corner; a far tap also moved the bbox) | Same verdict as without the tap; taps alone = "empty" | N2-1, N2-2 prop (200 runs) |
| (b) Triangle sides overshooting each corner by 15-25% | 4 corners (square: 8) | 3 corners, no errors (square: 4) | N2-3, N2-4 prop |
| (c) V (open triangle), Z for a square, bow-tie for a square | "No big errors" | "Not sure" | N2-5, N2-6 prop |
| (c) square, circle, zigzag for the triangle; mirrored / upside-down triangle | already criticised correctly | unchanged | N2-5, N2-7 prop |
| Faithful shaky drawing (any start, overshoot up to 25%) | false "cornerCount" (overshoot; a wobble mid-side counted as a corner; one corner split in two) | never criticised for shake up to ~1.2% of the drawing | N2-8 prop |

## What changed in `drawBack.ts`
1. `cleanStrokes` drops strokes smaller than `tapFrac` (5%) of the largest stroke, before the point budget.
2. `trimOvershoots`: a stroke end that runs past a steep crossing (>= 25 deg) with another side is cut back to the crossing (at most 45% of its end segment, 0.25 of the diagonal; the crossed side may stop 0.08 short).
3. A two-neighbour point is a corner only if it also stands more than `rdpEps` off the line between its neighbours (a wobble mid-side is not a corner).
4. Two corners joined by a side, both within `clusterRadius` of where their outer sides meet, are one corner at that point.
5. `gradePolygon`: every target side must have ink along the line between the matched corners (`coverTol` 0.1), else "unsure". `polygonTarget` now also returns `edges`.
6. Normalised ink is snapped to 1e-9 (as `fitUnit` does) so the new thresholds stay translation/scale stable.

## Verified
`tsc --noEmit` clean. `tests/drawBack*`: 4 files, 30 pass + 1 expected fail. All 12 drawBack properties (P-DB1..4, N2-*) passed on 40 fixed seeds (plus 25 + 40 + 40 earlier seeds for the parts that changed). Explore/e2e tests not run (another agent is editing Explore.tsx).

## Not fixed
1. **Heavy wobble (~2% of the drawing) can still split an obtuse corner** into two vertices further apart than the merge allows: a faithful pentagon is told "6 corners". Recorded as `it.fails` N2-9; N2-8 caps shake at amp 0.008. Widening the merge would also merge real short sides, so I left it.
2. Still lenient (handoff NIGHT-bughunt #5): an isosceles drawn for a right triangle, or a parallelogram drawn for a square, gets "No big errors". Thresholds need phone trials.
3. A mirrored right triangle is named as a "misplaced corner" rather than "mirrored". Fair, but not the clearest wording.
4. Taps are judged relative to the largest stroke. If someone draws only tiny strokes, they all count.

## Phone checks
1. Triangle sample, draw it back with TalkBack double-tap on Done: verdict unchanged.
2. Draw each side as its own stroke, running well past the corners: "Corners: 3 ... No big errors".
3. Draw a "V" (leave a side out): "Not sure", not praise.
