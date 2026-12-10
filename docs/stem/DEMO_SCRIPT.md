# Ghost Touch: demo video script (STEM for Tomorrow)

Required length: 2 to 5 minutes. For a full 4:30 shot-by-shot recording plan (time, on-screen visual, taps, exact lines, phone-verification flags, and AI disclosure), see `docs/stem/VIDEO_SHOT_LIST.md`. This script runs about 3.5 to 4 minutes: in a rehearsal (6 Dec, emulated phone) section 3 took about 1:40 with the app's own speech, a little over its 1:30 slot. Trim section 1 if needed, and add at most one optional extra.

Only claims that are true are in this script. The graph landmarks feature was tested on a computer only. Say so on camera if the phone run is not done yet.

## 1. Problem (about 0:00 to 0:40)
- Diagrams in textbooks are mostly pictures. A blind or low-vision student cannot see a graph's peaks or where it crosses the x-axis.
- Printed tactile graphics are slow and costly to make.
- Most students already have an Android phone.
- On screen: the textbook photo of a sine curve.

## 2. Old vs new (about 0:40 to 1:20)
- **Old:** the app found only the highest and lowest point of a curve. A student could feel the curve, but could not count its peaks or find its zeros.
- **New (graph landmarks):** the app finds every peak, trough and x-axis crossing on the curve. The student can jump to the next peak, count peaks, or count zeros.
- Say plainly: this is new work done for the hackathon, built on an app that already existed.

## 3. Live demo: graph landmarks (about 1:20 to 2:50)
Exact phone steps (Chrome on Android). Deploy this repository as new Render and Vercel projects first (the old live address lacks Draw It Back, Hear the shape, Revise from memory, Felt It All, Range Check, and the speech voice picker; see `docs/stem/DEPLOY_AND_PHONE_TEST.md`), then close and reopen it once so the newest version is active.

1. Open the app and tap **"Wake the creature"**. A spoken intro (about 12 seconds) plays and ends on the Capture screen by itself. Tap the screen or **Skip** to cut it short.
2. On **Capture**, under **Sample diagrams**, tap **Sine wave** (TalkBack reads it as "Sample: sine graph"). It loads without a network call and speaks a summary (about 13 seconds).
3. Tap **Settings: English, 1.0x** at the top, then **More settings**, and scroll to **Guide my finger**. **Switch it ON first:** it starts OFF on a new phone. The button shows no on/off text; it turns bright green and the phone says "Finger guidance enabled." Then tap **Close settings**.
4. Back on the diagram, tap **Ask**. Ask starts listening at once: speak the question. To type instead, type in the box and tap **Send** (see the note below).
5. Ask: **"how many peaks"**. Expected answer: "There is 1 peak." Point out that it gives a count only.
6. Ask: **"how many zeros"**. Expected answer: "The curve crosses the x-axis 3 times." Point out that zeros are the x-axis crossings.
7. Ask: **"next peak"**. The app says "Guiding to peak 1 of 1." Put a finger on the screen and follow the spoken hints ("Move up and left") until it says **"Arrived at peak 1 of 1"** with a double buzz. Do not skip this: until it arrives, or you say "stop", or 20 seconds pass, the hints keep talking and will cover step 8. There is no Stop button on screen.
8. Trace the curve with one finger, eyes closed if possible, and show the tone rising and falling.

Optional extras (add about 75 seconds; the whole video then runs close to 5 minutes, so pick one):
- **Triangle:** tap **Home** (top left), then **Right triangle**. Ask **"angle at C"**: "The angle at corner C is 90 degrees, as printed on the diagram. A right angle." The right angle in the sample is at **C**, not B. "angle at B" says "about 55 degrees, measured from the drawing."
- **Draw it back** (triangle): ask **"draw it back"**. The diagram hides and a long spoken instruction plays (about 20 seconds). Draw the triangle with one finger, then tap **Done**. A good drawing gives "Corners: 3, same as the diagram. No big errors. The diagram is back."
- **Bar chart:** tap **Home**, then **Bar chart**. Ask **"which bar is biggest"**: "Q4 is the biggest, at 32." Ask **"difference between Q1 and Q4"**: "Q4 is 32 and Q1 is 10, so Q4 is 22 more." Ask **"total"**: "The total is 85, from 4 bars." With Guide on, a "Guide me" button stays on screen after later answers and still points at the earlier bar; ignore it on camera.
- **Hear the shape (not yet tried on a phone):** on the sine graph, bar chart, or triangle, tap **Hear the shape** (or say/type "hear the shape"). A ~4 second stereo-panned tone sweeps left to right with clicks at corners or bar tops, then the count is spoken ("There is 1 peak.", "4 bars.", or "3 corners."). The button is hidden when unavailable; voice/typed commands on unknown diagrams and Raw Mode say it is unavailable. Check the exact spoken words on the phone before recording. Say on camera that this has not been tried on a phone yet.
- **Revise from memory (not yet tried on a phone):** save at least one non-Raw diagram first (opening a sample alone does not save it — capture/upload a diagram photo, or save from Teacher Correct mode), then tap **Saved diagrams** -> **Revise**. Show a multiple-choice recall question (e.g. "Which corner was the right angle?" or "Which bar was the tallest?", where the canvas is locked and blank until answered, then unlocks to feel before **Next**) or a touch question (drag to feel the unlabelled diagram and tap **This is my answer**). Do not claim it is a pure memory test on camera: choice questions lock the diagram, while touch questions let you feel it while answering. Say on camera that it has not been tried on a phone yet.
- **Felt It All ("What's left", 9 Dec, not yet tried on a phone):** on **Right triangle**, **Sine wave**, or **Bar chart**, feel one or two parts and tap **What's left** (or ask `"what have I missed"` / `"what's left"`). The app speaks how many corners, sides, curves, or bars have been felt, up to 3 unfelt parts (`"Not yet: ..."`), and the nearest unfelt part with its coarse position (`"Nearest unfelt: ..."`). Once every part is felt, it speaks `"You have felt every part."` once. Say on camera that this has not been tried on a phone yet.
- **Speech voice picker (9 Dec, not yet tried on a phone):** in **Settings** (below **Language** and **Speech speed**), **Speech voice** lets each student pick an installed voice per language (`Automatic` first; network voices are marked `(needs internet)`) and tap **Preview** (`"Point B, 3 centimetres."`). Check on the phone's installed TTS voices before recording.
- **Range Check (10 Dec, built — verify on a phone before recording):** on **Bar chart**, tap **Range** (or ask `"normal range 70 to 140"`, or `"normal range 15 to 25"` on the built-in Sales sample so Q1=10 is `below range`, Q2=25 and Q3=18 are `in range`, and Q4=32 is `above range`). The app speaks the summary (`"{inCount} of {total} in range."` plus out-of-range bars) and tags each bar as `in range`, `above range`, or `below range` when touched; say `"clear range"` to remove it. On graphs, shapes, unknown diagrams, and Raw Mode, the **Range** button is hidden and asking a range command responds `"Range check works on bar charts only."`. Tested only by automated tests on a computer so far; **verify on a phone before recording** and say on camera that it has not been tried by a blind user.
- "How long is AC?" goes to the online Ask and needs the backend (the first request after idle can take 30 to 60 seconds). The side lengths are already in the spoken summary when the triangle opens.

Notes for the narrator:
- Voice recognition has not been tested on a phone yet. If voice fails on camera, use the typed Ask box and say so.
- Tapping Ask always starts listening. If you type instead, "I didn't hear anything. Try again, or type your question..." may be spoken while you type (after about 6 seconds of silence). Type quickly, or speak.
- The spoken Help on the sine graph lists only general commands (where am I, repeat, next corner, describe, rate, help). It does not mention peaks or zeros, so say the commands on camera.
- Ask answers use the landmark counts and their left-to-right order. They do not give numeric values.
- If the graph has no x-axis, the app says zeros are unknown. Do not demo this unless it has been checked.
- Do not claim the counts are accurate for photographs. On 8 synthetic graphs the counts were right on 7 of 8 (6 of 8 on the first try), but 4 of those 7 were luck: the backend infers an equation rather than tracing the curve. Say this on camera if you mention accuracy.

## 4. Impact and what is next (about 2:50 to 3:30)
- What is true today: the feature works in the desktop test suite and in the browser tests. It is not yet proven on a phone with a real photographed graph.
- Known limitation: counts depend on the equation the model infers from the picture, not on tracing it.
- No blind student has tested the app yet. The next step is a testing session with one.
- Hindi and Gujarati text is machine translated and not yet reviewed by a native speaker.
- AI disclosure: built with Kiro, Antigravity (Gemini), and Claude Code (Opus, Sonnet, Haiku), with Gemini vision for reading diagrams.
- Close with the creature idea: a buzzer for nerves, a vision model for eyes, a synthesizer for voice.

## Recording checklist
- [ ] Phone run of steps 1 to 8 done and recorded, or the script says the phone run is pending
- [ ] Say on camera that the project was also submitted to STEMergent and Kiroween 2026
- [ ] Credits to AI tools shown on screen: Kiro, Antigravity (Gemini), Claude Code (Opus, Sonnet, Haiku), and Gemini vision (see the AI disclosure in `docs/stem/DEVPOST.md`)
- [ ] Say on camera that no blind student has tested the app yet
- [ ] No claim about users, testing or scores that is not in this script
