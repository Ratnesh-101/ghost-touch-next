# Before the session, and if there is no internet

**Prototype. Not yet tested by a blind student. This project has not confirmed that it works on a phone or with TalkBack.** Do a full dry run of `task-sheet.md` on the same phone first.

## 1. Which build is on the phone?
The fixes on branch `fix/pre-bpa` are **not deployed**. A phone using the website has the older build unless someone has deployed since. Open a sample and read the message above the picture:
- "With TalkBack, double-tap and hold, then drag..." = build with the fixes.
- "Drag one finger to feel the diagram, or press Help any time." = older build.

Write the answer on every results sheet. The older build does not tell TalkBack users the gesture in that message.

## 2. Phone
- [ ] Charged. Vibration and touch feedback on. Media and accessibility volume audible.
- [ ] Do Not Disturb on. Screen timeout long.
- [ ] TalkBack on, language set to English in the app. Know how you turn TalkBack off.
- [ ] Microphone prompt for **Ask** answered in the dry run.
- [ ] Headphones for yourself (step 2), checked with both TalkBack and the app voice.
- [ ] Printed: consent script, script, one results sheet per participant.

## 3. No-internet fallback: samples only
Do this **while still online**, on the same phone and browser (Chrome):
- [ ] Open the app's web address, wait a minute, close it, open it again. This lets it save itself on the phone. A phone that never opened it online will not load it offline.
- [ ] Do not clear browser data afterwards.
- [ ] Turn on Airplane mode (turn Wi-Fi off too), close the app, open it again, and run steps 1 to 4. **If this fails, you have no offline fallback.**

In the code, saved for offline use: the app screens and the three samples (**Sample: triangle**, **Sample: sine graph**, **Sample: bar chart**). Exploring and Draw It Back are worked out on the phone. Check the voice offline: some phone voices need internet.

Do not use offline:
- **Take photo** and **Choose image** (reading a diagram needs the server).
- Spoken or typed questions to **Ask**. For Draw It Back, press **Ask**; when voice fails or you stay silent, type **draw it back** in the box and press **Send**.

## 4. After
- [ ] Sheets carry numbers only. Keep them out of the project if the school asks.
- [ ] Delete any photo or recording that shows a face or lacks permission.
