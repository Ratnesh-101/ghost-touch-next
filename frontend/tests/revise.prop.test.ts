/**
 * Property-based tests for Revise from memory (core/revise.ts). Written before the module.
 *
 * Covers:
 * - P-RV1: Leitner box progression (right moves up, wrong resets to box 1) and interval monotonicity
 * - P-RV2: pickDue scheduling, due-time boundaries, determinism, and pruning of removed diagram ids
 * - P-RV3: Corrupt/missing state tolerance and totality across all state functions
 * - P-RV4: makeQuestions invariants, determinism, safety guards (raw, unknown, ink_check, disagree)
 * - P-RV5: Ambiguity suppression (duplicate labels, bar ties/near-ties, rectangles, uncertain curves)
 * - P-RV6: grade accuracy, curve tolerance boundary, and totality
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { verifyScene } from '../src/core/verify';
import {
  CURVE_TOUCH_TOLERANCE,
  LEITNER_INTERVAL_DAYS,
  MAX_BOX,
  MAX_QUESTIONS_PER_SCENE,
  MIN_BOX,
  MS_PER_DAY,
  REVISE_PROMPT_KEYS,
  emptyReviseState,
  grade,
  gradeChoice,
  intervalDaysForBox,
  listDue,
  makeQuestions,
  pickDue,
  pruneReviseState,
  recordAnswer,
  sanitizeReviseState,
  type QuizDiagram,
  type ReviseQuestion,
  type ReviseState,
  type TouchedTarget,
} from '../src/core/revise';
import triangleJson from '../public/samples/triangle.json';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import { runs } from './support/runs';

const triangle = triangleJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;

const safeString = fc.string({ minLength: 1, maxLength: 12 }).filter(
  (s) => s.trim().length > 0 && s !== '__proto__' && s !== 'constructor' && s !== 'toString',
);

const unit = fc.double({ min: 0.05, max: 0.95, noNaN: true });

/** A geometry scene with 3..6 well-separated points and a closed cycle of segments. */
const geometryArb: fc.Arbitrary<DiagramScene> = fc
  .integer({ min: 3, max: 6 })
  .chain((n) =>
    fc.tuple(
      fc.constant(n),
      fc.array(fc.double({ min: 0.2, max: 0.4, noNaN: true }), { minLength: n, maxLength: n }),
      fc.array(fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F', 'A', ''), { minLength: n, maxLength: n }),
    ),
  )
  .map(([n, radii, labels]): DiagramScene => {
    const pts = radii.map((r, i) => {
      const th = (2 * Math.PI * i) / n;
      return {
        id: `p${i}`,
        x: 0.5 + r * Math.cos(th),
        y: 0.5 + r * Math.sin(th),
        label: labels[i]!,
      };
    });
    const segs = pts.map((_, i) => ({
      id: `s${i}`,
      a: `p${i}`,
      b: `p${(i + 1) % n}`,
    }));
    return {
      version: 1,
      kind: 'geometry',
      title: 'Poly',
      points: pts,
      segments: segs,
      polylines: [],
      bars: [],
      axes: null,
      facts: [],
      aspect: 1,
    };
  });

/** A bar chart with 2..6 bars, varying values and sometimes duplicate/blank labels. */
const barChartArb: fc.Arbitrary<DiagramScene> = fc
  .array(
    fc.record({
      value: fc.double({ min: 1, max: 100, noNaN: true }),
      label: fc.constantFrom('Q1', 'Q2', 'Q3', 'Q4', 'Q1', '', '   '),
    }),
    { minLength: 2, maxLength: 6 },
  )
  .map((items): DiagramScene => {
    const step = 0.8 / items.length;
    return {
      version: 1,
      kind: 'bar_chart',
      title: 'Bars',
      points: [],
      segments: [],
      polylines: [],
      bars: items.map((item, i) => ({
        id: `b${i}`,
        label: item.label,
        value: item.value,
        x0: 0.1 + i * step + 0.01,
        x1: 0.1 + (i + 1) * step - 0.01,
        y_top: Math.max(0.1, 0.9 - item.value / 125),
        y_base: 0.9,
      })),
      axes: { x_axis_y: 0.9, y_axis_x: 0.08 },
      facts: [],
      aspect: 1,
    };
  });

/** A function graph with 1..2 curves and varied sample density. */
const graphArb: fc.Arbitrary<DiagramScene> = fc
  .record({
    amp: fc.double({ min: 0.02, max: 0.35, noNaN: true }),
    cycles: fc.constantFrom(1, 2, 3),
    samples: fc.integer({ min: 10, max: 90 }),
    hasAxis: fc.boolean(),
  })
  .map(({ amp, cycles, samples, hasAxis }): DiagramScene => {
    const pts: [number, number][] = Array.from({ length: samples }, (_, i) => {
      const x = 0.1 + (0.8 * i) / (samples - 1);
      const y = 0.5 - amp * Math.sin(((x - 0.1) / 0.8) * cycles * Math.PI);
      return [x, y];
    });
    return {
      version: 1,
      kind: 'function_graph',
      title: 'Curve',
      points: [],
      segments: [],
      polylines: [{ id: 'c0', points: pts }],
      bars: [],
      axes: hasAxis ? { x_axis_y: 0.5, y_axis_x: 0.08 } : null,
      facts: [],
      aspect: 1,
    };
  });

const sceneArb: fc.Arbitrary<DiagramScene> = fc.oneof(
  geometryArb,
  barChartArb,
  graphArb,
  fc.constant(triangle),
  fc.constant(barchart),
  fc.constant(sine),
);

const progressArb = fc.record({
  box: fc.integer({ min: MIN_BOX, max: MAX_BOX }),
  dueAt: fc.integer({ min: 0, max: 10_000_000_000 }),
  lastReviewedAt: fc.integer({ min: 0, max: 10_000_000_000 }),
});

const stateArb: fc.Arbitrary<ReviseState> = fc
  .dictionary(safeString, progressArb, { minKeys: 0, maxKeys: 8 })
  .map((boxes) => ({ version: 1 as const, boxes }));

const junkArb = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.constant('not json'),
  fc.constant(42),
  fc.constant([]),
  fc.constant({}),
  fc.constant({ version: 2, boxes: null }),
  fc.constant({ version: 1, boxes: { a: { box: 0, dueAt: 100, lastReviewedAt: 0 } } }),
  fc.constant({ version: 1, boxes: { a: { box: Number.NaN, dueAt: 100, lastReviewedAt: 0 } } }),
  fc.constant({ version: 1, boxes: { a: { box: 2, dueAt: Infinity, lastReviewedAt: 0 } } }),
  fc.anything(),
);

describe('core/revise properties', () => {
  it('P-RV1 Leitner box progression, reset to box 1 on wrong, and strictly increasing day intervals', () => {
    for (let b = MIN_BOX; b < MAX_BOX; b++) {
      expect(intervalDaysForBox(b)).toBeLessThan(intervalDaysForBox(b + 1));
    }
    expect(LEITNER_INTERVAL_DAYS.length).toBe(MAX_BOX);

    fc.assert(
      fc.property(
        stateArb,
        safeString,
        fc.boolean(),
        fc.integer({ min: 0, max: 2_000_000_000_000 }),
        (state, id, correct, now) => {
          const snapshot = JSON.stringify(state);
          const prevBox = state.boxes[id]?.box ?? MIN_BOX;
          const next = recordAnswer(state, id, correct, now);
          expect(JSON.stringify(state)).toBe(snapshot);

          const entry = next.boxes[id];
          expect(entry).toBeDefined();
          if (!entry) return;

          const expectedBox = correct ? Math.min(MAX_BOX, prevBox + 1) : MIN_BOX;
          expect(entry.box).toBe(expectedBox);
          expect(entry.lastReviewedAt).toBe(now);
          expect(entry.dueAt).toBe(now + intervalDaysForBox(expectedBox) * MS_PER_DAY);
        },
      ),
      { numRuns: runs(300) },
    );
  });

  it('P-RV2 pickDue scheduling respects intervals, ignores stale ids, and pruneState removes missing ids', () => {
    const quizzableScenes = [triangle, barchart, sine] as const;

    fc.assert(
      fc.property(
        fc.uniqueArray(safeString, { minLength: 1, maxLength: 6 }),
        fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 6, maxLength: 6 }),
        stateArb,
        fc.integer({ min: 1_000_000, max: 2_000_000_000_000 }),
        fc.boolean(),
        (ids, scenePicks, extraState, now, correct) => {
          const diagrams: QuizDiagram[] = ids.map((id, i) => ({
            id,
            scene: quizzableScenes[scenePicks[i % scenePicks.length]!]!,
            createdAt: i * 1000,
          }));

          // Prune removes every id not in diagrams and keeps valid existing ones.
          const pruned = pruneReviseState(extraState, diagrams);
          const idSet = new Set(ids);
          for (const key of Object.keys(pruned.boxes)) {
            expect(idSet.has(key)).toBe(true);
            expect(pruned.boxes[key]).toEqual(extraState.boxes[key]);
          }

          // After answering all diagrams at `now`, none are due before their dueAt.
          let s = emptyReviseState();
          for (const d of diagrams) {
            s = recordAnswer(s, d.id, correct, now, diagrams);
          }
          expect(pickDue(diagrams, s, now)).toBeNull();
          expect(pickDue(diagrams, s, now + intervalDaysForBox(MIN_BOX) * MS_PER_DAY - 1)).toBeNull();

          // Once intervalDaysForBox(MAX_BOX) days have passed, all diagrams are due again.
          const farFuture = now + intervalDaysForBox(MAX_BOX) * MS_PER_DAY;
          const dueAll = listDue(diagrams, s, farFuture);
          expect(dueAll.length).toBe(diagrams.length);
          const picked = pickDue(diagrams, s, farFuture);
          expect(picked).toEqual(dueAll[0] ?? null);

          // Deterministic across repeated calls.
          expect(pickDue(diagrams, s, farFuture)).toEqual(picked);
        },
      ),
      { numRuns: runs(250) },
    );
  });

  it('P-RV3 missing or corrupt state never throws and always produces valid state/results', () => {
    const diagrams: QuizDiagram[] = [
      { id: 'd1', scene: triangle, createdAt: 10 },
      { id: 'd2', scene: barchart, createdAt: 20 },
    ];

    fc.assert(
      fc.property(junkArb, fc.integer({ min: 0, max: 2_000_000_000_000 }), (junk, now) => {
        const clean = sanitizeReviseState(junk);
        expect(clean.version).toBe(1);
        expect(typeof clean.boxes).toBe('object');
        for (const entry of Object.values(clean.boxes)) {
          expect(Number.isInteger(entry.box)).toBe(true);
          expect(entry.box).toBeGreaterThanOrEqual(MIN_BOX);
          expect(entry.box).toBeLessThanOrEqual(MAX_BOX);
          expect(Number.isFinite(entry.dueAt)).toBe(true);
          expect(Number.isFinite(entry.lastReviewedAt)).toBe(true);
        }

        const pruned = pruneReviseState(junk, diagrams);
        for (const key of Object.keys(pruned.boxes)) {
          expect(['d1', 'd2']).toContain(key);
        }

        const next = recordAnswer(junk, 'd1', true, now, diagrams);
        expect(next.boxes['d1']?.box).toBe(MIN_BOX + 1);

        const picked = pickDue(diagrams, junk, now);
        if (picked !== null) {
          expect(['d1', 'd2']).toContain(picked.id);
        }
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-RV4 makeQuestions invariants: <=3 questions, valid targets, deterministic, refuses unsafe scenes', () => {
    const promptKeySet = new Set<string>(REVISE_PROMPT_KEYS);

    fc.assert(
      fc.property(sceneArb, (scene) => {
        const before = JSON.stringify(scene);
        const qs = makeQuestions(scene);
        expect(JSON.stringify(scene)).toBe(before);
        expect(makeQuestions(scene)).toEqual(qs);
        expect(qs.length).toBeLessThanOrEqual(MAX_QUESTIONS_PER_SCENE);

        const seenIds = new Set<string>();
        const pointIds = new Set((scene.points ?? []).map((p) => p.id));
        const barIds = new Set((scene.bars ?? []).map((b) => b.id));
        const polyIds = new Set((scene.polylines ?? []).map((pl) => pl.id));

        for (const q of qs) {
          expect(q.id.length).toBeGreaterThan(0);
          expect(seenIds.has(q.id)).toBe(false);
          seenIds.add(q.id);
          expect(promptKeySet.has(q.promptKey)).toBe(true);

          if (q.mode === 'choice') {
            expect(q.choices).toBeDefined();
            const choices = q.choices ?? [];
            expect(choices.length).toBeGreaterThanOrEqual(2);
            expect(choices.length).toBeLessThanOrEqual(6);
            const normLabels = new Set<string>();
            const choiceIds = new Set<string>();
            for (const c of choices) {
              expect(c.id.trim().length).toBeGreaterThan(0);
              expect(c.label.trim().length).toBeGreaterThan(0);
              expect(choiceIds.has(c.id)).toBe(false);
              choiceIds.add(c.id);
              const nl = c.label.trim().toLowerCase();
              expect(normLabels.has(nl)).toBe(false);
              normLabels.add(nl);
            }
            const correctCount = choices.filter((c) => gradeChoice(q, c.id)).length;
            expect(correctCount).toBe(1);
          } else {
            expect(q.mode).toBe('touch');
            expect(q.choices).toBeUndefined();
          }

          if (q.target.kind === 'point') {
            expect(pointIds.has(q.target.pointId)).toBe(true);
          } else if (q.target.kind === 'bar') {
            expect(barIds.has(q.target.barId)).toBe(true);
          } else {
            expect(polyIds.has(q.target.polylineId)).toBe(true);
            expect(Number.isFinite(q.target.x)).toBe(true);
            expect(Number.isFinite(q.target.y)).toBe(true);
            expect(q.target.x).toBeGreaterThanOrEqual(0);
            expect(q.target.x).toBeLessThanOrEqual(1);
            expect(q.target.y).toBeGreaterThanOrEqual(0);
            expect(q.target.y).toBeLessThanOrEqual(1);
            expect(q.target.tolerance).toBeGreaterThan(0);
          }
        }

        // Unsafe / refused scenes always produce 0 questions.
        expect(makeQuestions(scene, { raw: true })).toEqual([]);
        expect(makeQuestions({ ...scene, kind: 'unknown' })).toEqual([]);
        expect(makeQuestions({ ...scene, ink_check: 'mismatch' } as DiagramScene)).toEqual([]);
        if (verifyScene(scene).status === 'disagree') {
          expect(qs).toEqual([]);
        }
      }),
      { numRuns: runs(300) },
    );

    // Junk scenes never throw and return [].
    fc.assert(
      fc.property(junkArb, (junk) => {
        const res = makeQuestions(junk as DiagramScene);
        expect(Array.isArray(res)).toBe(true);
        expect(res.length).toBeLessThanOrEqual(MAX_QUESTIONS_PER_SCENE);
      }),
      { numRuns: runs(200) },
    );
  });

  it('P-RV5 skips duplicate labels, bar ties/near-ties, multiple right angles, and uncertain curves', () => {
    // Duplicate point labels are never asked as corner(label).
    fc.assert(
      fc.property(safeString, (dupLabel) => {
        const scene: DiagramScene = {
          kind: 'geometry',
          points: [
            { id: 'p0', x: 0.2, y: 0.2, label: dupLabel },
            { id: 'p1', x: 0.8, y: 0.2, label: dupLabel.toLowerCase() },
            { id: 'p2', x: 0.5, y: 0.8, label: 'Unique' },
          ],
          segments: [
            { id: 's0', a: 'p0', b: 'p1' },
            { id: 's1', a: 'p1', b: 'p2' },
            { id: 's2', a: 'p2', b: 'p0' },
          ],
        };
        const qs = makeQuestions(scene);
        for (const q of qs) {
          if (q.promptKey === 'revise.prompt.corner') {
            expect(q.target).toEqual({ kind: 'point', pointId: 'p2' });
          }
        }
      }),
      { numRuns: runs(100) },
    );

    // Tied or near-tied tallest/shortest bars are skipped.
    fc.assert(
      fc.property(
        fc.double({ min: 20, max: 200, noNaN: true }),
        fc.double({ min: 0, max: 0.01, noNaN: true }),
        (base, eps) => {
          const scene: DiagramScene = {
            kind: 'bar_chart',
            bars: [
              { id: 'b0', label: 'First', value: base, x0: 0.1, x1: 0.3, y_top: 0.3, y_base: 0.9 },
              { id: 'b1', label: 'Second', value: base * (1 + eps), x0: 0.4, x1: 0.6, y_top: 0.3, y_base: 0.9 },
              { id: 'b2', label: 'Low', value: 1, x0: 0.7, x1: 0.9, y_top: 0.85, y_base: 0.9 },
            ],
          };
          const qs = makeQuestions(scene);
          expect(
            qs.some(
              (q) =>
                q.promptKey === 'revise.prompt.tallestBar' ||
                q.promptKey === 'revise.prompt.choice.tallestBar',
            ),
          ).toBe(false);
          expect(
            qs.some(
              (q) =>
                q.promptKey === 'revise.prompt.shortestBar' ||
                q.promptKey === 'revise.prompt.choice.shortestBar',
            ),
          ).toBe(true);
        },
      ),
      { numRuns: runs(150) },
    );

    // Axis-aligned rectangles have 4 right angles -> never ask rightAngle.
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 0.35, noNaN: true }),
        fc.double({ min: 0.1, max: 0.35, noNaN: true }),
        (w, h) => {
          const rect: DiagramScene = {
            kind: 'geometry',
            points: [
              { id: 'A', x: 0.5 - w, y: 0.5 - h, label: 'A' },
              { id: 'B', x: 0.5 + w, y: 0.5 - h, label: 'B' },
              { id: 'C', x: 0.5 + w, y: 0.5 + h, label: 'C' },
              { id: 'D', x: 0.5 - w, y: 0.5 + h, label: 'D' },
            ],
            segments: [
              { id: 'AB', a: 'A', b: 'B' },
              { id: 'BC', a: 'B', b: 'C' },
              { id: 'CD', a: 'C', b: 'D' },
              { id: 'DA', a: 'D', b: 'A' },
            ],
            aspect: 1,
          };
          const qs = makeQuestions(rect);
          expect(qs.some((q) => q.promptKey === 'revise.prompt.rightAngle')).toBe(false);
        },
      ),
      { numRuns: runs(100) },
    );

    // Two equal peaks (sin(2x)) -> never ask curveHighest or curveLowest.
    const twoEqualPeaks: DiagramScene = {
      kind: 'function_graph',
      polylines: [
        {
          id: 'c0',
          points: Array.from({ length: 120 }, (_, i) => {
            const x = 0.1 + (0.8 * i) / 119;
            const y = 0.5 - 0.3 * Math.sin(((x - 0.1) / 0.8) * 4 * Math.PI);
            return [x, y] as [number, number];
          }),
        },
      ],
      axes: { x_axis_y: 0.5, y_axis_x: 0.08 },
    };
    const gqs = makeQuestions(twoEqualPeaks);
    expect(gqs.some((q) => q.promptKey === 'revise.prompt.curveHighest')).toBe(false);
    expect(gqs.some((q) => q.promptKey === 'revise.prompt.curveLowest')).toBe(false);
  });

  it('P-RV6 grade matches exact targets and curve tolerances, rejects wrong targets and junk safely', () => {
    fc.assert(
      fc.property(
        sceneArb,
        unit,
        unit,
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.double({ min: 0, max: 0.99, noNaN: true }),
        fc.double({ min: 1.05, max: 3, noNaN: true }),
        (scene, rx, ry, angle, insideFrac, outsideMult) => {
          const qs = makeQuestions(scene);
          for (const q of qs) {
            if (q.mode === 'choice') {
            expect(q.choices).toBeDefined();
            const choices = q.choices ?? [];
            expect(choices.length).toBeGreaterThanOrEqual(2);
            expect(choices.length).toBeLessThanOrEqual(6);
            const normLabels = new Set<string>();
            const choiceIds = new Set<string>();
            for (const c of choices) {
              expect(c.id.trim().length).toBeGreaterThan(0);
              expect(c.label.trim().length).toBeGreaterThan(0);
              expect(choiceIds.has(c.id)).toBe(false);
              choiceIds.add(c.id);
              const nl = c.label.trim().toLowerCase();
              expect(normLabels.has(nl)).toBe(false);
              normLabels.add(nl);
            }
            const correctCount = choices.filter((c) => gradeChoice(q, c.id)).length;
            expect(correctCount).toBe(1);
          } else {
            expect(q.mode).toBe('touch');
            expect(q.choices).toBeUndefined();
          }

          if (q.target.kind === 'point') {
              expect(grade(q, { kind: 'point', id: q.target.pointId })).toBe(true);
              expect(grade(q, { kind: 'vertex', id: q.target.pointId })).toBe(true);
              expect(grade(q, { kind: 'point', id: `${q.target.pointId}_other` })).toBe(false);
              expect(grade(q, { kind: 'bar', id: q.target.pointId })).toBe(false);
            } else if (q.target.kind === 'bar') {
              expect(grade(q, { kind: 'bar', id: q.target.barId })).toBe(true);
              expect(grade(q, { kind: 'line', elementKind: 'bar-edge', id: q.target.barId })).toBe(true);
              expect(grade(q, { kind: 'line', elementKind: 'segment', id: q.target.barId })).toBe(false);
              expect(grade(q, { kind: 'bar', id: `${q.target.barId}_other` })).toBe(false);
            } else {
              const rIn = q.target.tolerance * insideFrac;
              const inTouch: TouchedTarget = {
                kind: 'curve',
                polylineId: q.target.polylineId,
                x: q.target.x + rIn * Math.cos(angle),
                y: q.target.y + rIn * Math.sin(angle),
              };
              expect(grade(q, inTouch)).toBe(true);

              const rOut = Math.max(q.target.tolerance * outsideMult, q.target.tolerance + 1e-4);
              const outTouch: TouchedTarget = {
                kind: 'curve',
                polylineId: q.target.polylineId,
                x: q.target.x + rOut * Math.cos(angle),
                y: q.target.y + rOut * Math.sin(angle),
              };
              expect(grade(q, outTouch)).toBe(false);

              expect(
                grade(q, {
                  kind: 'curve',
                  polylineId: `${q.target.polylineId}_other`,
                  x: q.target.x,
                  y: q.target.y,
                }),
              ).toBe(false);
            }
            expect(grade(q, { kind: 'none' })).toBe(false);
            expect(grade(q, { kind: 'curve', x: rx, y: ry })).toBe(
              q.target.kind === 'curve' && Math.hypot(rx - q.target.x, ry - q.target.y) <= q.target.tolerance,
            );
          }
        },
      ),
      { numRuns: runs(250) },
    );

    expect(CURVE_TOUCH_TOLERANCE).toBeGreaterThan(0);

    fc.assert(
      fc.property(junkArb, junkArb, (qJunk, tJunk) => {
        expect(() => grade(qJunk as ReviseQuestion, tJunk as TouchedTarget)).not.toThrow();
        expect(grade(qJunk as ReviseQuestion, tJunk as TouchedTarget)).toBe(false);
      }),
      { numRuns: runs(200) },
    );
  });
});
