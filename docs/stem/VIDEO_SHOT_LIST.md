# Ghost Touch: 4:30 Video Shot List (STEM for Tomorrow)

Target length: **4:00 to 4:30** (allowed window: 2 to 5 minutes).
Target device: **Android phone in Chrome** over HTTPS, with media volume up (screen recording or overhead camera on the phone screen so touches and audio are clear).

## Pre-recording checks (must be done before filming)

1. **Deploy `ghost-touch-next` as new Render and Vercel projects** (see `docs/stem/DEPLOY_AND_PHONE_TEST.md`). The older live URL (`ghost-touch-iota.vercel.app`) lacks Draw It Back, Hear the shape, Revise from memory, Felt It All, Range Check, and the voice picker.
2. **Warm the Render backend** right before recording (`GET https://<new-backend>.onrender.com/api/v1/health`) so photographing a diagram does not hit a 30 to 60 second cold start on camera.
3. **Prepare Settings and a saved diagram on the phone:**
   - Open **Settings: English, 1.0×** -> **More settings** -> turn **Guide my finger** **ON** (it starts OFF on a new phone; the button turns green and says `"Finger guidance enabled."`). Optionally pick a clear local **Speech voice** in Settings and tap **Preview**. Tap **Close settings**.
   - Make sure at least one non-Raw diagram is already in **Saved diagrams** (opening a built-in sample does not save it automatically; either photograph a diagram before recording or save one via Teacher Correct mode).
4. **Verify on a real phone first:** Only the in-app camera taking a photo without restarting the app (5 Dec) and one earlier layout pass on a Samsung Galaxy S24+ have been checked on a phone. All new features below have been checked only on a computer / emulated Chrome so far and **must be verified on the phone before recording**.

---

## Shot-by-shot plan (4:30 total)

### Shot 1 — The problem (0:00 – 0:25 | 25 s)
- **Phone verification:** None (props / static intro).
- **On screen:** A printed STEM textbook diagram on paper (for example a triangle or sine graph) beside an Android phone on the **Start** screen.
- **What to tap:** Do not tap yet.
- **Exact words to say:**
  > "STEM textbooks rely on pictures — triangles, bar charts, and function graphs. A blind or low-vision student cannot see where a curve peaks or crosses the x-axis. Printed tactile graphics are slow and costly to make, and most students do not have them. Most students do have an ordinary Android phone. Ghost Touch turns that phone into a tactile diagram reader using its vibration motor, screen, and Web Audio."

---

### Shot 2 — Launch and photograph a diagram (0:25 – 1:10 | 45 s)
- **Verify on phone first:** Wake intro speech timing, in-app camera capture (`Take photo` -> `Take picture`), upload to the newly deployed Render backend, and the spoken diagram summary on Explore. *(If the live photo is slow or returns Raw Mode, keep a pre-tested printed triangle on white paper in bright even light.)*
- **On screen:** Start screen (**"Wake the creature"**) -> brief Wake intro -> Capture screen -> in-app camera -> loading meter (`"The lab is powering up"`) -> Explore screen showing the extracted diagram.
- **What to tap:**
  1. Tap **"Wake the creature"**. Tap **Skip intro** (or tap the screen) after the greeting (`"Hi, I'm Ghost Host. I turn diagrams into touch and sound."`) to move directly to **Capture**.
  2. On **Capture**, tap **"Take photo"** to open the in-app camera, hold the phone flat above the printed triangle diagram, and tap **"Take picture"**. *(Note: **"Choose image"** also accepts saved photos, PNG/JPEG/WebP, HEIC, or the first page of a PDF.)*
- **Exact words to say:**
  > "We wake the app and take a photo right inside the browser — we added an in-app camera so Android doesn't kill the page while switching apps. A vision model — Gemini first, with OpenAI and Nebius fallbacks, and OpenCV Raw Mode if AI is unavailable — converts the photo into points, lines, bars, and printed facts."
  *(Let the app speak the opening summary when Explore loads, then continue.)*

---

### Shot 3 — Trace a triangle by touch & ask "angle at B" (1:10 – 1:45 | 35 s)
- **Verify on phone first:** Real vibration on sides (`vibrate(80)` every 70 ms) and double pulse at corners (`[50, 90, 50]`), corner speech (`"C"`, `"B"`), microphone speech recognition on Android Chrome (if voice fails on the phone, type in the box below and tap **Send** and say so honestly).
- **On screen:** Explore screen on the **Right triangle** sample (`Right Triangle ABC`) or the photographed triangle from Shot 2. *(If switching to the offline sample for predictable labels, tap the top-left **Home** logo button, then tap **Right triangle** under **Sample diagrams**.)*
- **What to tap:**
  1. Place one finger on the canvas and trace along a side into corner **C**, then corner **B**.
  2. Tap **Ask** (starts listening immediately) and say **"angle at B"**. *(If typing instead, enter `angle at B` in the box and tap **Send**; note that tapping **Ask** starts listening for ~6 seconds before timing out.)*
- **App behaviour / exact speech:**
  - Sides vibrate continuously; corners give a double pulse and speak their letter (`"C"`, `"B"`).
  - On **Right triangle**, asking **"angle at B"** speaks: *"The angle at corner B is about 55 degrees, measured from the drawing. An acute angle."* (Printed angles, like **C** at 90 degrees, are read directly as printed; unprinted angles are measured from the geometry to the nearest 5 degrees.)
- **Exact words to say:**
  > "Dragging one finger along a side gives a steady buzz. Corners give a double pulse and speak their letter, with a brief quiet window so lines don't drown them out. Now I can ask offline questions — 'angle at B' reads the printed angle if it's labelled, or measures it from the drawing to about five degrees."

---

### Shot 4 — Graph landmarks (1:45 – 2:30 | 45 s)
- **Verify on phone first:** Voice commands `"how many peaks"`, `"how many zeros"`, `"next peak"` (or typed fallback), **Guide my finger** spoken hints + arrival buzz on the phone, and continuous theremin pitch (200–1000 Hz) on phone speakers.
- **On screen:** Capture -> Explore screen with **Sine wave** (`y = sin(x)`).
- **What to tap:**
  1. Tap the top-left **Home** logo button -> tap **Sine wave** under **Sample diagrams**. *(Make sure **Guide my finger** is already switched ON in **Settings -> More settings** from pre-recording check 3.)*
  2. Tap **Ask**, ask **"how many peaks"**.
  3. Tap **Ask**, ask **"how many zeros"**.
  4. Tap **Ask**, ask **"next peak"**. Place one finger on the canvas and follow the spoken hints (e.g. `"Move up and left"`) until the phone says **"Arrived at peak 1 of 1."** with a double buzz.
  5. Drag one finger along the curve left to right so the rising and falling pitch is clearly heard.
- **App behaviour / exact speech:**
  - `"how many peaks"` -> *"There is 1 peak."*
  - `"how many zeros"` -> *"The curve crosses the x-axis 3 times."*
  - `"next peak"` -> *"Guiding to peak 1 of 1."* -> arrival at the peak -> tracing plays the rising/falling pitch.
- **Exact words to say:**
  > "Before this hackathon, Ghost Touch only found the highest and lowest point of a curve. Our new landmark detector finds every local peak, trough, and x-axis crossing. I can ask how many peaks or zeros there are, let Guide my finger steer me straight to the next peak, and hear the curve's height as a rising and falling tone."

---

### Shot 5 — Hear the shape (2:30 – 2:55 | 25 s)
- **Verify on phone first:** Must be verified on a phone — confirm **Hear the shape** audio sweep plays cleanly on phone speakers (and stereo pan on headphones if plugged in), zero vibration occurs during the sweep, and the spoken count plays cleanly at the end.
- **On screen:** Explore screen on **Sine wave** (or **Right triangle**), highlighting the **Hear the shape** button in the footer.
- **What to tap:**
  1. Tap **Hear the shape** in the Explore footer (or say `"hear the shape"`). Wait ~4 seconds without touching the canvas so it completes.
- **App behaviour / exact speech:**
  - Plays a ~4 second left-to-right audio sweep (higher screen height = higher pitch; stereo pan left to right; clicks mark corners or bar tops; no vibration).
  - Speaks the count at the end (*"There is 1 peak."* on **Sine wave**, or *"3 corners."* on **Right triangle**).
- **Exact words to say:**
  > "To get a quick overview before tracing, 'Hear the shape' sweeps the whole diagram left to right in sound over about four seconds — higher pitch means higher on the page, with clicks at corners — and then speaks the count. Any touch stops it immediately."

---

### Shot 6 — Felt It All ("What's left") (2:55 – 3:20 | 25 s)
- **Verify on phone first:** Must be verified on a phone (added 9 Dec; computer/Playwright only so far). Confirm `"What's left"` button placement, touch coverage tracking on sides/corners, and spoken summary.
- **On screen:** Explore screen on **Right triangle** (or **Sine wave**).
- **What to tap:**
  1. Tap **Home** -> **Right triangle**.
  2. Touch corner **A** and trace part of side **CA** (leaving corner **B**, corner **C**, and the other sides unfelt).
  3. Tap **"What's left"** in the Explore footer (or ask `"what have I missed"` / `"what's left"`).
- **App behaviour / exact speech:**
  - Speaks how many corners and sides have been felt, up to 3 unfelt parts (`"Not yet: ..."`), and the nearest unfelt part with its coarse screen position (`"Nearest unfelt: ..."`).
  - Once every eligible part is felt, the app speaks *"You have felt every part."* once automatically.
- **Exact words to say:**
  > "How does a student know they didn't miss part of a diagram? 'What's left' tracks which corners, sides, curves, or bars have actually been felt, tells you what's still missing, and points to the nearest unfelt part."

---

### Shot 7 — Draw It Back (3:20 – 3:45 | 25 s)
- **Verify on phone first:** Must be verified on a phone (computer/emulated only so far). Confirm the diagram hides, drawing strokes render smoothly with pitch feedback, and **Done** grades cleanly.
- **On screen:** Explore screen on **Right triangle** -> blank drawing canvas -> graded feedback -> restored triangle.
- **What to tap:**
  1. Tap **Ask** and say (or type) **"draw it back"**.
  2. When the diagram hides, draw a triangle on the screen with one finger (lift and draw or draw continuously), then tap **Done**.
- **App behaviour / exact speech:**
  - On start: hides the diagram and speaks *"Draw it back. The diagram is hidden. Draw it from memory with one finger..."*
  - On **Done** with a clear triangle: speaks *"Corners: 3, same as the diagram. No big errors. The diagram is back."* (reports large errors, or *"Not sure..."* if the drawing is unclear).
- **Exact words to say:**
  > "To check mental models, 'Draw it back' hides the diagram so the student redraws the shape or curve from memory with one finger, then compares corners or peaks and flags only large errors."

---

### Shot 8 — Revise from memory (3:45 – 4:10 | 25 s)
- **Verify on phone first:** Must be verified on a phone (added 8 Dec; computer/emulated only so far). Ensure a quizzable non-Raw diagram is already saved in **Saved diagrams** before recording.
- **On screen:** **Home** -> **Saved diagrams** -> **Revise** screen showing a locked choice recall question (or unlabelled touch canvas).
- **What to tap:**
  1. Tap **Home** -> **Saved diagrams** -> **Revise**.
  2. On a multiple-choice recall question (e.g., *"Which corner was the right angle?"* or *"Which bar was the tallest?"*): point out that the canvas is locked, silent, and blank; tap an answer button -> hear *"Right!"* (or *"Not quite..."*) -> feel the unlocked diagram briefly -> tap **Next** (or **Back to Saved**).
- **App behaviour / exact speech:**
  - Choice questions (`rightAngle`, `tallestBar`, `shortestBar` with 2–6 uniquely labelled options) lock and blank the canvas until answered, then unlock so the student can feel the answer.
  - Other questions use the unlabelled tactile canvas with **This is my answer** (feelable while answering, so Revise is a mix of memory recall and tactile search rather than a pure memory test). Progress is scheduled offline with Leitner intervals (1, 2, 4, 8, 16 days).
- **Exact words to say:**
  > "'Revise from memory' runs an offline spaced-repetition quiz over saved diagrams. Multiple-choice questions lock the canvas completely until you answer, then unlock it so you can feel the answer; touch questions let you search the unlabelled diagram by feel."

---

### Optional — Range Check (10 Dec, built — verify on a phone before recording; 0:15, skip unless verified)
> **Status: Built and pushed (10 Dec), computer-tested only — verify on a phone before recording.** Do NOT record or claim this shot as phone-verified until you have tested it on the Android phone before filming. If included, trim ~15 s from Shots 2 and 4 so the total stays under 4:30.
- **Verify on phone first:** **Range** button visible on **Bar chart** only, setting a range (`"normal range 70 to 140"`, or `"normal range 15 to 25"` on the built-in Sales sample), bar speech tags (`in range`, `above range`, `below range`), summary speech, `"clear range"`, and the `"Range check works on bar charts only."` refusal on **Sine wave**.
- **On screen:** Explore screen on **Bar chart** with **Range** input/voice prompt (`"Say or type a normal range, for example, normal range 70 to 140."`).
- **What to tap (after phone verification):** Tap **Home** -> **Bar chart**, tap **Range** (or ask `"normal range 15 to 25"` / `"normal range 70 to 140"`), touch a bar to hear its tag, then clear the range (`"clear range"`).
- **Exact words to say (only after phone verification):**
  > "For biology and health bar charts, Range Check lets a student state a normal range — like 70 to 140 — and hear a summary plus which bars are in range, above range, or below range. It only compares values to the range you give it; it isn't a medical device."

---

### Shot 9 — Honest status, AI disclosure & close (4:10 – 4:30 | 20 s)
- **Phone verification:** None (closing card / Start screen).
- **On screen:** Start screen (showing the Frankenstein creature emblem) or a clean closing slide listing AI tools and project links.
- **What to tap:** None.
- **Exact words to say:**
  > "To be completely honest about where we are today: no blind student has tested the app yet — our next step is a testing session with one. New features from this week still need full testing on a physical phone, and our Hindi and Gujarati text is machine-translated. Ghost Touch was built with Kiro for specs, core logic, and property tests; Claude Code (Opus, Sonnet, Haiku) for graph landmarks, Sound Sketch, Revise, Felt It All fixes, and reviews; Antigravity (Gemini) for screens, drivers, backend, Draw It Back, Revise choice mode, Felt It All, Range Check, and the voice picker; and Gemini vision for reading diagrams. This project was also submitted to STEMergent and Kiroween 2026. Thanks for watching."

No blind student has tested the app yet.

---

## Quick verification summary (what must be checked on an Android phone first)
- [ ] New Render + Vercel deployment live and backend warmed before recording.
- [ ] Shot 2: Wake intro + in-app camera photo upload + AI extraction on a real textbook diagram.
- [ ] Shot 3: Real touch vibration on triangle sides/corners + microphone voice Ask `"angle at B"`.
- [ ] Shot 4: Graph landmarks (`"how many peaks"`, `"how many zeros"`, `"next peak"`) + **Guide my finger** hints + curve pitch.
- [ ] Shot 5: **Hear the shape** audio sweep + speaker/headphone pan + zero vibration.
- [ ] Shot 6: **Felt It All** (`"What's left"` button + `"what have I missed"`) coverage counts and nearest unfelt announcement.
- [ ] Shot 7: **Draw It Back** drawing and grading on touch screen.
- [ ] Shot 8: **Revise from memory** locked choice question + unlocked feedback feel on a saved diagram.
- [ ] Optional (verify on a phone before recording): **Range Check** on a bar chart + refusal on sine graph, verified on an Android phone before filming.
