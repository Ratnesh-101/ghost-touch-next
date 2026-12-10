/**
 * Property-based and unit tests for pure Range Check core (`src/core/rangeCheck.ts`).
 *
 * Written test-first to verify:
 * - Parsing two-sided ("normal range 70 to 140", "normal is between 70 and 140", "70 to 140")
 *   and one-sided ("above 70", "below 140") ranges in en, hi, gu, including decimals (4.5).
 * - Rejecting lo >= hi and unclear inputs; never swallowing Ask questions.
 * - Classification: boundary values count as in range; missing/non-finite values are 'unknown'.
 * - Summarizing: counts in+above+below+unknown = total; uses core/speakable.ts so internal ids
 *   are never spoken; refuses non-bar-chart and Raw Mode scenes.
 * - Fast-check properties: boundary inclusive, swapping/non-mutation, partition invariant, total parser.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  classifyBarValue,
  formatRangeDelta,
  matchRangeInput,
  parseRange,
  summarizeRange,
  type NormalRange,
} from '../src/core/rangeCheck';
import type { Bar, DiagramScene } from '../src/core/scene';
import { runs } from './support/runs';

function deepFreeze<T>(val: T): T {
  if (val !== null && typeof val === 'object') {
    Object.freeze(val);
    for (const key of Object.keys(val as Record<string, unknown>)) {
      deepFreeze((val as Record<string, unknown>)[key]);
    }
  }
  return val;
}

const finiteNumArb = fc.double({ min: -10000, max: 10000, noNaN: true, noDefaultInfinity: true });

const orderedPairArb = fc
  .tuple(finiteNumArb, fc.double({ min: 0.001, max: 5000, noNaN: true, noDefaultInfinity: true }))
  .map(([lo, span]) => ({ lo, hi: lo + span }));

const normalRangeArb: fc.Arbitrary<NormalRange> = fc.oneof(
  orderedPairArb.map(({ lo, hi }) => ({ lo, hi })),
  finiteNumArb.map((lo) => ({ lo, hi: null })),
  finiteNumArb.map((hi) => ({ lo: null, hi })),
);

const barValueArb = fc.oneof(
  { weight: 5, arbitrary: finiteNumArb },
  { weight: 2, arbitrary: fc.constantFrom<number | null>(null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY) },
);

const barSceneArb: fc.Arbitrary<DiagramScene> = fc
  .array(
    fc.record({
      id: fc.constantFrom('b1', 'bar_1', 'raw_p17', 'tuesday', 'reading_2'),
      label: fc.constantFrom('Monday', 'Tuesday', '', '  ', 'Glucose'),
      value: barValueArb,
    }),
    { minLength: 0, maxLength: 10 },
  )
  .map((items) => ({
    version: 1 as const,
    kind: 'bar_chart' as const,
    title: 'Health chart',
    points: [],
    segments: [],
    polylines: [],
    bars: items.map(
      (item, idx): Bar => ({
        id: `${item.id}_${idx}`,
        label: item.label,
        value: item.value as number,
        x0: idx * 0.08,
        x1: idx * 0.08 + 0.05,
        y_top: 0.3,
        y_base: 0.9,
      }),
    ),
    axes: { x_axis_y: 0.9, y_axis_x: 0.05 },
  }));

describe('rangeCheck fast-check properties', () => {
  it('boundary values are always inclusive (classify as in)', () => {
    fc.assert(
      fc.property(normalRangeArb, (range) => {
        if (range.lo !== null) {
          expect(classifyBarValue(range.lo, range)).toEqual({ status: 'in', by: null });
        }
        if (range.hi !== null) {
          expect(classifyBarValue(range.hi, range)).toEqual({ status: 'in', by: null });
        }
      }),
      { numRuns: runs(300) },
    );
  });

  it('swapping lo and hi is rejected by parseRange and nothing mutates the scene', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 1, max: 500 }),
        barSceneArb,
        (lo, delta, scene) => {
          const hi = lo + delta;
          expect(parseRange(`normal range ${lo} to ${hi}`)).toEqual({ lo, hi });
          // Swapped (hi > lo -> lo >= hi) must be rejected
          expect(parseRange(`normal range ${hi} to ${lo}`)).toBeNull();
          expect(parseRange(`normal range ${lo} to ${lo}`)).toBeNull();

          const snapshot = JSON.stringify(scene);
          deepFreeze(scene);
          const sum = summarizeRange(scene, { lo, hi });
          expect(sum.available).toBe(true);
          expect(JSON.stringify(scene)).toBe(snapshot);
        },
      ),
      { numRuns: runs(200) },
    );
  });

  it('in + above + below + unknown === total across all bar_chart scenes and ranges', () => {
    fc.assert(
      fc.property(barSceneArb, normalRangeArb, (scene, range) => {
        const sum = summarizeRange(scene, range);
        expect(sum.available).toBe(true);
        if (!sum.available) return;

        expect(sum.total).toBe(scene.bars?.length ?? 0);
        expect(sum.inCount + sum.aboveCount + sum.belowCount + sum.unknownCount).toBe(sum.total);
        expect(sum.outOfRange.length).toBe(sum.aboveCount + sum.belowCount);
        expect(sum.noValue.length).toBe(sum.unknownCount);
        expect(sum.items.length).toBe(sum.total);

        if (range.lo === null) {
          expect(sum.belowCount).toBe(0);
        }
        if (range.hi === null) {
          expect(sum.aboveCount).toBe(0);
        }
      }),
      { numRuns: runs(300) },
    );
  });

  it('parseRange and matchRangeInput never throw on any arbitrary string', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(() => parseRange(s)).not.toThrow();
        expect(() => matchRangeInput(s)).not.toThrow();
      }),
      { numRuns: runs(500) },
    );
  });
});

describe('rangeCheck core unit rules', () => {
  it('parses two-sided ranges with decimals and speech-recognition forms', () => {
    expect(parseRange('normal range 70 to 140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('normal is between 70 and 140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('70 to 140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('normal range 4.5 to 6.5')).toEqual({ lo: 4.5, hi: 6.5 });
    expect(parseRange('70-140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('between 3.5 and 5.5')).toEqual({ lo: 3.5, hi: 5.5 });
  });

  it('parses one-sided ranges (above / below)', () => {
    expect(parseRange('above 70')).toEqual({ lo: 70, hi: null });
    expect(parseRange('normal is above 70')).toEqual({ lo: 70, hi: null });
    expect(parseRange('below 140')).toEqual({ lo: null, hi: 140 });
    expect(parseRange('normal range below 140')).toEqual({ lo: null, hi: 140 });
    expect(parseRange('above 4.5')).toEqual({ lo: 4.5, hi: null });
    expect(parseRange('below 98.6')).toEqual({ lo: null, hi: 98.6 });
  });

  it('rejects lo >= hi, non-digit number words, and unclear strings', () => {
    expect(parseRange('normal range 140 to 70')).toBeNull();
    expect(parseRange('normal range 70 to 70')).toBeNull();
    expect(parseRange('70 to 70')).toBeNull();
    expect(parseRange('normal range seventy to eighty')).toBeNull();
    expect(parseRange('hello world')).toBeNull();
    expect(parseRange('')).toBeNull();
  });

  it('classifies values accurately including boundaries and non-finite values', () => {
    const r: NormalRange = { lo: 70, hi: 140 };
    expect(classifyBarValue(70, r)).toEqual({ status: 'in', by: null });
    expect(classifyBarValue(140, r)).toEqual({ status: 'in', by: null });
    expect(classifyBarValue(105, r)).toEqual({ status: 'in', by: null });
    expect(classifyBarValue(160, r)).toEqual({ status: 'above', by: 20 });
    expect(classifyBarValue(55, r)).toEqual({ status: 'below', by: 15 });
    expect(classifyBarValue(Number.NaN, r)).toEqual({ status: 'unknown', by: null });
    expect(classifyBarValue(null as unknown as number, r)).toEqual({ status: 'unknown', by: null });
  });

  it('uses core/speakable.ts so internal ids are never exposed in summary items', () => {
    const scene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Readings',
      bars: [
        { id: 'raw_p17', label: '', value: 160, x0: 0.1, x1: 0.2, y_top: 0.2, y_base: 0.9 },
        { id: 'bar_2', label: '', value: 90, x0: 0.3, x1: 0.4, y_top: 0.5, y_base: 0.9 },
        { id: 'b3', label: 'Tuesday', value: Number.NaN, x0: 0.5, x1: 0.6, y_top: 0.6, y_base: 0.9 },
      ],
    };
    const sum = summarizeRange(scene, { lo: 70, hi: 140 });
    expect(sum.available).toBe(true);
    if (!sum.available) return;
    expect(sum.inCount).toBe(1);
    expect(sum.aboveCount).toBe(1);
    expect(sum.unknownCount).toBe(1);
    expect(sum.outOfRange[0]?.name).toBeNull();
    expect(sum.noValue[0]?.name).toBe('Tuesday');
  });

  it('refuses graphs, geometry, unknown and Raw Mode scenes', () => {
    const barScene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      bars: [{ id: 'q1', label: 'Q1', value: 100, x0: 0.1, x1: 0.2, y_top: 0.3, y_base: 0.9 }],
    };
    expect(summarizeRange(barScene, { lo: 70, hi: 140 }, { raw: true })).toEqual({
      available: false,
      reason: 'raw',
    });
    expect(summarizeRange({ ...barScene, kind: 'function_graph' }, { lo: 70, hi: 140 })).toEqual({
      available: false,
      reason: 'notBarChart',
    });
    expect(summarizeRange({ ...barScene, kind: 'geometry' }, { lo: 70, hi: 140 })).toEqual({
      available: false,
      reason: 'notBarChart',
    });
    expect(summarizeRange({ ...barScene, kind: 'unknown' }, { lo: 70, hi: 140 })).toEqual({
      available: false,
      reason: 'notBarChart',
    });
  });

  it('never speaks short machine-style bar ids (b1, bar1, bar-1, bar_a) when label is blank', () => {
    const scene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Readings',
      bars: [
        { id: 'b1', label: '', value: 160, x0: 0.05, x1: 0.15, y_top: 0.2, y_base: 0.9 },
        { id: 'bar1', label: '', value: 160, x0: 0.2, x1: 0.3, y_top: 0.2, y_base: 0.9 },
        { id: 'bar-1', label: '', value: 160, x0: 0.35, x1: 0.45, y_top: 0.2, y_base: 0.9 },
        { id: 'bar_a', label: '', value: 160, x0: 0.5, x1: 0.6, y_top: 0.2, y_base: 0.9 },
        { id: 'b2', label: 'Monday', value: 160, x0: 0.65, x1: 0.75, y_top: 0.2, y_base: 0.9 },
        { id: 'tuesday', label: '', value: 160, x0: 0.8, x1: 0.9, y_top: 0.2, y_base: 0.9 },
      ],
    };
    const sum = summarizeRange(scene, { lo: 70, hi: 140 });
    expect(sum.available).toBe(true);
    if (!sum.available) return;
    expect(sum.items[0]?.name).toBeNull();
    expect(sum.items[1]?.name).toBeNull();
    expect(sum.items[2]?.name).toBeNull();
    expect(sum.items[3]?.name).toBeNull();
    expect(sum.items[4]?.name).toBe('Monday');
    expect(sum.items[5]?.name).toBe('tuesday');
  });

  it('property: short machine-style ids without labels never leak as item names', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('b1', 'b2', 'bar1', 'bar2', 'bar-1', 'bar_a', 'col1', 'raw_p1', 'bar_2'),
        finiteNumArb,
        (id, value) => {
          const scene: DiagramScene = {
            version: 1,
            kind: 'bar_chart',
            title: 'Test',
            bars: [{ id, label: '', value, x0: 0.1, x1: 0.2, y_top: 0.3, y_base: 0.9 }],
          };
          const sum = summarizeRange(scene, { lo: 70, hi: 140 });
          expect(sum.available).toBe(true);
          if (!sum.available) return;
          expect(sum.items[0]?.name).toBeNull();
        },
      ),
      { numRuns: runs(100) },
    );
  });

  it('parses Devanagari (U+0966-096F) and Gujarati (U+0AE6-0AEF) native digits', () => {
    expect(parseRange('सामान्य सीमा ७० से १४०')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('७० से १४०')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('७० से ऊपर')).toEqual({ lo: 70, hi: null });
    expect(parseRange('१४० से नीचे')).toEqual({ lo: null, hi: 140 });
    expect(parseRange('४.५ से ६.५')).toEqual({ lo: 4.5, hi: 6.5 });

    expect(parseRange('સામાન્ય શ્રેણી ૭૦ થી ૧૪૦')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('૭૦ થી ૧૪૦')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('૭૦ થી ઉપર')).toEqual({ lo: 70, hi: null });
    expect(parseRange('૧૪૦ થી નીચે')).toEqual({ lo: null, hi: 140 });
    expect(parseRange('૪.૫ થી ૭.૫')).toEqual({ lo: 4.5, hi: 7.5 });
  });

  it('never swallows ordinary Ask sentences with and/from/to/से/થી (explicit-range attempt requires digits)', () => {
    for (const phrase of [
      'normal range of heart rate and blood pressure',
      'normal range for babies and adults',
      'normal range from the textbook',
      'normal range compared to Q1',
      'normal range for Q1 and Q2',
      'normal range between fasting and post meal',
      'normal range from morning to evening',
      'normal range seventy to eighty',
      'set range of age and height',
      'सामान्य सीमा किताब से बताओ',
      'सामान्य सीमा कहाँ से देखें',
      'सामान्य सीमा पुरुष और महिला के लिए',
      'सामान्य सीमा बच्चों और बड़ों के लिए',
      'સામાન્ય શ્રેણી ચોપડી થી બતાવો',
      'સામાન્ય શ્રેણી પુરુષ અને સ્ત્રી માટે',
      'સામાન્ય શ્રેણી ક્યાંથી જોવી',
      'સામાન્ય શ્રેણી સવાર થી સાંજ સુધી',
    ]) {
      expect(matchRangeInput(phrase), phrase).toBeNull();
    }
  });

  it('supports hyphenated negative ranges, hi/gu hyphenated ranges, "to above/below", punctuation, and singular/in-range summaries', () => {
    expect(parseRange('-10-10')).toEqual({ lo: -10, hi: 10 });
    expect(parseRange('-10 - 10')).toEqual({ lo: -10, hi: 10 });
    expect(parseRange('normal range -10 - 10')).toEqual({ lo: -10, hi: 10 });
    expect(parseRange('-10 - -5')).toEqual({ lo: -10, hi: -5 });
    expect(parseRange('70 - -10')).toBeNull();

    expect(parseRange('सामान्य सीमा 70-140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('सीमा 70-140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('सामान्य सीमा 70 से 140 सेट करो')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('સામાન્ય શ્રેણી 70-140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('શ્રેણી 70-140')).toEqual({ lo: 70, hi: 140 });

    expect(parseRange('set normal range to above 70')).toEqual({ lo: 70, hi: null });
    expect(parseRange('set range to below 140')).toEqual({ lo: null, hi: 140 });
    expect(parseRange('normal range to at least 70')).toEqual({ lo: 70, hi: null });
    expect(parseRange('to above 70')).toBeNull();

    expect(parseRange('normal range: 70 to 140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('normal range, 70 to 140')).toEqual({ lo: 70, hi: 140 });
    expect(parseRange('normal range 70 to 140,')).toEqual({ lo: 70, hi: 140 });

    expect(matchRangeInput('which bar is out of range')).toEqual({ kind: 'summary' });
    expect(matchRangeInput('which bar is in range')).toEqual({ kind: 'summary' });
    expect(matchRangeInput('कौन से सीमा में हैं')).toEqual({ kind: 'summary' });
    expect(matchRangeInput('કયા શ્રેણીમાં છે')).toEqual({ kind: 'summary' });
    expect(matchRangeInput('which is below')).toBeNull();
  });

  it('formats tiny non-zero deltas without rounding down to 0', () => {
    expect(formatRangeDelta(0.004)).toBe('0.004');
    expect(formatRangeDelta(0.0005)).toBe('0.0005');
    expect(formatRangeDelta(0)).toBe('0');
    expect(formatRangeDelta(-0)).toBe('0');
    expect(formatRangeDelta(1.5)).toBe('1.5');
    expect(formatRangeDelta(1.234)).toBe('1.23');
  });
});
