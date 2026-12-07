// @vitest-environment jsdom
/**
 * NIGHT3 fixes (docs/handoffs/NIGHT3-rehearsal.md, NIGHT3-drawback-stress.md), written before the code:
 * (1) a later answer that is not a one-bar target clears the stale "Guide me" button;
 * (2) "Thinking..." is spoken once on an online voice question;
 * (3) graph Help (button and the "help" command) names the graph commands;
 * (4) the Guide my finger switch shows On / Off as text (outside the button: older tests fix its name);
 * (5) draw mode strokes only the current stroke on a move, not every stroke.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import barchartJson from '../public/samples/barchart.json';
import { LabSettings } from '../src/components/LabSettings';
import { setStoredGuideSetting } from '../src/config/features';
import { HELP_GRAPH_KEY, HELP_I18N_KEYS, helpGraphKeys } from '../src/core/help';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { parseExploreCommand } from '../src/flow/commands';
import { setLang, t, tables } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;
const LANGS = ['en', 'hi', 'gu'] as const;

async function voice(rig: Rig, phrase: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(phrase);
  await rig.flush();
}

const guideMe = (rig: Rig) => rig.container.querySelector('[data-testid="explore-guide-me"]');

describe('night3 (1): a later answer clears a stale Guide me offer', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });
  afterEach(teardownRigEnv);

  it('smallest offers Guide me; total (no single bar) removes it', async () => {
    await withExplore({ scene: barchart, guide: true }, async (rig) => {
      await voice(rig, 'which bar is smallest');
      expect(guideMe(rig)).not.toBeNull();
      await voice(rig, 'total');
      expect(guideMe(rig)).toBeNull();
    });
  });

  it('biggest offers Guide me; a difference question removes it', async () => {
    await withExplore({ scene: barchart, guide: true }, async (rig) => {
      await voice(rig, 'which bar is biggest');
      expect(guideMe(rig)).not.toBeNull();
      await voice(rig, 'difference between Q1 and Q4');
      expect(guideMe(rig)).toBeNull();
    });
  });

  it('an online answer without a target clears it too', async () => {
    await withExplore({ scene: barchart, guide: true, askAnswer: 'It shows sales.' }, async (rig) => {
      await voice(rig, 'which bar is smallest');
      expect(guideMe(rig)).not.toBeNull();
      await voice(rig, 'what does this chart show');
      expect(rig.spoken().join(' ')).toContain('It shows sales.');
      expect(guideMe(rig)).toBeNull();
    });
  });

  it('repeat keeps the offer (it re-speaks the same answer)', async () => {
    await withExplore({ scene: barchart, guide: true }, async (rig) => {
      await voice(rig, 'which bar is smallest');
      await voice(rig, 'repeat');
      expect(guideMe(rig)).not.toBeNull();
    });
  });
});

describe('night3 (2): Thinking is spoken once on an online voice question', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });
  afterEach(teardownRigEnv);

  it('voice "how long is AC" speaks Thinking exactly once, then the answer', async () => {
    await withExplore({ scene: triangle, askAnswer: 'AC is 5 cm.' }, async (rig) => {
      rig.clearCalls();
      await voice(rig, 'how long is AC');
      const spoken = rig.spoken();
      expect(spoken.filter((s) => s === t('ask.thinking'))).toHaveLength(1);
      expect(spoken.join(' ')).toContain('AC is 5 cm.');
      expect(rig.container.querySelector('.gt-explore__status')?.textContent ?? '').not.toBe('');
    });
  });
});

describe('night3 (3): graph Help names the graph commands', () => {
  it('helpGraphKeys: graphs only, never raw or junk', () => {
    expect(helpGraphKeys({ kind: 'function_graph', raw: false })).toEqual([HELP_GRAPH_KEY]);
    expect(helpGraphKeys({ kind: 'function_graph', raw: true })).toEqual([]);
    expect(helpGraphKeys({ kind: 'geometry', raw: false })).toEqual([]);
    expect(helpGraphKeys({ kind: 'bar_chart', raw: false })).toEqual([]);
    for (const junk of [null, undefined, 1, 'x', {}, { kind: 'function_graph', raw: 'false' }]) {
      expect(helpGraphKeys(junk as never)).toEqual([]);
    }
    expect(HELP_I18N_KEYS).toContain(HELP_GRAPH_KEY);
  });

  it('the graph sentence and graph command list name phrases the app accepts, in en/hi/gu', () => {
    const phrases: Record<(typeof LANGS)[number], string[]> = {
      en: ['how many peaks', 'how many zeros', 'next peak'],
      hi: ['कितने शिखर', 'कितने कटान', 'अगला शिखर'],
      gu: ['કેટલા શિખર', 'કેટલા છેદન', 'આગલું શિખર'],
    };
    for (const lang of LANGS) {
      for (const key of [HELP_GRAPH_KEY, 'commands.helpGraph']) {
        const s = tables[lang][key] ?? '';
        expect(s.length, `${lang} ${key}`).toBeGreaterThan(0);
        expect(s.length, `${lang} ${key} short`).toBeLessThan(160);
        for (const p of phrases[lang]) {
          expect(s, `${lang} ${key} names ${p}`).toContain(p);
          expect(parseExploreCommand(p).type).toBe('landmark');
        }
      }
    }
    // "next corner" makes no sense on a graph.
    expect(tables.en['commands.helpGraph']).not.toContain('next corner');
  });

  describe('in Explore', () => {
    beforeEach(() => {
      setupRigEnv();
      setLang('en');
    });
    afterEach(() => {
      setLang('en');
      teardownRigEnv();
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

    it('Help button on the sine graph: base Help, draw it back, then the graph commands', async () => {
      await withExplore({ scene: sine }, (rig) => {
        const text = pressHelp(rig);
        const iTouch = text.indexOf(tables.en['help.touch']!);
        const iDraw = text.indexOf(tables.en['help.drawBack']!);
        const iGraph = text.indexOf(tables.en[HELP_GRAPH_KEY]!);
        expect(iTouch).toBeGreaterThanOrEqual(0);
        expect(iDraw).toBeGreaterThan(iTouch);
        expect(iGraph).toBeGreaterThan(iDraw);
      });
    });

    it('Hindi and Gujarati graph Help use the translated sentence', async () => {
      for (const lang of ['hi', 'gu'] as const) {
        setLang(lang);
        await withExplore({ scene: sine }, (rig) => {
          expect(pressHelp(rig)).toContain(tables[lang][HELP_GRAPH_KEY]);
        });
      }
    });

    it('triangle, bars and Raw Mode Help do not get the graph sentence', async () => {
      for (const scene of [triangle, barchart, { ...sine, kind: 'unknown' } as DiagramScene]) {
        await withExplore({ scene }, (rig) => {
          expect(pressHelp(rig)).not.toContain(tables.en[HELP_GRAPH_KEY]);
        });
      }
    });

    it('saying "help" on the graph lists graph commands plus draw it back; on the triangle it is unchanged', async () => {
      await withExplore({ scene: sine }, async (rig) => {
        rig.clearCalls();
        await voice(rig, 'help');
        const text = rig.spoken().join(' ');
        expect(text).toContain(tables.en['commands.helpGraph']);
        expect(text).toContain(tables.en['help.drawBack']);
        expect(text).not.toContain(tables.en['commands.help']);
      });
      await withExplore({ scene: triangle }, async (rig) => {
        rig.clearCalls();
        await voice(rig, 'help');
        expect(rig.spoken()).toContain(tables.en['commands.help']);
      });
    });
  });
});

describe('night3 (4): Guide my finger shows On / Off as text', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_FEATURE_GUIDE', '1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setStoredGuideSetting(false);
    setLang('en');
  });

  function drivers(): Drivers {
    return {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(() => true), stop: vi.fn() },
      audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'running' },
      speech: { speak: vi.fn(), listen: vi.fn(), canSpeak: true, canListen: false },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;
  }

  function guideSection(html: string): string {
    const start = html.indexOf('lab-settings-section-guide');
    expect(start).toBeGreaterThanOrEqual(0);
    return html.slice(start, html.indexOf('</section>', start));
  }

  for (const lang of LANGS) {
    it(`${lang}: the state text follows the setting and the switch name stays fixed`, () => {
      setLang(lang);
      for (const on of [false, true]) {
        setStoredGuideSetting(on);
        const html = renderToStaticMarkup(createElement(LabSettings, { open: true, onClose: vi.fn(), drivers: drivers() }));
        const section = guideSection(html);
        const state = on ? t('lab.settings.stateOn') : t('lab.settings.stateOff');
        const other = on ? t('lab.settings.stateOff') : t('lab.settings.stateOn');
        expect(section).toContain('data-testid="lab-settings-guide-state"');
        expect(section).toMatch(new RegExp(`data-testid="lab-settings-guide-state"[^>]*>${state}<`));
        expect(section).not.toMatch(new RegExp(`data-testid="lab-settings-guide-state"[^>]*>${other}<`));
        expect(section).toContain(`aria-checked="${on}"`);
        // The switch's own text is still only its name.
        expect(section).toMatch(new RegExp(`role="switch"[^>]*>${t('lab.settings.guide')}</button>`));
      }
      if (lang !== 'en') {
        expect(tables[lang]['lab.settings.stateOn']).not.toBe(tables.en['lab.settings.stateOn']);
        expect(tables[lang]['lab.settings.stateOff']).not.toBe(tables.en['lab.settings.stateOff']);
      }
    });
  }
});

describe('night3 (5): draw mode strokes only the current stroke on a move', () => {
  let strokes = 0;

  beforeEach(() => {
    setupRigEnv();
    setLang('en');
    strokes = 0;
    const proto = HTMLCanvasElement.prototype;
    const prev = proto.getContext;
    proto.getContext = function getContext(this: HTMLCanvasElement): unknown {
      const store: Record<string | symbol, unknown> = { canvas: this };
      return new Proxy(store, {
        get(target, p) {
          if (p in target) return target[p];
          const fn = p === 'stroke' ? () => void (strokes += 1) : () => undefined;
          target[p] = fn;
          return fn;
        },
        set(target, p, v) {
          target[p] = v;
          return true;
        },
      });
    } as unknown as typeof proto.getContext;
    // teardownRigEnv restores the original getContext; put the rig's null one back first.
    afterEachRestore = () => {
      proto.getContext = prev;
    };
  });
  let afterEachRestore: () => void = () => {};
  afterEach(() => {
    afterEachRestore();
    teardownRigEnv();
  });

  it('with 6 strokes drawn, one more move strokes at most once', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await voice(rig, 'draw it back');
      expect(rig.container.querySelector('button')).not.toBeNull();
      for (let k = 0; k < 6; k++) {
        const y = (0.2 + k * 0.1) * SIZE;
        rig.down(0.2 * SIZE, y);
        for (let i = 1; i <= 5; i++) rig.move((0.2 + i * 0.1) * SIZE, y);
        rig.up(0.7 * SIZE, y);
      }
      rig.down(0.2 * SIZE, 0.85 * SIZE);
      rig.move(0.3 * SIZE, 0.85 * SIZE);
      strokes = 0;
      rig.move(0.4 * SIZE, 0.85 * SIZE);
      rig.advance(50);
      expect(strokes).toBeLessThanOrEqual(1);
      expect(strokes).toBeGreaterThanOrEqual(1);
    });
  });
});
