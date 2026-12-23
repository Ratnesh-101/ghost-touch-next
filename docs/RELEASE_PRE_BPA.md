# Release plan: fix/pre-bpa to main

Plan only; nothing here has been run. **All phone and TalkBack behaviour is untested.**

- Frontend: https://ghost-touch-next-rasd.vercel.app
- API: https://ghost-touch-next.onrender.com (health: `/api/v1/health`)
- Written against main `2814701` and the tip of fix/pre-bpa. No `origin/fix/pre-bpa` ref was seen locally.

## What merging would ship

**Frontend** (needs a Vercel production build)
- Spoken drag hints name the TalkBack gesture first (en, hi, gu; hi and gu not proofread by a native speaker).
- Draw It Back also compares troughs, direction and shape.
- The nearest-unfelt cue points into a part not yet felt.

**Backend** (needs a Render deploy)
- The equation route runs only for a single curve with no labelled points; richer traces are kept.
- The equation rescue is skipped when a rejected reply has several curves or labelled points.
- A cancelled request releases the circuit-breaker probe.

Also: tests, README, BUILD_LOG, Devpost text and `human_check.md`. `render.yaml`, `vercel.json` and `.github/` are unchanged.

## What auto-deploys

| Question | What the repo shows |
|---|---|
| Does GitHub Actions deploy? | No. None of the workflows has a deploy step. A push to main runs CI, audit, CodeQL, gitleaks, submission guard and release drafter (a draft only). |
| Does Vercel build on a push to main? | **Not proven.** `frontend/vercel.json` sets build and headers only. The Git integration and production branch are dashboard settings. |
| Does Render deploy on a push to main? | **Not proven.** `render.yaml` sets neither `branch` nor `autoDeploy`. |
| Is `render.yaml` what runs the live API? | **Not proven, and names differ:** it says `ghost-touch-backend`; the live host is `ghost-touch-next`. |
| Does a deploy wait for CI? | Nothing in the repo makes it wait. |

`docs/DEPLOY.md` describes manual dashboard setup. `human_check.md` asks the owner to confirm in the dashboards what Vercel built and how Render is configured.

**Before any Blueprint sync:** `render.yaml` sets `ALLOWED_ORIGINS` to an older frontend URL (`ghost-touch-iota`). A sync could overwrite the live setting and block the live frontend. Do not sync as part of this release.

## Environment variables (names only)

None are added by this branch (check: no new name in the `backend/app/main.py` diff; `render.yaml` unchanged).

**Render**
- At least one of `GEMINI_API_KEY`, `OPENAI_API_KEY`, `NEBIUS_API_KEY`
- `ALLOWED_ORIGINS` (must include the live frontend), `ENVIRONMENT`, `PYTHON_VERSION`
- The remaining settings are listed in `render.yaml`

**Vercel**
- Required: `VITE_API_URL`
- Optional: `VITE_SITE_URL`, `VITE_FEATURE_GUIDE`, `VITE_FEATURE_SHARE`

The API address is also written into the CSP in `frontend/vercel.json`.

## Order of steps

Backend goes first. The API contract is not intended to change, so either order should work.

1. In both dashboards, note: connected repo and branch, auto-deploy setting, current deploy and its commit (the rollback targets), and that the variable names above exist. Vercel Root Directory should be `frontend`.
2. To control the order, turn off auto-deploy on Render and automatic production promotion on Vercel, if offered. This is the owner's choice.
3. Push fix/pre-bpa and open a PR to main. A push may create a Vercel preview (dashboard setting). Wait for CI to pass.
4. Merge with **Create a merge commit** (not squash or rebase). Write down the merge SHA.
5. Render: if it did not start by itself, **Manual Deploy > Deploy latest commit**. Wait for Live.
6. Check `/api/v1/status`: `commit` should equal the merge SHA.
7. Vercel: confirm the Production deployment is the merge SHA. If it was not promoted, promote it.
8. Run the live check. Restore any settings changed in step 2.

## Live check (5 steps)

On 24 Dec the API returned 502 for a while, then recovered. **Cause unknown.** If it happens again, save the Render logs and do not count the release as verified.

1. Open `/api/v1/health` (allow 70 s for a cold start): expect `{"ok":true}`. Open `/api/v1/status`: expect the merge SHA and `ai_available: true`.
2. Run `node scripts/smoke-deployed.mjs https://ghost-touch-next-rasd.vercel.app https://ghost-touch-next.onrender.com`. The script has 10 checks. `human_check.md` recorded `/docs` failing (9 of 10) until `ENVIRONMENT` is set on Render.
3. Open the frontend, reload once, press Start, open a sample diagram, and drag across it. Ask one question.
4. **Photo:** photograph a printed diagram (for example, a labelled triangle). Wait for the reading, then compare shape and labels with the page. Note whether it was AI or raw mode, and the time taken. This uses a paid or free-tier model call.
5. Try Draw It Back on a sample graph, and check the console and Network tab for CSP, CORS or 5xx errors.

A desktop pass says nothing about vibration, the phone camera or TalkBack.

## Rollback

Roll back the dashboards first (fast), then revert in git so the next push does not ship the change again.

**Vercel:** project > Deployments > the deployment noted in step 1 > `...` > **Instant Rollback** or **Promote to Production**. After an Instant Rollback, new pushes may not go live until you promote one (check the dashboard).

**Render:** service > Events or Deploys > the deploy noted in step 1 > **Rollback**. Check that auto-deploy is off until the revert is merged. A rollback may not restore environment variable changes.

**Git**, with a merge commit (replace `<merge-sha>`):

```bash
git fetch origin
git switch -c revert/pre-bpa origin/main
git revert -m 1 <merge-sha>
git push -u origin revert/pre-bpa
# open a PR to main, wait for CI, merge
```

If it was squash-merged: `git revert <squash-sha>`. If it was fast-forwarded or rebased:

```bash
git revert --no-commit <old-main-sha>..<new-main-sha>
git commit -m "revert: pre-BPA release"
```

To ship the fixes again later, first revert the revert commit; merging the same branch again will not restore them.

**After either rollback:** the PWA service worker may keep old files on a device until it reloads. Reload, or close every tab and the installed app and reopen. Check again with steps 1 to 3, expecting the old SHA.
