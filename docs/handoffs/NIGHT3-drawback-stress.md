# NIGHT3: Draw It Back stress test (Claude Code)

Scope: `frontend/src/core/drawBack.ts` and its tests only. Nothing committed.

## 1. Grading speed (gradeDrawing, Node, M-series Mac, best of 3, idle machine)

| Input | Before | After |
|---|---|---|
| octagon, one 5000-pt loop | 5.2 ms | 3-4 ms |
| triangle, 20000-pt loop (cut to 5000) | 1.7 ms | 0.8 ms |
| octagon, 500 strokes x 10 pts | 13.9 ms | 2-3 ms |
| octagon, 2500 two-point strokes | **367 ms** | **~30 ms** |
| triangle, 5000-pt scribble | 5.7 ms | 1.4 ms |
| 5000-pt circle traced 16 times | 3.8 ms | 0.5 ms |
| triangle, 5000-pt zigzag (every point a reversal) | **482 ms** | **~35 ms** |
| sine, 5000-pt scribble / traced curve | 1.9 / 0.6 ms | 2.2 / 0.7 ms |

Causes and fixes (same results, verified by every existing test):
- `rdp`: holey `ds` array plus `Math.hypot` per check; worst case is n^2/2 checks. Now typed arrays and inlined
  arithmetic (same formula, `sqrt` instead of `hypot`). 677 ms -> 25 ms for a 5000-pt zigzag.
- `trimOvershoots`: every stroke tip tested every segment (12.5M pairs for 2500 strokes). Now a uniform grid over each
  segment's box run on by `trimSlack`; the nearest crossing wins, so visiting order cannot change the result.
- The 5000-point cap stays and is pinned by a test.

New file `frontend/tests/drawBack.perf.test.ts`: 10 inputs, budget 50 ms (realistic) and 150 ms (zigzag and 2500
strokes, which no finger produces), scaled by a load factor measured at start, so a busy machine (load average
reached 150 during this run, from other agents) does not turn it red.

## 2. Explore pointer handling over 60 s of drawing (Playwright, built preview on :4193, killed after)

7200 synthetic `pointermove` at 120/s, 10 strokes, Pixel-sized viewport, DPR 3, headless Chromium:

| Window | mean handler time | max |
|---|---|---|
| moves 0-500 | 0.033 ms | 2.5 ms (first-move warm-up) |
| moves 2250-2750 | 0.040 ms | 0.2 ms |
| moves 4500-5000 | 0.069 ms | 0.2 ms |
| moves 6700-7200 (past the cap) | 0.070 ms | 0.4 ms |

JS heap 10 MB before and after. Grading on Done: ~5.5 ms. No slowdown that matters, but note for a later lane
(Explore.tsx, not in this scope): every move redraws **all** strokes with `shadowBlur 12` via `renderStaticScene`, so the
cost grows with ink until the 5000-pt cap (2x here). On a budget phone GPU this may be ~10x the headless number.
Drawing only the newest segment would make it constant.

## 3. N2-9 (heavy wobble splits a pentagon corner) — fixed

Cause: the wobble made RDP keep two vertices either side of an obtuse corner, 0.10 and 0.14 from where the outer
sides meet; the cut-corner merge only allowed `clusterRadius` (0.12). Fix: also merge when both are within
`bevelRadius` (0.18) **and** the ink itself reaches the meeting point: within `min(coverTol, 0.7 * h)`, where h is the
meeting point's distance from the cut. A really drawn bevel has its ink on the cut (distance ~h, and h >= ~0.1 for
sides >= 1/4 of the diagonal), so it is never merged. `it.fails` became `it`.

New cases (none removed or loosened): N3-1 prop heavy wobble (amp 0.008-0.012) never criticised; N3-1b pinned acute
triangle counterexample found on seed 229651 (failed before this fix too); N3-2 prop shaky wrong-count polygon never
praised; N3-3 a drawn bevel (0.3-0.5 of a side) is 6 corners, not praised. Bevels up to ~0.25 of a side were
already read as one rounded corner before NIGHT3; unchanged.

## 4. Property tests over 40 seeds

All drawBack test files (44 tests, perf excluded) green for fast-check seeds 7919 x 1..40, via a temporary
`fc.configureGlobal({ seed })` setup file (deleted afterwards).
