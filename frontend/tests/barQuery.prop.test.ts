/**
 * Property tests for offline bar-chart answers: the answer is a function of bar values only,
 * ties are complete, missing values are never counted, and nothing is guessed from bar height.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { answerBarQuery, matchBarQuery } from '../src/core/barQuery';
import type { Bar, DiagramScene } from '../src/core/scene';
import { parseExploreCommand } from '../src/flow/commands';

const RUNS = { numRuns: 300 };

const valueArb = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: -50, max: 200 }) },
  { weight: 2, arbitrary: fc.double({ min: -1000, max: 1000, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom<number | null>(null, Number.NaN, Number.POSITIVE_INFINITY) },
);

const barsArb = fc
  .array(
    fc.record({
      value: valueArb,
      y_top: fc.double({ min: 0, max: 1, noNaN: true }),
    }),
    { minLength: 1, maxLength: 8 },
  )
  .map((rows) =>
    rows.map(
      (r, i): Bar => ({
        id: `b${i}`,
        label: `L${i}`,
        value: r.value as number,
        x0: i / 10,
        x1: i / 10 + 0.05,
        y_base: 1,
        y_top: r.y_top,
      }),
    ),
  );

const sceneOf = (bars: Bar[]): DiagramScene => ({ version: 1, kind: 'bar_chart', bars });
const valued = (bars: Bar[]) => bars.filter((b) => typeof b.value === 'number' && Number.isFinite(b.value));

describe('bar query properties', () => {
  it('P-bars-1: biggest/smallest winners are exactly the bars at the extreme value; missing are exactly the bars without a value', () => {
    fc.assert(
      fc.property(barsArb, fc.constantFrom<'max' | 'min'>('max', 'min'), (bars, ask) => {
        const a = answerBarQuery(sceneOf(bars), { kind: 'extreme', ask, question: true });
        const v = valued(bars);
        if (v.length === 0) {
          expect(a.kind).toBe('noValues');
          return;
        }
        if (a.kind !== 'extreme') throw new Error(`expected extreme, got ${a.kind}`);
        const best = ask === 'max' ? Math.max(...v.map((b) => b.value)) : Math.min(...v.map((b) => b.value));
        expect(a.value).toBe(best);
        expect(a.winners.map((w) => w.id)).toEqual(v.filter((b) => b.value === best).map((b) => b.id));
        expect(a.missing.map((m) => m.id)).toEqual(
          bars.filter((b) => !v.includes(b)).map((b) => b.id),
        );
      }),
      RUNS,
    );
  });

  it('P-bars-2: total is the sum of the values present, and counts only those bars', () => {
    fc.assert(
      fc.property(barsArb, (bars) => {
        const a = answerBarQuery(sceneOf(bars), { kind: 'total', question: true });
        const v = valued(bars);
        if (v.length === 0) {
          expect(a.kind).toBe('noValues');
          return;
        }
        if (a.kind !== 'total') throw new Error(`expected total, got ${a.kind}`);
        const sum = v.reduce((s, b) => s + b.value, 0);
        expect(a.value).toBeCloseTo(sum, 6);
        expect(a.counted).toBe(v.length);
        expect(a.counted + a.missing.length).toBe(bars.length);
      }),
      RUNS,
    );
  });

  it('P-bars-3: difference is symmetric and equals |a - b|; a bar with no value is reported, never measured', () => {
    fc.assert(
      fc.property(barsArb, fc.nat(), fc.nat(), (bars, i, j) => {
        const A = bars[i % bars.length]!;
        const B = bars[j % bars.length]!;
        const s = sceneOf(bars);
        const ab = answerBarQuery(s, { kind: 'diff', a: A.label, b: B.label, question: true });
        const ba = answerBarQuery(s, { kind: 'diff', a: B.label, b: A.label, question: true });
        const vs = valued(bars);
        if (!vs.includes(A) || !vs.includes(B)) {
          expect(ab.kind).toBe('missingValue');
          expect(ba.kind).toBe('missingValue');
          return;
        }
        if (ab.kind !== 'diff' || ba.kind !== 'diff') throw new Error('expected diff');
        expect(ab.diff).toBeCloseTo(Math.abs(A.value - B.value), 6);
        expect(ab.diff).toBe(ba.diff);
        expect(ab.diff).toBeGreaterThanOrEqual(0);
      }),
      RUNS,
    );
  });

  it('P-bars-4: bar height (y_top) never changes any answer', () => {
    fc.assert(
      fc.property(barsArb, fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 8, maxLength: 8 }), (bars, tops) => {
        const moved = bars.map((b, k) => ({ ...b, y_top: tops[k]! }));
        for (const q of [
          { kind: 'extreme', ask: 'max', question: true },
          { kind: 'extreme', ask: 'min', question: true },
          { kind: 'total', question: true },
        ] as const) {
          expect(answerBarQuery(sceneOf(moved), q)).toEqual(answerBarQuery(sceneOf(bars), q));
        }
      }),
      RUNS,
    );
  });

  it('P-bars-5: the matcher and the answerer never throw on arbitrary input', () => {
    fc.assert(
      fc.property(fc.string(), fc.anything(), (s, junk) => {
        expect(() => matchBarQuery(s)).not.toThrow();
        expect(() =>
          answerBarQuery(junk as unknown as DiagramScene, { kind: 'diff', a: s, b: s, question: true }),
        ).not.toThrow();
        expect(() => answerBarQuery(junk as unknown as DiagramScene, { kind: 'total', question: true })).not.toThrow();
      }),
      RUNS,
    );
  });

  it('P-bars-6: without hasBars the Explore parser never returns bar_query (older callers unchanged)', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.constantFrom('which bar is biggest', 'total', 'difference between Q1 and Q4', 'tallest bar'),
        ),
        fc.boolean(),
        (s, guide) => {
          expect(parseExploreCommand(s, guide).type).not.toBe('bar_query');
          expect(parseExploreCommand(s, { isGuideActive: guide }).type).not.toBe('bar_query');
        },
      ),
      RUNS,
    );
  });
});
