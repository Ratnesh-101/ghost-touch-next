# Revise from Memory — Independent Bug Hunt Review

Scope reviewed (read-only, no tests or builds run):
- `frontend/src/core/revise.ts`
- `frontend/src/flow/revise.ts`
- `frontend/src/drivers/reviseStore.ts`
- `frontend/src/screens/Revise.tsx`
- `frontend/src/styles/revise.css`
- `frontend/src/App.tsx`, `frontend/src/screens/SavedDiagrams.tsx`, `frontend/src/drivers/navigation.ts`, `frontend/src/core/savedDiagrams.ts`, `frontend/src/i18n/index.ts`, `frontend/src/api/scene.ts`, `frontend/src/drivers/storage.ts`, `frontend/src/components/HomeLogo.tsx`

---

## Findings

### 1. [High] Practice-mode rotation repeats the same question on 2-question diagrams
- **Location:** `frontend/src/flow/revise.ts:116-126` (`pickQuestionForDiagram`), `frontend/src/screens/Revise.tsx:1009-1019` (`handleNext`)
- **Triggering input:** Enter "Practise anyway" mode with `SAMPLE_SINE` (which generates 2 questions: `curve-highest` at index 0, `curve-lowest` at index 1), starting at box 1.
  1. Round 0 (`practiceRoundRef = 0`): `index = Math.abs(1 - 1 + 0) % 2 = 0` → asks `curve-highest`.
  2. Student answers correctly → `recordAnswer` promotes `SAMPLE_SINE` to box 2 (`Revise.tsx:956-964`).
  3. Next round (`practiceRoundRef` increments to `1`): `handleNext` calls `pickQuestionForDiagram(nextDiagram, reviseStateRef.current, 1)` → `index = Math.abs(2 - 1 + 1) % 2 = 0` → asks `curve-highest` again.
  - Every subsequent correct round increments both `box` (+1) and `roundOffset` (+1), advancing the index by +2 (`mod 2 ≡ 0`), so `curve-lowest` is never asked until box 5 is reached. On a 3-question diagram like `SAMPLE_TRIANGLE`, answering right advances by +2 (`0 → 2 → 1`), and getting a question wrong can jump backwards onto the same question.
- **Suggested fix:** In practice mode, rotate solely by `practiceRoundRef.current % questions.length` (or pass a `box`-independent index helper), reserving box-based rotation for due mode where `roundOffset` is `0`.

---

### 2. [Medium] English spoken and visible diagram kind exposes raw snake_case schema slugs (`bar_chart`, `function_graph`)
- **Location:** `frontend/src/screens/Revise.tsx:529-535,994-995`, `frontend/src/core/savedDiagrams.ts:44-76` (`savedKindName`)
- **Triggering input:** Start Revise in English (`lang === 'en'`) with `SAMPLE_BARCHART` or `SAMPLE_SINE` saved. `savedKindName(diagram.scene, 'en')` looks up `'en'` in `KIND_NAMES` (which only defines `'hi'` and `'gu'`), falls back to `scene.kind`, and returns `'bar_chart'` or `'function_graph'`. `startQuestion` and `handleRepeatQuestion` display and speak `"Diagram: bar_chart."` / `"Diagram: function_graph."`.
- **Suggested fix:** Use `localizedSceneKind(diagram.scene.kind)` from `frontend/src/flow/navigation.ts` in `Revise.tsx:529` and `Revise.tsx:994` (which uses `t('kind.bar_chart')` → `"Bar chart"`, `t('kind.function_graph')` → `"Function graph"`, `t('kind.geometry')` → `"Geometry diagram"`, etc., without altering `savedTitle` in `core/savedDiagrams.ts`).

---

### 3. [Medium] System Back / TalkBack Back from Revise does not stop speech in progress (and skips Back earcon)
- **Location:** `frontend/src/screens/Revise.tsx:359-390,664-682`, `frontend/src/App.tsx:632-636`
- **Triggering input:** While Revise is speaking a multi-sentence line (for example, `revise.wrongRightAngle` + `revise.feelAnswerHint`, or `revise.emptySaved`), press Android system Back, browser Back, or perform TalkBack Back.
  - `App.tsx:633-635` invokes `setView({ screen: 'saved' })` directly, bypassing `Revise.tsx`'s `handleExit`.
  - `Revise.tsx`'s unmount cleanup (`Revise.tsx:667`) calls `stopAllFeedback()` rather than `stopAllSoundAndSpeech()`, so `drivers.speech.stopSpeaking?.()` is never called. Speech continues playing after leaving Revise until `SavedDiagrams`'s async `diagramStore.list()` completes and interrupts it (or longer if `diagramStore.list()` is slow or fails). No `'back'` earcon plays either.
- **Suggested fix:** Call `stopAllSoundAndSpeech()` in `Revise.tsx:667` on unmount, and call `drivers.audio.playEarcon?.('back')` in `App.tsx:633-635` inside `onReviseBack`.

---

### 4. [Medium] Corrupt or read-only `localStorage` defeats `LocalStorageReviseStore`'s session fallback
- **Location:** `frontend/src/drivers/reviseStore.ts:71-94`, `frontend/src/drivers/storage.ts:20-28`
- **Triggering input:**
  1. `localStorage.getItem('gt_revise_state')` returns corrupt JSON (e.g. `"{bad"`) while `localStorage.setItem` throws `SecurityError` or `QuotaExceededError` (`safeSet` catches and swallows all errors). Student answers a question → `save(nextState)` updates `this.fallback` and `safeSet` silently fails → next `load()` in the same session sees `raw !== null`, fails `JSON.parse(raw)` at line 77, and returns `emptyReviseState()` at line 82, discarding `this.fallback`.
  2. `localStorage` already contains older valid JSON (`{ version: 1, boxes: { a: ... } }`) and `setItem` becomes blocked/quota-full. `save(newState)` updates `this.fallback`, `safeSet` silently fails, and the next `load()` (e.g. exiting to Saved and re-entering Revise) reads the stale `localStorage` string and overwrites `this.fallback` at line 79 with the stale state.
- **Suggested fix:** Have `save` track whether persistence succeeded (or verify `safeGet(this.storageKey)` / return a boolean from `safeSet`) so `load()` falls back to `this.fallback` whenever a write has failed in the current session, and return `this.fallback` in the `JSON.parse` catch block.

---

### 5. [Medium] Unsuppressed canvas `aria-label` and immediate `focus()` calls collide with Web Speech under TalkBack
- **Location:** `frontend/src/screens/Revise.tsx:977-986,1021-1022,1048-1049,1072-1073,1130`
- **Triggering input:** With TalkBack active and `drivers.speech.canSpeak === true`:
  - Submitting an answer calls `say(...)` (`Revise.tsx:978,981`) and immediately schedules `setTimeout(() => nextBtnRef.current?.focus(), 0)` (`Revise.tsx:984-986`), causing TalkBack to announce `"Next, button"` over the feedback utterance.
  - Pressing `Next` or `Practise anyway` calls `startQuestion(...)` (which calls `say(...)`) and immediately schedules `setTimeout(() => canvasRef.current?.focus(), 0)` (`Revise.tsx:1022,1049,1073`). Unlike `Explore.tsx:276-296` (`resolveCanvasAriaLabel`), `Revise.tsx:1130` always sets `aria-label={t('revise.canvasLabel')}` even when `canSpeak` is `true`, causing TalkBack to speak the full canvas instruction over the question prompt.
- **Suggested fix:** Suppress `<canvas aria-label>` when `drivers.speech.canSpeak` is `true` (matching `Explore.tsx`'s `shouldSuppressCanvasAriaLabel`), and avoid stealing focus into `canvasRef`/`nextBtnRef` immediately on top of `speech.speak` when `canSpeak` is `true`.

---

### 6. [Low] `HomeLogo` on Revise announces "Home: take a photo or try a sample" but navigates to Saved Diagrams
- **Location:** `frontend/src/screens/Revise.tsx:1088`, `frontend/src/components/HomeLogo.tsx:13`
- **Triggering input:** Activate the top-left `HomeLogo` button (`data-testid="home-logo"`, `aria-label={t('explore.home')}` = `"Home: take a photo or try a sample"`). `onHome={handleExit}` executes `handleReviseBack()`, returning to `SavedDiagrams` instead of `Capture`.
- **Suggested fix:** Either navigate to `Capture` when `HomeLogo` is activated (popping both `revise` and `saved` history entries, matching `leaveCorrectAndExploreEntries`) or omit `onHome` on `Revise` so the mark is decorative.

---

### 7. [Low] Duplicate overlay status reading, missing `StatusText` mirror on `"Here it is."`, and incomplete `done` fallback
- **Location:** `frontend/src/screens/Revise.tsx:795,1041-1047,1104-1106,1137-1142`
- **Triggering inputs:**
  1. In any non-interactive phase (`loading`, `error`, `empty-saved`, `empty-quizzable`, `nothing-due`, `done`), `statusMessage` appears both in `<StatusText>` (`Revise.tsx:1105`) and in `<p className="gt-revise__overlay-text">{statusMessage}</p>` (`Revise.tsx:1140`), so a screen-reader user swiping through the page hears the same message twice.
  2. In `feedback` phase, touching the correct answer calls `drivers.speech.speak(t('revise.hereItIs'), lang)` (`Revise.tsx:795`) without calling `setStatusMessage(...)`, so when `drivers.speech.canSpeak` is `false`, `StatusText`'s `aria-live="polite"` region never outputs `"Here it is."`.
  3. In `handleNext` (`Revise.tsx:1042-1047`), if `pickQuestionForDiagram` returns `null`, `phase` switches to `'done'` without clearing `currentDiagramRef`/`currentQuestionRef`, redrawing a blank canvas, or focusing `practiceBtnRef` (unlike lines 1029-1037).
- **Suggested fix:** Put `aria-hidden="true"` on `.gt-revise__overlay-text`, call `say(t('revise.hereItIs'))` (or `setStatusMessage`) when feeling the answer in `feedback`, and unify the `done` transition in `handleNext`.

---

### 8. [Low] Fallback haptic visual pulse ring renders an empty `<div>` with zero dimensions
- **Location:** `frontend/src/screens/Revise.tsx:1110-1122`, `frontend/src/styles/global.css:1662-1699`
- **Triggering input:** On a browser without `navigator.vibrate` (`FallbackHapticDriver`), drag onto a line or corner during `question` or `feedback`. `Revise.tsx:1110-1122` renders `<div className="gt-explore__pulse-ring ..." />` with no child `.gt-explore__ring--outer` / `.gt-explore__ring--inner` spans (unlike `Explore.tsx:3704-3707`), so nothing is visible.
- **Suggested fix:** Render the `.gt-explore__ring--outer` and (for `'corner'`) `.gt-explore__ring--inner` child `<span>` elements inside the pulse `<div>`.

---

### 9. [Low] Fixed-height footer buttons and 3-line status clamp can clip verbose translations / 200% font scale
- **Location:** `frontend/src/styles/revise.css:50-78,141-170`
- **Triggering input:** Set language to Hindi or Gujarati (or increase browser font size to 200%) on a 360 px wide screen during `feedback` with a wrong answer (e.g. `revise.wrongRightAngle` + `revise.feelAnswerHint`) or during `question` with 3 footer buttons (`This is my answer`, `Repeat question`, `Stop`). `.gt-revise__status-card` (`height: 5.5rem; overflow: hidden;` + `-webkit-line-clamp: 3`) clips text beyond 3 lines, and `.gt-revise__footer` (`height: 64px`) can clip wrapped button labels. (Canvas box dimensions remain unaffected.)
- **Suggested fix:** Keep `min-height: 64px` / allow controlled button line-height or slightly smaller horizontal padding, and verify 3-line truncation in `hi`/`gu` at 360 px (or add a "Read all" sheet like `Explore` if feedback is clipped).

---

### 10. [Low] Minor edge cases in hash navigation and strict-question geometry/bar guards
- **Location:** `frontend/src/drivers/navigation.ts:211-230`, `frontend/src/core/revise.ts:364-368,466-467`
- **Triggering inputs:**
  1. In `navigation.ts:215-225`, `onReviseBack` does not ignore `popstate` events with a non-empty `window.location.hash` (unlike `onCaptureBack` at `navigation.ts:333-334`). Navigating to `#/debug` or `#/teach` while on Revise triggers `onReviseBack` and switches `App`'s underlying `view` to `'saved'`.
  2. In `core/revise.ts:364-368`, `MIN_POINT_SEPARATION = 0.02` (~6 px on a 300 px canvas) is smaller than `DEFAULT_RADII.vertex = 22` CSS px (~0.073 normalized), so two vertices 0.03–0.06 apart pass `overlapsAnother` even though their touch hit radii overlap.
  3. In `core/revise.ts:466-467`, `isStrictExtremeBar` allows a competing bar's drawn height to exceed `winnerH` by up to `BAR_HEIGHT_CONTRADICTION_EPS` (`0.02`), so bars drawn at identical height (or slightly taller on a lower-value bar) can still generate `tallestBar` / `shortestBar` if values differ by >5%.

---

## What Is Fine

- **Sample scene questions and grading (`SAMPLE_TRIANGLE`, `SAMPLE_BARCHART`, `SAMPLE_SINE`):**
  - `SAMPLE_TRIANGLE` yields `right-angle:C`, `corner:A`, `corner:B` unambiguously (`C` has printed `90°`; `A` and `B` are ~37° and ~53°, well outside `RIGHT_ANGLE_NEAR_TOL_DEG`).
  - `SAMPLE_BARCHART` yields `tallest-bar:q4`, `shortest-bar:q1`, `bar:q2` with strict value separation (`32 > 25 > 18 > 10`) and matching drawn heights; both `bar` interior and `bar-edge` touches grade as matching.
  - `SAMPLE_SINE` yields `curve-highest` at `(0.302, 0.2)` and `curve-lowest` at `(0.698, 0.8)` and skips `curve-zero` because there are 3 zeros.
  - Raw scenes (`opts.raw`, `kind === 'unknown'`, `raw_*` element IDs), `ink_check: 'mismatch'`, and `verifyScene === 'disagree'` scenes are cleanly excluded (`makeQuestions` returns `[]`).
- **Answer secrecy during `question` phase:**
  - `renderBlankScene` (`Revise.tsx:140-255`) draws no point/bar/curve labels or values; `renderHighlightElement` runs only when `phaseRef.current === 'feedback'`.
  - `nonSpeechEffects` (`flow/revise.ts:54-56`) strips all `speak` and `speakKey` effects on every move and lift (`Revise.tsx:762,913,935`), and `axisCrossings`, `centreCheck.speakCentre`, and `pageEdge` are never spoken. No accessible feature tree is rendered over the canvas.
- **Accidental submission & pointer safety:**
  - `handleSubmitAnswer` rejects empty feels (`lastFeltTargetRef.current === null` → speaks `revise.nothingFelt`), guards `leavingRef.current || phaseRef.current !== 'question'`, and `startQuestion` resets `lastFeltTargetRef.current = null`.
  - `handleNext` / `handlePracticeAnyway` call `stopAllFeedback()` so any finger still held from the previous phase is ignored until lifted and placed again (`primaryPointerId.current = null`).
- **Leitner core scheduling (`core/revise.ts:148-318`):**
  - `LEITNER_INTERVAL_DAYS = [1, 2, 4, 8, 16]`, promotion `min(MAX_BOX, prevBox + 1)`, wrong-answer reset to `MIN_BOX`, `listDue`/`pickDue` priority ordering (unreviewed → lower box → earlier `dueAt` → older `createdAt` → `id`), `sanitizeReviseState`, and `pruneReviseState` (including deletion cleanup in `SavedDiagrams.tsx:142`) are sound and prototype-pollution safe (`UNSAFE_KEYS`, `hasOwnProperty`).
- **Canvas size stability across all 8 phases:**
  - `revise.css` fixes `.gt-revise__status-card` (`5.5rem`) and `.gt-revise__footer` (`64px`) and mounts `.gt-revise__overlay` with `position: absolute; inset: 0` inside `.gt-revise__canvas-container` (`flex: 1 1 0`), so `<canvas>` never changes CSS size or position between `loading`, `error`, `empty-saved`, `empty-quizzable`, `nothing-due`, `question`, `feedback`, and `done`. `reconcileCanvasBox` prevents DPR feedback loops.
- **i18n coverage (`frontend/src/i18n/index.ts`):**
  - All `revise.*` keys used by `core/revise.ts`, `flow/revise.ts`, `Revise.tsx`, and `SavedDiagrams.tsx` are present in `en`, `hi`, and `gu` with matching interpolation placeholders (`{title}`, `{label}`, `{pos}`).
- **Timer / audio / haptic cleanup on unmount, blur, visibilitychange, and on-screen exit:**
  - `keepAliveTimer`, `pulseTimer`, `rafId`, `audio.setTone(null)`, `audio.setGuideTone?.(null)`, `haptics.stop()`, `FallbackHapticDriver.onPulse`, `ResizeObserver`, and window/document listeners are properly cleaned up.
