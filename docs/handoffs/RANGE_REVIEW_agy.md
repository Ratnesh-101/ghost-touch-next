# Range Check Bug Hunt Review

Scope reviewed (read-only; no tests or builds run):
- `frontend/src/core/rangeCheck.ts`
- `frontend/src/flow/commands.ts`
- `frontend/src/screens/Explore.tsx` (and `frontend/src/styles/explore.css`)
- `frontend/src/core/help.ts`
- `frontend/src/i18n/index.ts`
- `docs/user-test/translation-review.csv`, `docs/user-test/translation-review.md`
- `frontend/tests/rangeCheck.prop.test.ts`, `frontend/tests/rangeCheck.commands.test.ts`, `frontend/tests/rangeCheck.explore.test.tsx`
- `frontend/e2e/explore.range.spec.ts`
- `frontend/public/samples/barchart.json`

---

## Findings

### High

1. **Short machine IDs without underscores are spoken aloud**
   - Location: `frontend/src/core/rangeCheck.ts:314`
   - Triggering input: A `bar_chart` scene with a bar such as `{ id: 'b1', label: '', value: 160, ... }`, `{ id: 'bar1', label: '', value: 160, ... }`, `{ id: 'bar-1', label: '', value: 160, ... }`, or `{ id: 'bar_a', label: '', value: 160, ... }`, with range `70 to 140`.
   - Problem: `summarizeRange` delegates directly to `speakableName(label, id)` (`frontend/src/core/speakable.ts:6-27`), whose `isMachineId` only rejects IDs longer than 12 characters, IDs with `_` plus a digit, or `PREFIXED_ID` (`raw_1`, `bar_1`, etc.). Short machine IDs like `b1`, `bar1`, or `bar-1` pass `speakableName` and are spoken as `"b1 is above, by 20."` instead of `"bar 1 is above, by 20."` (Note: `frontend/tests/rangeCheck.prop.test.ts:55,70` appends `_${idx}`, which adds `_` + digit and masked `b1`.)
   - Fix: Match `frontend/src/core/coverage.ts:25-31` (`MACHINE_SHORT_ID = /^[a-z]{1,5}[_-]?\d+$/i`, plus non-label-like `*_a` machine tokens if needed) in `rangeCheck.ts` before falling back to `speakableName(label, id)`.

2. **Hindi (Devanagari) and Gujarati native digits fail to parse**
   - Location: `frontend/src/core/rangeCheck.ts:91-98` and `frontend/src/core/rangeCheck.ts:126-160`
   - Triggering input: `"सामान्य सीमा ७० से १४०"`, `"७० से १४०"`, `"७० से ऊपर"`, `"સામાન્ય શ્રેણી ૭૦ થી ૧૪૦"`, `"૭૦ થી ૧૪૦"`, `"૭૦ થી ઉપર"`.
   - Problem: `normalizePhrase` does not normalize Devanagari digits (`\u0966-\u096F`) or Gujarati digits (`\u0AE6-\u0AEF`) to ASCII `0-9`, and all numeric regexes use ASCII-only `\d`. Prefixed phrases like `"सामान्य सीमा ७० से १४०"` and `"સામાન્ય શ્રેણી ૭૦ થી ૧૪૦"` fall through to `EXPLICIT_RANGE_ATTEMPT_PATTERNS` (`168, 170`) and speak `range.invalid`; unprefixed `"७० से १४०"` / `"૭૦ થી ૧૪૦"` return `null` (`unknown`).
   - Fix: Map `\u0966-\u096F` and `\u0AE6-\u0AEF` to `0-9` inside `normalizePhrase`.

3. **Non-question Ask inputs mentioning `"normal range"` + connector words are swallowed as `range_invalid`**
   - Location: `frontend/src/core/rangeCheck.ts:165, 168, 170`
   - Triggering input:
     - `"normal range of heart rate and blood pressure"`
     - `"normal range for babies and adults"`
     - `"normal range from the textbook"`
     - `"normal range compared to Q1"`
     - `"सामान्य सीमा किताब से बताओ"` / `"सामान्य सीमा कहाँ से देखें"` (note `कहाँ` is also absent from `QUESTION_WH`)
     - `"સામાન્ય શ્રેણી ચોપડી થી બતાવો"` / `"સામાન્ય શ્રેણી પુરુષ અને સ્ત્રી માટે"`
   - Problem: `EXPLICIT_RANGE_ATTEMPT_PATTERNS` line 165 matches any string starting with `normal range` / `normal is` / `set range` that contains `\b(?:to|and|between|from|-)\b` anywhere later (and lines 168/170 do the same for `से`/`और`/`થી`/`અને`). Because these inputs lack a `QUESTION_START` / `QUESTION_WH` token and trailing `?`, they return `{ kind: 'invalid' }` (`range_invalid`) instead of `null` (`unknown` -> Ask).
   - Fix: Require at least one digit (or numeric-attempt structure like `<token> to <token>` right after the prefix, or `"normal range"` alone) in `EXPLICIT_RANGE_ATTEMPT_PATTERNS` rather than matching arbitrary prose containing `and`/`to`/`from`/`से`/`और`/`થી`/`અને`.

---

### Medium

4. **Hyphenated ranges with negative numbers fail (`-10-10`, `normal range -10 - 10`)**
   - Location: `frontend/src/core/rangeCheck.ts:127, 131`
   - Triggering input: `"-10-10"`, `"-10 - 10"`, `"normal range -10 - 10"`.
   - Problem: Lines 127 and 131 use `(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)` without `-?` (unlike the `to`/`and` patterns at lines 126, 128, 130). `"-10 - 10"` returns `null` (`unknown`) and `"normal range -10 - 10"` returns `invalid` via line 165.
   - Fix: Allow optional leading `-?` on both bounds in lines 127 and 131: `(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)` (if negative-with-hyphen should not swallow `"70-140"` as `70` and `-140`, require whitespace around the separator when the second number is negative, or require `lo < hi` which already rejects `70` to `-140`).

5. **Hindi and Gujarati prefixed hyphenated ranges (`"सामान्य सीमा 70-140"`, `"સામાન્ય શ્રેણી 70-140"`) fail**
   - Location: `frontend/src/core/rangeCheck.ts:133-141`
   - Triggering input: `"सामान्य सीमा 70-140"`, `"सीमा 70-140"`, `"સામાન્ય શ્રેણી 70-140"`, `"શ્રેણી 70-140"`.
   - Problem: Hindi and Gujarati `TWO_SIDED_PATTERNS` only accept word connectors (`से`, `to`, `और ... के बीच`, `થી`, `અને ... વચ્ચે`) and omit `[-–—]`, returning `null` (`unknown`) for hyphenated inputs. Also, line 133 accepts `"सेट करें"` but not `"सेट करो"` (which `CLEAR_PATTERNS` line 103 does accept).
   - Fix: Add hyphenated variants (and `करो` alongside `करें`) to the Hindi and Gujarati patterns.

6. **Punctuation after prefix or trailing comma breaks parsing (`"normal range: 70 to 140"`)**
   - Location: `frontend/src/core/rangeCheck.ts:91-98`
   - Triggering input: `"normal range: 70 to 140"`, `"normal range, 70 to 140"`, `"normal range 70 to 140,"`.
   - Problem: `normalizePhrase` only strips trailing `[.?!।॥]+$`. Colons and commas stay in the string, causing `TWO_SIDED_PATTERNS` to miss and line 165 to return `range_invalid`.
   - Fix: Strip harmless separators (`:`, `,`, `;`) around words/ends in `normalizePhrase` (careful not to alter decimal `.` or negative `-`, and optionally collapse thousands commas only between `\d,\d{3}` if desired).

7. **`"set normal range to above 70"` / `"set range to below 140"` rejected as `range_invalid`**
   - Location: `frontend/src/core/rangeCheck.ts:145, 154`
   - Triggering input: `"set normal range to above 70"`, `"set range to below 140"`, `"normal range to at least 70"`.
   - Problem: `ABOVE_PATTERNS` and `BELOW_PATTERNS` allow `(?:is\s+)?` after the prefix, whereas `TWO_SIDED_PATTERNS` (`126-127`) allow `(?:is\s+|to\s+)?`. The extra `to` fails lines 145/154 and triggers `EXPLICIT_RANGE_ATTEMPT_PATTERNS` (`165`) as `invalid`.
   - Fix: Change `(?:is\s+)?` to `(?:is\s+|to\s+)?` in lines 145 and 154.

8. **Singular `"which bar is out of range"` and hi/gu `"in range"` summary queries not matched**
   - Location: `frontend/src/core/rangeCheck.ts:108, 111-116`
   - Triggering input: `"which bar is out of range"`, `"which bar is in range"`, `"कौन से सीमा में हैं"`, `"કયા શ્રેણીમાં છે"`.
   - Problem: Line 108 only matches `are` (`/^which(?:\s+bars?)?\s+are\s+(?:out\s+of|in)\s+range$/`), so singular `"which bar is out of range"` falls through to `unknown` (online Ask, which does not know `activeRange`). Lines 111-116 only match `बाहर`/`બહાર` (out of range), not `में`/`માં` (in range).
   - Fix: Change `are` to `(?:is|are)` in line 108 (preserving `"which is below"` as `null` since it lacks `in/out of range`), and add `में`/`માં` variants to `SUMMARY_PATTERNS`.

9. **300 ms lift-quiet timer can cut off Range speech right after lifting a finger**
   - Location: `frontend/src/screens/Explore.tsx:1672-1702, 3558-3570, 3714-3723`
   - Triggering input: Lift a finger off the canvas, and within 300 ms tap the **Range** button, submit the Range box, or submit a typed range command.
   - Problem: `handlePointerLift` arms `liftSpeechQuietTimer` (300 ms) to call `drivers.speech.stopSpeaking?.()`. Unlike `handleFeltClick` (`3697`) and `speakSketchLine` (`1332`), neither `speakRangeLine` nor the range branch of `runLocalCommand` calls `clearLiftSpeechQuietTimer()`, so the pending timer can cancel the Range prompt or summary mid-speech.
   - Fix: Call `clearLiftSpeechQuietTimer()` at the start of `speakRangeLine` and `runLocalCommand` (or before speaking in `runLocalCommand`).

10. **Ask text fallback is hidden behind `rangeOpen` if Ask fails while the Range box is open**
    - Location: `frontend/src/screens/Explore.tsx:1869, 1898, 1907, 4229-4337`
    - Triggering input: Open the **Range** box (`rangeOpen === true`), then trigger Ask (`Ask` button or two-finger long press) and let speech recognition fail (`no-speech` / `unsupported`) so `openTextFallback()` runs; or use Ask voice to say `"normal range 70 to 140"`.
    - Problem: Line 4229 renders `rangeOpen ? <range-form> : (showTextFallback && <ask-form>)`. When Ask fails while `rangeOpen` is true, it speaks `"type your question in the box below the diagram"`, but the Ask box cannot appear because `rangeOpen` stays `true` (and `handleVoiceAsk`'s `finally` focus check at line 1937 finds `textInputRef.current === null`). Likewise, setting/clearing range via Ask leaves `rangeOpen` stale.
    - Fix: Close `rangeOpen` (`setRangeOpen(false)`) when `handleVoiceAsk` starts or when `openTextFallback()` / a range command runs via Ask.

11. **Landscape compact toolbar overflows horizontally on bar charts with 8+ buttons**
    - Location: `frontend/src/styles/explore.css:1247-1275` and `frontend/src/screens/Explore.tsx:4055-4196`
    - Triggering input: Open `barchart.json` on a landscape phone viewport (e.g. `640x360`, matching `@media (orientation: landscape) and (max-height: 480px)`).
    - Problem: Adding the **Range** button brings a bar chart to 8 action buttons (`Walk me through`, `Hear the shape`, `What's left`, `Range`, `Where am I`, `Ask`, `Help`, `Back`), or 9-10 with `Guide me` / `Correct`. The landscape media query sets `flex-wrap: nowrap` (`1250`) and `white-space: nowrap` (`1273`), so the row exceeds 640 px and clips/overflows horizontally (`e2e/explore.range.spec.ts` only checks portrait `360x640` and default `1280x720`).
    - Fix: Allow wrapping (`flex-wrap: wrap`) or compact two-row sizing in the landscape media query when >5 buttons are present, and add a landscape viewport check to `frontend/e2e/explore.range.spec.ts`.

---

### Low

12. **Bare numeric/interval phrases on graphs or geometry are intercepted as bar-chart-only refusals**
    - Location: `frontend/src/flow/commands.ts:593-605` and `frontend/src/core/rangeCheck.ts:128, 130-131, 145-160`
    - Triggering input: On `sine.json` (`function_graph`) or `triangle.json` (`geometry`), say/type `"above 0"`, `"below 10"`, `"between 0 and 1"`, or `"70 to 140"`.
    - Problem: `parseExploreCommand` runs `matchRangeInput` unconditionally even when `scene.kind !== 'bar_chart'`, so bare interval/comparison phrases without the word `"range"`/`"normal"` speak `"Range check works on bar charts only."` instead of going to Ask. (Explicit `"range"` phrases like `"normal range 70 to 140"`, `"clear range"`, `"which are out of range"` properly give the plain refusal.)
    - Fix: Either gate non-`"range"`-prefixed phrases (`70 to 140`, `between ...`, bare `above`/`below`) on `hasBars` in `parseExploreCommand`, or keep only explicit range phrases active on non-bar scenes.

13. **Leading-dot decimals (`.5 to 1.5`) not supported**
    - Location: `frontend/src/core/rangeCheck.ts:126-160`
    - Triggering input: `".5 to 1.5"` (`null`) or `"normal range .5 to 1.5"` (`range_invalid`).
    - Problem: `-?\d+(?:\.\d+)?` requires a digit before `.`.
    - Fix: Use `-?(?:\d+(?:\.\d+)?|\.\d+)` if leading-dot decimals should be accepted.

14. **`summarizeRange` does not validate `range` at entry**
    - Location: `frontend/src/core/rangeCheck.ts:273-358`
    - Triggering input: Calling `summarizeRange(barScene, { lo: 140, hi: 70 })` or `{ lo: null, hi: null }` directly.
    - Problem: `summarizeRange` passes the invalid range to `classifyBarValue` for each bar, returning `{ available: true, inCount: 0, unknownCount: N, noValue: [all bars] }`, which formats as `"0 of N in range. Q1, no value..."`.
    - Fix: Decide/document contract or return `{ available: false, ... }` / throw in dev when `!isValidRange(range)`.

15. **Very small out-of-range delta rounds to `"by 0"` in speech**
    - Location: `frontend/src/core/rangeCheck.ts:60-64` and `frontend/src/flow/commands.ts:755`
    - Triggering input: Range `4.5 to 6.5` with bar value `6.504`.
    - Problem: `classifyBarValue` sets `status: 'above', by: 0.004`, and `formatRangeDelta(0.004)` (`toFixed(2)`) returns `"0"`, speaking `"Q1 is above, by 0."`
    - Fix: If `0 < n < 0.01`, format with enough decimals to show the first non-zero digit (e.g. `toPrecision(1)`) or say `"slightly above"` / `"above"`.

16. **Empty `bar_chart` (`bars: []`) gives `range.noneSet` / `range.invalid` on `range_summary` / `range_invalid` instead of `bars.none`**
    - Location: `frontend/src/flow/commands.ts:1320-1363`
    - Triggering input: On a `bar_chart` scene with `bars: []`, say `"which are out of range"` or `"normal range 140 to 70"`.
    - Problem: `range_set` checks `(scene.bars?.length ?? 0) === 0` and speaks `t('bars.none')`, whereas `range_summary` speaks `t('range.noneSet')` and `range_invalid` speaks `t('range.invalid')`.
    - Fix: Check `(scene.bars?.length ?? 0) === 0` uniformly across `range_*` cases (or handle it once at the top).

17. **TalkBack a11y tree bar `aria-label` / `handleFeatureActivate` omits active range tag; `handleRangeVoice` errors use Ask copy**
    - Location: `frontend/src/screens/Explore.tsx:3587-3637, 3840, 3868-3888`
    - Details:
      - Focusing a bar in the a11y tree (`handleFeatureFocus`) calls `tagBarSpeech` and speaks `", in/above/below range"`, whereas `aria-label` (`buildA11yFeatures`) and `handleFeatureActivate` speak `feature.label` without the tag.
      - When `handleRangeVoice` fails `listen()`, `askErrorMessage(err)` (`Explore.tsx:3840`) speaks Ask's `"type your question in the box below the diagram"` (and Ask jokes) instead of Range-specific copy.
      - `.gt-explore__range` (`Explore.tsx:4134`) uses `gt-btn` and has no dedicated rule in `explore.css` alongside `.gt-explore__felt` / `.gt-explore__where-am-i`.
      - `keepAliveTimer` (`Explore.tsx:2958`) captures initial `isRawScene` on mount (safe in practice because `scene` changes reset `activeRangeRef` via `Explore.tsx:931-938`).

18. **E2E coverage gaps**
    - Location: `frontend/e2e/explore.range.spec.ts`
    - Details: Covers portrait (`360x640`) English Range open/submit/bar touch and Gujarati Range open/submit, but does not exercise `explore-range-speak`, `explore-range-close`, `clear range`, invalid range retry, or landscape layout.

---

## What Is Fine

- **Core test inputs checked in `matchRangeInput`:**
  - `"70-140"`, `"normal range 70 to 140"`, `"normal is between 70 and 140"`, `"between 70 and 140"`, `"4.5 to 6.5"`, `"normal range 4.5 to 6.5"`, `"above 70"`, `"below 140"`, `"-10 to 10"`, `"above -5"`, `"below -5"` parse as expected.
  - `"normal range seventy to eighty"` returns `range_invalid` (intentionally rejected per `rangeCheck.prop.test.ts:179` and `rangeCheck.commands.test.ts:123`).
  - `lo >= hi` (`140 to 70`, `70 to 70`, `70-70`, `-10 to -20`) is properly rejected as `range_invalid` / `null` in `parseRange`.
- **Swallowing checks on Ask questions & existing commands:**
  - Prompt test phrases `"what is the normal range of a heart rate"`, `"above the bars"`, and `"which is below"` all return `null` from `matchRangeInput` and fall through to `unknown` (Ask).
  - Existing commands (`"normal speed"`, `"where am i"`, `"repeat"`, `"next corner"`, `"describe"`, `"help"`, `"next peak"`, `"which bar is biggest"`, `"difference between Q1 and Q4"`, `"total"`, `"what's left"`, `"hear the shape"`, `"draw it back"`, `"walk me through"`, `"guide me to Q1"`, `"stop"`) retain precedence before `matchRangeInput` runs.
- **Boundary & missing-value logic:**
  - `classifyBarValue` (`frontend/src/core/rangeCheck.ts:253-267`) treats `value === lo` and `value === hi` as `'in'`, and non-finite / missing values (`NaN`, `null`, `undefined`, `Infinity`) as `'unknown'`.
  - `summarizeRange` (`frontend/src/core/rangeCheck.ts:273-358`) preserves `inCount + aboveCount + belowCount + unknownCount === total` and never counts bars without values as `in` or `outOfRange`.
  - `formatRangeSummarySpeech` (`frontend/src/flow/commands.ts:729-777`) caps named out-of-range and no-value bars at 3 before summarizing the remaining count, and does not touch haptics or tones.
- **Isolation, scene reset, and non-bar refusals:**
  - `activeRange` / `activeRangeRef` are scoped strictly to `Explore` state (`Explore.tsx:581-583`) and reset on `scene` change (`Explore.tsx:931-938`), with `Revise.tsx` untouched, so tags do not leak across scenes or screens.
  - `isRangeAvailable` (`Explore.tsx:825`) and `rangeHelp` (`Explore.tsx:3681-3682`) hide the Range button and `help.range` on `geometry`, `function_graph`, `unknown`, Raw Mode, and empty bar charts, preserving geometry Help oracles.
  - Explicit range phrases (`"normal range 70 to 140"`, `"clear range"`, `"which are out of range"`) on graphs, geometry, `unknown`, and Raw Mode return `t('range.barsOnly')`.
- **Range button accessibility, portrait canvas stability, and i18n / translation-review parity:**
  - Range button (`Explore.tsx:4130-4146`) has `minWidth: 48px`, `minHeight: 48px`, `aria-label={t('range.button')}`, `aria-expanded={rangeOpen}`, and the Range form replaces the `Back` row height in portrait via `.gt-explore__ask-form` without changing canvas dimensions.
  - All 22 `range.*` / `help.range` keys exist in `en`, `hi`, and `gu` in `frontend/src/i18n/index.ts` with matching placeholders, `स्तंभ`/`સ્તંભ` bar terminology, and matching rows in both `docs/user-test/translation-review.csv` (`687-708`) and `docs/user-test/translation-review.md` (`1209-1236`).
- **Build & workspace completeness:**
  - Pure core separation is preserved (`rangeCheck.ts` imports only `scene.ts` and `speakable.ts`, with no DOM/React/browser/i18n imports), and `docs/BUILD_LOG.md` has the Range Check entry (`5322`). (Other modified docs still mark Range Check as in-progress until phone-tested.)
