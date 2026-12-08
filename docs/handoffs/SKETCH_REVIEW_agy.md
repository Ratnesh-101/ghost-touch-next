# Sound Sketch ("Hear the shape") — Independent Bug Hunt

Review-only pass over `frontend/src/core/sketch.ts`, `frontend/src/flow/sketch.ts`, `frontend/src/drivers/sketchPlayer.ts`, `frontend/src/screens/Explore.tsx`, `frontend/src/flow/commands.ts`, `frontend/src/i18n/index.ts`, and `frontend/public/samples/{triangle,sine,barchart}.json`.

---

## Findings

### 1. [Medium] Narrow bars can be skipped by the 40 ms tone grid while still clicking
- **Location:** `frontend/src/core/sketch.ts:258-278` (with `barPass` at `frontend/src/core/sketch.ts:222-243`)
- **Concrete input:** A `bar_chart` spanning `[0.1, 0.9]` (`total = 0.8`) with a narrow bar `x0 = 0.500, x1 = 0.505, y_top = 0.2`. `steps = 3600 / 40 = 90`, so each sample step in `x` is `0.8 / 90 ≈ 0.0089`. The samples land around `0.491` and `0.500` or `0.4956` and `0.5044`—for `x0 = 0.497, x1 = 0.503`, both adjacent samples miss `[0.497, 0.503]`, so `yAt(x)` returns `null` (silence) across the bar even though `clicks` still emits a click at `0.500`.
- **Suggested fix:** In `schedule()`, ensure every bar's centre `x` (or `[lo, hi]` interval) is sampled, or for `bar_chart` emit the bar's `tone` event at its `lo` edge and `silence` at its `hi` edge directly rather than relying only on the uniform `stepMs` grid.

### 2. [Medium] Vertical edges in closed geometry take 0 ms and jump instantaneously
- **Location:** `frontend/src/core/sketch.ts:121-144, 194-196`
- **Concrete input:** `frontend/public/samples/triangle.json` (`A=(0.25,0.25), B=(0.7,0.85), C=(0.25,0.85)`) or a rectangle `A=(0.2,0.2), B=(0.8,0.2), C=(0.8,0.8), D=(0.2,0.8)`. Because `schedule()` advances time linearly in `x`, pass 1 traces `A->B` (`0.25 -> 0.7`) and pass 2 traces `B->C` (`0.7 -> 0.25`), ending at `C (0.25, 0.85)`. The vertical edge `CA` has `dx = 0`, so it takes 0 ms and is never swept; for a rectangle, both vertical sides are skipped with instantaneous pitch jumps between top and bottom at `x = 0.8` and `x = 0.2`.
- **Suggested fix:** Either document this explicitly as an `x`-sweep limitation, or add a brief vertical transition / glissando at `minX` and `maxX` when `Math.abs(bottom - top) > SKETCH.closedEps`.

### 3. [Medium] Disconnected points / polyline-only geometry skew width and corner count
- **Location:** `frontend/src/core/sketch.ts:146-173, 196` and `frontend/src/flow/sketch.ts:13-14`
- **Concrete input:**
  1. A `geometry` scene whose outline is defined in `polylines` (e.g. a triangle polyline `[[0.2,0.8],[0.5,0.2],[0.8,0.8],[0.2,0.8]]`) with `points: []`: `buildSketch` succeeds and plays the shape, but `summary` is `{ kind: 'corners', n: 0 }` and no corner clicks are emitted.
  2. A `geometry` scene with a segment `x: 0.2..0.5` and an unused/isolated point at `x = 0.9`: `minX..maxX` stretches to `0.2..0.9`, leaving silence from `0.5` to `0.9`, while `corners` counts the isolated point.
- **Suggested fix:** Compute `minX`/`maxX` from `edges` only (not unreferenced `corners`), and if `scene.points` is empty on a `geometry` scene with `polylines`, either derive corners from polyline vertices or omit the `0 corners` count.

### 4. [Medium] Finger already on canvas (`pointermove`) or TalkBack focus (`onFocus`) does not cancel a running Sound Sketch
- **Location:** `frontend/src/screens/Explore.tsx:1352-1377` (`isSketching` effect), `frontend/src/screens/Explore.tsx:3114` (`handlePointerMove`), `frontend/src/screens/Explore.tsx:3426` (`handleFeatureFocus`)
- **Concrete input:**
  1. User holds a finger on the canvas, triggers `"hear the shape"` via voice (or `handleVoiceAsk` completes and clears `askActive.current`), and then slides the finger without lifting (`pointermove`, no new `pointerdown`). `handlePointerMove` runs `applyMoveResult`—playing `setTone`, vibration, and `drivers.speech.speak`—on top of `playSketch`'s `setGuideTone` and `playClick`.
  2. With TalkBack, swiping focus to an element in `renderA11yTree()` fires `onFocus` (`handleFeatureFocus`) without `pointerdown`/`keydown`/`click`, playing `setTone` and `speak` over the active sketch.
- **Suggested fix:** Call `stopSketch()` at the top of `handlePointerMove` (outside `drawActiveRef.current` or before audio/speech) and `handleFeatureFocus`.

### 5. [Medium] `liftSpeechQuietTimer` can cut off `"Hear the shape is not available"` / `"Draw it back"` spoken by `startSketch()`
- **Location:** `frontend/src/screens/Explore.tsx:1299-1311` (`startSketch`) and `frontend/src/screens/Explore.tsx:3397-3409` (`liftSpeechQuietTimer`)
- **Concrete input:** User lifts their finger from the canvas (arming the 300 ms `liftSpeechQuietTimer` that calls `drivers.speech.stopSpeaking?.()`), and within 300 ms activates Sound Sketch on an unavailable/draw-mode scene (e.g. via voice `"hear the shape"`). `startSketch()` calls `speakSketchLine(t('sketch.unavailable'))` immediately, and ~300 ms later the pending `liftSpeechQuietTimer` fires and silences the announcement mid-sentence.
- **Suggested fix:** Call `clearLiftSpeechQuietTimer()` at the start of `startSketch()` (just as `handlePointerDown` does).

### 6. [Low] Multi-curve `function_graph`: unsorted order, unjoined split curves, and zero-width polyline edge case
- **Location:** `frontend/src/core/sketch.ts:199-220, 258-274, 310-317`
- **Concrete input:**
  1. A `function_graph` with `polylines` listed right-to-left (`[0.6..0.9]` then `[0.1..0.4]`), or one curve split into two polylines (`[0.1..0.5]` and `[0.5..0.9]`): `graphPasses` plays them in array order with a `curveGapMs` silence between split pieces, and if `findLandmarks` marks `lowConfidence.peak` true, the fallback `{ kind: 'curves', n: passes.length }` counts `2 curves` for a single split curve.
  2. A `function_graph` with two polylines where one is vertical (`[[0.5, 0.2], [0.5, 0.8]]`, `w = 0`) and the other has `w > 0`: `schedule()` computes `dur = 0, steps = 1` and emits two `tone` events and a `silence` event all at the exact same timestamp `t0`.
- **Suggested fix:** Reuse `chains()` (or sort `passes` by `from`) in `graphPasses`, and skip zero-width passes (`w <= 0`) when other passes exist so they don't emit zero-duration `tone`/`silence` pairs at `t0`.

### 7. [Low] Overlapping bars hide the second bar in the overlap
- **Location:** `frontend/src/core/sketch.ts:232-235`
- **Concrete input:** Two bars with `x0: 0.1, x1: 0.4, y_top: 0.3` and `x0: 0.3, x1: 0.6, y_top: 0.7`. For `x` in `[0.3, 0.4]`, `bars.find((b) => x >= b.lo && x <= b.hi)` always returns the first bar.
- **Suggested fix:** Acceptable for standard non-overlapping bar charts; if overlapping bars are possible, pick the bar whose centre `(lo + hi) / 2` is closest to `x`.

### 8. [Low] `isRaw` prop flip or `handleCorrectClick` does not explicitly call `stopSketch()`
- **Location:** `frontend/src/screens/Explore.tsx:892-896, 951-954`
- **Concrete input:** If `Explore` remains mounted while `isRaw` changes from `false` to `true` (same `scene` reference), `sketch` becomes `{ status: 'unavailable' }` and the button disappears, but the `useEffect` at line 892 only checks `prevSceneRef.current !== scene` and does not stop an active sketch. Similarly `handleCorrectClick` (`Explore.tsx:951-954`) relies on `Explore` unmounting to stop playback.
- **Suggested fix:** Call `stopSketch()` in `handleCorrectClick` and in a `useEffect` when `sketch.status !== 'ok'`.

---

## Checked & Fine

- **Empty, unknown, narrow, and Raw Mode scenes (`frontend/src/core/sketch.ts:301-330`):** Empty `geometry` / `function_graph` / `bar_chart` scenes, `kind: 'unknown'`, `opts.raw === true`, and scenes narrower than `SKETCH.minSpan` (`0.02`) all return `{ status: 'unavailable' }`, and the button is hidden (`Explore.tsx:3768`).
- **Bar charts with zero or negative values (`frontend/src/core/sketch.ts:222-243`):** `y_top` is clamped to `[0, 1]` and mapped via `pitchForY`, which matches the drawn bar top on screen (lower pitch for lower bars).
- **Sample scenes (`frontend/public/samples/triangle.json`, `sine.json`, `barchart.json`):**
  - `triangle.json`: 2 passes (top `A->B`, bottom `B->C`), 3 clicks (`A`, `B`, `C`), summary `3 corners` (aside from the 0 ms vertical side `CA` noted in Finding 2).
  - `sine.json`: 1 pass, 1 peak (`x = 0.302`), summary `1 peak.`
  - `barchart.json`: 1 pass, 4 bars with silence in gaps, 4 clicks, summary `4 bars`.
- **Stale timers & late speech in `sketchPlayer.ts` (`frontend/src/drivers/sketchPlayer.ts:16-56`):** `stop()` clears all `setTimeout` IDs in `timers`, sets `stopped = true`, and calls `audio.setGuideTone?.(null)`. `run()` checks `if (stopped) return;`, so no late tone, click, or `onSummary()` speech can fire after `stop()` or unmount (`Explore.tsx:1380-1386`).
- **Cancellation on touch, Ask/listening, leaving screen, tab hidden, mode changes, double press (`Explore.tsx`):**
  - Canvas/control `pointerdown`, `keydown`, `click` (capture phase), `visibilitychange` (hidden), and `window.blur` cancel playback (`Explore.tsx:1352-1377`, `2407`, `2437`).
  - `handleVoiceAsk` (`1699`), `handleTextSubmit` (`1864`), `teardownForLeave` (`1064`), `subscribeBack` (`2365`), `startGuide` (`1033`), `handleStartHunt` (`1169`), `handleStartWalk` (`1185`), and `startDrawBack` (`1426`) all call `stopSketch()`.
  - `startSketch()` calls `drivers.speech.stopSpeaking?.()` before playing (`1325`), preventing playback over ongoing TTS.
  - Double-pressing the button stops playback and speaks `t('sketch.stopped')` (`1341-1347`).
- **Voice / typed phrases (`frontend/src/flow/commands.ts:384`, `frontend/src/i18n/index.ts`):** `sketchPhrases().map(normalizeInput).includes(norm)` matches only the full normalized utterance in English (`hear the shape`, `play the shape`, `sound sketch`, `hear the diagram`), Hindi (`आकार सुनें`, `आकार सुनाओ`, `आकार सुनो`, `साउंड स्केच`), and Gujarati (`આકાર સાંભળો`, `આકાર સંભળાવો`, `સાઉન્ડ સ્કેચ`), so normal Ask questions containing words like `"shape"` / `"आकार"` / `"આકાર"` are not swallowed.
