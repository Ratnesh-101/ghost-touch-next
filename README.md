<p align="center">
  <img src="frontend/public/brand/logo-full.svg" alt="Ghost Touch" width="400" />
</p>

# Ghost Touch

[![CI](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/ci.yml/badge.svg)](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/codeql.yml/badge.svg)](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/codeql.yml)
[![Gitleaks](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/gitleaks.yml/badge.svg)](https://github.com/Ratnesh-101/ghost-touch-next/actions/workflows/gitleaks.yml)

Ghost Touch is a Frankenstein creature stitched from spare phone components: an inexpensive notification buzzer for tactile nerves, a vision LLM for eyes, and a Web Audio theremin synthesizer for voice. It turns photos, screenshots, or PDF pages of STEM diagrams into tactile graphics that blind and low-vision students explore by touch on an ordinary Android phone. Low-vision students use the same touch and sound; they can also turn on High contrast or Large print in Settings. As students trace shapes on the screen, the phone vibrates along lines, pulses at corners, plays rising tones along curves, and answers spoken questions about the picture.

## Phone testing

- **Phone:** OnePlus Nord CE6 Lite
- **Browser:** Brave
- **Date testing finished:** 31 December 2026
- **What was used:** every feature, including TalkBack, real voice recognition, a real photographed graph, teacher share links and QR codes, and the High contrast and Large print settings. Draw it back, its result message and Guide me are also shown in a screen recording from that phone.
- **Still untested:** no blind student has tested the app yet. A first session is scheduled with the Blind People's Association, Ahmedabad, 8-20 January 2027.

This was the owner's own use, not a formal test or a user study.

## New for VentureForge (since 28 Dec 2026)

- **Reteach (teacher review & send-back loop):** after a student finishes **Draw it back** on Explore (with `VITE_FEATURE_SHARE=1` on and the drawing graded or unsure), **Send to teacher** creates a self-contained `#r=...` link with the diagram and the student's strokes in the URL hash (`frontend/src/share/result.ts`, `frontend/src/screens/Explore.tsx`). Opening that link on the teacher's device lazy-loads the **Result** screen (`frontend/src/screens/Result.tsx`, `frontend/src/main.tsx`), recomputes the shape verdict on-device with `gradeDrawing`, shows the original diagram and the student's uniformly scaled drawing side by side (stacked on phones) with any named misplaced corner ringed, and lets the teacher either **Send back with a note** (`#s=...` link) or **Move on**. Nothing in this flow is sent to a server. Hindi and Gujarati strings are machine-translated.
- **Built-in example (`#r=demo`):** a standalone example quadrilateral with corner C drawn out of place (`frontend/src/share/demoResult.ts`), linked from the Start screen (**See an example result**) on screens `700px` wide and above so a visitor on a laptop can try the teacher review screen with no phone, login, backend, or photo; phones can open `#r=demo` directly.
- **Untested with users:** no students or teachers have tried Reteach yet — including no blind users. See [docs/RETEACH_EVAL.md](docs/RETEACH_EVAL.md).

## Built during STEM for Tomorrow (30 Nov - 18 Dec 2026)

_Status at the time. See [Phone testing](#phone-testing) for the current status._

Hackathon: "STEM for Tomorrow" on Devpost. Track: Biology & Healthcare (accessibility). Submission window: 30 Nov 2026 10:30 AM IST to 19 Dec 2026 1:30 PM IST (18 Dec 11:59 PM PST).

New since commit `b46a823` (30 Nov 2026, 9:21 AM IST) — 66 commits and 64 files changed in `frontend/src` and `backend/app` (+7,214 / -342 lines) as of 6 Dec, plus the 8 Dec, 9 Dec, and 10 Dec additions below:
- **Range Check (10 Dec — verify on a phone before recording):** built and pushed for bar charts only (`frontend/src/core/rangeCheck.ts`, `flow/commands.ts`, `core/help.ts`, `screens/Explore.tsx`, `i18n/index.ts`). A **Range** button on Explore (visible on non-Raw bar charts) and spoken or typed commands such as `"normal range 70 to 140"`, `"above 70"`, `"below 140"`, `"which bars are out of range"`, and `"clear range"` (English, Hindi, and Gujarati; Hindi and Gujarati are machine-translated) set an inclusive normal range, tag touched or focused bars as `in range`, `above range`, or `below range`, and speak a summary (`"{inCount} of {total} in range."` plus up to 3 out-of-range bars). Resets on scene change; graphs, shapes, `unknown`, and Raw Mode hide the button and respond `"Range check works on bar charts only."`. Built and reviewed/fixed by Antigravity (Gemini). Tested only by automated tests on a computer; not tried on a phone or by a blind user — **verify on a phone before recording**.
- **"Felt It All" ("What's left", 9 Dec):** a **What's left** button on Explore and the whole-phrase spoken or typed commands `"what have i missed"`, `"what's left"`, `"whats left"`, `"what is left"`, and `"how much have i felt"` (English, Hindi, and Gujarati; Hindi and Gujarati are machine-translated) track which parts of a diagram have been explored (`frontend/src/core/coverage.ts`, `flow/commands.ts`, `core/help.ts`, `screens/Explore.tsx`). Eligible on geometry diagrams (corners and sides), graphs (curves and corners), and bar charts (bars, interior or bar-edge); axes, Raw Mode, and `unknown` scenes are excluded (button hidden; command speaks unavailable). Corners and bars take 1 hit; segments take 3 of 4 parts along the line (with end-part credit only when the end corner and adjacent middle part are both felt; a corner alone never credits a side); curves take 6 of 8 horizontal bins. Speaks felt counts, up to 3 unfelt parts, and the nearest unfelt part with its coarse position; once every eligible part is felt, it speaks `"You have felt every part."` once. Built by Antigravity (Gemini) and reviewed/fixed by Claude Code (Haiku). Not tried on a phone or by a blind user.
- **Speech voice picker (9 Dec):** a **Speech voice** selector in Settings (`frontend/src/components/VoiceSelector.tsx`, `drivers/speech.ts`, `drivers/storage.ts`, `components/LabSettings.tsx`) lists installed `speechSynthesis` voices for the active language (`en`, `hi`, `gu`) with **Automatic** first, refreshes on `voiceschanged`, marks network voices as `(needs internet)`, includes a **Preview** button (`"Point B, 3 centimetres."`) and a device TTS settings hint, saves per language in `localStorage` with silent fallback to Automatic, and hides when no voice list is exposed. Built by Antigravity (Gemini). Not tried on a phone or by a blind user.
- **"Hear the shape" (Sound Sketch, 8 Dec):** a **Hear the shape** button on Explore (and the spoken or typed phrases "hear the shape", "play the shape", "sound sketch", and "hear the diagram" in English, Hindi, and Gujarati; Hindi and Gujarati are machine-translated) plays a ~4 second left-to-right stereo-panned audio overview of the diagram (`frontend/src/core/sketch.ts`, `flow/sketch.ts`, `drivers/sketchPlayer.ts`). Higher points play higher pitches (`pitchForY`), clicks mark corners or bar tops, and the app speaks the count (corners, bars, or confident peaks / curves). Closed geometry traces the top left-to-right then the bottom right-to-left with 200 ms glides on outer vertical sides; lines inside the outline are not heard. Unavailable on unknown diagrams and Raw Mode (button hidden; command speaks an unavailable message). Any touch, finger move, TalkBack focus, key/click, Ask, mode switch, leaving the screen, hidden tab/blur, or a second press stops playback. Does not vibrate; timings and click pitch are proposals, not phone-tested.
- **"Revise from memory" (8 Dec):** an offline spaced-repetition quiz over saved diagrams (`frontend/src/core/revise.ts`, `flow/revise.ts`, `drivers/reviseStore.ts`, `screens/Revise.tsx`), opened via **Revise** on Saved diagrams, using Leitner boxes (1, 2, 4, 8, or 16-day intervals) stored locally. Right-angle, tallest-bar, and shortest-bar questions with 2–6 uniquely labelled options run as multiple-choice recall questions over a locked, silent, blank canvas that unlocks after answering so the student can feel the diagram before **Next**; other questions (and cases without valid choices) are answered by feeling the unlabelled diagram (usual haptics and tones, no spoken labels) and tapping **This is my answer**, so it is a mix of memory recall and tactile search rather than a pure memory test. Excludes Raw Mode, unknown scenes, `ink_check: 'mismatch'`, and fact-disagreeing scenes. Checked on a computer only; not tried on a phone or by a blind user.
- **Draw It Back:** after exploring a triangle or graph, type or say "draw it back", redraw it from memory with one finger, and hear what differs (corner count, a misplaced corner, peak count). Checked on a computer only; not tried on a phone or by a blind user.
- **Overnight, 6 Dec:** on a geometry diagram, say or type "angle at B" to hear the printed angle, or a measured one to about 5 degrees. On bar charts, "biggest", "smallest", "difference" and "total" are answered offline from the bar values only. Draw It Back fixes: taps and overshoots past a corner no longer count as corners, a wobble mid-side is ignored, and an open V or bow-tie is reported as "not sure" rather than praised. Geometry and bar-chart questions, plus Draw It Back fixes (built overnight by Claude Opus and Haiku agents via Claude Code; not tried on a phone or by a blind user; Help does not yet mention the new commands on geometry diagrams). On 8 Dec, `bevelInk` was also raised from `0.7` to `0.8` (`frontend/src/core/drawBack.ts`) so a faithful but wobbly corner is no longer counted as two corners.
- **Ink Witness (off by default):** a server check that a graph drawing matches the photo. It raised false warnings on photo-like test images, so it ships switched off. See [docs/stem/INK_WITNESS_EVAL.md](docs/stem/INK_WITNESS_EVAL.md).
- **Spoken wake intro and creature visuals:** the spoken wake intro is new (it speaks every line and plays on each app launch; `VITE_FEATURE_INTRO=0` turns it off). The floating ghost is new, and the Ghost Host's eyes wake one at a time. The Halloween layer already existed; its spookier version is new (`VITE_FEATURE_SPOOKY=0` turns it off).
- **Corner heartbeat on by default.**
- **Guide my finger is allowed by default in the build** (off only with `VITE_FEATURE_GUIDE=0`). Each student turns it on once in Settings; its switch starts off. Typed guide commands work.
- **Stay on line tuned:** hold 60 ms, reach 32 px.
- **Spoken side lengths** written on a diagram.
- **In-app camera:** the photo is taken inside the app so Android cannot close it (confirmed on the owner's phone, 5 Dec). HEIC photos are accepted (`heic-to`, LGPL-3.0).
- **Usability and navigation:** the logo at top left goes home, system Back works, shared header, Settings as a popup, a "Read all" sheet.
- **Bar chart:** says the bar's label, not "Centre".
- **Graph landmarks** (`frontend/src/core/landmarks.ts`): finds every local peak, trough and x-axis crossing (zero) on a graph curve, not just the highest and lowest point.
- **Commands:** "next peak", "previous peak", "next trough", "next zero", and "how many peaks / troughs / zeros", typed or by voice (English, Hindi and Gujarati; Hindi and Gujarati are machine translated).
- **Guide** leads the finger to the chosen landmark (Guide must be on in Settings).
- **Ask** receives landmark counts and left-to-right order (no numeric values). If a graph has no x-axis, zeros are reported as unknown.
- **Verified only on a computer:** latest recorded results (2026-12-10): 4,234 unit tests passed (1 todo), 381 Playwright passed (2 skipped), `tsc` and build clean, GitHub CI passed on commit `28b8669` (previously on 2026-12-06: 4,048 unit tests in 321 files, 354 browser tests, and backend pytest and ruff passed on `de26552`). **Not verified (apart from the in-app camera on 5 Dec):** on a phone, real voice recognition, live Ask answers, Hear the shape, Revise from memory, Felt It All, Range Check, the speech voice picker, or a real photographed graph. No blind student has tested the app yet.

AI disclosure: most code in the project was written by AI tools — Kiro, Antigravity (Gemini), and Claude Code (Opus, Sonnet, Haiku) — with Gemini vision used for diagram extraction, all directed and reviewed by the repository owner. Graph landmarks was planned and judged by Opus agents and built with Claude Code. Draw It Back and Ink Witness were planned and judged by Opus agents, built by Antigravity (Gemini), evaluated by a Haiku agent, and reviewed by Claude Code. Hear the shape (Sound Sketch) was built with Claude Code and reviewed by Antigravity (Gemini), with findings checked and fixed by Claude Code. Revise from memory was built and finished with Claude Code (Haiku), reviewed by Antigravity (Gemini), and extended with locked choice recall questions by Antigravity (Gemini), with final browser test and Draw It Back wobble fixes by Claude Code. The speech voice picker was built by Antigravity (Gemini). Felt It All was built by Antigravity (Gemini) and reviewed and fixed by Claude Code (Haiku). Range Check was built and review-fixed by Antigravity (Gemini). The submission documents were drafted by a Haiku agent and reviewed by Claude Code, with 10 Dec doc updates by Antigravity (Gemini). Git author names do not show which tool wrote what. Full credits and licences: [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md). No blind student has tested the app yet.

## Pre-existing work (before 30 November 2026)

Everything up to and including commit `b46a823` (30 Nov 2026, 9:21 AM IST) was built before the STEM for Tomorrow window. It was also submitted to other hackathons: STEMergent and Kiroween 2026 (the Kiroween submission on 5 Dec includes much of the new work). The core app existed before this work: diagram upload and vision extraction with a Raw Mode fallback, touch haptics and tones, voice and typed Ask, and graph reading that found only the highest and lowest point of a curve. See [SUMMARY.md](SUMMARY.md) for the wider history.

Third-party libraries, fonts, services and AI tools are listed in [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md).

## Try it

> This repository is the continuation of [ghost-touch](https://github.com/Ratnesh-101/ghost-touch). The live address below runs this repository's build, which includes Draw It Back and Range Check. The older deployment at `ghost-touch-iota.vercel.app` runs the earlier repository and does not include them (see [docs/stem/DEPLOY_AND_PHONE_TEST.md](docs/stem/DEPLOY_AND_PHONE_TEST.md)).

### Try it in 60 seconds
1. Open the live URL ([https://ghost-touch.xyz](https://ghost-touch.xyz)) and tap **"Wake the creature"** (Chrome on Android recommended).
2. Pick the **Right triangle** sample diagram (loads instantly offline, no server needed).
3. On an **Android phone in Chrome**, drag a finger along a line to feel continuous vibration, and feel a double pulse at corners.
4. On a **laptop or iPhone** (no Vibration API), you will hear an audible buzz, see a pulse ring at the cursor, and hear: *"No vibration on this device. You will hear a buzz instead. Use Chrome on Android to feel it."*
5. Try the **Sine wave** sample: pitch rises and falls continuously with curve height. In Ask, type "how many peaks" or "next peak" ("next peak" says where the peak is; it leads your finger there only if **Guide my finger** is switched on in Settings, under More settings).
6. Tap **Ask** and type *"How long is AC?"* (typed Ask is the reliable fallback if microphone is unavailable). This question uses the online backend, so it is slow after idle (see step 7). "angle at C" is answered offline.
7. If uploading your own textbook photo, note the Render backend free tier cold start: the first photo after idle can take about 30 s.

- **Live frontend (PWA):** [https://ghost-touch.xyz](https://ghost-touch.xyz)
- **Live backend API:** [https://ghost-touch-next.onrender.com](https://ghost-touch-next.onrender.com)
- **Target environment:** Android Chrome (iOS does not support web vibration, so iOS is out of scope).
- **Cold-start notice:** The backend runs on the Render free tier; if idle, the first request takes 30 to 60 seconds (up to 70 seconds under heavy load) to wake up.
- **Resilience floor:** If AI providers are slow or unconfigured, the pipeline falls back to OpenCV edge detection (Raw Mode), which still gives outlines to follow when online, even if rough.

## How it feels

| Start Screen | Capture & Samples | Tactile Explore | Teacher Correction |
| :---: | :---: | :---: | :---: |
| ![Start screen](docs/design/screenshots/after-start-390x844.png) | ![Capture screen](docs/design/screenshots/after-capture-390x844.png) | ![Explore screen](docs/design/screenshots/after-explore-390x844.png) | ![Teacher Correction screen](docs/design/screenshots/after-correct-390x844.png) |

Haptic and auditory feedback is tuned to keep tactile sensations distinct:
- **Lines vibrate:** Tracing a line buzzes continuously (`vibrate(80)` retriggered every 70 ms).
- **Corners "bzzzz-tap":** At a corner the phone gives a double pulse and speaks the corner's label, for example "C", and enforces a 450 ms quiet period where line buzz is suppressed.
- **Curves sing:** Tracing function graphs plays a continuous theremin pitch (200–1000 Hz) that rises with visual height.
- **TalkBack pass-through:** The TalkBack double-tap-and-hold gesture worked on our prototype on a OnePlus Nord CE6 (docs/research/talkback-spike.md). Used by the owner on an Android phone.
- **Voice Q&A:** Ask questions aloud ("How long is AB?") and receive spoken answers grounded in detected diagram facts.
- **Ghost Host:** The creature greets you and tells you the next tap on every screen, jokes only about itself, never after an error twice in a row (Requirement 53; used by the owner on an Android phone).
- **"Show me" highlight and outlines:** While a finger is on the diagram, the touched element is drawn thicker and brighter, and dots, the cursor and the guide ring get dark outlines for low vision. Draw-only: it adds no vibration, tone or speech (Requirement 49). Used by the owner on an Android phone.
- **High contrast and Large print (Settings, Display section):** High contrast gives a pure black background, white text and lines, and bright yellow focus rings. Large print makes UI text about 40% larger (the stylesheet scales it to about 140%) and grows buttons to at least 48×48 px. Both are on/off switches. Used by the owner on an Android phone. No low-vision user has tried them.
- **Help button:** A footer button speaks the gestures for the current mode, including a second-finger tap while one finger rests on the diagram (Requirement 50). Used by the owner on an Android phone.
- **Planchette, "Walk me through":** On a diagram that has a template walk (right triangle with the Pythagoras walk, bar differences, longest side) the student can start a step-by-step explanation from a button or by saying "walk me through". Each step is spoken only when the finger finds that part, then "Your turn" asks them to find the next part; "next step", "repeat" and "stop" work by voice. It needs no AI call or backend, adds no vibration or tone, and is not offered on Raw Mode photos or on a student's own graph (Requirement 51). Used by the owner on an Android phone.
- **Ghost Hand, "Make my own graph":** A blind student plots her own graph on a fixed grid (x 0 to 6, y 0 to 8) with x and y sliders and a Pin button, joins the pins in order, feels the result in the unchanged Explore screen, and hands it in as a share link plus a plain list of points marked "not checked" (Requirement 52). Sliders and the share hand-in: used by the owner on an Android phone; the live build must have `VITE_FEATURE_SHARE=1` for the link to open.
- **Ghostwriter in Teach mode:** Sighted teachers can add points and join edges at `#/teach` with "Add point" and "Add edge" controls (minimum 48×48 CSS px touch targets, spoken confirmations, and spoken undo), capped at 300 points and 300 segments.
- **Spec Ghost fact check:** A client-side geometric check (`frontend/src/core/verify.ts`) compares printed facts against diagram geometry. If facts contradict the drawing, it speaks a localized caveat ("Facts and drawing disagree on {name}. I can't tell which is right.", using localized angle naming such as "angle C", "कोण C", "ખૂણા C"). It stays silent when consistent or uncertain, and never claims "verified".
- **Guide my finger (starts off; turn it on in Settings, or remove it from the build with `VITE_FEATURE_GUIDE=0`):** Used by the owner on an Android phone. **Guide me** in the Draw it back result works without turning this setting on. Provides directional audio/haptic guidance toward diagram elements, peaks, or Ask targets (e.g. "take me to B", "find the peak", or Ask followed by "Guide me"). Pulses accelerate as the finger approaches, Web Audio pitch indicates vertical direction, and dynamic stereo pan guides horizontal position on headphones. Phone speakers receive spoken directional hints ("Move left", "Move up and right"), ending with "Arrived at ..." and a distinct arrival buzz. Cancelable by voice ("stop"), the Back button, or a 20-second timeout; there is no on-screen Stop button. (Allowed unless `VITE_FEATURE_GUIDE=0`; the Settings switch starts OFF.)
- **Teacher verify & share (Off by default in Settings):** Used by the owner on an Android phone. Sighted teachers can review, adjust, and stamp diagrams with their name and note at `#/teach`. Diagrams are compressed into URL fragment hashes (`#s=...`) using `lz-string` and shared via direct link or on-screen QR code. Students open shared diagrams offline via an accessible tap-to-open gate, greeted by an honest "Shared by [Name], not checked" banner and speech announcement with zero server round-trips. Names and titles are stripped of spoofed badges and checkmarks. (Requires `VITE_FEATURE_SHARE=1` and Settings toggle).
  > **Note on verification:** Ghost Touch does not verify shared diagrams: a shared link is announced as "Shared by <name>, not checked". Shared links live in the URL fragment and never reach our server.

Experimental or off by default, and used by the owner on an Android phone: highlight and outlines, Help button, Planchette, Ghost Hand, corner compass, where-am-I, near-line click, graph scan, stay on line, short speech detail, page-edge cue, settings presets. Their values are proposals, not tuned.

On by default and used by the owner on an Android phone: the corner heartbeat, the spoken wake intro (`VITE_FEATURE_INTRO=0` turns it off) and the Halloween layer (`VITE_FEATURE_SPOOKY=0` turns it off).

Known limitation: A share link is capped at 12,000 characters and 200,000 decompressed characters. The decompressed cap is checked after decompression, so a crafted link can briefly use about 38 MB (about 10 ms on a laptop) before it is cleanly rejected with a too-large message. A bounded streaming decoder is planned (task 63.4, option c) and deferred until after the Kiroween submission. Teacher sharing is off by default (VITE_FEATURE_SHARE).

### Tuned haptic vocabulary

| Sensation | Physical Pattern | Sound & Speech | Tuned Purpose |
|---|---|---|---|
| Line trace | `vibrate(80)` retriggered every 70 ms | Theremin pitch on curves | Feels continuous |
| Leaving line | `vibrate(0)` | Pitch silenced | Instant feedback when stepping off an edge |
| Vertex / corner | `vibrate([50, 90, 50])` | Speaks corner's label, e.g. "C" | Distinct double pulse with 450 ms quiet window |
| Graph curve | Line buzz retriggered | 200–1000 Hz sine | Higher screen coordinate = higher pitch |
| Centre reference tick | `vibrate(25)` | Short audio tick | Crisp haptic anchor upon gesture hold start |

Hit radii: vertex 22 CSS px (priority over lines), line 14 CSS px.

## Architecture

```text
Photo / PDF ──> FastAPI Backend ──> Vision Chain (Gemini ──> OpenAI ──> Nebius ──> Raw Mode, same order in code and `render.yaml`)
                                           │
                                           ▼
                                   DiagramScene JSON (Normalized [0, 1])
                                           │
                                           ▼
                                 Pure Core TypeScript (geometry, hitTest, hapticEngine, pitch, correct)
                                           │
                                           ▼
                             Browser Drivers (vibration, Web Audio, speech, camera, storage)
```

- **FastAPI backend (`backend/`):** Orchestrates the multi-provider vision chain (Google Gemini first, then OpenAI, then Nebius, in both the code default and `render.yaml`; OpenCV Canny edge detection in `Raw Mode`), validates JSON schema invariants, and provides Q&A endpoints.
- **Pure core (`frontend/src/core/`):** Pure TypeScript decision logic free of DOM or browser APIs, handling coordinate normalization, letterboxing, hit testing, haptic sequencing, and pitch calculations.
- **Browser drivers (`frontend/src/drivers/`):** Thin isolation wrappers for `navigator.vibrate`, Web Audio API, Web Speech API, camera, and IndexedDB storage.

## Project structure

```text
ghost-touch/
├── .github/          # CI, CodeQL, Gitleaks workflows, Dependabot config
├── .kiro/            # Specs (requirements, design, tasks), steering docs, hooks
├── .kiro/agents/     # Allow-listed Kiro CLI agent configs (gt-fixer, gt-writer, gt-reviewer, gt-auditor)
├── backend/          # FastAPI, multi-provider vision pipeline, OpenCV edge detection, pytest
├── frontend/         # React 19 + Vite PWA, pure core geometry/haptics, Vitest property suites
├── prototypes/       # haptics-test.html device reference spike
├── research/         # Vision benchmarking, ground truth scoring, and test scripts
├── scripts/          # setup-dev.ps1, agy-run runner scripts, allowlist settings
├── docs/             # Briefs, handoffs, reviews, test kits, BUILD_LOG.md, DEPLOY.md
└── README.md
```

## Repository layout

- `.github/` — CI/CD workflows, CodeQL, Gitleaks, and Dependabot automation
- `.kiro/` — Specifications, steering rules, agent definitions, and hooks
- `backend/` — FastAPI backend service, multi-provider vision pipeline, and pytest suite
- `docs/` — Project documentation, briefs, reviews, handoffs, and verification test kits
- `frontend/` — React 19 + Vite PWA frontend and pure core geometry/haptics logic
- `prototypes/` — Standalone experimental prototypes and device reference spikes
- `research/` — Vision model benchmarking, ground truth scoring datasets, and evaluation scripts
- `scripts/` — Development setup scripts and automation runner utilities

## Accessibility commitments

- **48×48 px targets:** Controls are tested for 48 px targets; state changes are spoken (see tests/a11y.*).
- **7:1 contrast (colour tokens are tested at 7:1 or more):** Laboratory color tokens exceed 7:1 contrast on deep charcoal backgrounds (`#0b0e0c`).
- **Atkinson Hyperlegible:** Self-hosted Braille Institute font optimized for low-vision character distinction.
- **Spoken state changes:** State changes are spoken and announced via speech synthesis and ARIA live regions (see tests/a11y.*).
- **Reduced motion:** Full `prefers-reduced-motion` compliance, disabling glows and animations.
- **Offline PWA:** Progressive Web App with service worker precaching; samples and saved diagrams work offline; a new photo needs the server.

## Built with Kiro, Antigravity and Claude Code

Ghost Touch was built collaboratively using three agent tools. Git log history shows 1,150 commits (of which 134 carry the kiro: prefix) authored under the repository owner's identity, so commit authorship does not reflect individual tool contributions. See [docs/KIRO_WRITEUP.md](docs/KIRO_WRITEUP.md), [docs/kiro-evidence/round2.md](docs/kiro-evidence/round2.md), and [docs/BUILD_LOG.md](docs/BUILD_LOG.md) for complete verifiable evidence.

| Tool | Role & Contributions | Evidence / Key Files |
|---|---|---|
| **Kiro** (IDE & CLI) | Wrote the spec (requirements, design properties, tasks), steering, 6 of the 9 hooks (`regenerate-scene-types`, `review-builder-handoff`, `run-tests-on-core-save`, `prop-tests-on-save`, `review-on-stop`, `verify-tests-on-save`; Antigravity wrote `css-guard-on-save`, `a11y-on-save`, `pre-commit-build-log`), most of the pure core and most property tests, and a few fixes (saved-diagram write order P83, Explore canvas size Requirement 25, Ghost Host). It did not build most screens or the backend; its credits ran out on 2026-11-02 and it returned on 2026-11-07 for the spec-driven rebuild. See [docs/KIRO_WRITEUP.md](docs/KIRO_WRITEUP.md). | `.kiro/specs/`<br>`.kiro/steering/`<br>`.kiro/hooks/`<br>`frontend/src/core/`<br>`docs/kiro-evidence/` |
| **Antigravity** (agy, Gemini) | Built the Frankenstein Laboratory redesign, screens, browser drivers, backend vision pipeline, some hooks, Draw It Back, Ink Witness, locked choice recall questions in Revise from memory, the speech voice picker, initial Felt It All, Range Check (built and review-fixed), and independent reviews of Sound Sketch and Revise from memory; see [docs/KIRO_WRITEUP.md](docs/KIRO_WRITEUP.md). | `docs/BUILD_LOG.md`<br>`frontend/src/`<br>`backend/app/`<br>`docs/reports/`<br>`docs/handoffs/` |
| **Claude Code** (Anthropic: Opus, Sonnet, Haiku) | Supervised development lanes, authored briefs, reviewed diffs, gated integration, ran an Opus feature tournament (`docs/reports/idea-tournament/`, model agents, not users) and Playwright self-reviews; built graph landmarks, overnight geometry/bar queries, Sound Sketch, Revise from memory (finished/reviewed with Haiku), Felt It All review fixes (Haiku), and the Draw It Back wobble fix; see [docs/KIRO_WRITEUP.md](docs/KIRO_WRITEUP.md). | `docs/briefs/`<br>`docs/reviews/`<br>`scripts/agy-run.sh` |

Graph landmarks (after 30 Nov) was planned and judged by Opus agents and built with Claude Code; Antigravity stress-tested it and Claude Code reviewed it (see `docs/BUILD_LOG.md`).

## Run it locally

Run the idempotent setup script from the repository root:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-dev.ps1
```

Or run manual commands:
```bash
# Frontend (React 19 + Vite PWA)
npm --prefix frontend install
npm --prefix frontend run dev

# Backend (Python 3.11 + FastAPI)
python -m venv backend/.venv && backend/.venv/Scripts/activate
pip install -e "backend[dev]"
uvicorn app.main:app --app-dir backend --reload --port 8000
```

## Environment variables

| Variable | Target | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Backend | Google Gemini vision API key (codebase default primary) |
| `OPENAI_API_KEY` | Backend | OpenAI vision API key (second provider in the chain, in code and on Render) |
| `NEBIUS_API_KEY` | Backend | Nebius Token Factory fallback vision API key |
| `VISION_PROVIDERS` | Backend | Provider fallback order (codebase default: `gemini,openai,nebius`; Render production: `gemini,openai,nebius`) |
| `GEMINI_MODEL` | Backend | Model name (default: `gemini-3.5-flash-lite`) |
| `GEMINI_THINKING` | Backend | Thinking level budget (default: `minimal`) |
| `ALLOWED_ORIGINS` | Backend | CORS allowed frontend URLs |
| `VITE_API_URL` | Frontend | Backend API endpoint URL |
| `VITE_FEATURE_GUIDE` | Frontend | Feature flag: "Guide my finger" (allowed by default; `0` removes it; the Settings switch starts OFF) |
| `VITE_FEATURE_SHARE` | Frontend | Feature flag: "Teacher verify & share" (`1` = ON, unset = OFF; default OFF) |

## Tests

Latest recorded runs (2026-12-10): 4,234 unit tests passed (1 todo); 381 Playwright passed (2 skipped); `tsc` and build clean; GitHub CI passed on commit `28b8669`. (Backend pytest and ruff last passed on 2026-12-06; there were no backend changes after 6 Dec.) Emulated browser checks of the rows of `docs/PHONE_TEST.md` are recorded in its results table. In `.kiro/specs/`, requirements are 56 (Requirement 57, the wake intro, and the 8–10 Dec features are outside `.kiro/specs/`), properties are numbered to P208, and tasks to 97 (1,150 commits as of 6 Dec, of which 134 carry the `kiro:` prefix, plus subsequent 8–10 Dec commits).

```bash
# Frontend: Vitest and fast-check property tests
npm --prefix frontend test
npm --prefix frontend exec -- tsc -p frontend --noEmit
npm --prefix frontend run build

# Backend: pytest and Hypothesis property tests
backend/.venv/Scripts/python -m pytest backend
backend/.venv/Scripts/python -m ruff check backend
backend/.venv/Scripts/python -m ruff format --check backend
```

## Status and honest limitations

- **New features and the phone:** The highlight, outlines, Help button, Planchette and Ghost Hand were built on 2026-11-20 to 2026-11-22 on the owner's instruction to assume the teammate's phone pass would succeed. That pass has not been observed. Everything is covered by unit, property and Playwright tests (touch emulation in Chrome), and it has since been used by the owner on an Android phone. [docs/PHONE_TEST.md](docs/PHONE_TEST.md) has the steps. A teacher guide is in [docs/TEACHER_GUIDE.md](docs/TEACHER_GUIDE.md).
- **Hardware testing status:** The installed app has been run on a Samsung Galaxy S24+; that run found one layout bug and confirmed its fix. It has since been used by the owner on an Android phone (see [Phone testing](#phone-testing)). A full test pass has not been recorded yet. The vibration timings were tuned by hand on a OnePlus Nord CE6 in the prototype.
- **Guide and Share:** Guide is allowed by default (off only with `VITE_FEATURE_GUIDE=0`), but its Settings switch starts OFF, so each student turns it on; Share stays off until the user turns it on in Settings. Both have been used by the owner on an Android phone. Ghost Touch does not verify shared diagrams. Shared links live in the URL fragment and never reach our server. Link content is announced as "Shared by <name>, not checked".
- **Security & bug audits ongoing (no "bug free" or "secure" claims):** Comprehensive audits are actively ongoing. Round 2 items CORE-09 (pointer capture) and NEEDS-KIRO-02 (tone sequencing) were resolved by Kiro in Round 3. Round-5 audit fixes hardened backend permits and MIME acceptance, IndexedDB atomic eviction and in-place diagram updates, share-name prefix sanitization, and accessible control labels. Kiro authored test-first property oracles P66–P78 for Round 5 invariants: passing in the repository are P71 (template replacer safety), P72 (saved diagram cap invariant), P73 (pinned diagram immunity), P75 (in-place save preservation), and P66–P70 (prefix sanitization resolved by agy lane q1). Remaining pending oracles from Kiro T38: P74 (non-atomic save path over-cap on delete failure; latent as shipped stores are atomic), P76 (in-place update taking pinned/createdAt from caller contract question), and P77/P78 (share honesty copy and legacy key cleanup).
- **Spec Ghost status:** Spec Ghost (`frontend/src/core/verify.ts`) is a client-side geometric consistency check between printed facts and diagram drawings, wired into Explore and Ask by lane k1. Disputed angles are localized per language ("angle C" in English, "कोण C" in Hindi, "ખૂણા C" in Gujarati per Kiro Task 35). It never claims "verified", remains silent when uncertain, and parses facts on ~35% of sample and research scenes (21 of 60, measured on the sample set).
- **Data privacy:** All image and voice-fallback processing is stateless and in-memory. Diagrams and audio clips are not stored; a large image upload may pass through a temporary file that is deleted when the request ends. Browser speech recognition is used where available (e.g., Chrome); when it cannot reach its service (such as in Brave), Ghost Touch records a short 16 kHz mono WAV clip and sends it to `POST /api/v1/transcribe` (Google Gemini) without storing or logging the audio or transcript. For detailed data flows, third-party AI provider disclosures, and local storage bounds, see [docs/PRIVACY.md](docs/PRIVACY.md).
- **Machine-translated Hindi and Gujarati:** Interface text and speech synthesis support English, Hindi (`hi`), and Gujarati (`gu`); Hindi and Gujarati translations are machine-translated and have not yet been reviewed by native speakers.
- **AI fallback to Raw Mode on free tier:** The Render backend free tier spins down on idle (~30 to 60s cold start). If upstream vision providers time out or encounter rate limits, the backend drops into OpenCV edge detection (Raw Mode) so students can still feel the outlines.
- **Graph landmarks:** the figures here come from synthetic images, not real photographs. The feature has been used by the owner on an Android phone, including with a real photographed graph. On 8 synthetic graphs the counts were right on 7 of 8 (6 of 8 on the first try), but 4 of those 7 were luck: the backend computes the curve from an equation the model infers rather than tracing the curve in the picture. Counts are only as good as that inferred equation. (These figures predate the pre-BPA change: the equation is now used only for a single curve with no labelled points; other graphs keep the traced curve. Not re-measured.) Real voice recognition: used by the owner on an Android phone.
- **Hear the shape, Revise from memory, Felt It All, Speech voice picker, and Range Check:** used by the owner on an Android phone. No blind or low-vision student has tried them. Sound Sketch timings and click pitch are proposals. In Revise from memory, only choice questions (`rightAngle`, `tallestBar`, `shortestBar` with 2–6 uniquely labelled options) lock and blank the canvas before answering; all other questions let the student feel the unlabelled diagram while answering, so Revise is a mix of memory recall and tactile search rather than a pure memory test. Range Check is built and pushed, and used by the owner on an Android phone.
- **No blind or low-vision student has tested the app yet.**
- **Android only:** The application targets Android Chrome because iOS Safari does not support the Web Vibration API.

## Deployment

See [docs/DEPLOY.md](docs/DEPLOY.md) for general Render and Vercel deployment instructions, and [docs/stem/DEPLOY_AND_PHONE_TEST.md](docs/stem/DEPLOY_AND_PHONE_TEST.md) for deploying this repository as new Render and Vercel projects plus a phone checklist for Hear the shape, Revise from memory, and Range Check.
See [docs/TEACHER_GUIDE.md](docs/TEACHER_GUIDE.md) for the three-step teacher guide to preparing, correcting, and sharing diagrams.

## Community and Contributing

We welcome contributions from educators, students, blind and low-vision accessibility specialists, and open-source developers!

- **Contributor Guidelines:** See [CONTRIBUTING.md](CONTRIBUTING.md) for local development setup, coding standards, and verification gates.
- **Code of Conduct:** We are committed to an inclusive, harassment-free community. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **Teacher's Guide:** See [docs/TEACHER_GUIDE.md](docs/TEACHER_GUIDE.md) for classroom device configuration, photography tips, and lesson workflows.
- **Learn from our Specs:** Explore [.kiro/specs/ghost-touch/](.kiro/specs/ghost-touch/) as an open, worked example of how to write formal specifications, steering rules, and property test oracles for an assistive technology application.

### Good First Issues & Starter Tasks
Looking to make your first contribution? We actively welcome help with:
- **Native Speaker Translation Review:** Interface strings and spoken announcements in Hindi (`hi`) and Gujarati (`gu`) are currently machine-translated and pending native-speaker review.
- **Additional Indian Languages:** Add translations for other regional languages (e.g., Tamil, Telugu, Marathi, Bengali) in `frontend/src/i18n/`.
- **Curate Offline STEM Diagrams:** Author vetted curriculum diagrams (geometry, kinematics, statistics) as JSON scenes in `frontend/public/samples/`.
- **Hardware & TalkBack Testing:** Test tactile sensations, TalkBack pass-through gestures, and screen-reader announcements on physical Android devices and document results in `docs/PHONE_TEST.md`.
- **Teacher Feedback:** Share your classroom experiences, lesson plans, or student feedback by opening an issue on our [GitHub Issue Tracker](https://github.com/Ratnesh-101/ghost-touch-next/issues).

## Third-party code

- **HEIC photos:** converted to JPEG in the browser with [heic-to](https://github.com/hoppergee/heic-to) 1.6.7, which wraps libheif and is licensed **LGPL-3.0** (not MIT). It is loaded only when a HEIC file is picked, from `node_modules`, unmodified. HEIC is not yet listed in Requirement 2.2 of the spec.

## License

[MIT License](LICENSE)
