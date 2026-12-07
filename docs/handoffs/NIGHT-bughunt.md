# NIGHT-bughunt: Draw It Back, adversarial pass

Branch `night/bughunt` (worktree `ghost-touch-next-bughunt`). Not committed. Tool: Claude Code. Nothing tried on a phone.

## Fixed (failing test first, then fix)

| # | Bug | Fix | Test |
|---|---|---|---|
| 1 | **Right drawing criticised:** a closed loop started mid-side said "Corners you drew: 4. Corners in the diagram: 3" (square: 5 vs 4). Same when one side is drawn as two strokes meeting mid-side. | `drawnCorners` (`core/drawBack.ts`) now tracks which clusters each stroke joins; a cluster with exactly two neighbours in a straight line (>= `collinearDeg`, as the target already does) is not a corner. | `drawBack.core.test.ts` case 11 |
| 2 | **Right drawing criticised:** running past the start to close the loop (very common eyes-closed) added a corner. | A stroke end with one neighbour that stops on a side already drawn from that neighbour is not a corner. An altitude foot (stroke ending on a *different* side) is still a corner. | cases 12, 13 |
| 3 | **Diagram leaks while hidden:** the TalkBack corner list (`explore-a11y-tree`, one button per corner and side, with their names) stayed rendered in draw mode; focusing one also ran the haptic engine. The canvas name still said the scene name and the explore gesture hint. | Tree not rendered while drawing; canvas `aria-label` is `drawBack.start` while drawing. | `explore.drawBack.test.tsx` case 8, `e2e/drawback.night-a11y.spec.ts` |
| 4 | **Focus lost:** starting from Ask leaves focus on a hidden button; Done/Cancel unmount on exit, so focus fell to `body`. | On entry focus Done; on exit focus the canvas (as on mount). | case 9, e2e spec |
| 5 | **Drawing jams after a window blur mid-stroke** (notification shade, call): blur did not clear the draw pointer, so if `pointerup` never came every later touch was ignored and Done said "not enough drawing". `visibilitychange` already cleared it. | Blur clears `drawPointerIdRef`. | case 10 |
| 6 | **Same drawing, different graph verdict after a move/resize** (P-DB3 flaky, seed -1047209023): a wiggle fitted to exactly the 0.08 prominence threshold. | `fitUnit` snaps fitted coords to 1e-9. | P-DB3 `examples` |

Verified: `tsc --noEmit` clean; `tests/drawBack*` + `tests/explore*` 37 files / 355 tests pass; props passed 15 x 4000 runs; Playwright (preview on 4191) drawback, a11y.screens, actions-layout, system-back specs pass (42 tests). No haptic values, `.kiro`, or older assertions changed.

## Not fixed (need the owner's decision or a phone)

1. **TalkBack on = no drawing.** With TalkBack, one finger is explore-by-touch, so the canvas gets no drag. Users must turn TalkBack off (or use the double-tap-and-hold passthrough). The start line does not say this. Decide: add a sentence, or accept.
2. **No voice or typed "done"/"cancel" while drawing.** `donePhrases`/`cancelPhrases` are parsed only in draw mode, but Ask is hidden, the text box closes on send, and two-finger long-press is ignored (test 7 requires that). Only Done/Cancel/Back work. Decide: show Ask in the overlay, or drop the phrases.
3. **Not discoverable.** Help (`help.*`) never mentions "draw it back"; the only way in is to say or type it.
4. **Overshoot > ~15% of a side** (separate side strokes crossing at corners) counts tip clusters as corners: triangle 4, square 8. Needs line-intersection corners; not a minimal fix.
5. **Lenient grading (wrong drawing praised):** a right triangle drawn isosceles with the apex centred, a square drawn as a parallelogram (shear 1/3 side), and an open triangle (missing side) all get "No big errors". Thresholds (`misplacedMin`, `unsureRms`, 20 deg rotation) are design values; tightening needs phone trials.
6. Square drawn as a long rectangle, kite, or diamond says "Not sure" rather than naming the error. Safe, but not helpful.
7. The status card's "Read all" button and last status text stay visible in draw mode (may hold a corner description). Minor.
8. TalkBack and Web Speech may talk over each other on entry (focus move to Done + start line). Check on the phone.

## Phone checks
1. Triangle sample, "draw it back", draw starting mid-side, Done: expect "Corners: 3 ... No big errors".
2. Same, but run past the start: same verdict.
3. With TalkBack on: after "draw it back", focus is on Done; swiping does not reach corner names; after Done focus is on the diagram.
4. Pull the notification shade mid-stroke, close it, draw again: ink is accepted.
