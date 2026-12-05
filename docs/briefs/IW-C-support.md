# IW-C — Ink Witness, support (Haiku). Run AFTER IW-A lands.

FILES: docs/user-test/translation-review.md, docs/user-test/translation-review.csv, docs/BUILD_LOG.md, docs/stem/INK_WITNESS_EVAL.md, backend/scripts/eval_ink_witness.py

Branch ink-witness. Do not commit, push or switch. Never open .env. No new dependencies, no .kiro/ edits. No live backend or model calls. Do not edit any file IW-A or IW-B own.

## Shared contract
`DiagramScene.ink_check: "match" | "mismatch" | null`; app speaks "This curve may not match the page." only on "mismatch". Null = not checked or unsure.

## 1. Translation review rows
Add one row for `ink.mismatch (spoken)` to both translation-review.md (under the Explore section, same table format) and .csv (same column order):
en "This curve may not match the page." / hi "यह वक्र शायद पेज से मेल न खाए।" / gu "આ વક્ર કદાચ પાના સાથે મેળ ન ખાય." Note: "Warning, spoken once on entry; must sound cautious, not alarming."

## 2. Evaluation script
`backend/scripts/eval_ink_witness.py`, run by the reviewer as `cd backend && uv run python scripts/eval_ink_witness.py <evaldir>` with evaldir = <scratchpad>/eval
- For each scene JSON in scenes/, scenes2/, scenes3/ (files may be `{"scene":...}` or a bare scene; `.r2` suffix maps to the same image name): find the image in img2/ then img/ (same stem). Skip if no image or not function_graph.
- Ground truth from truth.json, truth2.json, truth8.json (peaks/troughs/zeros per stem). Label a scene "differs" if its polyline's local-max count or local-min count (ignore wiggles smaller than 2% of height) differs from truth, else "same".
- Call `app.verify_ink.check_ink(image_bytes, DiagramScene.model_validate(scene))`, time it.
- Print a markdown table: set, stem, truth label, verdict, ms; then totals: false warnings (same -> mismatch), caught (differs -> mismatch), silent (None), max ms.
Read docs/stem/EVALUATION.md first for what each set means.

## 3. Results
`docs/stem/INK_WITNESS_EVAL.md`: purpose, method, the table pasted from the reviewer's run (leave a "PENDING reviewer run" placeholder if you cannot run Python), and the honest headline: false warnings must be 0; say how many real differences were caught.

## 4. BUILD_LOG
Append a dated entry (2026-12-05) to docs/BUILD_LOG.md: Ink Witness planned by Claude Code (briefs IW-A/B/C), backend and frontend by Antigravity, support by Haiku; list files and the eval headline. Do not claim Kiro did this work.
