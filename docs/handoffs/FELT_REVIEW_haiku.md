# Felt It All: review (Claude Haiku 5.5)

Review only. No source, test or build changes. Tests and builds were not run (a test run was in progress). Paths are repo-relative.

## Findings by severity

### High

**H1. Short sides can never be felt (segment end bins sit inside the vertex radius).**
- `frontend/src/core/coverage.ts:426-427` (bin = floor(t * 4)), `:25` (threshold 3), `:457-460`.
- `frontend/src/screens/Explore.tsx` ~2868-2876 and the vertex branch of `recordHit`: a finger within 22 CSS px of a corner always hits the vertex (`hitTest` vertex > line, `frontend/src/core/hitTest.ts:107-108`, `DEFAULT_RADII` 22/14 at `:59`).
- Concrete input: geometry, `A(0.10,0.20)`, `B(0.28,0.20)`, segment `AB`, on a ~340 CSS px canvas, so AB is about 61 px long. Bin 0 (0-15 px) lies inside A's 22 px zone and bin 3 (46-61 px) inside B's. Only bins 1 and 2 can ever be hit, so the 3-of-4 rule is unreachable. "What's left" keeps saying "side AB" and `allFelt` never becomes true. Any side of 88 CSS px or less has the same problem.
- Fix: when a vertex is felt, also set bit 0 on segments that start at it and bit 3 on segments that end at it. Alternatively, count only the bins outside the vertex radius, or cap the threshold at the number of reachable bins. Add a unit test with a short side.

**H2. Coincident points make a vertex and a zero-length side unreachable.**
- `frontend/src/core/hitTest.ts:136-142` keeps the first closest point in scene order, so B is never hit.
- `frontend/src/core/coverage.ts:416-417` and `:458`: a zero-length segment is felt only by a line hit, but the vertex always wins at its ends.
- Concrete input: `points: [{id:'A',x:0.3,y:0.3},{id:'B',x:0.3,y:0.3}]`, `segments: [{id:'AB',a:'A',b:'B'}]`. B and AB can never be felt, so "every part" is unreachable. This only matters if the validator accepts coincident points (not checked).
- Fix: in `init()`, treat points at the same position as one target (felt together), and count a zero-length segment as felt when both ends are felt. Or reject coincident points in validation.

### Medium

**M1. Touching to stop Sound Sketch counts as exploring.**
- `frontend/src/screens/Explore.tsx:1374-1382`: the document capture `pointerdown` listener calls `stopSketch()` first, which sets `sketchPlaybackRef` to null (`:656-663`).
- `handlePointerDown` (~3158) then calls `recordCoverageTouch`, which checks `sketchPlaybackRef` and finds it null, so the touch counts.
- `handlePointerMove` already guards this with `wasSketching` (`:3206-3207`, `:3322-3323`). `handlePointerDown` has no equivalent, so the two paths disagree.
- Concrete input: start Sound Sketch on `sine.json`, then tap the curve or a corner while it plays. The touch is counted and "What's left" changes.
- Fix: set a ref such as `sketchStoppedByTouchRef` in `onInput` when `stopSketch()` returns true. Read it in `handlePointerDown` and in the `onTick` hold path for that gesture, then skip recording. The existing sketch test never touches the canvas, so it does not catch this.

**M2. The completion line can cut off speech that is still playing.**
- `frontend/src/screens/Explore.tsx` ~2678-2692: when this move has no other `speak` effect, `drivers.speech.speak(completeText, lang, undefined)` is non-queued and cancels whatever is still speaking.
- Concrete input: Help readout (`:3600-3616`) is mid-sentence and the finger lands on the last unfelt bar. "You have felt every part." cuts the Help off.
- Fix: always pass `{ queue: true }`.

**M3. Internal-looking ids are spoken as names.**
- `frontend/src/core/speakable.ts:6`: `PREFIXED_ID` requires an underscore (`/^(raw|point|pt|seg|line|poly|bar)_[a-z]?\d+$/i`). Ids such as `s1`, `seg1`, `e2`, `line3`, `bar2` are not treated as machine ids.
- Concrete input: an unlabelled segment with `id: "seg1"` speaks as "Not yet: side seg1." An unlabelled bar with `id: "bar2"` speaks as "bar bar2".
- `frontend/tests/coverage.prop.test.ts:430-447` only uses underscore ids (`raw_p17`, `point_2`, `seg_9`), so it misses this.
- Fix: make the underscore optional (`_?`) in `speakable.ts:6` and add test ids without underscores. `speakable.ts` is shared with other features, so run `speakable.prop.test.ts` after the change. Tests were not run here.

### Low

**L1. Sticky-line opt-in can mark parts the finger is not on.**
- `frontend/src/screens/Explore.tsx:2931-2934` and `:3436`: `recordCoverageTouch` gets `moveResult.target`, which can be a held line up to `STICKY_RADIUS_PX` (32, `frontend/src/core/sticky.ts:29`) away. The bin comes from the finger's projection, so bins get marked while the finger is off the line. The feature is off by default.
- Fix: skip recording when the target came from sticky, not from `hitTest`.

**L2. Walk and Hunt touches are counted.**
- `frontend/src/screens/Explore.tsx:2868-2876`: the exclusions cover Draw It Back, Sound Sketch, Ask and Guide, but not Walk or Hunt. The spec only lists the first four.
- Confirm that counting Walk and Hunt touches is intended.

**L3. Progress can reset silently on a re-created scene object.**
- `frontend/src/screens/Explore.tsx` ~806 (`useMemo` on `[scene, isRawScene]`) and ~906-911 (reset effect). A parent that passes a new object with the same content (for example after a re-save) resets coverage. Check whether that happens in practice.

**L4. "Nearest unfelt" can use a stale point.**
- `frontend/src/screens/Explore.tsx:3617-3619`: `lastFingerNormRef` is the last finger position, which may be the lift point, not where the finger is now.

## What is fine

- Counts are not taken during Draw It Back (`recordCoverageTouch`, `:2868-2876`) or while Guide is running. The pointer-move path also skips counting while Sound Sketch plays.
- Axes are excluded (`coverage.ts:398-399`). Raw Mode and unknown or empty scenes are unavailable and hide the button.
- The phrase match is whole-phrase only and runs after the other parsers (`commands.ts:572`), so Ask questions are not swallowed.
- Completion is spoken once per scene (`coverageCompletedRef`, reset in the effect at ~906) and is consumed in `applyMoveResult`, which every touch path reaches.
- i18n: all 22 `coverage.*` and `help.felt` keys exist in en, hi and gu (`frontend/src/i18n/index.ts`). `help.felt` is in `HELP_I18N_KEYS` (`frontend/src/core/help.ts`). The 22 matching rows are in `docs/user-test/translation-review.csv`.
- Position words go through `t()` (`commands.ts:698-718`), so hi and gu do not get English direction words.
- Sample scenes: the triangle sides are 153-255 px at 340 px wide, the sine curve spans x 0.1-0.9, and the bars are 0.15 wide. None of the samples hits H1 or H2.
- No unfinished code was found in the diff: no TODOs or stubs in the new code.
