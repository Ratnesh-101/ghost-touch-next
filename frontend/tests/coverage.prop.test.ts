/**
 * Property-based and unit tests for "Felt It All" (`src/core/coverage.ts`).
 *
 * Written test-first to verify:
 * - Counts never decrease or exceed totals across arbitrary hit sequences.
 * - `recordHit` is idempotent and immutable (input state & scene never mutated).
 * - Coverage is order-independent across any permutation of hits.
 * - Eligibility rules: geometry (vertices + segments), function_graph (polylines + vertices),
 *   bar_chart (bars); axes excluded; Raw Mode / unknown scenes unavailable.
 * - Binning thresholds: segment 3 of 4, polyline 6 of 8; zero-length segment and <2 pt polyline any hit.
 * - Bar-edge ids map back to their bar.
 * - Machine/internal ids never leak as speakable names.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import barchartJson from '../public/samples/barchart.json';
import { init, nearestUnfelt, recordHit, summarize } from '../src/core/coverage';
import type { NormPoint } from '../src/core/geometry';
import type { Target } from '../src/core/hitTest';
import type { DiagramScene } from '../src/core/scene';
import { runs } from './support/runs';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;

interface HitInput {
  target: Target;
  pos: NormPoint;
}

function deepFreeze<T>(val: T): T {
  if (val !== null && typeof val === 'object') {
    Object.freeze(val);
    for (const key of Object.keys(val as Record<string, unknown>)) {
      deepFreeze((val as Record<string, unknown>)[key]);
    }
  }
  return val;
}

const unitNum = fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true });
const normPointArb: fc.Arbitrary<NormPoint> = fc.record({ x: unitNum, y: unitNum });

const geometrySceneArb: fc.Arbitrary<DiagramScene> = fc
  .integer({ min: 1, max: 5 })
  .chain((nPts) =>
    fc.record({
      pts: fc.array(normPointArb, { minLength: nPts, maxLength: nPts }),
      segCount: fc.integer({ min: 0, max: 5 }),
    }),
  )
  .chain(({ pts, segCount }) => {
    const points = pts.map((p, i) => ({
      id: `v${i}`,
      label: String.fromCharCode(65 + i),
      x: p.x,
      y: p.y,
    }));
    return fc
      .array(
        fc.record({
          a: fc.integer({ min: 0, max: pts.length - 1 }),
          b: fc.integer({ min: 0, max: pts.length - 1 }),
        }),
        { minLength: segCount, maxLength: segCount },
      )
      .map((pairs) => ({
        version: 1 as const,
        kind: 'geometry' as const,
        title: 'Random geometry',
        points,
        segments: pairs.map((pair, i) => ({
          id: `s${i}`,
          a: points[pair.a]!.id,
          b: points[pair.b]!.id,
          label: `S${i}`,
        })),
        polylines: [],
        bars: [],
        axes: { x_axis_y: 0.5, y_axis_x: 0.5 },
      }));
  });

const graphSceneArb: fc.Arbitrary<DiagramScene> = fc
  .record({
    polyCount: fc.integer({ min: 1, max: 3 }),
    ptCount: fc.integer({ min: 0, max: 3 }),
  })
  .chain(({ polyCount, ptCount }) =>
    fc.record({
      polylines: fc
        .array(fc.array(fc.tuple(unitNum, unitNum), { minLength: 1, maxLength: 10 }), {
          minLength: polyCount,
          maxLength: polyCount,
        })
        .map((coordLists) =>
          coordLists.map((coords, i) => ({
            id: `poly${i}`,
            label: `f${i}`,
            points: coords,
          })),
        ),
      points: fc.array(normPointArb, { minLength: ptCount, maxLength: ptCount }).map((pts) =>
        pts.map((p, i) => ({ id: `gp${i}`, label: `P${i}`, x: p.x, y: p.y })),
      ),
    }),
  )
  .map(({ polylines, points }) => ({
    version: 1 as const,
    kind: 'function_graph' as const,
    title: 'Random graph',
    points,
    segments: [],
    polylines,
    bars: [],
    axes: { x_axis_y: 0.5, y_axis_x: 0.5 },
  }));

const barSceneArb: fc.Arbitrary<DiagramScene> = fc
  .array(
    fc.record({
      x0: fc.double({ min: 0, max: 0.8, noNaN: true, noDefaultInfinity: true }),
      w: fc.double({ min: 0.02, max: 0.15, noNaN: true, noDefaultInfinity: true }),
      yTop: fc.double({ min: 0.1, max: 0.8, noNaN: true, noDefaultInfinity: true }),
      value: fc.double({ min: 1, max: 100, noNaN: true, noDefaultInfinity: true }),
    }),
    { minLength: 1, maxLength: 6 },
  )
  .map((items) => ({
    version: 1 as const,
    kind: 'bar_chart' as const,
    title: 'Random bars',
    points: [],
    segments: [],
    polylines: [],
    bars: items.map((item, i) => ({
      id: `b${i}`,
      label: `Bar${i}`,
      x0: item.x0,
      x1: Math.min(1, item.x0 + item.w),
      y_top: item.yTop,
      y_base: 0.9,
      value: item.value,
    })),
    axes: { x_axis_y: 0.9, y_axis_x: 0.05 },
  }));

const eligibleSceneArb: fc.Arbitrary<DiagramScene> = fc.oneof(
  geometrySceneArb,
  graphSceneArb,
  barSceneArb,
);

function hitsForSceneArb(scene: DiagramScene): fc.Arbitrary<HitInput[]> {
  const candidates: Target[] = [
    { kind: 'none' },
    { kind: 'line', id: 'x-axis', elementKind: 'axis' },
    { kind: 'line', id: 'y-axis', elementKind: 'axis' },
  ];
  for (const p of scene.points ?? []) {
    candidates.push({ kind: 'vertex', id: p.id, label: p.label ?? undefined });
  }
  for (const s of scene.segments ?? []) {
    candidates.push({ kind: 'line', id: s.id, elementKind: 'segment' });
  }
  for (const pl of scene.polylines ?? []) {
    candidates.push({ kind: 'line', id: pl.id, elementKind: 'polyline' });
  }
  for (const b of scene.bars ?? []) {
    candidates.push({ kind: 'bar', id: b.id, label: b.label, value: b.value, maxValue: 100 });
    candidates.push({ kind: 'line', id: b.id, elementKind: 'bar-edge' });
  }
  return fc.array(
    fc.record({
      target: fc.constantFrom(...candidates),
      pos: normPointArb,
    }),
    { minLength: 0, maxLength: 30 },
  );
}

describe('coverage core properties (fast-check)', () => {
  it('counts never decrease or exceed totals across any hit sequence', () => {
    fc.assert(
      fc.property(
        eligibleSceneArb.chain((scene) => hitsForSceneArb(scene).map((hits) => ({ scene, hits }))),
        ({ scene, hits }) => {
          let state = init(scene);
          let prevSummary = summarize(state);
          expect(prevSummary.available).toBe(true);
          if (!prevSummary.available) return;

          for (const h of hits) {
            state = recordHit(state, h.target, h.pos);
            const nextSummary = summarize(state);
            expect(nextSummary.available).toBe(true);
            if (!nextSummary.available) return;

            expect(nextSummary.totalCount).toBe(prevSummary.totalCount);
            expect(nextSummary.feltCount).toBeGreaterThanOrEqual(prevSummary.feltCount);
            expect(nextSummary.feltCount).toBeLessThanOrEqual(nextSummary.totalCount);

            expect(nextSummary.corners.felt).toBeGreaterThanOrEqual(prevSummary.corners.felt);
            expect(nextSummary.corners.felt).toBeLessThanOrEqual(nextSummary.corners.total);
            expect(nextSummary.sides.felt).toBeGreaterThanOrEqual(prevSummary.sides.felt);
            expect(nextSummary.sides.felt).toBeLessThanOrEqual(nextSummary.sides.total);
            expect(nextSummary.curves.felt).toBeGreaterThanOrEqual(prevSummary.curves.felt);
            expect(nextSummary.curves.felt).toBeLessThanOrEqual(nextSummary.curves.total);
            expect(nextSummary.bars.felt).toBeGreaterThanOrEqual(prevSummary.bars.felt);
            expect(nextSummary.bars.felt).toBeLessThanOrEqual(nextSummary.bars.total);

            expect(nextSummary.allFelt).toBe(
              nextSummary.totalCount > 0 && nextSummary.feltCount === nextSummary.totalCount,
            );
            prevSummary = nextSummary;
          }
        },
      ),
      { numRuns: runs(150) },
    );
  });

  it('recordHit is idempotent', () => {
    fc.assert(
      fc.property(
        eligibleSceneArb.chain((scene) =>
          hitsForSceneArb(scene).chain((prefix) =>
            hitsForSceneArb(scene).map((extra) => ({ scene, prefix, extra: extra[0] })),
          ),
        ),
        ({ scene, prefix, extra }) => {
          let state = init(scene);
          for (const h of prefix) state = recordHit(state, h.target, h.pos);
          if (!extra) return;

          const once = recordHit(state, extra.target, extra.pos);
          const twice = recordHit(once, extra.target, extra.pos);

          expect(summarize(twice)).toEqual(summarize(once));
          expect(nearestUnfelt(twice, extra.pos)).toEqual(nearestUnfelt(once, extra.pos));
        },
      ),
      { numRuns: runs(150) },
    );
  });

  it('coverage is order-independent across hit permutations', () => {
    fc.assert(
      fc.property(
        eligibleSceneArb.chain((scene) =>
          hitsForSceneArb(scene).chain((hits) =>
            fc.shuffledSubarray(hits, { minLength: hits.length, maxLength: hits.length }).map((shuffled) => ({
              scene,
              hits,
              shuffled,
            })),
          ),
        ),
        ({ scene, hits, shuffled }) => {
          let stateA = init(scene);
          for (const h of hits) stateA = recordHit(stateA, h.target, h.pos);

          let stateB = init(scene);
          for (const h of shuffled) stateB = recordHit(stateB, h.target, h.pos);

          expect(summarize(stateA)).toEqual(summarize(stateB));
          expect(nearestUnfelt(stateA, { x: 0.5, y: 0.5 })).toEqual(
            nearestUnfelt(stateB, { x: 0.5, y: 0.5 }),
          );
        },
      ),
      { numRuns: runs(150) },
    );
  });

  it('scene and prior CoverageState are never mutated', () => {
    fc.assert(
      fc.property(
        eligibleSceneArb.chain((scene) => hitsForSceneArb(scene).map((hits) => ({ scene, hits }))),
        ({ scene, hits }) => {
          const snapshot = JSON.stringify(scene);
          deepFreeze(scene);
          let state = deepFreeze(init(scene));
          const initialSummary = summarize(state);

          for (const h of hits) {
            const next = deepFreeze(recordHit(state, h.target, h.pos));
            expect(summarize(state)).toEqual(summarize(state));
            state = next;
          }

          // Re-checking original initial state is unaffected by subsequent hits
          expect(summarize(init(scene))).toEqual(initialSummary);
          expect(JSON.stringify(scene)).toBe(snapshot);
        },
      ),
      { numRuns: runs(100) },
    );
  });
});

describe('coverage core unit rules', () => {
  it('excludes axes and refuses Raw Mode / unknown scenes', () => {
    const rawState = init(triangle, { raw: true });
    expect(summarize(rawState)).toEqual({ available: false });
    expect(nearestUnfelt(rawState, { x: 0.5, y: 0.5 })).toBeNull();

    const unknownState = init({ ...triangle, kind: 'unknown' });
    expect(summarize(unknownState)).toEqual({ available: false });
    expect(nearestUnfelt(unknownState, { x: 0.5, y: 0.5 })).toBeNull();

    let barState = init(barchart);
    barState = recordHit(barState, { kind: 'line', id: 'x-axis', elementKind: 'axis' }, { x: 0.5, y: 0.85 });
    barState = recordHit(barState, { kind: 'line', id: 'y-axis', elementKind: 'axis' }, { x: 0.1, y: 0.5 });
    const barSum = summarize(barState);
    expect(barSum.available).toBe(true);
    if (barSum.available) {
      expect(barSum.bars).toEqual({ felt: 0, total: 4 });
      expect(barSum.feltCount).toBe(0);
    }
  });

  it('segment: 2 of 4 parts is NOT felt, 3 of 4 parts IS felt', () => {
    // Triangle AB: A(0.25, 0.25) -> B(0.70, 0.85)
    let state = init(triangle);
    const pt = (t: number): NormPoint => ({
      x: 0.25 + t * (0.7 - 0.25),
      y: 0.25 + t * (0.85 - 0.25),
    });

    // Hit 2 distinct quarters (0 and 1) multiple times -> still not felt
    state = recordHit(state, { kind: 'line', id: 'AB', elementKind: 'segment' }, pt(0.1));
    state = recordHit(state, { kind: 'line', id: 'AB', elementKind: 'segment' }, pt(0.15));
    state = recordHit(state, { kind: 'line', id: 'AB', elementKind: 'segment' }, pt(0.35));
    let sum = summarize(state);
    expect(sum.available).toBe(true);
    if (sum.available) {
      expect(sum.sides.felt).toBe(0);
      expect(sum.missing.some((m) => m.id === 'AB')).toBe(true);
    }

    // Hit 3rd distinct quarter -> now felt
    state = recordHit(state, { kind: 'line', id: 'AB', elementKind: 'segment' }, pt(0.65));
    sum = summarize(state);
    if (sum.available) {
      expect(sum.sides.felt).toBe(1);
      expect(sum.missing.some((m) => m.id === 'AB')).toBe(false);
    }
  });

  it('polyline: 5 of 8 x-bins is NOT felt, 6 of 8 x-bins IS felt', () => {
    let state = init(sine);
    // sine_curve x-range is [0.1, 0.9] -> span 0.8, each bin width 0.1
    for (let bin = 0; bin < 5; bin += 1) {
      const x = 0.1 + (bin + 0.5) * 0.1;
      state = recordHit(state, { kind: 'line', id: 'sine_curve', elementKind: 'polyline' }, { x, y: 0.5 });
    }
    let sum = summarize(state);
    expect(sum.available).toBe(true);
    if (sum.available) {
      expect(sum.curves).toEqual({ felt: 0, total: 1 });
      expect(sum.allFelt).toBe(false);
    }

    // 6th distinct bin
    state = recordHit(
      state,
      { kind: 'line', id: 'sine_curve', elementKind: 'polyline' },
      { x: 0.1 + 5.5 * 0.1, y: 0.5 },
    );
    sum = summarize(state);
    if (sum.available) {
      expect(sum.curves).toEqual({ felt: 1, total: 1 });
      expect(sum.allFelt).toBe(true);
    }
  });

  it('zero-length segment or <2 point polyline is felt on any hit', () => {
    const degScene: DiagramScene = {
      version: 1,
      kind: 'geometry',
      points: [
        { id: 'P', x: 0.5, y: 0.5, label: 'P' },
        { id: 'Q', x: 0.5, y: 0.5, label: 'Q' },
      ],
      segments: [{ id: 'PQ', a: 'P', b: 'Q', label: 'PQ' }],
    };
    let s1 = init(degScene);
    s1 = recordHit(s1, { kind: 'line', id: 'PQ', elementKind: 'segment' }, { x: 0.5, y: 0.5 });
    const sum1 = summarize(s1);
    expect(sum1.available && sum1.sides.felt).toBe(1);

    const shortPolyScene: DiagramScene = {
      version: 1,
      kind: 'function_graph',
      points: [],
      segments: [],
      polylines: [{ id: 'single', label: 'c', points: [[0.3, 0.4]] }],
    };
    let s2 = init(shortPolyScene);
    s2 = recordHit(s2, { kind: 'line', id: 'single', elementKind: 'polyline' }, { x: 0.3, y: 0.4 });
    const sum2 = summarize(s2);
    expect(sum2.available && sum2.curves.felt).toBe(1);
    expect(sum2.available && sum2.allFelt).toBe(true);
  });

  it('bar: interior hit or bar-edge hit maps back to the bar', () => {
    let state = init(barchart);
    state = recordHit(
      state,
      { kind: 'bar', id: 'q1', label: 'Q1', value: 10, maxValue: 32 },
      { x: 0.2, y: 0.75 },
    );
    state = recordHit(
      state,
      { kind: 'line', id: 'q2', elementKind: 'bar-edge' },
      { x: 0.32, y: 0.6 },
    );
    const sum = summarize(state);
    expect(sum.available).toBe(true);
    if (sum.available) {
      expect(sum.bars).toEqual({ felt: 2, total: 4 });
      expect(sum.missing.map((m) => m.id)).toEqual(['q3', 'q4']);
    }
  });

  it('never exposes machine/internal ids via MissingItem.name', () => {
    const internalScene: DiagramScene = {
      version: 1,
      kind: 'geometry',
      points: [
        { id: 'raw_p17', x: 0.2, y: 0.2 },
        { id: 'point_2', x: 0.8, y: 0.8 },
      ],
      segments: [{ id: 'seg_9', a: 'raw_p17', b: 'point_2' }],
    };
    const sum = summarize(init(internalScene));
    expect(sum.available).toBe(true);
    if (sum.available) {
      for (const m of sum.missing) {
        expect(m.name).toBeNull();
      }
    }
  });
});

describe('Felt It All review fixes (H1 short sides, H2 coincident points, M3 machine ids)', () => {
  const shortSide = {
    version: 1,
    kind: 'geometry',
    points: [
      { id: 'pA', label: 'A', x: 0.1, y: 0.2 },
      { id: 'pB', label: 'B', x: 0.28, y: 0.2 },
    ],
    segments: [{ id: 'AB', a: 'pA', b: 'pB', label: 'AB' }],
  } as unknown as DiagramScene;

  const sideHit: Target = { kind: 'line', id: 'AB', elementKind: 'segment' };
  const vertexHit = (id: string): Target => ({ kind: 'vertex', id });

  it('H1: a corner touch alone never marks its side felt', () => {
    let s = init(shortSide);
    s = recordHit(s, vertexHit('pA'), { x: 0.1, y: 0.2 });
    s = recordHit(s, vertexHit('pB'), { x: 0.28, y: 0.2 });
    const sum = summarize(s);
    expect(sum.available && sum.sides).toEqual({ felt: 0, total: 1 });
  });

  it('H1: a short side is felt once its middle parts and one end corner are felt', () => {
    let s = init(shortSide);
    // Middle parts only (t = 0.375 and 0.625 along AB): 2 of 4 bins, not felt yet.
    s = recordHit(s, sideHit, { x: 0.1675, y: 0.2 });
    s = recordHit(s, sideHit, { x: 0.2125, y: 0.2 });
    let sum = summarize(s);
    expect(sum.available && sum.sides).toEqual({ felt: 0, total: 1 });
    // Touching end corner A credits the first part, so the side is now felt.
    s = recordHit(s, vertexHit('pA'), { x: 0.1, y: 0.2 });
    sum = summarize(s);
    expect(sum.available && sum.sides).toEqual({ felt: 1, total: 1 });
  });

  it('H2: coincident points are felt together and a zero-length side is felt with them', () => {
    const coincident = {
      version: 1,
      kind: 'geometry',
      points: [
        { id: 'pA', label: 'A', x: 0.3, y: 0.3 },
        { id: 'pB', label: 'B', x: 0.3, y: 0.3 },
      ],
      segments: [{ id: 'AB', a: 'pA', b: 'pB', label: 'AB' }],
    } as unknown as DiagramScene;
    const s = recordHit(init(coincident), vertexHit('pA'), { x: 0.3, y: 0.3 });
    const sum = summarize(s);
    expect(sum.available).toBe(true);
    if (sum.available) {
      expect(sum.corners).toEqual({ felt: 2, total: 2 });
      expect(sum.sides).toEqual({ felt: 1, total: 1 });
      expect(sum.allFelt).toBe(true);
    }
  });

  it('M3: an unlabelled machine-style id such as seg1 is never spoken as a name', () => {
    const scene = {
      version: 1,
      kind: 'geometry',
      points: [
        { id: 'pA', label: 'A', x: 0.1, y: 0.1 },
        { id: 'pB', label: 'B', x: 0.9, y: 0.9 },
      ],
      segments: [{ id: 'seg1', a: 'pA', b: 'pB' }],
    } as unknown as DiagramScene;
    const sum = summarize(init(scene));
    expect(sum.available).toBe(true);
    if (sum.available) {
      const side = sum.missing.find((m) => m.kind === 'segment');
      expect(side?.name).toBeNull();
    }
  });
});
