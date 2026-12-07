// @vitest-environment jsdom
/**
 * NIGHT2-help: instructions for the new features.
 * (1) drawBack.start says how to draw with TalkBack and how to finish (Done / Cancel / system Back).
 * (2) Explore Help adds per-diagram sentences: draw it back, angle at B (geometry), bar questions (bars).
 *
 * Older Help oracles (explore.help.oracle E2/E4) fix the triangle's Help to exactly
 * helpSentences(...), so the geometry extras are core-only for now (see docs/handoffs/NIGHT2-help.md).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { HELP_EXTRA_KEYS, HELP_I18N_KEYS, HELP_KEYS, helpExtras, type HelpExtrasContext } from '../src/core/help';
import { parseExploreCommand } from '../src/flow/commands';
import { setLang, tables } from '../src/i18n';
import { setupRigEnv, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;
const LANGS = ['en', 'hi', 'gu'] as const;

const ctx = (over: Partial<HelpExtrasContext>): HelpExtrasContext => ({
  kind: 'geometry',
  raw: false,
  drawBack: false,
  hasBars: false,
  ...over,
});

describe('helpExtras (pure)', () => {
  it('geometry with Draw It Back: draw it back, then angle', () => {
    expect(helpExtras(ctx({ drawBack: true }))).toEqual(['help.drawBack', 'help.angle']);
  });
  it('geometry without Draw It Back still offers the angle', () => {
    expect(helpExtras(ctx({}))).toEqual(['help.angle']);
  });
  it('a graph: only draw it back', () => {
    expect(helpExtras(ctx({ kind: 'function_graph', drawBack: true }))).toEqual(['help.drawBack']);
  });
  it('a bar chart with bars: only the bar questions', () => {
    expect(helpExtras(ctx({ kind: 'bar_chart', hasBars: true }))).toEqual(['help.bars']);
    expect(helpExtras(ctx({ kind: 'bar_chart', hasBars: false }))).toEqual([]);
  });
  it('Raw Mode gets none of them', () => {
    expect(helpExtras(ctx({ raw: true, drawBack: true }))).toEqual([]);
    expect(helpExtras(ctx({ kind: 'bar_chart', raw: true, hasBars: true }))).toEqual([]);
    expect(helpExtras(ctx({ kind: 'unknown', drawBack: true, hasBars: true }))).toEqual([]);
  });
  it('junk is read as off and never throws', () => {
    for (const junk of [null, undefined, 1, 'x', {}, { kind: 'geometry', raw: 'false', drawBack: 'true' }]) {
      const r = helpExtras(junk as unknown as HelpExtrasContext);
      expect(r.every((k) => (HELP_EXTRA_KEYS as readonly string[]).includes(k))).toBe(true);
      expect(r).not.toContain('help.drawBack');
    }
  });
  it('extra keys are separate from HELP_KEYS but are checked as Help strings', () => {
    for (const k of HELP_EXTRA_KEYS) {
      expect((HELP_KEYS as readonly string[]).includes(k)).toBe(false);
      expect(HELP_I18N_KEYS).toContain(k);
    }
  });
});

describe('Help extra strings name phrases the app really accepts', () => {
  const bars = { hasBars: true, isGuideActive: false };
  it('en', () => {
    const e = tables.en;
    expect(e['help.drawBack']).toContain('draw it back');
    expect(e['help.angle']).toContain('angle at B');
    expect(e['help.bars']).toContain('which bar is biggest');
    expect(parseExploreCommand('draw it back', false).type).toBe('draw_back');
    expect(parseExploreCommand('angle at B', false).type).toBe('angle_at');
    expect(parseExploreCommand('which bar is biggest', bars).type).toBe('bar_query');
    expect(parseExploreCommand('total', bars).type).toBe('bar_query');
  });
  it('hi', () => {
    const h = tables.hi;
    expect(h['help.drawBack']).toContain('याद से बनाओ');
    expect(h['help.angle']).toContain('B पर कोण');
    expect(h['help.bars']).toContain('कौन सा बार सबसे बड़ा है');
    expect(h['help.bars']).toContain('कुल कितना है');
    expect(parseExploreCommand('याद से बनाओ', false).type).toBe('draw_back');
    expect(parseExploreCommand('B पर कोण', false).type).toBe('angle_at');
    expect(parseExploreCommand('कौन सा बार सबसे बड़ा है', bars).type).toBe('bar_query');
    expect(parseExploreCommand('कुल कितना है', bars).type).toBe('bar_query');
  });
  it('gu', () => {
    const g = tables.gu;
    expect(g['help.drawBack']).toContain('યાદથી દોરો');
    expect(g['help.angle']).toContain('B પરનો ખૂણો');
    expect(g['help.bars']).toContain('સૌથી મોટો કયો છે');
    expect(g['help.bars']).toContain('કુલ કેટલું છે');
    expect(parseExploreCommand('યાદથી દોરો', false).type).toBe('draw_back');
    expect(parseExploreCommand('B પરનો ખૂણો', false).type).toBe('angle_at');
    expect(parseExploreCommand('સૌથી મોટો કયો છે', bars).type).toBe('bar_query');
    expect(parseExploreCommand('કુલ કેટલું છે', bars).type).toBe('bar_query');
  });
  it('each is one short sentence-ish line (Help stays short)', () => {
    for (const lang of LANGS) for (const k of HELP_EXTRA_KEYS) expect((tables[lang][k] ?? '').length).toBeLessThan(120);
  });
});

describe('drawBack.start tells a TalkBack user how to draw and how to finish', () => {
  it('en names the TalkBack gesture, one stroke per gesture, Done, Cancel and system Back', () => {
    const s = tables.en['drawBack.start'] ?? '';
    expect(s).toContain('double-tap and hold, then drag');
    expect(s).toMatch(/each (line|stroke)/i);
    expect(s).toContain(tables.en['drawBack.done']);
    expect(s).toContain(tables.en['drawBack.cancel']);
    expect(s).toMatch(/phone's Back/);
  });
  for (const lang of ['hi', 'gu'] as const) {
    it(`${lang} uses the real button names, not English Done/Cancel`, () => {
      const s = tables[lang]['drawBack.start'] ?? '';
      expect(s).toContain(tables[lang]['drawBack.done']);
      expect(s).toContain(tables[lang]['drawBack.cancel']);
      expect(s).not.toMatch(/\bDone\b|\bCancel\b/);
      expect(s).toContain('TalkBack');
      expect(s).not.toBe(tables.en['drawBack.start']);
    });
  }
});

function pressHelp(rig: Rig): string {
  const b = rig.container.querySelector<HTMLButtonElement>('.gt-explore__help');
  if (!b) throw new Error('no Help button');
  rig.clearCalls();
  act(() => b.click());
  const spoken = rig.spoken();
  expect(spoken).toHaveLength(1);
  return spoken[0] ?? '';
}

describe('Explore Help speaks only what applies to this diagram', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });
  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('a graph: draw it back, no angle, no bars; base Help still there', async () => {
    await withExplore({ scene: sine }, (rig) => {
      const text = pressHelp(rig);
      expect(text).toContain(tables.en['help.touch']);
      expect(text).toContain(tables.en['help.drawBack']);
      expect(text).not.toContain(tables.en['help.angle']);
      expect(text).not.toContain(tables.en['help.bars']);
    });
  });

  it('a bar chart: the bar questions, no draw it back, no angle', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      const text = pressHelp(rig);
      expect(text).toContain(tables.en['help.bars']);
      expect(text).not.toContain(tables.en['help.drawBack']);
      expect(text).not.toContain(tables.en['help.angle']);
    });
  });

  it('Hindi and Gujarati bar chart Help uses the translated sentence', async () => {
    for (const lang of ['hi', 'gu'] as const) {
      setLang(lang);
      await withExplore({ scene: barchart }, (rig) => {
        expect(pressHelp(rig)).toContain(tables[lang]['help.bars']);
      });
    }
  });

  it('Raw Mode: none of the extras', async () => {
    await withExplore({ scene: { ...sine, kind: 'unknown' } as DiagramScene }, (rig) => {
      const text = pressHelp(rig);
      for (const k of HELP_EXTRA_KEYS) expect(text).not.toContain(tables.en[k]);
    });
  });

  it('the canvas keeps its size when the long Help is shown', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      const c = rig.container.querySelector('canvas')!;
      const before = [c.getAttribute('width'), c.getAttribute('height'), c.getAttribute('style')];
      pressHelp(rig);
      expect([c.getAttribute('width'), c.getAttribute('height'), c.getAttribute('style')]).toEqual(before);
    });
  });

  it('geometry Help is unchanged (held back by oracle E2/E4)', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      const text = pressHelp(rig);
      expect(text).not.toContain(tables.en['help.angle']);
      expect(text).not.toContain(tables.en['help.drawBack']);
    });
  });
});
