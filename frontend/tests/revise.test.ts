/**
 * Unit tests for Revise from memory (core/revise.ts).
 */
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import {
  CURVE_TOUCH_TOLERANCE,
  LEITNER_INTERVAL_DAYS,
  MAX_BOX,
  MIN_BOX,
  MS_PER_DAY,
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
} from '../src/core/revise';
import triangleJson from '../public/samples/triangle.json';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';

const triangle = triangleJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;

describe('Leitner boxes and scheduling', () => {
  it('moves up on right answers up to MAX_BOX and resets to box 1 on wrong', () => {
    const t0 = 1_700_000_000_000;
    let state = emptyReviseState();

    // First right answer: starts from box 1 -> moves to box 2
    state = recordAnswer(state, 'd1', true, t0);
    expect(state.boxes['d1']).toEqual({
      box: 2,
      lastReviewedAt: t0,
      dueAt: t0 + intervalDaysForBox(2) * MS_PER_DAY,
    });

    // Subsequent right answers advance 2 -> 3 -> 4 -> 5 -> 5
    for (const expectedBox of [3, 4, 5, 5]) {
      const t = t0 + expectedBox * 1000;
      state = recordAnswer(state, 'd1', true, t);
      expect(state.boxes['d1']?.box).toBe(expectedBox);
      expect(state.boxes['d1']?.dueAt).toBe(t + intervalDaysForBox(expectedBox) * MS_PER_DAY);
    }

    // Wrong answer resets back to box 1
    const tWrong = t0 + 99_000;
    state = recordAnswer(state, 'd1', false, tWrong);
    expect(state.boxes['d1']).toEqual({
      box: 1,
      lastReviewedAt: tWrong,
      dueAt: tWrong + intervalDaysForBox(1) * MS_PER_DAY,
    });
  });

  it('defines strictly increasing due intervals in days per box', () => {
    expect(MIN_BOX).toBe(1);
    expect(MAX_BOX).toBe(5);
    expect(LEITNER_INTERVAL_DAYS).toEqual([1, 2, 4, 8, 16]);
    expect(intervalDaysForBox(0)).toBe(1);
    expect(intervalDaysForBox(99)).toBe(16);
  });

  it('pickDue chooses unreviewed diagrams first, then lower box / earliest dueAt, and skips unquizzable diagrams', () => {
    const now = 10_000_000_000;
    const unknownDiagram: QuizDiagram = {
      id: 'd-unknown',
      scene: { kind: 'unknown' },
      createdAt: 1,
    };
    const d1: QuizDiagram = { id: 'd1', scene: triangle, createdAt: 100 };
    const d2: QuizDiagram = { id: 'd2', scene: barchart, createdAt: 200 };
    const d3: QuizDiagram = { id: 'd3', scene: sine, createdAt: 300 };

    // d1 in box 2 due now, d2 in box 1 due now, d3 never reviewed
    const state = {
      version: 1 as const,
      boxes: {
        d1: { box: 2, lastReviewedAt: now - 5 * MS_PER_DAY, dueAt: now - 1000 },
        d2: { box: 1, lastReviewedAt: now - 2 * MS_PER_DAY, dueAt: now - 500 },
      },
    };

    const due = listDue([unknownDiagram, d1, d2, d3], state, now);
    // Unquizzable unknownDiagram is excluded; d3 (unreviewed) comes first, then d2 (box 1), then d1 (box 2)
    expect(due.map((d) => d.id)).toEqual(['d3', 'd2', 'd1']);
    expect(pickDue([unknownDiagram, d1, d2, d3], state, now)?.id).toBe('d3');

    // Before dueAt, nothing is due
    const futureState = recordAnswer(
      recordAnswer(recordAnswer(state, 'd3', true, now), 'd2', true, now),
      'd1',
      true,
      now,
    );
    expect(pickDue([d1, d2, d3], futureState, now + MS_PER_DAY - 1)).toBeNull();
  });

  it('prunes ids that no longer exist and tolerates corrupt state', () => {
    const corrupt = {
      version: 1,
      boxes: {
        keep: { box: 3, dueAt: 5000, lastReviewedAt: 1000 },
        gone: { box: 2, dueAt: 5000, lastReviewedAt: 1000 },
        nanBox: { box: Number.NaN, dueAt: 5000, lastReviewedAt: 1000 },
        badBox: { box: 0, dueAt: 5000, lastReviewedAt: 1000 },
        badDue: { box: 2, dueAt: 'tomorrow', lastReviewedAt: 1000 },
        notObj: 'corrupt',
      },
    };

    const sanitized = sanitizeReviseState(corrupt);
    expect(Object.keys(sanitized.boxes).sort()).toEqual(['gone', 'keep']);

    const pruned = pruneReviseState(corrupt, ['keep']);
    expect(Object.keys(pruned.boxes)).toEqual(['keep']);
    expect(pruned.boxes['keep']).toEqual({ box: 3, dueAt: 5000, lastReviewedAt: 1000 });

    expect(sanitizeReviseState(null)).toEqual(emptyReviseState());
    expect(sanitizeReviseState(undefined)).toEqual(emptyReviseState());
    expect(sanitizeReviseState('corrupt')).toEqual(emptyReviseState());
  });
});

describe('makeQuestions on bundled samples', () => {
  it('generates 3 certain questions on triangle.json (choice right angle at C, touch corners A and B)', () => {
    const qs = makeQuestions(triangle);
    expect(qs).toHaveLength(3);
    expect(qs[0]).toMatchObject({
      mode: 'choice',
      promptKey: 'revise.prompt.choice.rightAngle',
      params: {},
      target: { kind: 'point', pointId: 'C' },
      choices: [
        { id: 'A', label: 'A' },
        { id: 'B', label: 'B' },
        { id: 'C', label: 'C' },
      ],
    });
    expect(qs[1]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.corner',
      params: { label: 'A' },
      target: { kind: 'point', pointId: 'A' },
    });
    expect(qs[1]?.choices).toBeUndefined();
    expect(qs[2]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.corner',
      params: { label: 'B' },
      target: { kind: 'point', pointId: 'B' },
    });
    expect(qs[2]?.choices).toBeUndefined();
  });

  it('generates 3 certain questions on barchart.json (choice tallest Q4 and shortest Q1, touch labelled Q2)', () => {
    const qs = makeQuestions(barchart);
    expect(qs).toHaveLength(3);
    expect(qs[0]).toMatchObject({
      mode: 'choice',
      promptKey: 'revise.prompt.choice.tallestBar',
      target: { kind: 'bar', barId: 'q4' },
      choices: [
        { id: 'q1', label: 'Q1' },
        { id: 'q2', label: 'Q2' },
        { id: 'q3', label: 'Q3' },
        { id: 'q4', label: 'Q4' },
      ],
    });
    expect(qs[1]).toMatchObject({
      mode: 'choice',
      promptKey: 'revise.prompt.choice.shortestBar',
      target: { kind: 'bar', barId: 'q1' },
      choices: [
        { id: 'q1', label: 'Q1' },
        { id: 'q2', label: 'Q2' },
        { id: 'q3', label: 'Q3' },
        { id: 'q4', label: 'Q4' },
      ],
    });
    expect(qs[2]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.bar',
      params: { label: 'Q2' },
      target: { kind: 'bar', barId: 'q2' },
    });
    expect(qs[2]?.choices).toBeUndefined();
  });

  it('generates touch highest and lowest curve questions on sine.json', () => {
    const qs = makeQuestions(sine);
    expect(qs).toHaveLength(2);
    expect(qs[0]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.curveHighest',
      target: { kind: 'curve', polylineId: 'sine_curve', tolerance: CURVE_TOUCH_TOLERANCE },
    });
    expect(qs[1]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.curveLowest',
      target: { kind: 'curve', polylineId: 'sine_curve', tolerance: CURVE_TOUCH_TOLERANCE },
    });
    if (qs[0]?.target.kind === 'curve' && qs[1]?.target.kind === 'curve') {
      expect(qs[0].target.x).toBeCloseTo(0.3, 1);
      expect(qs[0].target.y).toBeCloseTo(0.2, 2);
      expect(qs[1].target.x).toBeCloseTo(0.7, 1);
      expect(qs[1].target.y).toBeCloseTo(0.8, 2);
    }
  });
});

describe('makeQuestions guards and ambiguity rules', () => {
  it('returns [] for raw, unknown, ink_check mismatch, raw_ ids, and disagreeing facts', () => {
    expect(makeQuestions(triangle, { raw: true })).toEqual([]);
    expect(makeQuestions({ ...triangle, kind: 'unknown' })).toEqual([]);
    expect(makeQuestions({ ...triangle, ink_check: 'mismatch' } as DiagramScene)).toEqual([]);
    expect(
      makeQuestions({
        ...triangle,
        points: triangle.points?.map((p, i) => (i === 0 ? { ...p, id: 'raw_p1' } : p)),
      }),
    ).toEqual([]);
    expect(
      makeQuestions({
        ...triangle,
        facts: ['AB = 100 cm', 'BC = 3 cm', 'AC = 4 cm'],
      }),
    ).toEqual([]);
  });

  it('uses strict tolerance for right-angle corners (85 deg is not a right angle; 90 deg is)', () => {
    // 85-degree corner at C (no printed angle)
    const dx = Math.cos((85 * Math.PI) / 180) * 0.5;
    const dy = Math.sin((85 * Math.PI) / 180) * 0.5;
    const slanted: DiagramScene = {
      kind: 'geometry',
      points: [
        { id: 'A', x: 0.25 + dx, y: 0.85 - dy, label: 'A' },
        { id: 'B', x: 0.75, y: 0.85, label: 'B' },
        { id: 'C', x: 0.25, y: 0.85, label: 'C' },
      ],
      segments: [
        { id: 'CA', a: 'C', b: 'A' },
        { id: 'CB', a: 'C', b: 'B' },
        { id: 'AB', a: 'A', b: 'B' },
      ],
      aspect: 1,
    };
    const qs = makeQuestions(slanted);
    expect(qs.some((q) => q.promptKey === 'revise.prompt.rightAngle')).toBe(false);
    expect(qs.filter((q) => q.promptKey === 'revise.prompt.corner')).toHaveLength(3);
  });

  it('allows a unique printed right angle even when "not to scale" is set', () => {
    const notToScale: DiagramScene = {
      ...triangle,
      points: [
        { id: 'A', x: 0.2, y: 0.2, label: 'A' },
        { id: 'B', x: 0.8, y: 0.4, label: 'B' },
        { id: 'C', x: 0.35, y: 0.8, label: 'C' },
      ],
      facts: ['angle C = 90 degrees', 'not to scale'],
    };
    const qs = makeQuestions(notToScale);
    expect(qs[0]).toMatchObject({
      mode: 'choice',
      promptKey: 'revise.prompt.choice.rightAngle',
      target: { kind: 'point', pointId: 'C' },
    });
  });

  it('skips duplicate corner labels and overlapping corners', () => {
    const dupScene: DiagramScene = {
      kind: 'geometry',
      points: [
        { id: 'p1', x: 0.2, y: 0.2, label: 'A' },
        { id: 'p2', x: 0.8, y: 0.2, label: 'a' },
        { id: 'p3', x: 0.5, y: 0.8, label: 'B' },
      ],
      segments: [
        { id: 's1', a: 'p1', b: 'p2' },
        { id: 's2', a: 'p2', b: 'p3' },
        { id: 's3', a: 'p3', b: 'p1' },
      ],
    };
    const qs = makeQuestions(dupScene);
    expect(qs).toHaveLength(1);
    expect(qs[0]?.target).toEqual({ kind: 'point', pointId: 'p3' });

    const overlapping: DiagramScene = {
      kind: 'geometry',
      points: [
        { id: 'p1', x: 0.5, y: 0.5, label: 'A' },
        { id: 'p2', x: 0.505, y: 0.505, label: 'B' },
        { id: 'p3', x: 0.8, y: 0.8, label: 'C' },
      ],
    };
    const oqs = makeQuestions(overlapping);
    expect(oqs).toHaveLength(1);
    expect(oqs[0]?.target).toEqual({ kind: 'point', pointId: 'p3' });
  });

  it('skips bar ties, near-ties, missing values, and contradictory drawn heights', () => {
    const nearTie: DiagramScene = {
      kind: 'bar_chart',
      bars: [
        { id: 'b1', label: 'A', value: 100, x0: 0.1, x1: 0.25, y_top: 0.2, y_base: 0.9 },
        { id: 'b2', label: 'B', value: 102, x0: 0.35, x1: 0.5, y_top: 0.21, y_base: 0.9 },
        { id: 'b3', label: 'C', value: 40, x0: 0.6, x1: 0.75, y_top: 0.65, y_base: 0.9 },
      ],
    };
    const qs = makeQuestions(nearTie);
    expect(
      qs.some(
        (q) =>
          q.promptKey === 'revise.prompt.tallestBar' ||
          q.promptKey === 'revise.prompt.choice.tallestBar',
      ),
    ).toBe(false);
    expect(qs.some((q) => q.promptKey === 'revise.prompt.choice.shortestBar')).toBe(true);

    const contradicted: DiagramScene = {
      kind: 'bar_chart',
      bars: [
        { id: 'b1', label: 'A', value: 90, x0: 0.1, x1: 0.3, y_top: 0.7, y_base: 0.9 },
        { id: 'b2', label: 'B', value: 20, x0: 0.5, x1: 0.7, y_top: 0.2, y_base: 0.9 },
      ],
    };
    const cqs = makeQuestions(contradicted);
    expect(cqs.some((q) => q.promptKey === 'revise.prompt.tallestBar')).toBe(false);
    expect(cqs.some((q) => q.promptKey === 'revise.prompt.shortestBar')).toBe(false);
  });

  it('skips low-confidence curves and curves whose endpoints beat the peak; asks unique confident zero', () => {
    // Sparse (<20 points) -> low confidence -> skipped
    const sparse: DiagramScene = {
      kind: 'function_graph',
      polylines: [
        {
          id: 'c0',
          points: [
            [0.1, 0.5],
            [0.3, 0.2],
            [0.5, 0.5],
            [0.7, 0.8],
            [0.9, 0.5],
          ],
        },
      ],
      axes: { x_axis_y: 0.5, y_axis_x: 0.08 },
    };
    expect(makeQuestions(sparse)).toEqual([]);

    // Monotonic line crossing x-axis once cleanly (60 samples) -> 1 zero question
    const lineCrossing: DiagramScene = {
      kind: 'function_graph',
      polylines: [
        {
          id: 'line',
          points: Array.from({ length: 60 }, (_, i) => {
            const x = 0.1 + (0.8 * i) / 59;
            const y = 0.8 - 0.6 * (i / 59);
            return [x, y] as [number, number];
          }),
        },
      ],
      axes: { x_axis_y: 0.5, y_axis_x: 0.08 },
    };
    const zqs = makeQuestions(lineCrossing);
    expect(zqs).toHaveLength(1);
    expect(zqs[0]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.curveZero',
      target: { kind: 'curve', polylineId: 'line', tolerance: CURVE_TOUCH_TOLERANCE },
    });
  });

  it('keeps right-angle / extreme-bar questions as touch when choices cannot have 2..6 distinct non-empty labels', () => {
    // 1. Unlabelled corner in a right triangle -> touch rightAngle
    const unlabelledCorner: DiagramScene = {
      ...triangle,
      points: [
        { id: 'A', x: 0.25, y: 0.25, label: 'A' },
        { id: 'B', x: 0.7, y: 0.85, label: '' },
        { id: 'C', x: 0.25, y: 0.85, label: 'C' },
      ],
    };
    const ucQs = makeQuestions(unlabelledCorner);
    expect(ucQs[0]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.rightAngle',
      target: { kind: 'point', pointId: 'C' },
    });
    expect(ucQs[0]?.choices).toBeUndefined();

    // 2. Duplicate corner labels (case-insensitive) -> touch rightAngle
    const dupCornerLabel: DiagramScene = {
      ...triangle,
      points: [
        { id: 'A', x: 0.25, y: 0.25, label: 'A' },
        { id: 'B', x: 0.7, y: 0.85, label: 'a' },
        { id: 'C', x: 0.25, y: 0.85, label: 'C' },
      ],
    };
    expect(makeQuestions(dupCornerLabel)[0]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.rightAngle',
    });

    // 3. Unlabelled bar in a bar chart -> touch tallest/shortest
    const unlabelledBar: DiagramScene = {
      kind: 'bar_chart',
      bars: [
        { id: 'b1', label: 'Mon', value: 10, x0: 0.1, x1: 0.25, y_top: 0.7, y_base: 0.9 },
        { id: 'b2', label: '   ', value: 25, x0: 0.35, x1: 0.5, y_top: 0.4, y_base: 0.9 },
        { id: 'b3', label: 'Wed', value: 50, x0: 0.6, x1: 0.75, y_top: 0.1, y_base: 0.9 },
      ],
    };
    const ubQs = makeQuestions(unlabelledBar);
    expect(ubQs[0]).toMatchObject({ mode: 'touch', promptKey: 'revise.prompt.tallestBar' });
    expect(ubQs[1]).toMatchObject({ mode: 'touch', promptKey: 'revise.prompt.shortestBar' });

    // 4. Duplicate bar labels -> touch tallest/shortest
    const dupBars: DiagramScene = {
      kind: 'bar_chart',
      bars: [
        { id: 'b1', label: 'Jan', value: 10, x0: 0.1, x1: 0.25, y_top: 0.7, y_base: 0.9 },
        { id: 'b2', label: 'jan', value: 25, x0: 0.35, x1: 0.5, y_top: 0.4, y_base: 0.9 },
        { id: 'b3', label: 'Mar', value: 50, x0: 0.6, x1: 0.75, y_top: 0.1, y_base: 0.9 },
      ],
    };
    expect(makeQuestions(dupBars)[0]).toMatchObject({
      mode: 'touch',
      promptKey: 'revise.prompt.tallestBar',
    });

    // 5. More than 6 bars -> touch tallest/shortest (at most 6 options rule)
    const sevenBars: DiagramScene = {
      kind: 'bar_chart',
      bars: Array.from({ length: 7 }, (_, i) => {
        const value = 10 + i * 10;
        const step = 0.8 / 7;
        return {
          id: `b${i + 1}`,
          label: `B${i + 1}`,
          value,
          x0: 0.1 + i * step + 0.01,
          x1: 0.1 + (i + 1) * step - 0.01,
          y_top: 0.85 - value / 100,
          y_base: 0.9,
        };
      }),
    };
    const sbQs = makeQuestions(sevenBars);
    expect(sbQs[0]).toMatchObject({ mode: 'touch', promptKey: 'revise.prompt.tallestBar' });
    expect(sbQs[1]).toMatchObject({ mode: 'touch', promptKey: 'revise.prompt.shortestBar' });

    // 6. Exactly 6 bars with distinct labels -> choice question with 6 options in diagram order
    const sixBars: DiagramScene = {
      kind: 'bar_chart',
      bars: Array.from({ length: 6 }, (_, i) => {
        const value = 10 + i * 10;
        const step = 0.8 / 6;
        return {
          id: `b${i + 1}`,
          label: `B${i + 1}`,
          value,
          x0: 0.1 + i * step + 0.01,
          x1: 0.1 + (i + 1) * step - 0.01,
          y_top: 0.85 - value / 100,
          y_base: 0.9,
        };
      }),
    };
    const sixQs = makeQuestions(sixBars);
    expect(sixQs[0]).toMatchObject({
      mode: 'choice',
      promptKey: 'revise.prompt.choice.tallestBar',
      target: { kind: 'bar', barId: 'b6' },
    });
    expect(sixQs[0]?.choices).toHaveLength(6);
    expect(sixQs[0]?.choices?.map((c) => c.label)).toEqual(['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
  });
});

describe('gradeChoice', () => {
  it('grades choice questions accurately and rejects touch questions or invalid ids', () => {
    const triQs = makeQuestions(triangle);
    const rightAngleQ = triQs[0]!;
    const cornerAQ = triQs[1]!;
    expect(gradeChoice(rightAngleQ, 'C')).toBe(true);
    expect(gradeChoice(rightAngleQ, 'A')).toBe(false);
    expect(gradeChoice(rightAngleQ, 'unknown')).toBe(false);
    expect(gradeChoice(rightAngleQ, '')).toBe(false);
    // Touch questions cannot be graded as choices
    expect(gradeChoice(cornerAQ, 'A')).toBe(false);

    const barQs = makeQuestions(barchart);
    expect(gradeChoice(barQs[0]!, 'q4')).toBe(true);
    expect(gradeChoice(barQs[0]!, 'q1')).toBe(false);
    expect(gradeChoice(barQs[1]!, 'q1')).toBe(true);
    expect(gradeChoice(barQs[2]!, 'q2')).toBe(false);
  });
});

describe('grade', () => {
  it('grades point, bar, and curve targets accurately', () => {
    const [triQ] = makeQuestions(triangle);
    expect(triQ).toBeDefined();
    expect(grade(triQ!, { kind: 'point', id: 'C' })).toBe(true);
    expect(grade(triQ!, { kind: 'vertex', id: 'C' })).toBe(true);
    expect(grade(triQ!, { kind: 'point', id: 'A' })).toBe(false);
    expect(grade(triQ!, { kind: 'bar', id: 'C' })).toBe(false);

    const [barQ] = makeQuestions(barchart);
    expect(barQ).toBeDefined();
    expect(grade(barQ!, { kind: 'bar', id: 'q4' })).toBe(true);
    expect(grade(barQ!, { kind: 'line', elementKind: 'bar-edge', id: 'q4' })).toBe(true);
    expect(grade(barQ!, { kind: 'line', elementKind: 'segment', id: 'q4' })).toBe(false);
    expect(grade(barQ!, { kind: 'bar', id: 'q1' })).toBe(false);

    const [curveQ] = makeQuestions(sine);
    expect(curveQ).toBeDefined();
    if (curveQ?.target.kind === 'curve') {
      expect(
        grade(curveQ, {
          kind: 'curve',
          polylineId: 'sine_curve',
          x: curveQ.target.x + 0.02,
          y: curveQ.target.y,
        }),
      ).toBe(true);
      expect(
        grade(curveQ, {
          kind: 'line',
          elementKind: 'polyline',
          id: 'sine_curve',
          x: curveQ.target.x,
          y: curveQ.target.y + 0.02,
        }),
      ).toBe(true);
      // Missing x/y on polyline line target is insufficient
      expect(grade(curveQ, { kind: 'line', elementKind: 'polyline', id: 'sine_curve' })).toBe(false);
      // Outside tolerance
      expect(
        grade(curveQ, {
          kind: 'curve',
          polylineId: 'sine_curve',
          x: curveQ.target.x + curveQ.target.tolerance + 0.01,
          y: curveQ.target.y,
        }),
      ).toBe(false);
    }
  });
});
