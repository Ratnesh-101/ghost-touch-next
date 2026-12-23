# human_check.md: things only a person can check

I (the orchestrator) could not check any of these. Everything below needs a real phone, a real account, a dashboard, or a real blind user. Nothing here has been verified by me; "verified" in this repo means automated tests on a desktop computer or emulated Chrome.

## What WAS checked by machine (for context only)
- Frontend: `tsc` clean; 4,262 unit tests pass; Playwright (emulated Galaxy S24 / S24+ Chrome, local build on a spare port): 398 passed, 2 skipped, 0 failed (final run, commit 6512a82).
- Backend: 961 pytest tests pass (Python 3.13 locally; Render pins 3.11.10), ruff clean.
- Live deploy (https://ghost-touch-next-rasd.vercel.app, emulated Chrome): 43 of 44 checks passed in one parallel run; the one failure passed 3 of 3 on rerun (flaky under load). Smoke test: 9 of 10 passed.
- Note: the live build has no teacher tools, so 8 local Hear-the-shape specs that need the "Correct" button cannot run live. That is a build difference, not a bug.

## 1. Dashboards and accounts (5 minutes)
- [ ] Render: add env var `ENVIRONMENT=production`. Smoke test showed `/docs` returns 200 on the live API (public API docs exposed); production mode turns it off. Then re-run: `node scripts/smoke-deployed.mjs https://ghost-touch-next-rasd.vercel.app https://ghost-touch-next.onrender.com` and expect 10 of 10.
- [ ] Render: confirm `PYTHON_VERSION=3.11.10`, health check path `/api/v1/health`, and `ALLOWED_ORIGINS` contains the Vercel URL. (Logs once showed Python 3.14.)
- [ ] Vercel: open Deployments and confirm the newest commit (6512a82) built and is Production. Root Directory must be `frontend`.
- [ ] Vercel: turn on 2FA (it asked).
- [ ] Authorise the Vercel MCP with `/mcp` if you want me to use it. Render MCP was never added (needs your API key).
- [ ] Free-tier Render sleeps when idle. Open `/api/v1/health` a few minutes before any demo or judge session.

## 2. On a real Android phone (Chrome), TalkBack OFF
- [ ] Vibration: lines buzz, corners give the double pulse, the buzz stops when you lift. Emulation cannot test the motor.
- [ ] Graph tones rise and fall with the curve; Hear the shape is left-to-right stereo panned (check with headphones).
- [ ] Real microphone: "which bar is biggest", "angle at B", "normal range 15 to 25" by voice, in noise.
- [ ] Take a photo of a real textbook diagram with the in-app camera and explore it. The AI reading may be wrong: compare with the page.
- [ ] Airplane mode: samples, Read table, Range, Felt It All, "which bar is biggest" still work offline.
- [ ] Revise from memory, Draw It Back, Felt It All, Range Check, Speech voice picker: never tried on a phone.
- [ ] Small phone (360 x 640 or smaller): the canvas is still a comfortable size and no button is cut off.

## 3. On a real phone with TalkBack ON
- [ ] TalkBack focus order and spoken names for the new controls: **Read table** (now next to "Read all" in the description card), **Hear the shape**, **What's left**, **Range**, and the Settings **Display** switches (High contrast, Large print).
- [ ] The Ask box: open it with TalkBack and with no speech recognition. Only Back sits on the bottom row under the box; Ask and Help must still be reachable before the box opens.
- [ ] Two-finger swipe and system Back still leave the diagram.

## 4. Low-vision users
- [ ] High contrast and Large print: are they actually readable and usable? Automated checks only measured contrast ratios and overflow, not real legibility.

## 5. Language
- [ ] Hindi and Gujarati strings are machine-translated everywhere (including Read table and Display). A native speaker must proofread them. Only "is the text not English" was tested.
- [ ] Native speaker review needed for the new Hindi and Gujarati gesture lines (TalkBack first, then one finger) in: explore.gestureHint, help.touch, host.explore.next, host.raw.next, spooky.capture.success, spooky.sample.loaded, spooky.capture.sampleLoaded, revise.canvasLabel, revise.touchHint, revise.nothingFelt, revise.feelAnswerHint, bars.noValues.
- [ ] Native speaker review needed for the new Hindi and Gujarati Draw It Back lines: drawBack.troughCount, drawBack.direction.

## 6. Blind-user sessions (BPA Ahmedabad, Bhopal): not done yet
No blind student has used this app. Suggested tasks, per the ASI devil's-advocate review:
- [ ] Unassisted photo capture: can a blind user frame a diagram and get a correct reading within two tries? (Judged the weakest step: nobody can see glare, focus or framing.)
- [ ] Explore a triangle, a graph and a bar chart by touch, then answer 3 questions with no help.
- [ ] Do the pitch and vibration mappings make sense to someone braille-raised, or only to sighted designers?
- [ ] Accidental taps: Back is a big button on the bottom row. Does anyone exit the diagram by accident?
- [ ] Wrong readings: the AI can state a wrong reading confidently. Do users notice? What should the app say?
- [ ] Cold start: first photo after the server slept can take a minute. Is the waiting tone clear enough?

## 7. Decisions for you
- [ ] **Ink Witness v2 is on branch `ink-witness-v2`, NOT merged, still OFF.** It passed my synthetic held-out gate (0% false warnings, 7 of 7 wrong curves caught, 21 held-out graphs) but: (a) all graphs are synthetic; (b) the evaluation gives the checker the exact plot box, while production uses the vision model's estimate, which was never measured; (c) the real-photo set from Wikimedia was never built; (d) merging also changes the vision prompt for every graph. Before turning it on: score real graph photos with the model's own plot_box, then set `INK_CHECK_ENABLED=1` in `render.yaml` and redeploy Render by hand.
- [ ] Bare "biggest", bare "difference" and "biggest and smallest" go to the paid server (the README says offline). "which bar is biggest", "total" and "difference between Q4 and Q1" are offline. Decide: fix the matcher or soften the README.
- [ ] Teacher tools are not in the live build. Decide whether to ship them.
- [ ] AI disclosure on Devpost: add ASI1 (drafts and a read-only code review) and Antigravity (agy) for this round.

## 8. Known small issues (not fixed)
- Settings writes fail silently if browser storage is blocked: the setting looks saved but is lost next launch.
- Hindi/Gujarati and the new features have no real-user evidence.
- Everyone behind one IPv6 /64 prefix shares one rate-limit bucket (a classroom could hit 429s).
- The sample sine graph has no axes data.
- Not verified: Python 3.11 (Render's version); I tested 3.13.

## 9. Mistakes made during this round (so you can judge the history)
- Commits 1696f59 and 140dbac (layout) briefly went to `main` and broke Ask and Help on browsers with no speech recognition, and one unit test failed on 1696f59. Both were reverted in 9163e72 / 3221adf, and the final fix is 6512a82. The live site ran the broken version for a short time.
