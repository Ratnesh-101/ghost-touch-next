# DB-B: Draw It Back, commands, i18n and Explore UI (agy)

FILES: frontend/src/flow/drawBack.ts, frontend/src/flow/commands.ts, frontend/src/i18n/index.ts, frontend/src/screens/Explore.tsx, frontend/tests/drawBack.flow.test.ts, frontend/tests/explore.drawBack.test.tsx

Branch `draw-it-back` in . Edit ONLY the files above. Never edit `frontend/src/core/drawBack.ts`: DB-A owns it and writes it in parallel. Code against the API below; if the file is not there yet, wait for it before you run tsc. Do not commit, push or switch branch. Never open `.env*`. No `.kiro/` edits, no new dependency. Do not touch `App.tsx` or `flow/navigation.ts`: the ink-witness branch edits them. Do not weaken or edit any existing test. You may only edit files and run `cd frontend && npx tsc --noEmit` and `npm test`.

Hard rules:
- No new vibration pattern, no `haptics.vibrate` call, no change to any haptic value. Use only the existing `drivers.audio.setTone`, `pitchForY` from `core/pitch` and the existing earcons ('start', 'success', 'error', 'back').
- The canvas element must not change size or attributes.
- Every state change is spoken. Targets are at least 48 px. The student can finish and cancel without sight. System Back is safe.

## Core API (from DB-A, `core/drawBack.ts`)
```ts
type Pt = { x: number; y: number }; type Stroke = readonly Pt[];
gradeDrawing(scene, strokes: readonly Stroke[], opts?: { raw?: boolean }): DrawBackVerdict
canDrawBack(scene, opts?: { raw?: boolean }): DrawBackVerdict | null   // null = can start; else a 'refused' verdict
drawBackLines(v): { key: string; params: Record<string, string> }[]    // params.dir is 'up'|'down'|'left'|'right'
// DrawBackVerdict.status: 'refused' | 'empty' | 'unsure' | 'graded'
```

## Step 1: failing tests first
Write both test files, run `npm test` and confirm they fail. Then implement.

`tests/drawBack.flow.test.ts`:
- `parseExploreCommand` returns `draw_back` for "draw it back", "Draw it back.", "draw back", "draw from memory", "वापस बनाओ", "याद से बनाओ", "પાછું દોરો", "યાદથી દોરો".
- With `{ isDrawActive: true }`: "done" and "हो गया" give `draw_done`; "cancel", "stop" and "रद्द करो" give `draw_cancel`.
- With `isDrawActive` not set: "done" does not give `draw_done`, and "stop" still gives what it gives today.
- Questions like "how long is AB" and "where am I" parse as before.
- Every `drawBack.*` key exists in en, hi and gu, with the same `{placeholders}` in each language.
- `drawBackSpeech` with a misplaced-corner verdict gives "Corner C should be further left." in en. With 'hi' set it gives no `{` and no English direction word.

`tests/explore.drawBack.test.tsx`: copy the render, mock and driver setup from an existing Explore test (for example `explore.helpButton.test.tsx`), on a triangle scene.
1. Type or submit "draw it back" through the path other tests use (the Ask text box goes through `runLocalCommand`). The speech mock receives `t('drawBack.start')`. The canvas `width`, `height` and `style` attributes are identical before and after. The Done and Cancel buttons have accessible names, and their computed `minHeight`/`minWidth` is at least 48 px (follow `a11y.targets.test.ts`).
2. In draw mode, use the test's pointer helpers to send pointerdown, move and up along the three sides in canvas coordinates, then press Done. Speech contains `t('drawBack.noBigErrors')` and `t('drawBack.restored')`, and draw mode ends (the Done button is gone). `navigator.vibrate` (or the haptics mock) was **not** called during the drawing.
3. Press Cancel instead: speech contains `t('drawBack.cancelled')`, and the scene and exploring work again.
4. Fire the system Back the way `explore.backRow.test.ts` or the guide Back test does: it cancels drawing, stays on Explore and does not call `onBack`. A second Back leaves as before.
5. Press Done with no ink: speech is `t('drawBack.empty')` and draw mode stays.
6. A bars scene: "draw it back" speaks `t('drawBack.unsupported')` and does not enter draw mode. A triangle with `ink_check: 'mismatch'` (cast) speaks `t('drawBack.refuseInk')`.
7. A second finger down during drawing does not start Ask, a long press or the two-finger back.

## Step 2: implementation

### `flow/drawBack.ts` (new, pure flow: no React and no browser API)
```ts
import { drawBackLines, type DrawBackVerdict } from '../core/drawBack';
import { SUPPORTED_LANGS, t, tables, tf } from '../i18n';
import { joinAnnouncements } from './explore';
export function drawBackSpeech(v: DrawBackVerdict): string  // each line: tf(key, {...params, dir: t(`drawBack.dir.${params.dir}`) when dir set}); joined with joinAnnouncements
export function drawBackPhrases(key: 'drawBack.phrases' | 'drawBack.donePhrases' | 'drawBack.cancelPhrases'): string[] // split by ',' over all SUPPORTED_LANGS, like walkPhrases()
```

### `flow/commands.ts`
- Add `'draw_back' | 'draw_done' | 'draw_cancel'` to `CommandType`. Add `isDrawActive?: boolean` to the options object of `parseExploreCommand` (keep the boolean overload).
- At the very top of `parseExploreCommand`, before walk:
  - `norm = normalizeInput(transcript)`.
  - If `isDrawActive`: if `norm` equals a normalized done phrase, return `draw_done`; if it equals a cancel phrase, return `draw_cancel`.
  - If `norm` equals a normalized draw-back phrase, or contains one as whole words (`(' ' + norm + ' ').includes(' ' + p + ' ')`), return `draw_back`.
- `executeExploreCommand` must not crash on the new types: return `{ speech: '' }`. Explore handles them before it calls execute.

### `i18n/index.ts`: ONE contiguous block per language
Put each block right after that table's last `'walk.hunt.*'` key (not at the end of the table, where the ink-witness keys will go). Open it with `// Draw It Back`. Keys:

| key | en | hi | gu |
|---|---|---|---|
| drawBack.phrases | draw it back, draw back, draw from memory | वापस बनाओ, याद से बनाओ, ड्रॉ इट बैक | પાછું દોરો, યાદથી દોરો, ડ્રો ઇટ બેક |
| drawBack.donePhrases | done, finished, check it | हो गया, बस, जाँचो | થઈ ગયું, બસ, તપાસો |
| drawBack.cancelPhrases | cancel, stop | रद्द करो, रुको | રદ કરો, રોકો |
| drawBack.start | Draw it back. The diagram is hidden. Draw it from memory with one finger. Tap Done at the bottom when you finish, or Cancel. Back also cancels. | याद से बनाइए। चित्र छिपा दिया गया है। एक उंगली से इसे याद से बनाइए। पूरा होने पर नीचे Done दबाइए, या Cancel। Back से भी रद्द होगा। | યાદથી દોરો. આકૃતિ છુપાવી દીધી છે. એક આંગળીથી તેને યાદથી દોરો. પૂરું થાય ત્યારે નીચે Done દબાવો, અથવા Cancel. Back થી પણ રદ થશે. |
| drawBack.done | Done | हो गया | થઈ ગયું |
| drawBack.cancel | Cancel | रद्द करें | રદ કરો |
| drawBack.cancelled | Drawing cancelled. The diagram is back. | ड्रॉइंग रद्द हुई। चित्र वापस आ गया है। | દોરવાનું રદ થયું. આકૃતિ પાછી આવી ગઈ છે. |
| drawBack.restored | The diagram is back. | चित्र वापस आ गया है। | આકૃતિ પાછી આવી ગઈ છે. |
| drawBack.empty | I did not feel enough drawing. Draw again, or tap Cancel. | मुझे काफ़ी ड्रॉइंग नहीं मिली। फिर से बनाइए, या Cancel दबाइए। | મને પૂરતું દોરેલું ન મળ્યું. ફરી દોરો, અથવા Cancel દબાવો. |
| drawBack.unsure | Not sure. Your drawing is hard to match. Explore again and try once more. | पक्का नहीं। आपकी ड्रॉइंग मिलाना मुश्किल है। फिर से छूकर देखिए और दोबारा कोशिश कीजिए। | ખાતરી નથી. તમારું દોરેલું મેળવવું મુશ્કેલ છે. ફરી સ્પર્શ કરીને જુઓ અને ફરી પ્રયત્ન કરો. |
| drawBack.unsupported | Draw it back works for shapes with corners and for graphs. | याद से बनाना कोनों वाली आकृतियों और ग्राफ़ के लिए है। | યાદથી દોરવું ખૂણાવાળા આકારો અને ગ્રાફ માટે છે. |
| drawBack.refuseInk | This curve may not match the page, so I will not check your drawing. | यह वक्र शायद पेज से मेल न खाए, इसलिए मैं आपकी ड्रॉइंग नहीं जाँचूँगा। | આ વક્ર કદાચ પાના સાથે મેળ ન ખાય, તેથી હું તમારું દોરેલું નહીં તપાસું. |
| drawBack.cornersMatch | Corners: {n}, same as the diagram. | कोने: {n}, चित्र जितने ही। | ખૂણા: {n}, આકૃતિ જેટલા જ. |
| drawBack.peaksMatch | Peaks: {n}, same as the graph. | शिखर: {n}, ग्राफ़ जितने ही। | શિખર: {n}, ગ્રાફ જેટલા જ. |
| drawBack.cornerCount | Corners you drew: {got}. Corners in the diagram: {expected}. | आपके बनाए कोने: {got}। चित्र में कोने: {expected}। | તમે દોરેલા ખૂણા: {got}. આકૃતિમાં ખૂણા: {expected}. |
| drawBack.peakCount | Peaks you drew: {got}. Peaks in the graph: {expected}. | आपके बनाए शिखर: {got}। ग्राफ़ में शिखर: {expected}। | તમે દોરેલા શિખર: {got}. ગ્રાફમાં શિખર: {expected}. |
| drawBack.misplaced | Corner {name} should be further {dir}. | कोना {name} और {dir} होना चाहिए। | ખૂણો {name} હજી {dir} હોવો જોઈએ. |
| drawBack.misplacedUnnamed | One corner should be further {dir}. | एक कोना और {dir} होना चाहिए। | એક ખૂણો હજી {dir} હોવો જોઈએ. |
| drawBack.noBigErrors | No big errors. | कोई बड़ी गलती नहीं। | કોઈ મોટી ભૂલ નથી. |
| drawBack.dir.up / .down / .left / .right | up / down / left / right | ऊपर / नीचे / बाएँ / दाएँ | ઉપર / નીચે / ડાબે / જમણે |

If an existing i18n test requires each key to be in a translation-review list or similar, report it. Do not edit that test.

### `screens/Explore.tsx` (surgical, keep everything else as it is)
- State: `const [drawActive, setDrawActive] = useState(false)`, `drawActiveRef`, and `strokesRef = useRef<Pt[][]>([])` (points in **norm** coordinates via `toNorm(coords, viewportRef.current)`).
- `startDrawBack()`: `const refused = canDrawBack(scene, { raw: isRawScene })`. If refused, speak `drawBackSpeech(refused)` with the 'error' earcon and stay. Otherwise stop the guide (`guideController.current?.stop('user')`), stop the walk the way the stop command does, `drivers.haptics.stop()`, `drivers.audio.setTone(null)`, clear `strokesRef`, set draw active, then speak `t('drawBack.start')` with the 'start' earcon. Set the status message and `lastSpokenRef` the way other spoken lines do.
- `finishDrawBack()`: `v = gradeDrawing(scene, strokesRef.current, { raw: isRawScene })`. If `v.status === 'empty'`, speak it and stay in draw mode. Otherwise speak `joinAnnouncements([drawBackSpeech(v), t('drawBack.restored')])` ('success' earcon when graded with no errors, else none), clear strokes and leave draw mode.
- `cancelDrawBack()`: `setTone(null)`, clear strokes, leave draw mode, speak `t('drawBack.cancelled')` with the 'back' earcon.
- `runLocalCommand`: pass `isDrawActive: drawActiveRef.current` to `parseExploreCommand`. Handle `draw_back` (if already active, repeat `t('drawBack.start')`), `draw_done` and `draw_cancel` first, each returning true.
- Pointer handlers: at the top of `handlePointerDown`, `handlePointerMove` and `handlePointerLift`, if `drawActiveRef.current`, use a draw-only branch and `return` before any hitTest, engine, heartbeat, guide, long-press or two-finger logic:
  - down: only when no primary pointer, `setPointerCapture`, start a new stroke, `setTone(pitchForY(norm.y))`.
  - move (primary only): push the point (cap 5000 in total), update the tone.
  - lift: `setTone(null)`, clear the primary pointer.
  - Other pointers are ignored.
- Back: in the existing `subscribeBack` callback, right after the guide branch, add: if `drawActiveRef.current`, call `cancelDrawBack(); pushExploreEntry(); return;`. Mirror the guide pattern; use a ref to the latest `cancelDrawBack` if the effect closes over stale values.
- On `visibilitychange` hidden, call `setTone(null)` (draw mode stays).
- Rendering: in the offscreen scene render (around the `ctx.clearRect` / background fill near line 1665), when `drawActive` is true, fill the same background and draw only the student's strokes. Use the existing stroke colour and line width, and convert norm to screen with `toScreen`. Do not draw the scene, the highlight or the cursor. Redraw on each move (reuse the existing redraw trigger). The canvas size logic is untouched.
- Buttons: in the existing button row under the canvas (hunt, walk, where-am-I, help), when `drawActive`, render **only** two `AccessibleButton`s with the same classes and the same 48 px minimum as the buttons they replace: `t('drawBack.done')` → `finishDrawBack` and `t('drawBack.cancel')` → `cancelDrawBack`. Use the existing tap hook pattern so that a TalkBack double-tap and a touch both work. The row's height must not change. The status live region announces each spoken line as it does today.

Done when: tsc is clean, the new tests pass, and the full `npm test` is as green as before. Report: the pass counts, any existing test that pushed back, and a phone checklist: trace the triangle, say "draw it back", draw it, tap Done and hear "No big errors". Draw a wrong corner and hear its name and a direction. Sine sample gives the peak count. Back cancels, and there is no vibration in draw mode.

## Runner note
Edit only the files on the FILES line plus docs/handoffs/DB-B-report.md. Do not open any env file. Do not commit. Do not run builds.

## Second run
The core (DB-A) is committed. Run only tsc and your two new test files' suite if allowed; do not run the full test suite (the reviewer does).
