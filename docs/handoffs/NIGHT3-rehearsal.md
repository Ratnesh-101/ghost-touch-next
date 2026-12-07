# NIGHT3: demo rehearsal as a first-time judge

Done by Claude Code, 6 Dec 2026. Nothing is committed. No product code was changed.

## How it was run
- `npm run build` (with `VITE_API_URL=''`) in `frontend/`, then `vite preview --port 4192`. The server was stopped afterwards.
- Playwright scripts (kept in the session scratchpad, not in the repo) used Pixel 7 (412x915) and 360x640 profiles, with touch, a stubbed `navigator.vibrate`, and a fake `speechSynthesis` that records text. Gestures were sent as CDP touch events. A fake speech recogniser answered voice questions. Chromium's fake camera device was used.
- This is an emulated browser, not a phone. It shows what the app says and asks the phone to do. It does not show how anything feels or sounds.
- Both profiles gave the same results.

## Steps (docs/stem/DEMO_SCRIPT.md, section 3, plus extras)
| Step | Result |
|---|---|
| 1 Wake the creature | PASS. The intro is about 12 s and ends on Capture by itself. |
| 2 Sine sample | PASS. The visible label is "Sine wave"; the accessible name is "Sample: sine graph". |
| 3 Guide on in Settings | PASS. Found under More settings. The button has no on/off text (color only); the phone says "Finger guidance enabled." |
| 5 how many peaks | PASS: "There is 1 peak." |
| 6 how many zeros | PASS: "The curve crosses the x-axis 3 times." |
| 7 next peak | PASS: "Guiding to peak 1 of 1."; following the hints ends with "Arrived at peak 1 of 1." and [50,90,50]. |
| 8 Trace | PASS, but only after step 7 arrives (bug 2). |
| angle at C (triangle) | PASS: 90 degrees, printed. B is about 55, A about 35. |
| draw it back + Done | PASS: "Corners: 3, same as the diagram. No big errors." |
| Bar questions (biggest, smallest, difference, total, how much more) | PASS. The values are correct. |
| In-app camera (fake device, mocked /scene) | PASS: the video plays, Take picture, "Reading your diagram", Explore opens. |
| How long is AC? | Needs the backend (none locally): "The answer service had a problem." |

## Bugs (reported, not fixed)
1. **Stale "Guide me"** (medium). Repro: turn Guide on, open the Bar chart, ask "which is smallest", then ask "total". The "Guide me" button stays; tapping it says "Guiding to Q1." Cause: `Explore.tsx:1523` sets `offeredTarget` only when the result has an offer and never clears it otherwise.
2. **Guide hints talk over tracing** (medium). Repro: after "next peak", trace the curve without arriving. "Move up/right/down..." plays for up to 20 s. There is no Stop button on screen; only saying "stop" ends it.
3. **Typing in Ask is interrupted** (medium). Tapping Ask always starts the recogniser. If the user types instead, after about 6 s of silence the app says "I didn't hear anything. Try again, or type your question in the box below the diagram." while they are typing.
4. **"Thinking..." is spoken twice** (low) on the voice path for online questions ("length of AC").
5. **The "sin(x)" label overlaps the x-axis "x" label** on the canvas (low, visual).

## Wording problems
- Spoken Help on the sine graph says "where am I, repeat, next corner, describe, rate, help". It does not mention peaks or zeros, and "next corner" makes no sense on a graph. A newcomer cannot discover the demo commands.
- The Start screen says "Tap anywhere to begin". The button reads "Wake the creature".
- Guide my finger shows no ON/OFF state in text.

## First 3 minutes for a newcomer
- 0:00 The greeting and the language line are spoken.
- About 0:03 to 0:15 The intro plays: Nerves, Eyes, Voice.
- Then Capture: "Take a photo... Samples work without internet."
- A sample's summary is about 13 s (sine) to 20 s (triangle).

Where a newcomer gets stuck:
- finding Guide (Settings, then More settings, then scroll past the vibration help);
- not knowing what to ask;
- the "didn't hear" message while typing.

## Timing
- The script's slots add up to 3:30.
- With the app's real speech, section 3 is about 1:40, so the whole video is about 3:40.
- Adding all the extras (about 75 s) brings it close to 5:00.

## Doc fixes made
- `docs/stem/DEMO_SCRIPT.md`:
  - exact button names and paths;
  - expected answers;
  - "follow Guide to Arrived" warning;
  - a note on typing versus listening;
  - a note on Help;
  - optional extras (angle at C, not B; draw it back; bars; AC needs the backend);
  - the timing line.
- `README.md`:
  - "next peak" needs Guide to lead the finger;
  - AC needs the backend;
  - the Guide hint wording is corrected, and there is no Stop button.
- `docs/stem/DEVPOST.md`: unchanged. Its claims matched what was seen.
