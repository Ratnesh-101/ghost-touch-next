# NIGHT-bars: offline bar-chart questions

Branch `night/bars`, worktree `ghost-touch-next-bars`. Not committed. Built by Claude Code, not Kiro.

## What it does
On a scene with bars, these work offline from the Ask box (typed) and by voice, in en, hi and gu:
- "which bar is biggest / tallest", "which is smallest", "कौन सा बार सबसे बड़ा है", "સૌથી નાનો કયો છે"
- "difference between Q1 and Q4", "how much more is Q4 than Q1", "Q4 minus Q1", "Q1 और Q4 में अंतर", "Q1 અને Q4 વચ્ચે તફાવત"
- "total", "sum of all bars", "कुल कितना है", "કુલ કેટલું છે"

Answers use `bar.value` only:
- Ties: every tied bar is named ("Tied for biggest, at 9: Mon, Tue.").
- A bar with no value (null, NaN or infinite at runtime) is named and left out ("No value for Tue, so not counted."). A total with a gap says it is not a full total.
- An unknown name: "I cannot find a bar called fri. The bars are Mon, Tue."
- A bar with an empty label and a machine id is called "bar 2".

**Nothing is guessed from bar height, not even "about, by height".** The heights come from a vision model's reading of a photo (the Dec 5 live test misread one bar value), so a number spoken from them would be made up and would sound just as sure as a real one. The student can still feel the heights by tracing; `bars.noValues` tells them to do that.

## Guide
With Guide on and one bar as the answer, the answer ends with `ask.guideOffer` and the existing "Guide me" button appears (`setOfferedTarget`, the same thing Ask does). It does not start the Guide on its own: the Guide's own "Guiding to…" speech would cut the answer off. Ties and differences get no offer.

## What did not change
- Without the new `hasBars` option, `parseExploreCommand` works exactly as before (property P-bars-6). Only Explore passes `hasBars`.
- With Guide on, a bare "tallest bar" or "find the smallest bar" is still `guide_semantic` (it still picks the first bar when there is a tie, as before). Only question forms ("which bar is tallest") or Guide off become `bar_query`.
- Walk, Draw It Back, landmarks, stop, where am I, help, describe and `guide_to` are all parsed before or unaffected (tested). Anything else still goes to the online Ask.
- No new vibration patterns, no dependency, no `.kiro` edits, no older test edited.

## Files
- `frontend/src/core/barQuery.ts`: pure matcher and answerer (`matchBarQuery`, `answerBarQuery`).
- `frontend/src/flow/barQuery.ts`: spoken wording (`barAnswerSpeech`).
- `frontend/src/flow/commands.ts`: `bar_query` type, `hasBars` option, `offerTarget` result.
- `frontend/src/screens/Explore.tsx`: 2 small changes in `runLocalCommand` (pass `hasBars`; show the offer).
- `frontend/src/i18n/index.ts`: 14 `bars.*` keys in en, hi and gu.
- `docs/user-test/translation-review.md` (section 37) and `.csv`: 14 rows, marked "machine, needs review".
- Tests: `barQuery.core`, `barQuery.prop` (P-bars-1 to 6, 300 runs each), `barQuery.commands`, `barQuery.explore`.

## Verified
`tsc --noEmit` is clean. The 4 new files pass (84 tests). The related older files pass (commands, guide semantic, landmarks, walk, Draw It Back, i18n, t123 typed commands, Explore wiring and help, where am I, overview: 22 files). The full suite was not run.

## Open
- A native speaker should check the hi/gu question phrases in `core/barQuery.ts` (the phrase lists, not only the reply strings), e.g. whether people really say "सबसे ऊँचा कौन सा है".
- Names in Devanagari or Gujarati script ("क्यू 1") are not matched to "Q1". The recogniser usually writes "Q1".
- `commands.help` does not mention these questions yet; that would change an existing string.
- Not tried on a phone: try "which bar is biggest" by voice on the bar sample with Guide on and with Guide off.
