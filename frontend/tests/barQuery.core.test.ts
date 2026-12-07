/**
 * Offline bar-chart questions (pure core): "which bar is biggest", "which is smallest",
 * "difference between Q1 and Q4", "total" in en / hi / gu. Answers come from bar values only.
 */
import { describe, expect, it } from 'vitest';
import { answerBarQuery, matchBarQuery, type BarQuery } from '../src/core/barQuery';
import type { Bar, DiagramScene } from '../src/core/scene';
import barJson from '../public/samples/barchart.json';

const barchart = barJson as unknown as DiagramScene;

function bar(id: string, label: string, value: number | null): Bar {
  return { id, label, value: value as number, x0: 0.1, x1: 0.2, y_base: 0.9, y_top: 0.5 };
}

function scene(bars: Bar[]): DiagramScene {
  return { version: 1, kind: 'bar_chart', bars };
}

describe('matchBarQuery', () => {
  const table: ReadonlyArray<[string, BarQuery]> = [
    ['which bar is biggest', { kind: 'extreme', ask: 'max', question: true }],
    ['Which bar is the tallest?', { kind: 'extreme', ask: 'max', question: true }],
    ['which is biggest', { kind: 'extreme', ask: 'max', question: true }],
    ['what is the largest bar', { kind: 'extreme', ask: 'max', question: true }],
    ['which bar has the highest value', { kind: 'extreme', ask: 'max', question: true }],
    ['which is smallest', { kind: 'extreme', ask: 'min', question: true }],
    ['which bar is the shortest', { kind: 'extreme', ask: 'min', question: true }],
    ['which bar is lowest', { kind: 'extreme', ask: 'min', question: true }],
    ['tallest bar', { kind: 'extreme', ask: 'max', question: false }],
    ['smallest bar', { kind: 'extreme', ask: 'min', question: false }],
    ['total', { kind: 'total', question: true }],
    ['what is the total', { kind: 'total', question: true }],
    ['sum of all bars', { kind: 'total', question: true }],
    ['difference between Q1 and Q4', { kind: 'diff', a: 'q1', b: 'q4', question: true }],
    ["what's the difference between bar Q1 and bar Q4?", { kind: 'diff', a: 'q1', b: 'q4', question: true }],
    ['how much more is Q4 than Q1', { kind: 'diff', a: 'q4', b: 'q1', question: true }],
    ['Q4 minus Q1', { kind: 'diff', a: 'q4', b: 'q1', question: true }],
    ['what is Q4 minus Q1', { kind: 'diff', a: 'q4', b: 'q1', question: true }],
    // Hindi
    ['कौन सा बार सबसे बड़ा है', { kind: 'extreme', ask: 'max', question: true }],
    ['सबसे ऊँचा कौन सा है', { kind: 'extreme', ask: 'max', question: true }],
    ['सबसे छोटा कौन सा है', { kind: 'extreme', ask: 'min', question: true }],
    ['किसका मान सबसे कम है', { kind: 'extreme', ask: 'min', question: true }],
    ['सबसे ऊँचा बार', { kind: 'extreme', ask: 'max', question: false }],
    ['कुल कितना है', { kind: 'total', question: true }],
    ['योग', { kind: 'total', question: true }],
    ['Q1 और Q4 में अंतर', { kind: 'diff', a: 'q1', b: 'q4', question: true }],
    ['Q1 और Q4 के बीच क्या अंतर है', { kind: 'diff', a: 'q1', b: 'q4', question: true }],
    // Gujarati
    ['કયો બાર સૌથી મોટો છે', { kind: 'extreme', ask: 'max', question: true }],
    ['સૌથી ઊંચો કયો છે', { kind: 'extreme', ask: 'max', question: true }],
    ['સૌથી નાનો કયો છે', { kind: 'extreme', ask: 'min', question: true }],
    ['સૌથી નાનો બાર', { kind: 'extreme', ask: 'min', question: false }],
    ['કુલ કેટલું છે', { kind: 'total', question: true }],
    ['સરવાળો', { kind: 'total', question: true }],
    ['Q1 અને Q4 વચ્ચે તફાવત', { kind: 'diff', a: 'q1', b: 'q4', question: true }],
    ['Q1 અને Q4 વચ્ચે શું તફાવત છે', { kind: 'diff', a: 'q1', b: 'q4', question: true }],
  ];

  it.each(table)('%s', (phrase, expected) => {
    expect(matchBarQuery(phrase)).toEqual(expected);
  });

  it('does not take phrases that belong to other commands or are too vague', () => {
    for (const p of [
      '',
      'biggest',
      'maximum',
      'peak',
      'next peak',
      'how many peaks',
      'where am i',
      'take me to Q1',
      'what is Q1',
      'describe',
      'help',
      'longest side',
      'which bar is biggest and which is smallest',
      'what is 50 minus 20',
      '50 minus 20',
      '2.5 minus 1',
      'how many bars are there in total',
      'what is the total number of bars',
      'कुल कितने बार हैं',
      'કુલ કેટલા બાર છે',
    ]) {
      expect(matchBarQuery(p), p).toBeNull();
    }
  });
});

describe('answerBarQuery on the Sales by quarter sample', () => {
  it('biggest is Q4 at 32', () => {
    const a = answerBarQuery(barchart, { kind: 'extreme', ask: 'max', question: true });
    expect(a).toMatchObject({ kind: 'extreme', ask: 'max', value: 32, missing: [] });
    if (a.kind !== 'extreme') return;
    expect(a.winners.map((w) => w.name)).toEqual(['Q4']);
    expect(a.winners[0]?.id).toBe('q4');
  });

  it('smallest is Q1 at 10', () => {
    const a = answerBarQuery(barchart, { kind: 'extreme', ask: 'min', question: true });
    expect(a).toMatchObject({ kind: 'extreme', ask: 'min', value: 10 });
    if (a.kind !== 'extreme') return;
    expect(a.winners.map((w) => w.name)).toEqual(['Q1']);
  });

  it('total is 85 from 4 bars', () => {
    expect(answerBarQuery(barchart, { kind: 'total', question: true })).toEqual({
      kind: 'total',
      value: 85,
      counted: 4,
      missing: [],
    });
  });

  it('difference between Q1 and Q4 is 22, either order, any case or spacing', () => {
    for (const [a, b] of [
      ['q1', 'q4'],
      ['Q4', 'Q1'],
      ['q 1', 'q 4'],
    ] as const) {
      const ans = answerBarQuery(barchart, { kind: 'diff', a, b, question: true });
      expect(ans.kind).toBe('diff');
      if (ans.kind !== 'diff') return;
      expect(ans.diff).toBe(22);
    }
    const ans = answerBarQuery(barchart, { kind: 'diff', a: 'q1', b: 'q4', question: true });
    if (ans.kind !== 'diff') throw new Error('expected diff');
    expect(ans.a).toMatchObject({ id: 'q1', name: 'Q1', value: 10 });
    expect(ans.b).toMatchObject({ id: 'q4', name: 'Q4', value: 32 });
  });
});

describe('answerBarQuery edge cases', () => {
  it('ties name every tied bar, in document order', () => {
    const s = scene([bar('a', 'Mon', 5), bar('b', 'Tue', 9), bar('c', 'Wed', 9), bar('d', 'Thu', 2)]);
    const a = answerBarQuery(s, { kind: 'extreme', ask: 'max', question: true });
    if (a.kind !== 'extreme') throw new Error('expected extreme');
    expect(a.value).toBe(9);
    expect(a.winners.map((w) => w.name)).toEqual(['Tue', 'Wed']);
  });

  it('a bar with no value is left out of biggest and smallest and listed as missing', () => {
    const s = scene([bar('a', 'Mon', 5), bar('b', 'Tue', null), bar('c', 'Wed', Number.NaN)]);
    const a = answerBarQuery(s, { kind: 'extreme', ask: 'max', question: true });
    if (a.kind !== 'extreme') throw new Error('expected extreme');
    expect(a.winners.map((w) => w.name)).toEqual(['Mon']);
    expect(a.missing.map((m) => m.name)).toEqual(['Tue', 'Wed']);
  });

  it('no values at all: says so and never guesses from height', () => {
    const s = scene([bar('a', 'Mon', null), bar('b', 'Tue', null)]);
    for (const q of [
      { kind: 'extreme', ask: 'max', question: true },
      { kind: 'extreme', ask: 'min', question: true },
      { kind: 'total', question: true },
    ] as const) {
      const a = answerBarQuery(s, q);
      expect(a.kind).toBe('noValues');
      expect(a).not.toHaveProperty('value');
    }
  });

  it('total with a missing value reports what was counted and what was not', () => {
    const s = scene([bar('a', 'Mon', 5), bar('b', 'Tue', null), bar('c', 'Wed', 2.5)]);
    expect(answerBarQuery(s, { kind: 'total', question: true })).toMatchObject({
      kind: 'total',
      value: 7.5,
      counted: 2,
      missing: [{ id: 'b', name: 'Tue', index: 2 }],
    });
  });

  it('difference with an unknown name lists the bars it does know', () => {
    const a = answerBarQuery(barchart, { kind: 'diff', a: 'q1', b: 'q9', question: true });
    expect(a.kind).toBe('unknownName');
    if (a.kind !== 'unknownName') return;
    expect(a.names).toEqual(['q9']);
    expect(a.known.map((k) => k.name)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
  });

  it('difference with a bar that has no value says which one', () => {
    const s = scene([bar('a', 'Mon', 5), bar('b', 'Tue', null)]);
    const a = answerBarQuery(s, { kind: 'diff', a: 'mon', b: 'tue', question: true });
    expect(a.kind).toBe('missingValue');
    if (a.kind !== 'missingValue') return;
    expect(a.missing.map((m) => m.name)).toEqual(['Tue']);
  });

  it('a machine id is never used as a spoken name; the bar number is kept instead', () => {
    const s = scene([bar('bar_1', '', 4), bar('bar_2', ' ', 7)]);
    const a = answerBarQuery(s, { kind: 'extreme', ask: 'max', question: true });
    if (a.kind !== 'extreme') throw new Error('expected extreme');
    expect(a.winners).toEqual([{ id: 'bar_2', name: null, index: 2 }]);
  });

  it('a scene with no bars answers noBars', () => {
    expect(answerBarQuery({ version: 1, kind: 'geometry' }, { kind: 'total', question: true })).toEqual({
      kind: 'noBars',
    });
  });

  it('decimal differences do not speak float noise', () => {
    const s = scene([bar('a', 'A', 0.3), bar('b', 'B', 0.1)]);
    const a = answerBarQuery(s, { kind: 'diff', a: 'a', b: 'b', question: true });
    if (a.kind !== 'diff') throw new Error('expected diff');
    expect(a.diff).toBe(0.2);
  });
});
