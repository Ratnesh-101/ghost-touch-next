/**
 * Bar-chart questions through the Explore command parser and executor (typed and voice share
 * this path). Older behaviour stays: without hasBars nothing changes, and with Guide on a bare
 * "tallest bar" still starts the Guide as before.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { makeInsetViewport } from '../src/core/geometry';
import type { Bar, DiagramScene } from '../src/core/scene';
import {
  executeExploreCommand,
  parseExploreCommand,
  type ExploreCommandContext,
} from '../src/flow/commands';
import { setLang, t, tables, tf } from '../src/i18n';
import barJson from '../public/samples/barchart.json';

const barchart = barJson as unknown as DiagramScene;

function ctx(scene: DiagramScene, guide: boolean): ExploreCommandContext {
  return {
    scene,
    view: makeInsetViewport(360, 360),
    cursorNorm: null,
    lastSpoken: '',
    currentCornerIndex: 0,
    currentRate: 'normal',
    isGuiding: false,
    isGuideActive: guide,
  };
}

function run(phrase: string, scene: DiagramScene, guide = false) {
  const cmd = parseExploreCommand(phrase, { isGuideActive: guide, hasBars: true, scene });
  return { cmd, res: executeExploreCommand(cmd, ctx(scene, guide)) };
}

function bar(id: string, label: string, value: number | null): Bar {
  return { id, label, value: value as number, x0: 0.1, x1: 0.2, y_base: 0.9, y_top: 0.5 };
}

afterEach(() => setLang('en'));

describe('parse: bar questions only when the scene has bars', () => {
  it('hasBars off: the old parse is unchanged', () => {
    expect(parseExploreCommand('which bar is biggest', { isGuideActive: false }).type).toBe('unknown');
    expect(parseExploreCommand('tallest bar', false).type).toBe('unknown');
    expect(parseExploreCommand('tallest bar', true).type).toBe('guide_semantic');
  });

  it('Guide on: a bare "tallest bar" is still a Guide command; a question is a bar question', () => {
    expect(parseExploreCommand('tallest bar', { isGuideActive: true, hasBars: true }).type).toBe('guide_semantic');
    expect(parseExploreCommand('find the smallest bar', { isGuideActive: true, hasBars: true }).type).toBe(
      'guide_semantic',
    );
    expect(parseExploreCommand('which bar is tallest', { isGuideActive: true, hasBars: true }).type).toBe('bar_query');
  });

  it('Guide off: "tallest bar" is answered, not sent online', () => {
    expect(parseExploreCommand('tallest bar', { isGuideActive: false, hasBars: true }).type).toBe('bar_query');
  });

  it('other commands keep their meaning on a bar chart', () => {
    const o = { isGuideActive: true, hasBars: true };
    expect(parseExploreCommand('where am i', o).type).toBe('where_am_i');
    expect(parseExploreCommand('take me to Q1', o).type).toBe('guide_to');
    expect(parseExploreCommand('help', o).type).toBe('help');
    expect(parseExploreCommand('describe', o).type).toBe('describe');
    expect(parseExploreCommand('stop', o).type).toBe('stop');
    expect(parseExploreCommand('next peak', o).type).toBe('landmark');
  });
});

describe('execute: spoken answers', () => {
  it('biggest, Guide off: answer only, no Guide offer', () => {
    const { res } = run('which bar is biggest', barchart);
    expect(res.speech).toBe(tf('bars.max.one', { name: 'Q4', value: '32' }));
    expect(res.earcon).toBe('success');
    expect(res.offerTarget).toBeUndefined();
    expect(res.guideTarget).toBeUndefined();
  });

  it('biggest, Guide on: answer plus the usual Guide me offer for that bar', () => {
    const { res } = run('which bar is biggest', barchart, true);
    expect(res.speech).toBe(`${tf('bars.max.one', { name: 'Q4', value: '32' })} ${t('ask.guideOffer')}`);
    expect(res.offerTarget).toEqual({ kind: 'element', elementId: 'q4' });
    expect(res.guideTarget).toBeUndefined();
  });

  it('smallest, difference and total', () => {
    expect(run('which is smallest', barchart).res.speech).toBe(tf('bars.min.one', { name: 'Q1', value: '10' }));
    expect(run('difference between Q1 and Q4', barchart).res.speech).toBe(
      tf('bars.diff.more', { big: 'Q4', bigValue: '32', small: 'Q1', smallValue: '10', diff: '22' }),
    );
    expect(run('total', barchart).res.speech).toBe(tf('bars.total', { value: '85', n: '4' }));
  });

  it('a tie names every bar and offers no single Guide target', () => {
    const s: DiagramScene = { version: 1, kind: 'bar_chart', bars: [bar('a', 'Mon', 9), bar('b', 'Tue', 9), bar('c', 'Wed', 1)] };
    const { res } = run('which is biggest', s, true);
    expect(res.speech).toBe(tf('bars.max.tie', { names: 'Mon, Tue', value: '9' }));
    expect(res.offerTarget).toBeUndefined();
  });

  it('missing values and unknown names are said plainly', () => {
    const s: DiagramScene = { version: 1, kind: 'bar_chart', bars: [bar('a', 'Mon', 5), bar('b', 'Tue', null)] };
    expect(run('which is biggest', s).res.speech).toBe(
      `${tf('bars.max.one', { name: 'Mon', value: '5' })} ${tf('bars.notCounted', { names: 'Tue' })}`,
    );
    expect(run('total', s).res.speech).toBe(tf('bars.totalPartial', { names: 'Tue', n: '1', value: '5' }));
    const d = run('difference between Mon and Tue', s).res;
    expect(d.speech).toBe(tf('bars.diffMissing', { names: 'Tue' }));
    expect(d.earcon).toBe('error');
    const u = run('difference between Mon and Fri', s).res;
    expect(u.speech).toBe(tf('bars.unknownName', { name: 'fri', names: 'Mon, Tue' }));
    expect(u.earcon).toBe('error');
    const none: DiagramScene = { version: 1, kind: 'bar_chart', bars: [bar('a', 'Mon', null)] };
    expect(run('which is biggest', none).res.speech).toBe(t('bars.noValues'));
  });

  it('equal bars: no difference', () => {
    const s: DiagramScene = { version: 1, kind: 'bar_chart', bars: [bar('a', 'Mon', 4), bar('b', 'Tue', 4)] };
    expect(run('difference between Mon and Tue', s).res.speech).toBe(
      tf('bars.diff.equal', { a: 'Mon', b: 'Tue', value: '4' }),
    );
  });

  it('an unnamed bar is spoken by its number', () => {
    const s: DiagramScene = { version: 1, kind: 'bar_chart', bars: [bar('bar_1', '', 3), bar('bar_2', '', 8)] };
    expect(run('which is biggest', s).res.speech).toBe(
      tf('bars.max.one', { name: tf('bars.unnamed', { n: '2' }), value: '8' }),
    );
  });

  it('Hindi and Gujarati questions answer in the chosen language', () => {
    setLang('hi');
    expect(run('कौन सा बार सबसे बड़ा है', barchart).res.speech).toBe(tf('bars.max.one', { name: 'Q4', value: '32' }));
    expect(run('Q1 और Q4 में अंतर', barchart).res.speech).toContain('22');
    setLang('gu');
    expect(run('સૌથી નાનો કયો છે', barchart).res.speech).toBe(tf('bars.min.one', { name: 'Q1', value: '10' }));
    expect(run('કુલ કેટલું છે', barchart).res.speech).toBe(tf('bars.total', { value: '85', n: '4' }));
  });
});

describe('questions that are not about named bars reach Ask', () => {
  const o = { isGuideActive: false, hasBars: true, scene: barchart };
  it.each([
    'difference between the tallest and shortest bar',
    'what is the difference between the tallest and the shortest bar',
    'what is 50 minus 20',
    '50 minus 20',
    'how many bars are there in total',
    'कुल कितने बार हैं',
    'કુલ કેટલા બાર છે',
    'difference between Q1 and the average of all bars',
    'Q1 minus 5',
  ])('"%s" is not a bar command', (phrase) => {
    expect(parseExploreCommand(phrase, o).type).not.toBe('bar_query');
  });

  it('two real bars, or one real bar and a one-word name, stay the command', () => {
    expect(parseExploreCommand('difference between Q1 and Q4', o).type).toBe('bar_query');
    expect(parseExploreCommand('what is Q4 minus Q1', o)).toMatchObject({
      type: 'bar_query',
      barQuery: { kind: 'diff', a: 'q4', b: 'q1' },
    });
    expect(parseExploreCommand('difference between Q1 and Q9', o).type).toBe('bar_query');
  });
});

describe('i18n: every bars.* key exists in en, hi and gu with the same placeholders', () => {
  const keys = Object.keys(tables.en).filter((k) => k.startsWith('bars.'));
  it('there are bar keys', () => {
    expect(keys.length).toBeGreaterThanOrEqual(12);
  });
  it.each(keys)('%s', (k) => {
    const ph = (s: string | undefined) => (s ?? '').match(/\{[a-zA-Z]+\}/g)?.sort() ?? [];
    for (const lang of ['hi', 'gu'] as const) {
      expect(tables[lang][k], `${lang} ${k}`).toBeTruthy();
      expect(tables[lang][k]).not.toBe(tables.en[k]);
      expect(ph(tables[lang][k])).toEqual(ph(tables.en[k]));
    }
  });
});
