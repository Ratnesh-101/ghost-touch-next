/**
 * Sound Sketch ("Hear the shape") timeline builder, core/sketch.ts. Written before the module.
 *
 * The timeline is plain data: tone / silence / click events with a time in ms, then one summary.
 * These properties pin what the player and the student rely on:
 * - never throws; junk, unknown and Raw Mode scenes are "unavailable", never a guessed sweep;
 * - time is monotonic, starts at or after 0 and is bounded by SKETCH_MAX_MS;
 * - the tone is off (a silence event) before the one summary, which is the last event;
 * - pitch is pitchForY (200..1000 Hz) and pan is 2x - 1 in [-1, 1];
 * - geometry: every corner clicks exactly once at its own pan; the sweep goes left to right over the
 *   top of the shape, then (closed shapes only) back right to left under it;
 * - bars: one click per bar top, at the bar's centre; the sweep is left to right only;
 * - function graphs: each curve is swept left to right.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { pitchForY } from '../src/core/pitch';
import { buildSketch, SKETCH, SKETCH_MAX_MS, type SketchEvent } from '../src/core/sketch';
import { runs } from './support/runs';

const unit = fc.double({ min: 0, max: 1, noNaN: true });

/** A geometry scene with 2..8 distinct points and some segments between them. */
const geometryArb: fc.Arbitrary<DiagramScene> = fc
  .array(fc.record({ x: unit, y: unit }), { minLength: 2, maxLength: 8 })
  .chain((pts) =>
    fc
      .array(
        fc.tuple(fc.nat({ max: pts.length - 1 }), fc.nat({ max: pts.length - 1 })),
        { minLength: 1, maxLength: 12 },
      )
      .map((pairs) => {
        const segs = pairs
          .filter(([a, b]) => a !== b)
          .map(([a, b], i) => ({ id: `s${i}`, a: `p${a}`, b: `p${b}` }));
        if (segs.length === 0) segs.push({ id: 's0', a: 'p0', b: 'p1' });
        return {
          kind: 'geometry',
          points: pts.map((p, i) => ({ id: `p${i}`, label: `P${i}`, x: p.x, y: p.y })),
          segments: segs,
          polylines: [],
          bars: [],
        } as DiagramScene;
      }),
  );

/** A bar chart with 1..10 bars. */
const barsArb: fc.Arbitrary<DiagramScene> = fc
  .array(fc.record({ a: unit, b: unit, top: unit, value: fc.double({ min: 0, max: 100, noNaN: true }) }), {
    minLength: 1,
    maxLength: 10,
  })
  .map((bs) => ({
    kind: 'bar_chart',
    points: [],
    segments: [],
    polylines: [],
    bars: bs.map((b, i) => ({
      id: `b${i}`,
      label: `B${i}`,
      value: b.value,
      x0: Math.min(b.a, b.b),
      x1: Math.max(b.a, b.b),
      y_top: b.top,
      y_base: 1,
    })),
  }) as DiagramScene);

/** A function graph with 1..4 curves of 2..60 samples, x increasing. */
const graphArb: fc.Arbitrary<DiagramScene> = fc
  .array(
    fc.record({
      x0: fc.double({ min: 0, max: 0.5, noNaN: true }),
      w: fc.double({ min: 0, max: 0.5, noNaN: true }),
      ys: fc.array(unit, { minLength: 2, maxLength: 60 }),
    }),
    { minLength: 1, maxLength: 4 },
  )
  .map((curves) => ({
    kind: 'function_graph',
    points: [],
    segments: [],
    bars: [],
    axes: { x_axis_y: 0.5, y_axis_x: 0.1 },
    polylines: curves.map((c, i) => ({
      id: `c${i}`,
      points: c.ys.map((y, k) => [c.x0 + (c.w * k) / (c.ys.length - 1), y] as [number, number]),
    })),
  }) as DiagramScene);

const sceneArb = fc.oneof(geometryArb, barsArb, graphArb);

/** Junk the builder must survive. */
const junkArb = fc.oneof(
  fc.constant(null),
  fc.constant(undefined),
  fc.constant({}),
  fc.constant({ kind: 'geometry' }),
  fc.constant({ kind: 'geometry', points: [{ id: 'a', x: Number.NaN, y: 0 }], segments: [{ id: 's', a: 'a', b: 'zz' }] }),
  fc.constant({ kind: 'bar_chart', bars: [{ id: 'b', label: 'x', value: 1, x0: Infinity, x1: 0, y_top: 0, y_base: 1 }] }),
  fc.constant({ kind: 'function_graph', polylines: [{ id: 'c', points: [[0.5, 0.5]] }] }),
  fc.anything(),
);

function tones(events: readonly SketchEvent[]): Extract<SketchEvent, { kind: 'tone' }>[] {
  return events.filter((e): e is Extract<SketchEvent, { kind: 'tone' }> => e.kind === 'tone');
}
function clicks(events: readonly SketchEvent[]): Extract<SketchEvent, { kind: 'click' }>[] {
  return events.filter((e): e is Extract<SketchEvent, { kind: 'click' }> => e.kind === 'click');
}
const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;

/** Sorted multiset comparison with a tolerance. */
function sameMultiset(a: number[], b: number[], eps = 1e-9): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((p, q) => p - q);
  const sb = [...b].sort((p, q) => p - q);
  return sa.every((v, i) => near(v, sb[i] ?? Number.NaN, eps));
}

describe('core/sketch properties', () => {
  it('P-SK1 timeline shape: monotonic, bounded, finite, tone off before the one final summary', () => {
    fc.assert(
      fc.property(sceneArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        const ev = s.events;
        expect(ev.length).toBeGreaterThan(0);
        let prev = 0;
        for (const e of ev) {
          expect(Number.isFinite(e.t)).toBe(true);
          expect(e.t).toBeGreaterThanOrEqual(prev);
          expect(e.t).toBeLessThanOrEqual(SKETCH_MAX_MS);
          prev = e.t;
        }
        expect(ev.filter((e) => e.kind === 'summary')).toHaveLength(1);
        const last = ev[ev.length - 1]!;
        expect(last.kind).toBe('summary');
        expect(s.durationMs).toBe(last.t);
        expect(s.durationMs).toBeLessThanOrEqual(SKETCH_MAX_MS);
        // The last sound event before the summary is a silence (tone off before speech).
        const sounds = ev.filter((e) => e.kind === 'tone' || e.kind === 'silence');
        expect(sounds[sounds.length - 1]?.kind).toBe('silence');
        const lastSilence = sounds[sounds.length - 1]!;
        expect(last.t - lastSilence.t).toBeGreaterThanOrEqual(SKETCH.summaryGapMs - 1e-6);
        // Nothing plays after the tone stops, except the summary.
        for (const e of ev) if (e !== last && e.kind !== 'silence') expect(e.t).toBeLessThanOrEqual(lastSilence.t);
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK2 pitch is pitchForY range, pan is in [-1, 1]', () => {
    fc.assert(
      fc.property(sceneArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        for (const e of s.events) {
          if (e.kind === 'tone') {
            expect(e.hz).toBeGreaterThanOrEqual(200);
            expect(e.hz).toBeLessThanOrEqual(1000);
          }
          if (e.kind === 'tone' || e.kind === 'click') {
            expect(e.pan).toBeGreaterThanOrEqual(-1);
            expect(e.pan).toBeLessThanOrEqual(1);
          }
        }
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK3 geometry: one click per corner at pan 2x - 1; summary counts the corners', () => {
    fc.assert(
      fc.property(geometryArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        const pts = scene.points ?? [];
        expect(sameMultiset(clicks(s.events).map((c) => c.pan), pts.map((p) => 2 * p.x - 1), 1e-6)).toBe(true);
        expect(s.summary).toEqual({ kind: 'corners', n: pts.length });
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK4 geometry: the tone pan rises (left to right), then only falls (back under a closed shape)', () => {
    fc.assert(
      fc.property(geometryArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        const pans = tones(s.events).map((e) => e.pan);
        let i = 1;
        while (i < pans.length && pans[i]! >= pans[i - 1]! - 1e-9) i++;
        while (i < pans.length && pans[i]! <= pans[i - 1]! + 1e-9) i++;
        expect(i).toBe(pans.length);
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK5 bars: one click per bar at its centre, sweep left to right only, summary counts bars', () => {
    fc.assert(
      fc.property(barsArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        const bars = scene.bars ?? [];
        expect(sameMultiset(clicks(s.events).map((c) => c.pan), bars.map((b) => b.x0 + b.x1 - 1), 1e-6)).toBe(true);
        const pans = tones(s.events).map((e) => e.pan);
        for (let i = 1; i < pans.length; i++) expect(pans[i]!).toBeGreaterThanOrEqual(pans[i - 1]! - 1e-9);
        // Every tone is the pitch of a bar top.
        const allowed = bars.map((b) => pitchForY(b.y_top));
        for (const e of tones(s.events)) expect(allowed.some((hz) => near(hz, e.hz, 1e-6))).toBe(true);
        expect(s.summary).toEqual({ kind: 'bars', n: bars.length });
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK6 graphs: no clicks; within each curve the pan only rises', () => {
    fc.assert(
      fc.property(graphArb, (scene) => {
        const s = buildSketch(scene);
        if (s.status !== 'ok') return;
        expect(clicks(s.events)).toHaveLength(0);
        // Curves are separated by silences; inside a run of tones the pan never goes back.
        let prev: number | null = null;
        for (const e of s.events) {
          if (e.kind === 'silence') prev = null;
          if (e.kind !== 'tone') continue;
          if (prev !== null) expect(e.pan).toBeGreaterThanOrEqual(prev - 1e-9);
          prev = e.pan;
        }
        expect(['peaks', 'curves']).toContain(s.summary.kind);
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK7 unknown kind and Raw Mode are unavailable, never a guessed sweep', () => {
    fc.assert(
      fc.property(sceneArb, (scene) => {
        expect(buildSketch(scene, { raw: true }).status).toBe('unavailable');
        expect(buildSketch({ ...scene, kind: 'unknown' }).status).toBe('unavailable');
      }),
      { numRuns: runs(200) },
    );
  });

  it('P-SK8 junk never throws and is unavailable or a valid timeline', () => {
    fc.assert(
      fc.property(junkArb, (junk) => {
        const s = buildSketch(junk as DiagramScene);
        if (s.status === 'ok') {
          expect(s.events[s.events.length - 1]?.kind).toBe('summary');
          expect(s.durationMs).toBeLessThanOrEqual(SKETCH_MAX_MS);
        } else {
          expect(s.status).toBe('unavailable');
        }
      }),
      { numRuns: runs(300) },
    );
  });

  it('P-SK9 deterministic: the same scene gives the same timeline', () => {
    fc.assert(
      fc.property(sceneArb, (scene) => {
        expect(buildSketch(scene)).toEqual(buildSketch(scene));
      }),
      { numRuns: runs(200) },
    );
  });
});
