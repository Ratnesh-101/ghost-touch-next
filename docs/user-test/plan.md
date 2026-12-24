# User Test Plan (BPA Session and Follow-Ups)

Written by Claude Code from `docs/WIN_PLAN.md` §4 (read in full on 2026-11-01) plus the project docs; updated 2026-11-06 for the Frankenstein's Laboratory redesign. Window: Nov 7 to 14 in Ahmedabad, in person (WIN_PLAN §4). Fallback: VIT Bhopal disability support cell or blind student groups in late November, or an online follow-up on students' own phones (still useful as the budget-phone test).

## Goal
Find out whether a blind or low-vision student can understand a diagram with Ghost Touch **with TalkBack on**, and what breaks first. Produces the numbers and quotes for both submissions and the demo (WIN_PLAN §6, "Evidence" slot). Be honest about limits: tiny sample, one or two phone models. TouchSight, the closest project, was never tested with blind users (see `docs/research/competitors.md`); a real session is our differentiator.  
*(Note: The app has not yet been validated on a physical phone; physical motor and gesture testing is pending).*

**This is a prototype. It has not yet been tested by a blind student.**

## Consent and Ethics (Before Anything Else)
- Verbal **and** written consent per student; a guardian for anyone under 18; BPA approval before any recording.
- Offer a **no-recording** option. Never record faces without explicit consent; hands-and-phone shots are enough for the demo.
- Tell everyone the app is an unfinished prototype and they can stop at any time. Keep notes anonymous (P1, P2, ...). No personal data in the repo; do not store phone numbers or contact details in files.
- If a participant is uncomfortable with vibration or sound, stop immediately.
- **Theme stance:** The Frankenstein lab theme is playful retro-futurism (screws, stitches, glowing circuits). It strictly never jokes about blindness, visual impairment, or sightlessness.

## Facilitator Note on Language Localization
> **Important:** Ghost Touch supports English, Hindi (`hi`), and Gujarati (`gu`). Hindi and Gujarati interface text and speech synthesis are currently **machine-translated** and have **not yet been reviewed by a native speaker**. Gathering participant, teacher, and guardian feedback on wording, pronunciation, and terminology naturalness is an explicit part of this user test.

## Kit & Testing Documents
2 charged Android phones (Nord CE6 and a cheap one), printed sample diagrams, offline sample specimen cards in the app, a Bluetooth speaker if the room is noisy. A short written card for the facilitator with the explore gesture (below).

### Ready-to-Use Kit Documents
- **Consent & Assent:** `docs/user-test/consent-script.md` (short spoken consent for participants and guardians).
- **Task Protocol:** `docs/user-test/task-sheet.md` (one-page facilitator script, five steps).
- **Results & Write-up Sheet:** `docs/user-test/results-template.md` (one-page results sheet per participant).
- **School Outreach:** `docs/user-test/outreach-email-draft.md` (polite draft for school administration with 30-second prototype video attachment).
- **Facilitator Checklist:** `docs/user-test/facilitator-checklist.md` (build check, phone setup, no-internet fallback).

## Session (20 minutes, TalkBack on)
The wording, button names and pass rules are in `task-sheet.md`.
1. Open the bar chart sample with no coaching (timed).
2. Learn "double-tap and hold, then drag"; trace the triangle and name it (the name can leak; see the script).
3. Find the highest point of the sine wave.
4. Draw It Back (triangle).
5. Three open questions.

The earlier baseline comparison, right-angle, bar-height, voice-question and 1-to-5 survey tasks are not part of this 20-minute session.

## Also Ask the Teacher
- Which diagrams do students struggle with most?
- Would you correct the AI's mistakes if it took one minute in Teacher Correct mode?
- How does digital haptic exploration compare to embossed tactile paper?

## Local Session Logging (WIN_PLAN "Must-Have 3")
The app may log, on the device only and with no personal data: corners found, time to identify a shape, whether TalkBack was on. If automated device logging is not ready, the note-taker records the numbers by hand.

## Pre-Agreed Readout (Decide Before Testing, So the Result Is Honest)
- **Good enough to demo:** most participants open the sample, find all three corners and find the highest point without help.
- **Needs work:** anyone cannot start or cannot do the gesture, or fewer than half find all three corners.
- Report counts with the sample size, not percentages. Say which build and phone, and count help separately from success.

## Recording Sheet
Use `results-template.md`, one per participant.

## Output
`docs/user-test/results.md` with numbers and 2 or 3 quotes (with permission). These go into the STEMergent description, the Kiroween write-up and the demo. Each issue found gets a severity and becomes a task or a brief.
