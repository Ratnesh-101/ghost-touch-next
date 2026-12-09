# Ghost Touch (Devpost draft)

**Hackathon:** STEM for Tomorrow on Devpost.
**Track:** Biology & Healthcare (the track names accessibility). Graph landmarks also draws on mathematical visualization.

## Problem
STEM diagrams in textbooks are pictures. A blind or low-vision student cannot see a graph's peaks or where the curve crosses the x-axis. Tactile graphics are slow and costly to make, and most students do not have one.

## Solution
Ghost Touch is a web app (PWA) for Android Chrome. A student photographs a diagram. A vision AI turns it into structured data: points, lines, bars, labels and facts. The student drags a finger over the screen:
- the phone vibrates along lines and gives a double pulse at corners, with the label spoken;
- a graph plays a tone that rises and falls with its height;
- the student can ask questions by voice or by typing.

**New in this hackathon: graph landmarks.** For a graph curve the app now finds every local peak, trough and x-axis crossing (zero), not just the highest and lowest point. Commands: "next peak", "previous peak", "next trough", "next zero", and "how many peaks / troughs / zeros". Commands can be typed or spoken, in English, Hindi and Gujarati. Guide leads the finger to the landmark (Guide is allowed by default in the build; each student switches it on in Settings, where it starts off). Ask receives the counts and the left-to-right order, not numeric values. If a graph has no x-axis, zeros are reported as unknown.

**Also new: Draw It Back.** The student redraws a triangle or graph from memory and hears what differs. It ignores position and size, reports only large errors and says when it is not sure. Checked on a computer only.

**Also new, 6 Dec: geometry and bar questions.** On a geometry diagram, "angle at B" speaks the printed angle or a measured one to about 5 degrees. On bar charts, "biggest", "smallest", "difference" and "total" are answered offline from the bar values only. Draw It Back grading was fixed: taps and overshoots are not counted as corners, and open or crossed drawings are reported as "not sure". Built overnight by Claude Opus and Haiku agents via Claude Code; not tried on a phone or by a blind user. Help does not yet mention these commands on geometry diagrams. On 8 Dec, `bevelInk` was raised from `0.7` to `0.8` (`frontend/src/core/drawBack.ts`) so a faithful but wobbly corner is no longer counted as two corners.

**Also new, 8 Dec: "Hear the shape" (Sound Sketch).** A **Hear the shape** button on Explore, or the spoken or typed phrases "hear the shape", "play the shape", "sound sketch", and "hear the diagram" (English, Hindi, and Gujarati; Hindi and Gujarati are machine-translated), plays a sound overview of the whole diagram in about 4 seconds. A tone sweeps from left to right: a higher point on the screen gives a higher pitch (`pitchForY`), and stereo pan follows horizontal position (`2x - 1`). A click marks each corner (or bar top), then the app speaks the count: corners, bars, or curves (and names peaks when the landmark finder is confident). For a closed shape the sweep goes round the outline, along the top left-to-right and back along the bottom right-to-left, with 200 ms glides for outer vertical sides; lines strictly inside the outline are not heard. On unknown diagrams and Raw Mode the button is hidden and voice or typed commands say the feature is unavailable. Any touch, finger move, TalkBack focus, key or click, Ask, mode switch, leaving the screen, a hidden tab or blur, or a second press stops it. It does not vibrate. Built with Claude Code and reviewed by Antigravity (Gemini), with findings checked and fixed by Claude Code. The timings and click pitch are proposals. Not tried on a phone or by a blind user.

**Also new, 8 Dec: "Revise from memory".** An offline spaced-repetition quiz over saved diagrams (Leitner boxes, review after 1, 2, 4, 8 or 16 days), opened via **Revise** on Saved diagrams (`frontend/src/core/revise.ts`, `flow/revise.ts`, `drivers/reviseStore.ts`, `screens/Revise.tsx`). Right-angle, tallest-bar, and shortest-bar questions with 2–6 uniquely labelled options run as multiple-choice recall questions with the canvas locked, silent, and blank until answered, then unlock so the student can feel the diagram before **Next**. Other questions (and cases without valid choices, such as named corners, named bars, or curve peaks, troughs, and x-axis crossings) are answered by feeling the unlabelled diagram (usual haptics and tones, no spoken labels) and tapping **This is my answer**. Raw Mode, unknown scenes, `ink_check: 'mismatch'`, and fact-disagreeing scenes are excluded. Because touch questions let the student feel the diagram while answering, Revise is a mix of memory recall and tactile search rather than a pure memory test. Checked by automated tests on a computer only; not tried on a phone or by a blind user.

**Tried and switched off: Ink Witness.** A server check that a graph matches the photo gave false warnings on photo-like test images, so it is off by default (`docs/stem/INK_WITNESS_EVAL.md`).

## Impact
- Gives a blind or low-vision student a way to find and count the features of a graph by touch and sound, on an ordinary Android phone.
- Before this work the app found only the highest and lowest point of a curve.
- Impact has not been measured. No blind or low-vision student has tried the app yet.

## Technical implementation
- **Frontend:** React, Vite and TypeScript. The pure logic lives in `frontend/src/core/` (no browser APIs). Browser features (vibration, audio, speech, camera) live in `frontend/src/drivers/`.
- **Landmarks:** `frontend/src/core/landmarks.ts` smooths the curve and finds peaks, troughs and zeros, with a confidence value for each.
- **Sound Sketch:** `frontend/src/core/sketch.ts` builds the sweep timeline from the scene (pure, no browser APIs); `frontend/src/drivers/sketchPlayer.ts` plays it through the audio driver. `frontend/src/flow/sketch.ts` supplies the spoken count and command phrases.
- **Revise from memory:** `frontend/src/core/revise.ts` handles Leitner scheduling, question generation, and grading; `frontend/src/flow/revise.ts` handles prompt wording, non-speech haptic filtering, and feedback hints; `frontend/src/drivers/reviseStore.ts` stores local progress; `frontend/src/screens/Revise.tsx` renders the locked choice overlay or unlabelled tactile canvas.
- **Backend:** FastAPI and Python. A vision model extracts the scene. If it fails, Raw Mode uses OpenCV edge detection. For graphs, the backend computes the curve from an equation the model infers.
- **Ask:** the scene facts, including the landmark facts, go to a text model that answers in one or two sentences.
- **Tests:** Vitest with fast-check (property tests), Playwright (browser tests), pytest.

## Graph landmark accuracy (evaluation)
In our test on 8 synthetic graph images (not real photographs; details in `docs/stem/EVALUATION.md`): the landmark counts were right on 7 of 8 (6 of 8 on the first try). Four of those 7 were luck. The backend computes the curve from an equation the model infers rather than tracing the curve in the picture, so counts are only as good as that inferred equation. This is a real limitation. We tried using an equation only when one is printed; on the live backend it got 4 of 8 right instead of 7 of 8 (6 of 8 on the first try), because the model's own tracing is too coarse, so we kept the original.

## Technologies
React 19, Vite 8, TypeScript, Vitest, fast-check, Playwright, vite-plugin-pwa, FastAPI, Pydantic, Python, OpenCV (headless), Google Gemini (vision), Web Speech API, Web Audio API, Vibration API. Deployed on Vercel (frontend) and Render (backend). Live app: https://ghost-touch-iota.vercel.app (the earlier repository; deploy this one as separate projects before submitting — see `docs/stem/DEPLOY_AND_PHONE_TEST.md`). Repository: https://github.com/Ratnesh-101/ghost-touch-next. Full list: `ACKNOWLEDGMENTS.md`.

## What is new and what is pre-existing
- **New (30 Nov 2026 onward; commits after `b46a823`, 30 Nov 9:21 AM IST):** 66 commits and 64 files changed in `frontend/src` and `backend/app` (+7,214 / -342 lines) as of 6 Dec, plus the 8 Dec additions ("Hear the shape" / Sound Sketch, "Revise from memory", and the Draw It Back wobble fix). Includes graph landmarks and its commands; Draw It Back and geometry/bar questions; the spoken animated wake intro, the floating ghost, the Ghost Host eyes and a spookier Halloween layer (the layer itself existed before); corner heartbeat on by default; Guide my finger (allowed by default in the build; each student switches it on in Settings) and typed guide commands; Stay on line tuned; spoken side lengths; in-app camera; HEIC photos; usability and navigation fixes; a bar-chart "Centre" fix.
- **Pre-existing (up to and including `b46a823`):** the core app: diagram capture and vision extraction, Raw Mode, touch haptics and tones, voice and typed Ask, and graph reading of the highest and lowest point. This work was also submitted to STEMergent and Kiroween 2026; the Kiroween submission (5 Dec) includes much of the new work. See `SUMMARY.md`.

## AI disclosure
Most code in this project was written by AI tools: Kiro, Antigravity (`agy`, using Gemini models), and Claude Code (using Claude models: Opus, Sonnet, and Haiku). The repository owner directed and reviewed the work. Graph landmarks was planned and judged by Opus agents and built with Claude Code, stress-tested by Antigravity (Gemini), and reviewed by Claude Code. Draw It Back and Ink Witness were planned and judged by Opus agents, built by Antigravity (Gemini), evaluated by a Haiku agent, and reviewed by Claude Code. Sound Sketch ("Hear the shape") was built with Claude Code and reviewed by Antigravity (Gemini), with findings checked and fixed by Claude Code. Revise from memory was built and finished with Claude Code (Haiku), reviewed by Antigravity (Gemini), and extended with locked choice recall questions by Antigravity (Gemini), with final browser test and Draw It Back wobble fixes by Claude Code. The submission documents were drafted by a Haiku agent and reviewed by Claude Code. Git author names do not show which tool wrote what. The git history was rewritten during the hackathon, on 4 and 5 Dec 2026: two 11 Nov commits were re-authored to the owner, commits from 2 to 4 Dec were re-authored to the owner's identity, and co-author trailers were removed. File contents did not change.

## Testing status
- Verified on a computer (2026-12-08): 4,165 frontend unit tests passed (1 todo), 372 Playwright browser tests passed (2 skipped), `tsc` and build clean, GitHub CI passed on the last pushed commit. (Backend pytest and ruff last passed on 2026-12-06; no backend changes on 8 Dec.)
- Checked on the owner's phone: the in-app camera takes a photo without the app restarting (5 Dec).
- Not verified: real voice recognition, graph landmarks on a phone, Draw It Back on a phone, Hear the shape on a phone, Revise from memory on a phone, or a real photographed graph.

## Limitations
- No blind or low-vision student has tried the app.
- Graph landmarks: computer-only checks on synthetic images; counts depend on an equation the model infers (see the accuracy section above).
- Built and checked only in Chrome on a computer for the new features. Vibration works only on Android Chrome; iOS has no web vibration.
- Vision extraction can be imprecise; a photo may not give a usable graph.
- Free-tier backend on Render can take 30 to 60 seconds to wake up.
- Hindi and Gujarati text is machine translated and not reviewed.
- Accessibility with TalkBack has not been tested in the full app.
- Hear the shape has not been tried on a phone or by a blind user, and its timings and click pitch are proposals.
- Revise from memory has not been tried on a phone or by a blind user; only choice questions lock the canvas before answering, while touch questions let the student feel the unlabelled diagram while answering, so it is not a pure memory test.
