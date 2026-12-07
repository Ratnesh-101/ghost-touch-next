# Claims audit (STEM for Tomorrow docs)

Read-only check of README.md, docs/stem/DEVPOST.md, docs/stem/DEMO_SCRIPT.md, ACKNOWLEDGMENTS.md and SUMMARY.md against code, git log (HEAD `de26552`) and public URLs. Written by Claude Code on 2026-12-06. Test suites were not run.

## Wrong or unverifiable claims, worst first

### 1. "Guide is on by default" is false for a new user
- **Where:** DEVPOST.md:15, DEVPOST.md:40, DEMO_SCRIPT.md:3 step 23 ("it is on by default"), README.md:22, README.md:80, README.md:223, SUMMARY.md:57.
- **Evidence:** `frontend/src/config/features.ts:13-25`: `getStoredGuideSetting()` returns `false` when nothing is stored. `isGuideActive()` needs the build flag **and** that setting. Commit `be3c7f2` changed only the build flag (`!== '0'`). Nothing in `frontend/src` sets the setting to true on first run. The e2e specs set `gt_guide_enabled=true` by hand. README.md:30 ("Guide must be on in Settings") is the correct one.
- **Effect:** in the demo, step 3 finds Guide off, and step 7 ("Guide leads the finger") will not happen unless Guide is switched on first.
- **Rewording:** "Guide is allowed by default in the build (`VITE_FEATURE_GUIDE=0` removes it). Each student turns it on once in Settings." In the demo, change step 3 to "Turn **Guide** on in Settings." Or change the code so the stored default is true (the owner decides; this is a code change).

### 2. "The git history was rewritten before this hackathon"
- **Where:** DEVPOST.md:44.
- **Evidence:** docs/BUILD_LOG.md (around line 5240): 346 commits were re-authored and force-pushed on 4 Dec (commits `5943643` and `8ff7d3d` on 4 Dec update the ids "after correcting authorship"). Co-author trailers were removed on 5 Dec. The window opened on 30 Nov.
- **Rewording:** "The git history was rewritten on 4 and 5 Dec 2026, during the hackathon: two 11 Nov commits were re-authored to the owner and co-author trailers were removed. File contents did not change."

### 3. The Halloween layer is listed as new, but it already existed
- **Where:** README.md:20 ("floating ghost and Halloween layer ... or `VITE_FEATURE_SPOOKY=0`"). Also DEVPOST.md:40 ("creature visuals"), which is vaguer.
- **Evidence:** at `b46a823`, `frontend/src/config/features.ts` already has `isSpookyEnvOn()`, and commit `fcd3810` is "default-on creature theme (fog, eye glow, ...) with Settings switch and env off". What is new: the wake intro (`VITE_FEATURE_INTRO` is absent at `b46a823`), the floating ghost (`afd6848`, 30 Nov 11:07), the eyes waking one at a time, and the spookier scenes.
- **Rewording:** "Spoken wake intro (new; `VITE_FEATURE_INTRO=0`), floating ghost, Ghost Host eyes that wake one at a time, and a spookier version of the Halloween layer that already existed (`VITE_FEATURE_SPOOKY=0`)."

### 4. "OpenAI is primary in production (render.yaml)"
- **Where:** README.md:105, README.md:117, README.md:193.
- **Evidence:** render.yaml sets `VISION_PROVIDERS` to `gemini,openai,nebius`, the same as the code default (`backend/app/vision/__init__.py`). README.md:195 states this correctly, so the README contradicts itself.
- **Rewording:** "Gemini first, then OpenAI, then Nebius, then Raw Mode (in both the code default and render.yaml)."

### 5. The AI disclosure leaves out tools that built new features
- **Where:** DEVPOST.md:44, README.md:34, ACKNOWLEDGMENTS.md:62-66, SUMMARY.md:40-44.
- **Evidence:** docs/BUILD_LOG.md, entry "New repository, Draw It Back, Ink Witness": Opus agents planned, Antigravity built, a Haiku agent evaluated. The entry "STEM for Tomorrow, graph landmarks" says Haiku drafted ACKNOWLEDGMENTS.md and the submission documents. The landmarks builder is also logged two ways: "Claude Code ... build it directly" versus "Opus agents ... built it".
- **Rewording:** add "Draw It Back and Ink Witness: planned by Opus agents, built by Antigravity, evaluated by a Haiku agent, reviewed by Claude Code. Submission documents were drafted by a Haiku agent and reviewed by Claude Code." Settle on one wording for who built landmarks.

### 6. Counts that do not match
- **Total commits:** README.md:159 and README.md:205 say "1,122". `git rev-list --count HEAD` gives 1,150. Use "1,150 (134 with the `kiro:` prefix)".
- **Playwright:** README.md:205 says "334 passed". README.md:32 and DEVPOST.md:47 say 338. Pick one, from a recorded run.

### 7. Test counts with no record
- **Where:** README.md:32, README.md:205, DEVPOST.md:47 ("3816 unit tests ... 338 browser tests").
- **Evidence:** no report, handoff or log in the repo contains 3816 or 338. These were not re-run for this audit. CI is verified: the GitHub API shows CI and CodeQL succeeded on `de26552`.
- **Rewording:** save the run output (for example under `docs/reports/`) and cite it, or write "GitHub CI passed on `de26552`" only.

### 8. "7 of 8 right" counts a retry
- **Where:** DEVPOST.md:34, DEMO_SCRIPT.md:34, README.md:229, SUMMARY.md:78, SUMMARY.md:93.
- **Evidence:** docs/stem/EVALUATION.md:37 says "6 of 8 on the first try, 7 of 8 counting the line's second try".
- **Rewording:** "7 of 8 (6 of 8 on the first try)".

### 9. SUMMARY.md is out of date
- It never mentions Draw It Back or Ink Witness.
- SUMMARY.md:23 gives the live app link without saying it runs the earlier repository (DEVPOST.md:37 and README.md:44 do say so).
- SUMMARY.md:44 says Opus agents only "planned and judged". They also built graph landmarks.

### 10. Minor: code comment against the docs
- `backend/app/verify_ink.py:8` says Ink Witness warned "on real photos". docs/stem/INK_WITNESS_EVAL.md says the images were synthetic and photo-like. The docs are right; the comment is not part of the judged files.

## Checked and correct
- 66 commits after `b46a823`.
- 64 files changed in `frontend/src` and `backend/app`, +7,214 / -342.
- `b46a823` is dated 30 Nov 09:21 IST.
- Intro, HEIC, in-app camera, spoken side lengths, Draw It Back and landmarks are all absent at `b46a823`.
- Landmarks smooths the curve and gives a confidence value. Its commands work in en, hi and gu.
- `INK_CHECK_ENABLED` defaults to `0`.
- The heartbeat is on in the standard preset.
- Stay on line uses 60 ms and 32 px.
- Versions: React 19.3.1, Vite 8.3.8, TypeScript 7.0.2.
- heic-to is LGPL-3.0. pdfjs-dist is Apache-2.0. The font files and the OFL licence file are present.
- `.kiro` has 56 requirements and properties up to P208. There are 134 `kiro:` commits.
- Every link returns HTTP 200.
- The live backend reports `0d8d42e`, so the reverted equation change is not live.
