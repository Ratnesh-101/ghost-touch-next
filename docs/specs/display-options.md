# Feature: Display options (High contrast & Large print)

Low-vision display options in Settings -> Display, persisted in `localStorage` and applied on load via `<html>` classes (`gt-high-contrast`, `gt-large-print`). Both default off (except High contrast defaults on when OS `prefers-contrast: more` matches and no saved choice exists); dark creature theme stays unchanged when both are off.

## Controls & Speech
- **High contrast** (`role="switch"`, `gt_high_contrast`): accessible name `"High contrast"`, speaks `"High contrast on."` / `"High contrast off."`.
- **Large print** (`role="switch"`, `gt_large_print`): accessible name `"Large print"`, speaks `"Large print on."` / `"Large print off."`.
- Both controls meet >= 48x48 CSS px targets and have `en`, `hi`, `gu` translations (`hi`/`gu` machine-translated, marked for review).

## High contrast (`html.gt-high-contrast`)
- Pure black `#000000` background, `#ffffff` text/borders/strokes, `#ffff00` focus rings, no dim greys or translucent fog washes.
- Explore canvas draws `#000000` background, crisp `#ffffff` diagram strokes/labels, and `#ffff00` highlights/guide rings; re-renders immediately when toggled.

## Large print (`html.gt-large-print`)
- Scales root/body UI typography to ~140% (`font-size: 140%`).
- Buttons keep `min-height: 48px` / `min-width: 48px` and grow vertically (`height: auto`) with word wrapping so no text clips or overflows horizontally at `384x832`.

## Verification
1. `cd frontend && npx tsc --noEmit && npx vitest run` (storage/apply/prefers-contrast tests, Settings switch tests).
2. Playwright e2e: `frontend/e2e/display.options.spec.ts` on `start`, `capture`, `explore` at `384x832` (no horizontal overflow, controls >= 48 px, high-contrast ratio >= 7:1 for body text and buttons).
