# Deploy & Phone Test Checklist (`ghost-touch-next`)

Steps to deploy this repository as **new** Render and Vercel projects (separate from the existing `ghost-touch-api.onrender.com` and `ghost-touch-iota.vercel.app` deployments), followed by a phone checklist for the 8–10 Dec features (**Hear the shape**, **Revise from memory**, and **Range Check**).

None of these features have been tested on a real phone yet.

---

## Part 1: Deploy as new Render and Vercel projects

Config files checked: `render.yaml`, `frontend/vercel.json`, `backend/.env.example`, `frontend/.env.example`.

1. **Create a new Render Web Service (separate from `ghost-touch-api`)**
   - In the Render Dashboard, choose **New + -> Web Service** (or **Blueprint**) and connect this repository (`ghost-touch-next`).
   - Give it a **new** service name (for example `ghost-touch-next-backend`) rather than reusing the existing `ghost-touch-backend` / `ghost-touch-api` service.
   - Match the build and runtime settings in `render.yaml`:
     - **Runtime:** Python (`PYTHON_VERSION=3.11.10`)
     - **Root Directory:** `backend`
     - **Plan:** Free
     - **Build Command:** `pip install -r requirements.lock`
     - **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT --no-server-header --limit-concurrency 64`
     - **Health Check Path:** `/api/v1/health`

2. **Configure Render environment variables**
   - Enter your secret API keys directly in the Render Dashboard (never commit keys):
     - `GEMINI_API_KEY` (primary provider)
     - `OPENAI_API_KEY` (optional fallback)
     - `NEBIUS_API_KEY` (optional last fallback; providers without a key are skipped)
   - Set the non-secret variables to match `render.yaml` (and `backend/.env.example`):
     - `VISION_PROVIDERS=gemini,openai,nebius`
     - `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_THINKING=minimal`
     - `OPENAI_MODEL=gpt-4.1-mini`, `OPENAI_BASE_URL=https://api.openai.com/v1`
     - `NEBIUS_MODEL=openbmb/MiniCPM-V-4_5`, `NEBIUS_TEXT_MODEL=nvidia/Nemotron-3-Ultra-550b-a55b`, `NEBIUS_BASE_URL=https://api.tokenfactory.nebius.com/v1`
     - `ENVIRONMENT=production`
     - Timeout, cache, rate-limit, and concurrency values from `render.yaml` (`PROVIDER_TIMEOUT_SECONDS=10.0`, `PROVIDER_RETRIES=1`, `PROVIDER_RETRY_BACKOFF_SECONDS=0.8`, `SCENE_TIMEOUT_SECONDS=25.0`, `ASK_TIMEOUT_SECONDS=10.0`, `SCENE_CACHE_SIZE=64`, `SCENE_CACHE_TTL_SECONDS=21600`, `RATE_LIMIT_ASK_PER_MIN=90`, `RATE_LIMIT_SCENE_PER_MIN=60`, `RATE_LIMIT_VALIDATE_PER_MIN=40`, `SCENE_MAX_CONCURRENCY=2`, `SCENE_QUEUE_WAIT_SECONDS=6.0`, `SCENE_CLIENT_MAX_CONCURRENCY=4`, `ASK_CLIENT_MAX_CONCURRENCY=6`, `PAID_CALLS_PER_DAY=2000`, `PAID_CALLS_PER_CLIENT_PER_DAY=800`).
     - Set `ALLOWED_ORIGINS` as a placeholder for now; you will update it in step 5 once Vercel gives you the new frontend URL.
   - Deploy and copy the new Render URL, `https://<new-backend>.onrender.com` (no trailing slash). Verify `GET https://<new-backend>.onrender.com/api/v1/health` returns `{"ok":true}` (allow ~30–60 s on a free-tier cold start).

3. **Update `frontend/vercel.json` CSP for the new backend URL**
   - `frontend/vercel.json` sets a `Content-Security-Policy` header whose `connect-src` currently hardcodes `'self' https://ghost-touch-api.onrender.com`.
   - Before deploying the new Vercel project, update `connect-src` in `frontend/vercel.json` to point to `https://<new-backend>.onrender.com` so the browser does not block requests to your new Render backend.

4. **Create a new Vercel project (separate from `ghost-touch-iota`)**
   - In the Vercel Dashboard, click **Add New... -> Project** and import this repository (`ghost-touch-next`) as a **new** project.
   - Set **Root Directory** to `frontend` (Framework Preset: `Vite`, Build Command: `npm run build`, Output Directory: `dist`, matching `frontend/vercel.json`).
   - Add environment variables (see `frontend/.env.example` and `frontend/src/config/features.ts`):
     - `VITE_API_URL=https://<new-backend>.onrender.com` (no trailing slash)
     - Optional: `VITE_SITE_URL=https://<new-frontend>.vercel.app` (no trailing slash; set and redeploy once you know the assigned URL if you need absolute OpenGraph URLs)
     - Optional feature flags: `VITE_FEATURE_GUIDE` (on by default; `0` disables), `VITE_FEATURE_INTRO` (on by default; `0` disables), `VITE_FEATURE_SPOOKY` (on by default; `0` disables), `VITE_FEATURE_SHARE=1` (off by default; `1` enables Teacher Correct & Share).
   - Deploy and copy your new Vercel HTTPS URL: `https://<new-frontend>.vercel.app`.

5. **Connect CORS on Render and verify**
   - In the new Render service's **Environment**, set `ALLOWED_ORIGINS=https://<new-frontend>.vercel.app` (no trailing slash, or comma-separated if adding another origin) and save to redeploy.
   - Optionally verify headers, CSP, CORS, and service worker from a computer with:
     ```bash
     node scripts/smoke-deployed.mjs https://<new-frontend>.vercel.app https://<new-backend>.onrender.com
     ```

---

## Part 2: Phone checklist for the 8–10 Dec features (Android Chrome over HTTPS)

Test on an Android phone in Chrome over **HTTPS** with media volume turned up. Check with TalkBack off first, then repeat key interactions with TalkBack on (double-tap to activate; double-tap, hold, and drag on the canvas).

### A. "Hear the shape" (Sound Sketch)
1. **Open a diagram:** Tap **Wake the creature**, finish or skip the intro, and open **Right triangle**, **Sine wave**, and **Bar chart**.
2. **Button check:** Confirm the **Hear the shape** button appears in the Explore footer and is easy to tap.
3. **Audio sweep & clicks (speaker and headphones):**
   - Tap **Hear the shape**.
   - Confirm a ~4 second sweep plays left-to-right (higher screen height = higher pitch; on headphones, stereo pan moves left to right).
   - Confirm clicks play at corners (**Right triangle** -> speaks `"3 corners."`) and bar tops (**Bar chart** -> speaks `"4 bars."`), and **Sine wave** speaks `"There is 1 peak."`.
   - Confirm the phone does **not** vibrate during the sweep.
4. **Stop & interrupt:** Start **Hear the shape**, then touch/drag on the canvas (or tap **Hear the shape** a second time, or tap **Ask** / **Back**). Confirm the sweep stops immediately with no late count spoken; a second button press should say `"Stopped hearing the shape."`.
5. **Voice/typed command & unavailable state:** Tap **Ask** and say or type `"hear the shape"` (also `"play the shape"`, `"sound sketch"`, or `"hear the diagram"`). On a Raw Mode photo (or unknown diagram), confirm the **Hear the shape** button is hidden and saying `"hear the shape"` speaks `"Hear the shape is not available for this diagram."`.

### B. "Revise from memory"
1. **Save at least one quizzable diagram first:** Opening a built-in sample does **not** save it automatically. Either photograph/upload a diagram that opens in AI mode (triangle, bar chart, or clear graph), or (with `VITE_FEATURE_SHARE=1` and Teacher tools enabled in Settings) open a sample, tap **Correct**, and tap **Save**.
2. **Open Revise:** From Capture, tap **Saved diagrams**, then tap **Revise**.
3. **Locked choice recall questions** (e.g., right-angle corner on Right triangle, or tallest/shortest bar on a bar chart):
   - Confirm the question is spoken, 2–6 choice buttons are shown, and the canvas is **locked and blank** (dragging on the canvas gives no vibration, tone, or spoken labels).
   - Tap an answer, hear `"Right!"` or `"Not quite..."` feedback, and confirm the canvas **unlocks** so you can feel the diagram before tapping **Next**.
4. **Touch questions** (e.g., named corner, named bar, or highest/lowest point of a curve):
   - Confirm dragging on the unlabelled canvas produces normal buzzes, corner double-taps, and curve pitch **without** speaking corner or bar labels.
   - Tap **This is my answer** before touching anything and confirm it speaks `"Nothing was felt yet..."`.
   - Feel the target part, tap **This is my answer**, hear feedback, feel the unlocked answer (touching it plays a chime and says `"Here it is."`), and tap **Next**.
5. **Exit & Leitner scheduling:** Tap **Stop** or **Back to Saved** (or Android Back) while speech is playing and confirm speech and tones stop immediately. After finishing due diagrams, re-open **Revise** to confirm `"Nothing is due right now..."` and test **Practise anyway**.

### C. Range Check (10 Dec)
1. **Open the Bar chart sample:** From Capture, tap **Bar chart** (`Sales by quarter`: Q1 = 10, Q2 = 25, Q3 = 18, Q4 = 32) and confirm the **Range** button appears in the Explore footer.
2. **Set a range and listen to the summary:** Tap **Range** (it opens the input box and speaks `"Say or type a normal range, for example, normal range 70 to 140."`). Type or tap **Speak** and say `"normal range 15 to 25"` (or `"normal range 70 to 140"`, where all four sample bars are below range). Confirm the spoken summary reads out how many bars are in range and names out-of-range bars (for `15 to 25`: `"2 of 4 in range. Q1 is below, by 5. Q4 is above, by 7."`).
3. **Listen to bar tags:** Drag a finger over each bar (and repeat with TalkBack focus) and confirm each bar speech includes its tag: `below range` (Q1), `in range` (Q2 and Q3), and `above range` (Q4).
4. **Clear range:** Tap **Range** (or **Ask**) and say or type `"clear range"`. Confirm it speaks `"Range cleared."` and touching bars afterwards no longer appends `in range`, `above range`, or `below range`.
5. **Try on the Sine wave graph and hear the refusal:** Tap **Home** -> **Sine wave** (and optionally **Right triangle** or a Raw Mode photo). Confirm the **Range** button is **not** shown. Tap **Ask** and say or type `"normal range 70 to 140"` and confirm the app speaks the refusal `"Range check works on bar charts only."`.
