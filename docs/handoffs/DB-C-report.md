# DB-C report: draw-mode canvas stability

## Change
- `frontend/src/screens/Explore.tsx`: the normal footer row stays mounted during draw mode. Done and Cancel move into an absolutely positioned `.gt-explore__draw-overlay` inside `.gt-explore__actions`. The actions row gets `gt-explore__actions--drawing`.
- `frontend/src/styles/explore.css`: `.gt-explore__actions` is `position: relative`. `--drawing` hides the normal children with `visibility: hidden`, so the layout box is kept. The overlay is `inset: 0` with 48px minimum button targets. No fixed pixel height.
- `frontend/e2e/drawback.canvas-stable.spec.ts`: new spec at 412x915 and 360x640. It checks the canvas box is within 0.5px while drawing and after Done.
- `frontend/tests/explore.drawBack.test.tsx`: no change needed.

## Verification
- `npx tsc --noEmit`: exit 0.
- `npx vitest run explore`: 44 files, 452 tests passed.
- `npm run build`: exit 0.
- Playwright (4 specs, CI=1, workers=2) with change: 50 passed, 0 failed.
- New spec against HEAD Explore.tsx/explore.css: 4 failed (canvas height changed while drawing). Product files restored afterwards.

Not committed or pushed.
