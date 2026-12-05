# Ink Witness: evaluation (2026-12-05)

Ink Witness compares a graph the app drew with the ink in the uploaded photo, and would say "This curve may not match the page."

**Result: it does not work well enough, so it is switched off** (`INK_CHECK_ENABLED=0` by default).

## What was measured
Synthetic, photo-like graph images (not real photographs) with scenes captured from the live backend.
- First version: a false warning on 13 of 17 scenes whose peak and trough counts were right. It did flag the 3 whose counts differed.
- A rebuilt fit (separate x/y scale and rotation, in a scratch copy only): scores still overlapped (right curves 0.46 to 1.00, wrong curves 0.45 to 0.83), so no threshold separates them.

## Why
1. The scene does not say where the diagram sits in the photo, and the search locks onto the paper edge.
2. Equation-drawn curves are scaled to the axis ranges, not to the drawn plot.
3. Photos are rotated a few degrees.

## What would be needed
The vision step would have to return the plot's position in the photo, and that would need to be tested the same way before the warning is switched on.

## Tools
Planned and diagnosed by Opus agents, built by Antigravity, evaluated by a Haiku agent, reviewed by Claude Code. The evaluation data is not in the repository.
