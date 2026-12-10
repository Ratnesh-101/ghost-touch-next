# Ghost Touch: project summary

Written by Claude Code on 2026-12-04; updated 2026-12-10 for STEM for Tomorrow. Details and evidence are in `docs/BUILD_LOG.md`.

## In one line
Ghost Touch lets blind and low-vision students **feel STEM diagrams** on an ordinary Android phone.

## How it works
1. The student photographs a textbook diagram (or picks an image, a PDF or a sample).
2. A vision AI turns it into structured data: points, lines, bars, labels and facts.
3. The student drags a finger over the screen:
   - the phone **buzzes on lines**,
   - gives a **double tap at corners** and speaks the letter,
   - plays a **tone that rises and falls** with a graph.
4. They can **ask questions** ("How long is AB?") and hear a short answer.
5. If the AI can't read the picture, **Raw Mode** still gives outlines to feel.

The Frankenstein idea: the buzzer is the creature's nerves, the vision AI its eyes, the synthesizer its voice.

## Links
| What | Where |
|---|---|
| Live app (use Chrome on Android; it runs the earlier `ghost-touch` repository, so it lacks Draw It Back, Hear the shape, Revise from memory, Felt It All, Range Check, and the speech voice picker until this one is deployed) | https://ghost-touch-iota.vercel.app |
| Backend health | https://ghost-touch-api.onrender.com/api/v1/health |
| Source | https://github.com/Ratnesh-101/ghost-touch-next |

## What is in the repo
| Folder | Contents |
|---|---|
| `frontend/src/core/` | Pure logic: hit-testing, haptic engine, geometry. No browser APIs. |
| `frontend/src/drivers/` | Vibration, sound, speech, camera, storage |
| `frontend/src/screens/` | Start, Capture, Explore, Saved, Build, Correct, Teach, Revise |
| `backend/app/` | FastAPI, vision providers, validation, Raw Mode (OpenCV) |
| `.kiro/` | Specs, steering files, hooks (must stay committed) |
| `docs/` | Build log, Kiro write-up, briefs, agent reports |
| `submissions/` | Devpost draft and checklists (**public on GitHub**) |

**Stack:** React, Vite and TypeScript; FastAPI and Python; tests with Vitest, fast-check, Playwright and pytest; deployed on Vercel and Render.

## Who built what (use this wording honestly)
- **Kiro:** the spec (56 requirements, properties up to P208), steering, hooks, most of the pure core and most property tests, plus a few fixes. 134 commits carry the `kiro:` prefix, out of more than 1,100.
- **Antigravity (Gemini):** most screens, drivers, the backend, nearly all changes from 2 to 4 December, Draw It Back and Ink Witness, independent bug-hunt reviews of Sound Sketch and Revise from memory, locked choice recall questions in Revise from memory, the speech voice picker, initial Felt It All, and Range Check (built and review-fixed).
- **Claude Code (Opus, Sonnet, Haiku):** planning, review, testing, documents, direct fixes, Sound Sketch ("Hear the shape"), Revise from memory (finished and reviewed with Haiku), Felt It All review fixes (Haiku), and the Draw It Back wobble fix.
- **Gemini vision:** primary vision model for reading textbook diagrams on the backend (`backend/app/vision/gemini.py`).
- **Opus agents:** planned and judged the recent work, including graph landmarks, Draw It Back and Ink Witness. Graph landmarks was built with Claude Code; Antigravity (Gemini) built Draw It Back and Ink Witness.
- **Haiku agents:** drafted the submission documents, evaluated Ink Witness, finished/reviewed Revise from memory, and reviewed/fixed Felt It All via Claude Code.

## What we did from 2 to 4 December

**Intro and Halloween look**
- Animated intro that speaks all four lines, moves until it ends, and plays on the first tap each time the app opens.
- Stitched Frankenstein "Ghost Host" whose eyes wake one at a time.
- Moon, cobwebs, bats, graveyard; a faint frame behind the diagram screen.

**Touch and accessibility**
- Corner heartbeat on by default.
- Bar chart says the bar, not "Centre.", at the screen's middle.
- Stay on line made noticeable (hold 60 ms, reach 32 px).
- Guide my finger is allowed by default in the build; each student switches it on in Settings (it starts off). Typed "guide me to A" works.
- Help explains what the buzzes and tones mean.

**App polish**
- Logo at the top left on every screen after Start; tapping it goes home.
- Phone Back button behaves properly; shared header and theme.
- Settings opens as a popup; a "Read all" button for long messages.

**Photos**
- An app update can no longer reload the page while you take or upload a photo.
- `.HEIC` photos are accepted (library `heic-to`, licence **LGPL-3.0**, the app itself is MIT).
- Written side lengths: spoken while tracing and in the opening summary.

**Documents**
- Removed testing sessions that never happened.
- Corrected test counts and claims about who wrote the hooks.

## 5 Dec: Draw It Back and Ink Witness (STEM for Tomorrow)
- **Draw It Back:** after exploring a triangle or graph, the student says or types "draw it back", redraws it from memory with one finger, and hears what differs (corner count, a misplaced corner, peak count). Checked on a computer only.
- **Ink Witness:** a server check that a graph drawing matches its photo. It raised false warnings on photo-like test images (13 of 17), so it ships switched off. See `docs/stem/INK_WITNESS_EVAL.md`.

## 6 Dec: overnight work (STEM for Tomorrow)
- **Geometry:** "angle at B" (typed or spoken; en, hi, gu) speaks the printed angle, or a measured one to about 5 degrees; it refuses when unsure, in Raw Mode and on unknown corners.
- **Bar charts:** "biggest", "smallest", "difference" and "total" are answered offline from bar values only.
- **Draw It Back fixes:** taps and overshoots are not corners, wobble is ignored, open or crossed drawings say "not sure", and hidden corner names no longer leak to TalkBack.
- Built overnight by Claude (Opus and Haiku) agents via Claude Code. Not tried on a phone or by a blind user. Help does not yet mention these commands on geometry diagrams.
- Verified 2026-12-06, 12:45 IST, on the uncommitted tree: 4,048 frontend unit tests, 354 browser tests, backend pytest and ruff, `tsc` and build.

## 8 Dec: Hear the shape, Revise from memory, and Draw It Back wobble fix (STEM for Tomorrow)
- **Hear the shape (Sound Sketch):** a **Hear the shape** button on Explore (and spoken/typed phrases "hear the shape", "play the shape", "sound sketch", "hear the diagram" in en, hi, gu; hi/gu machine-translated) plays a ~4 second left-to-right stereo-panned sweep (`pitchForY` for height, clicks at corners or bar tops), then speaks the count (corners, bars, or confident peaks / curves). Closed shapes trace the top left-to-right then bottom right-to-left with 200 ms glides on outer vertical sides; interior lines are omitted; unavailable on unknown diagrams and Raw Mode (button hidden; commands speak an unavailable message). Does not vibrate; stops on touch, move, TalkBack focus, key/click, Ask, mode switch, leaving, hidden tab/blur, or a second press. Timings and click pitch are proposals.
- **Revise from memory:** offline spaced-repetition quiz over saved diagrams (`core/revise.ts`, `flow/revise.ts`, `drivers/reviseStore.ts`, `screens/Revise.tsx`) with Leitner intervals (1, 2, 4, 8, 16 days), opened via **Revise** on Saved diagrams. Right-angle, tallest-bar, and shortest-bar questions with 2–6 uniquely labelled options run as multiple-choice recall questions over a locked, silent, blank canvas until answered, then unlock so the student can feel the diagram before **Next**. Other questions (and cases without valid choices) are answered by feeling the unlabelled diagram (usual haptics and tones, no spoken labels) and tapping **This is my answer**; because those questions can be answered by touch while feeling the diagram, Revise is not a pure memory test. Excludes Raw Mode, unknown scenes, `ink_check: 'mismatch'`, and fact-disagreeing scenes.
- **Draw It Back wobble fix:** raised `bevelInk` from `0.7` to `0.8` (`core/drawBack.ts`) so a faithful wobbly corner is no longer counted as two corners (`tests/drawBack.wobble.test.ts`).

## 9–10 Dec: Felt It All, Speech voice picker, and Range Check (STEM for Tomorrow)
- **Felt It All ("What's left"):** tracks which parts of a diagram the student has explored (`core/coverage.ts`, `flow/commands.ts`, `core/help.ts`, `screens/Explore.tsx`). Eligible on geometry diagrams (corners and sides), graphs (curves and corners), and bar charts (bars, interior or bar-edge); excludes axes, Raw Mode, and `unknown` scenes. Corners and bars take 1 hit; segments take 3 of 4 parts (with end-part credit only when end corner and adjacent middle part are both felt; a corner alone never credits a side); curves take 6 of 8 x-bins. Tapping **What's left** or saying/typing `"what have I missed"`, `"what's left"`, or `"how much have I felt"` (en, hi, gu; hi/gu machine-translated) speaks felt counts, up to 3 unfelt parts, and the nearest unfelt part with its coarse position; once every eligible part is felt, it speaks `"You have felt every part."` once. Built by Antigravity (Gemini) and reviewed/fixed by Claude Code (Haiku). Not tried on a phone or by a blind user.
- **Speech voice picker:** adds per-language installed `speechSynthesis` voice selection in Settings (`components/VoiceSelector.tsx`, `drivers/speech.ts`, `drivers/storage.ts`, `components/LabSettings.tsx`) with **Automatic** first, `(needs internet)` tags on network voices, a **Preview** button (`"Point B, 3 centimetres."`), a phone TTS settings hint, `voiceschanged` refresh, and silent fallback to Automatic. Built by Antigravity (Gemini). Not tried on a phone or by a blind user.
- **Range Check (10 Dec — verify on a phone before recording):** built and pushed for bar charts only (`core/rangeCheck.ts`, `flow/commands.ts`, `core/help.ts`, `screens/Explore.tsx`, `i18n/index.ts`). A **Range** button on Explore (visible on non-Raw bar charts) and spoken/typed commands such as `"normal range 70 to 140"`, `"above 70"`, `"below 140"`, `"which bars are out of range"`, and `"clear range"` (en, hi, gu; hi/gu machine-translated) set an inclusive normal range, tag touched or focused bars as `in range`, `above range`, or `below range`, and speak a summary (`"{inCount} of {total} in range."` plus up to 3 out-of-range bars). Resets on scene change; graphs, shapes, `unknown`, and Raw Mode hide the button and respond `"Range check works on bar charts only."`. Built and review-fixed by Antigravity (Gemini). Tested only by automated tests on a computer; not tried on a phone or by a blind user — **verify on a phone before recording**.
- **Latest verification (2026-12-10, computer only):** 4,234 unit tests passed (1 todo), 381 Playwright passed (2 skipped), `tsc` and build clean, GitHub CI passed on commit `28b8669`. Not tried on a phone or by a blind user.

## 30 Nov to 5 Dec: graph landmarks (STEM for Tomorrow)
- Finds every peak, trough and x-axis crossing on a graph curve (before: only the highest and lowest point).
- Commands, typed or spoken: next or previous peak, next trough, next zero, and how many peaks, troughs or zeros.
- Guide leads the finger to the landmark. Ask receives the counts and left-to-right order, not numeric values.
- Accuracy (our test with the live backend, synthetic images, not photos): counts right on 7 of 8 (6 of 8 on the first try); 4 of those 7 were luck, because the backend infers an equation rather than tracing the curve. Using only printed equations was tried live: 4 of 8 right, worse, so it was reverted.

## Where the work departs from Kiro's spec
`.kiro/` was **not** updated. A judge who reads it could notice:
- Heartbeat is on by default (spec says off).
- A Halloween frame on the diagram screen (spec says none there).
- A different sound when a diagram opens (spec says no new or changed sound).
- Stay on line numbers changed.
- HEIC is not in the accepted file types.
- Spoken side lengths, the home logo, the intro, Draw It Back, Hear the shape, Revise from memory, Felt It All, Range Check, and the speech voice picker are not described.

**Kiro's tests were edited by a non-Kiro tool** for the heartbeat default and the Stay on line numbers. This is disclosed in `docs/KIRO_WRITEUP.md`.

## Honest limitations
- **No blind student has tested the app yet.**
- **Graph landmarks:** computer-only checks; 7 of 8 counts were right on synthetic images (6 of 8 on the first try), but 4 of those 7 were luck, because the backend infers an equation rather than tracing the curve.
- **Hear the shape, Revise from memory, Felt It All, Speech voice picker, and Range Check:** computer-only checks so far; Sound Sketch timings and click pitch are proposals; in Revise, only choice questions lock the blank canvas before answering while touch questions let the student feel the unlabelled diagram, so Revise is not a pure memory test. Range Check is built and pushed, tested only by automated tests on a computer — **verify on a phone before recording**.
- Most recent changes were checked only in an emulated phone and automated tests.
- TalkBack, real vibration strength, device voices and the microphone need a real phone.
- Hindi and Gujarati text is machine-translated and not reviewed.
- Judge scores from AI agents (about 6.5 to 8.5 out of 10) are not real judges.

## Switches
| Switch | How |
|---|---|
| Halloween layer | Settings, "Spooky effects", or `VITE_FEATURE_SPOOKY=0` |
| Intro | `VITE_FEATURE_INTRO=0` |
| Guide | Settings, or `VITE_FEATURE_GUIDE=0` |
| Heartbeat, Stay on line | Settings, "More settings" |

Environment variables are set in Vercel; redeploy after changing one.

## Run it on your computer
```bash
cd frontend && npm install && npm run dev    # app
cd frontend && npm test                      # unit tests (needs Node 22)
cd frontend && npx playwright test           # browser tests
```

## Submissions
- **Kiroween 2026:** submitted 5 Dec; it includes much of the new work.
- **STEMergent:** submitted.
- **STEM for Tomorrow:** window 30 Nov 2026 10:30 AM IST to 19 Dec 2026 1:30 PM IST (18 Dec 11:59 PM PST). Required: title, description, technical implementation, screenshots or demo, repo, video (2 to 5 minutes), acknowledgments. Drafts: `docs/stem/DEVPOST.md`, `docs/stem/DEMO_SCRIPT.md`, `docs/stem/VIDEO_SHOT_LIST.md`, and `docs/stem/CLAIMS_AUDIT.md`; deployment and phone checklist: `docs/stem/DEPLOY_AND_PHONE_TEST.md`.

## Ideas for later
- Try it with real blind students (the Blind People's Association, if they agree).
- A native speaker reviews Hindi and Gujarati.
- Update `.kiro/` with Kiro so the spec matches the app.
- Check each hackathon's rules before changing the app after submitting.
