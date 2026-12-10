# Claims audit (STEM for Tomorrow docs)

Read-only check of README.md, docs/stem/DEVPOST.md, docs/stem/DEMO_SCRIPT.md, docs/stem/VIDEO_SHOT_LIST.md, ACKNOWLEDGMENTS.md and SUMMARY.md against code, git log and public URLs. Original audit written by Claude Code on 2026-12-06 (HEAD `de26552`, retained below as dated history); updated on 2026-12-08 for the 8 Dec commits (`e91cc27`, `d818761`, `b93a28e`, `a395be8`) and documentation refresh, and on 2026-12-10 for the 9 Dec features (Felt It All, speech voice picker), the completed 10 Dec Range Check feature (`d8be36a`, `834f3da`), `docs/stem/VIDEO_SHOT_LIST.md`, and final doc alignment (after commit `28b8669`). Test suites were not re-run during these doc-only audits.

## 2026-12-10 update (9 Dec features, 10 Dec Range Check, video shot list, and final doc alignment)

### New checks on 9 Dec features and rules
1. **Felt It All ("What's left") thresholds, exclusions, and speech:**
   - **Evidence:** `frontend/src/core/coverage.ts` (`init`, `recordHit`, `summarize`, `nearestUnfelt`), `frontend/src/flow/commands.ts` (`coveragePhrases`, `formatCoverageSpeech`), `frontend/src/core/help.ts` (`HELP_FELT_KEY`), and `frontend/src/screens/Explore.tsx` (`handleFeltClick`, `recordCoverageTouch`, `coverageCompletedRef`, `coverageSkipGestureRef`).
   - **Verified behaviour:** Eligible on `geometry` (corners + sides), `function_graph` (curves + corners), and `bar_chart` (bars, interior or bar-edge); axes, Raw Mode, `unknown` scenes, and empty scenes are excluded. Corners/bars need 1 hit; segments need 3 of 4 parts (end-part credit only when end corner and adjacent middle part are both felt; corner alone never credits a side; coincident corners are felt together); polylines need 6 of 8 x-bins. `"What's left"` button (`data-testid="explore-felt"`) and whole-phrase commands (`what have i missed`, `what's left`, `whats left`, `what is left`, `how much have i felt`, plus machine-translated hi/gu) speak felt counts, up to 3 unfelt parts, and the nearest unfelt item with coarse position; completion line (`"You have felt every part."`) queues once when all parts are felt. Short machine IDs (`seg1`, `e2`, `bar_3`) are suppressed, and a tap stopping Sound Sketch does not count. Geometry Help remains unchanged per E2/E4 oracles.
   - **Rule:** Not tried on a phone or by a blind user; must be marked computer-only so far.
2. **Speech voice picker availability and persistence:**
   - **Evidence:** `frontend/src/components/VoiceSelector.tsx`, `frontend/src/components/LabSettings.tsx`, `frontend/src/drivers/speech.ts` (`getVoicesForLang`, `findVoiceForLang`, `findMatchingVoice`, `getVoiceId`), `frontend/src/drivers/storage.ts`, and `frontend/src/i18n/index.ts` (`voice.*`).
   - **Verified behaviour:** Rendered in Settings below Language and Speech speed; lists `getVoices()` matching the active language (`en`, `hi`, `gu`) with `Automatic` first, refreshes on `voiceschanged`, marks `localService === false` as `{name} (needs internet)`, includes a **Preview** button (`"Point B, 3 centimetres."`) and device TTS hint, saves per language in `localStorage` with silent fallback to Automatic, and hides when no voice list is exposed.
   - **Rule:** Not tried on a phone or by a blind user; must be marked computer-only so far.
3. **Range Check is built and pushed (bar charts only; verify on a phone before recording):**
   - **Evidence:** `frontend/src/core/rangeCheck.ts` (`parseRange`, `matchRangeInput`, `classifyBarValue`, `summarizeRange`, `formatRangeDelta`), `frontend/src/flow/commands.ts` (`range_set`, `range_clear`, `range_summary`, `range_invalid`, `formatRangeSummarySpeech`), `frontend/src/core/help.ts` (`HELP_RANGE_KEY`), `frontend/src/screens/Explore.tsx` (`isRangeAvailable`, `tagBarSpeech`, `applyRangeInput`, `explore-range`), and `frontend/src/i18n/index.ts` (`range.*`, `help.range`, en/hi/gu).
   - **Verified behaviour:** Eligible on non-Raw `bar_chart` scenes with bars (`isRangeAvailable`). Setting a range (for example `"normal range 70 to 140"`, one-sided `"above 70"` / `"below 140"`, or via the **Range** button) tags touched or focused bars as `in range`, `above range`, or `below range` (boundary-inclusive) and speaks a summary (`"{inCount} of {total} in range."` plus up to 3 out-of-range bars). `"clear range"` clears it and scene changes reset it. Graphs, geometry/shapes, `unknown`, and Raw Mode hide the **Range** button and respond `"Range check works on bar charts only."`.
   - **Rule:** Tested only by automated tests on a computer; not tried on a phone or by a blind user. Keep it marked **verify on a phone before recording**, and in Biology & Healthcare copy do not claim medical accuracy or a medical device (state that it only compares bar values to a range the user states).
4. **Latest computer verification counts (2026-12-10):**
   - Latest recorded results on a computer (2026-12-10): `4,234` unit tests passed (`1` todo), `381` Playwright passed (`2` skipped), `tsc` and build clean, GitHub CI passed on commit `28b8669`.
   - Phone testing, blind-user testing, and deployment of `ghost-touch-next` remain unverified / not claimed.
5. **Video shot list, judging criteria table, & AI disclosure:**
   - `docs/stem/VIDEO_SHOT_LIST.md` covers the 4:30 plan with real UI labels/speech from code, explicit phone-verification checks per shot (including Range Check marked verify on a phone before recording), AI-tools disclosure listing **Claude Code (Opus, Sonnet, Haiku)**, **Antigravity (Gemini)**, and **Gemini vision** (alongside Kiro), and one plain line that no blind student has tested the app yet.
   - `docs/stem/DEVPOST.md` includes the honest Biology & Healthcare note for Range Check and maps real repo evidence and gaps (phone test, blind-user test, deployment) to the five judging weights (`25/25/20/20/10`).

---

## 2026-12-08 update (8 Dec features and doc refresh)

### Status of 2026-12-06 findings
- Items 1–9 below were addressed in `e1a29c4` and the 2026-12-08 doc refresh: Guide default (`false` in `getStoredGuideSetting()`) is stated accurately; git rewrite dates (4–5 Dec 2026) match `docs/BUILD_LOG.md`; the pre-existing Halloween layer vs new wake intro/ghost/eyes is clear; `render.yaml` and README agree on `gemini,openai,nebius`; AI disclosures list **Claude Code (Opus, Sonnet, Haiku)** and **Antigravity (Gemini)**; `7 of 8 (6 of 8 on the first try)` is stated consistently; `SUMMARY.md` covers all features.

### New checks on 8 Dec features and counts
1. **Revise from memory must not be overclaimed as a pure memory test:**
   - **Evidence:** `frontend/src/core/revise.ts` (`geometryQuestions`, `barQuestions`, `graphQuestions`) and `frontend/src/screens/Revise.tsx` (`isChoiceQuestion`, `isCanvasLocked`). Only `rightAngle`, `tallestBar`, and `shortestBar` questions with 2–6 uniquely labelled options run in `mode: 'choice'` with the canvas locked, silent, and blank until answered (unlocked on feedback). All other questions (`corner`, `bar`, `curveHighest`, `curveLowest`, `curveZero`, or cases without valid choices) run in `mode: 'touch'` where the unlabelled diagram is feelable while answering.
   - **Rule:** Docs must describe both locked choice recall and touch-based questions and must not claim Revise is a pure memory test.
2. **Revise diagram saving and eligibility:**
   - **Evidence:** `frontend/src/App.tsx` (`handleScene`: `if (source !== 'sample') void saveDiagram(scene, null);`) does not auto-save built-in samples on open; diagrams enter Saved diagrams via photo/file capture or saving from Teacher Correct (`handleSaveCorrect`). `makeQuestions` in `core/revise.ts` excludes Raw Mode (`opts.raw`), `kind === 'unknown'`, `raw_*` element IDs, `ink_check: 'mismatch'`, and `verifyScene === 'disagree'`.
3. **Hear the shape (Sound Sketch) availability and timings:**
   - **Evidence:** `frontend/src/core/sketch.ts`, `flow/sketch.ts`, `drivers/sketchPlayer.ts`, `screens/Explore.tsx`. Button (`data-testid="explore-sketch"`) is hidden when `sketch.status !== 'ok'` (Raw Mode, `kind === 'unknown'`, or span `< 0.02`); spoken/typed commands speak `sketch.unavailable`. Playback does not vibrate (`SKETCH` timings and `clickHz` are proposals, not phone-tested).
4. **Draw It Back wobble fix:**
   - **Evidence:** `frontend/src/core/drawBack.ts` (`DRAW_BACK.bevelInk: 0.8`, raised from `0.7`) and `frontend/tests/drawBack.wobble.test.ts`.
5. **Deployment config for new projects:**
   - **Evidence:** `render.yaml` currently specifies `name: ghost-touch-backend` and `ALLOWED_ORIGINS: https://ghost-touch-iota.vercel.app`; `frontend/vercel.json` CSP `connect-src` currently hardcodes `'self' https://ghost-touch-api.onrender.com`. Deploying this repository as new Render and Vercel projects requires updating those URLs and `VITE_API_URL`; see `docs/stem/DEPLOY_AND_PHONE_TEST.md`.
6. **Current test & verification claims (2026-12-08):**
   - Latest verified computer results: 4,165 unit tests passed (`1` todo), `372` Playwright passed (`2` skipped), `tsc` and build clean, GitHub CI passed on the last pushed commit.
   - Phone testing, user testing, impact numbers, and deployment of this repository (`ghost-touch-next`) remain unverified / not claimed.

---

## 2026-12-06 audit (HEAD `de26552`, historical)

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
- **Rewording:** save the run output (for example under `docs/reports/`) and cite it, or write "GitHub CI passed on the last pushed commit on `de26552`" only.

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
