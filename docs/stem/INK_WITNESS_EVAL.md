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

## v2

Second evaluation round: a larger, controlled synthetic set and a tuning/held-out split, so the threshold is chosen on data that is never used to score it. `backend/scripts/run_iw_v2_eval.py` generates the set, runs Ink Witness over it, and fills every `{{NAME}}` placeholder in this section — no number below is typed or estimated by hand. Re-running the script regenerates the same set (fixed seed) and refills the tables.

### What was measured

Everything in this round is synthetic — photo-like images rendered by the script. No real photographs, scans, or user uploads are used.

- A photo-like set of at least 30 graph images, all rendered by the script.
- About a third of the images carry a wrong curve (the curve in the image does not match the scene); the rest carry the correct curve.
- Each image is rendered photo-like: the graph sits inside paper margins, is rotated by an angle between 0 and 8 degrees, and has mild noise added.
- A fixed seed splits the set into a TUNING part and a HELD-OUT part. The seed never changes, so the split is identical on every run.
- Ground-truth labels come from how each image was generated (wrong curve or correct curve), not from manual labeling.
- The warn threshold is chosen on TUNING only, then frozen; HELD-OUT is scored with that frozen threshold and is not used to pick it. Frozen threshold: 0.11.

### Confusion tables

Rows are what is really in the image; columns are what Ink Witness does:

- TP — wrong curve, Ink Witness warns (caught).
- FP — correct curve, Ink Witness warns (false warning).
- TN — correct curve, Ink Witness stays silent.
- FN — wrong curve, Ink Witness stays silent (missed).

TUNING:

| In the image | Ink Witness warns | Ink Witness stays silent |
| --- | --- | --- |
| Wrong curve | 5 | 0 |
| Correct curve | 0 | 10 |

HELD-OUT:

| In the image | Ink Witness warns | Ink Witness stays silent |
| --- | --- | --- |
| Wrong curve | 7 | 0 |
| Correct curve | 0 | 14 |

False-warning rate = FP / (FP + TN): the share of correct graphs that got a warning.
Caught rate = TP / (TP + FN): the share of wrong curves that got a warning.

### HELD-OUT gate

- False warnings on correct graphs: 0.0% — gate requires `<= 10%`.
- Wrong curves caught: 100.0% — gate requires `>= 80%`.
- Gate: PASS.

`INK_CHECK_ENABLED` remains `0` unless the HELD-OUT gate passes: false warnings on correct graphs `<= 10%` AND wrong curves caught `>= 80%`. Until the gate passes, the default stays `0`.

### v2 limits (read before trusting these numbers)

- **Synthetic only.** All 36 graphs are rendered by `backend/scripts/run_iw_v2_eval.py` (seed 42): clean ink, rotation 0-8 degrees, paper margins, mild noise. No real photographed graph was scored. A real-photo set (freely licensed images with hand-written ground truth) was not built in this round.
- **The evaluation gives verify_ink the exact plot_box and ticks from the generator.** In production the vision model estimates them in the same call. How good that estimate is on real photos has not been measured, so the full pipeline is unvalidated. A bad plot_box that still looks plausible could produce a false warning.
- Held-out has 21 graphs (7 wrong): one extra miss or false warning moves the percentages by 5-14 points.
- Fail-safe is covered by unit tests: a missing or implausible plot_box gives no warning.
- Decision: the synthetic held-out gate passed, but `INK_CHECK_ENABLED` was left at 0 until a real-photo set is scored.
