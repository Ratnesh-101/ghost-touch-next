# NIGHT2-help: spoken instructions for Draw It Back, angles and bar questions

Built by Claude Code. Nothing committed. Not Kiro's work.

## What changed
1. **`drawBack.start`** (en, hi, gu) now says: with TalkBack, double-tap and hold, then drag; do it again for each line; tap Done at the bottom or Cancel; the phone's Back also cancels. Checked against the UI: Done/Cancel are the only visible footer buttons in draw mode (the rest are `visibility: hidden`, including the on-screen Back), so "Back" means the system Back, which `subscribeBack` turns into Cancel. Each lift ends a stroke, and the next touch starts a new one, so each TalkBack pass-through gesture is one stroke.
   - Also fixed: hi and gu said "Done" / "Cancel" in English, but the buttons read हो गया / रद्द करें and થઈ ગયું / રદ કરો. They now use the real button names.
2. **Help extras** (`core/help.ts`, `helpExtras`): after the gesture sentences, Help adds only what applies:
   - `help.drawBack` when Draw It Back can start (`canDrawBack` is null): geometry and graphs, never Raw Mode or bar charts.
   - `help.angle` ("angle at B") on geometry only.
   - `help.bars` (biggest, total, difference) on bar charts with bars.
   - Every phrase named in en/hi/gu is tested to parse with `parseExploreCommand`.
   - `HELP_KEYS` and `helpSentences` are untouched, so P155 to P157 hold. The new keys are in `HELP_I18N_KEYS`, so P158 checks them in all 3 languages.
3. **Read all for Help** (`Explore.tsx`, the status `measure`). Bug found while checking, on the old triangle Help too: the Help text was clamped to 3 lines, but the screen only checked whether the card overflowed, so **Read all never appeared and the rest of Help could not be read on screen**. The check now also looks at the text. The card height is fixed (5rem), so the canvas does not move.

## Blocked: geometry Help (needs your decision)
`tests/explore.help.oracle.test.tsx` E2 and E4 require the triangle's Help to be **exactly** the `helpSentences` keys, with nothing extra. Any geometry extra ("draw it back", "angle at B") fails them. I did not edit or weaken them, so **geometry Help is unchanged**. The core already returns the geometry keys; `Explore.tsx` skips extras when `kind === 'geometry'` (commented). To turn it on: allow `helpExtras` keys after the `helpSentences` keys in `expectOneUtterance` (E2/E4), then delete the geometry skip in `handleHelpClick`.

## Tests
- New: `frontend/tests/night2.help.test.tsx` (20, written first, red before the code), `frontend/e2e/explore.help-readall.night2.spec.ts` (triangle, sine, bars at 320x640 and 384x832, both Playwright projects: card and canvas boxes unchanged, at most 3 lines, Read all at least 48x48 and opens the full text).
- Passing: 16 related vitest files (177 tests: help prop/oracle/button/fixes/tap, Draw It Back UI and flow, i18n, bar and angle commands, typed commands, status) and 5 e2e specs (60 tests, including the help, footer-layout and draw-back a11y specs).
- `tsc --noEmit`: clean for these files. The only errors are in `frontend/tests/zz-night2-probe.test.ts` (another agent's file, uses `process`); it also breaks `npm run build`, so I ran the e2e against a `vite build` in the scratchpad.
- No haptics change. `drawBack.ts` and its core tests not touched.

## Translations
hi/gu strings are machine translations: section 39 of `docs/user-test/translation-review.md` and 4 rows in the `.csv`.

## Phone check
With TalkBack on: bar chart sample, press Help, hear the bar questions; tap Read all. Sine: Help names draw it back; say it via Ask, then double-tap-hold-drag two strokes, tap Done. Try system Back during drawing.
