// @vitest-environment jsdom
/**
 * Integration and i18n tests for "Range Check" on the real `Explore` screen.
 *
 * Written test-first to verify:
 * - Visible Range button (>= 48px, accessible name) on bar_chart scenes; hidden on others/Raw.
 * - Opening Range UI gives an accessible way to type or say the range without changing canvas size.
 * - Setting a range speaks the summary ("2 of 4 in range. Q1 is below, by 5. Q4 is above, by 4.")
 *   offline with no fetch, no haptics, no tones.
 * - Tracing bars while a range is active appends ", above range" / ", below range" / ", in range"
 *   without changing haptics or tones.
 * - Boundary values count as in range; bars without numeric values report "no value";
 *   at most 3 out-of-range bars are named then a count; internal ids never spoken.
 * - Range resets on scene change and can be cleared ("clear range").
 * - Graphs, geometry, unknown and Raw Mode say "Range check works on bar charts only."
 * - Invalid/unclear ranges say "I did not catch a range. Say, for example, normal range 70 to 140."
 * - i18n parity in en/hi/gu (bars: स्तंभ / સ્તંભ).
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { setLang, tables } from '../src/i18n';
import { Explore } from '../src/screens/Explore';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const barchart = barchartJson as unknown as DiagramScene;
const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;

function rangeButton(rig: Rig): HTMLButtonElement | null {
  return rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-range"]');
}

function pressRange(rig: Rig): void {
  const btn = rangeButton(rig);
  if (!btn) throw new Error('Range button ([data-testid="explore-range"]) not found');
  act(() => btn.click());
}

async function voice(rig: Rig, phrase: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(phrase);
  await rig.flush();
}

function submitRangeBox(rig: Rig, value: string): void {
  const input = rig.container.querySelector<HTMLInputElement>('#gt-range-input');
  const form = rig.container.querySelector<HTMLFormElement>('[data-testid="explore-range-form"]');
  if (!input || !form) throw new Error('Range form not open');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

describe('Range Check in Explore', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('shows accessible >= 48px Range button on bar charts only', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      const btn = rangeButton(rig);
      expect(btn).not.toBeNull();
      expect(btn!.getAttribute('aria-label')).toBe(tables.en['range.button']);
      expect(btn!.style.minWidth).toBe('48px');
      expect(btn!.style.minHeight).toBe('48px');
    });

    for (const [scene, isRaw] of [
      [triangle, false],
      [sine, false],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
      [barchart, true],
    ] as const) {
      await withExplore({ scene, isRaw }, (rig) => {
        expect(rangeButton(rig)).toBeNull();
      });
    }
  });

  it('Range button opens accessible input & speak controls without changing canvas, sets range, and tags traced bars', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await withExplore({ scene: barchart }, (rig) => {
      const canvas = rig.container.querySelector('canvas')!;
      const beforeCanvas = [canvas.getAttribute('width'), canvas.getAttribute('height'), canvas.getAttribute('style')];

      rig.clearCalls();
      pressRange(rig);
      expect(rig.spoken()[0]).toBe(tables.en['range.prompt']);
      expect(rig.vibrations()).toEqual([]);
      expect(rig.tones()).toEqual([]);
      expect(rig.earcons()).toEqual([]);

      const input = rig.container.querySelector<HTMLInputElement>('#gt-range-input');
      const speakBtn = rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-range-speak"]');
      const closeBtn = rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-range-close"]');
      expect(input).not.toBeNull();
      expect(speakBtn).not.toBeNull();
      expect(closeBtn).not.toBeNull();
      expect([canvas.getAttribute('width'), canvas.getAttribute('height'), canvas.getAttribute('style')]).toEqual(
        beforeCanvas,
      );

      // barchart.json: Q1=10, Q2=25, Q3=18, Q4=32
      // Set range 15 to 28 -> 2 of 4 in range (Q2, Q3); Q1 below by 5; Q4 above by 4.
      rig.clearCalls();
      submitRangeBox(rig, 'normal range 15 to 28');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(rig.vibrations()).toEqual([]);
      expect(rig.tones()).toEqual([]);
      expect(rig.earcons()).toEqual([]);
      const summary = rig.spoken()[0] ?? '';
      expect(summary).toContain('2 of 4 in range');
      expect(summary).toContain('Q1 is below, by 5');
      expect(summary).toContain('Q4 is above, by 4');

      // Now trace Q1 (x=0.195, y=0.75) -> should tag ", below range" and keep haptics/tones intact
      rig.clearCalls();
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      expect(rig.spoken()[0]).toBe('Q1, 10, below range');
      const q1Tones = rig.tones();
      expect(q1Tones.length).toBeGreaterThan(0);

      // Move to Q2 (x=0.395, y=0.6) -> ", in range"
      rig.clearCalls();
      rig.move(0.395 * SIZE, 0.6 * SIZE);
      expect(rig.spoken()[0]).toBe('Q2, 25, in range');

      // Move to Q4 (x=0.795, y=0.6) -> ", above range"
      rig.clearCalls();
      rig.move(0.795 * SIZE, 0.6 * SIZE);
      expect(rig.spoken()[0]).toBe('Q4, 32, above range');
      rig.up(0.795 * SIZE, 0.6 * SIZE);
    });
  });

  it('supports Speak inside Range UI, boundary inclusivity, clear range, and reset on scene change', async () => {
    await withExplore({ scene: barchart }, async (rig) => {
      pressRange(rig);
      const speakBtn = rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-range-speak"]')!;
      rig.clearCalls();
      act(() => speakBtn.click());
      await rig.resolveListen('10 to 25');
      await rig.flush();

      // Boundaries 10 (Q1) and 25 (Q2) are both in range; Q3 (18) in range; Q4 (32) above by 7.
      const msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('3 of 4 in range');
      expect(msg).toContain('Q4 is above, by 7');

      rig.clearCalls();
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      expect(rig.spoken()[0]).toBe('Q1, 10, in range');
      rig.up(0.195 * SIZE, 0.75 * SIZE);

      // "which are out of range" repeats the summary
      rig.clearCalls();
      await voice(rig, 'which are out of range');
      expect(rig.spoken()[0]).toContain('3 of 4 in range');

      // "clear range" clears the tag
      rig.clearCalls();
      await voice(rig, 'clear range');
      expect(rig.spoken()[0]).toBe(tables.en['range.cleared']);

      rig.clearCalls();
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      expect(rig.spoken()[0]).toBe('Q1, 10');
      rig.up(0.195 * SIZE, 0.75 * SIZE);

      // Set a range again, then switch scene -> range must be reset
      await voice(rig, 'above 20');
      await rig.rerender({ ...barchart, title: 'Next chart' });
      rig.clearCalls();
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      expect(rig.spoken()[0]).toBe('Q1, 10');
    });
  });

  it('rejects lo >= hi and unclear range input with the exact spoken message', async () => {
    await withExplore({ scene: barchart }, async (rig) => {
      rig.clearCalls();
      await voice(rig, 'normal range 140 to 70');
      expect(rig.spoken()[0]).toBe('I did not catch a range. Say, for example, normal range 70 to 140.');

      pressRange(rig);
      rig.clearCalls();
      submitRangeBox(rig, 'not a range');
      expect(rig.spoken()[0]).toBe('I did not catch a range. Say, for example, normal range 70 to 140.');
      // Input remains open so user can retry
      expect(rig.container.querySelector('#gt-range-input')).not.toBeNull();
    });
  });

  it('caps named out-of-range bars at 3 then a count, reports no value bars, and never speaks internal ids', async () => {
    const healthChart: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Glucose',
      bars: [
        { id: 'bar_1', label: '', value: 160, x0: 0.05, x1: 0.15, y_top: 0.2, y_base: 0.9 },
        { id: 'tue', label: 'Tuesday', value: 160, x0: 0.2, x1: 0.3, y_top: 0.2, y_base: 0.9 },
        { id: 'wed', label: 'Wednesday', value: 50, x0: 0.35, x1: 0.45, y_top: 0.6, y_base: 0.9 },
        { id: 'thu', label: 'Thursday', value: 180, x0: 0.5, x1: 0.6, y_top: 0.1, y_base: 0.9 },
        { id: 'fri', label: 'Friday', value: 100, x0: 0.65, x1: 0.75, y_top: 0.4, y_base: 0.9 },
        { id: 'raw_p9', label: 'Saturday', value: Number.NaN, x0: 0.8, x1: 0.9, y_top: 0.8, y_base: 0.9 },
      ],
    };

    await withExplore({ scene: healthChart }, async (rig) => {
      rig.clearCalls();
      await voice(rig, 'normal range 70 to 140');
      const msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('1 of 6 in range.');
      expect(msg).not.toContain('bar_1');
      expect(msg).toContain('bar 1 is above, by 20');
      expect(msg).toContain('Tuesday is above, by 20');
      expect(msg).toContain('Wednesday is below, by 20');
      // 4th out-of-range bar (Thursday) is summarized in remaining count, not named
      expect(msg).not.toContain('Thursday');
      expect(msg).toContain('1 more out of range');
      // Missing value bar is reported as "no value" and never counted as in range
      expect(msg).toContain('Saturday, no value');
    });
  });

  it('refuses graphs, geometry, unknown and Raw Mode with "Range check works on bar charts only."', async () => {
    for (const [scene, isRaw] of [
      [triangle, false],
      [sine, false],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
      [barchart, true],
    ] as const) {
      await withExplore({ scene, isRaw }, async (rig) => {
        rig.clearCalls();
        await voice(rig, 'normal range 70 to 140');
        expect(rig.spoken()[0]).toBe('Range check works on bar charts only.');
      });
    }
  });

  it('Finding 9: 300ms lift-quiet timer does not cut off Range speech after lifting a finger', async () => {
    await withExplore({ scene: barchart }, async (rig) => {
      // Touch Q1 and lift -> arms 300ms liftSpeechQuietTimer
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      rig.up(0.195 * SIZE, 0.75 * SIZE);
      rig.advance(100);
      rig.clearCalls();

      // Open Range within 300ms of lift
      pressRange(rig);
      expect(rig.spoken()[0]).toBe(tables.en['range.prompt']);
      rig.advance(250);
      expect(rig.stopSpeaking).not.toHaveBeenCalled();

      // Touch Q1, lift, submit Range box within 300ms
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      rig.up(0.195 * SIZE, 0.75 * SIZE);
      rig.advance(100);
      rig.clearCalls();
      submitRangeBox(rig, '15 to 28');
      expect(rig.spoken()[0]).toContain('2 of 4 in range');
      rig.advance(250);
      expect(rig.stopSpeaking).not.toHaveBeenCalled();

      // Touch Q1, lift, run typed/voice range command within 300ms
      rig.down(0.195 * SIZE, 0.75 * SIZE);
      rig.up(0.195 * SIZE, 0.75 * SIZE);
      rig.advance(100);
      rig.clearCalls();
      await voice(rig, 'clear range');
      expect(rig.spoken()[0]).toBe(tables.en['range.cleared']);
      rig.advance(250);
      // stopSpeaking may be called once when voice listening opens, never AFTER range speech
      const speakOrder = rig.speak.mock.invocationCallOrder[0] ?? 0;
      const stopOrders = rig.stopSpeaking.mock.invocationCallOrder;
      expect(stopOrders.some((order) => order > speakOrder)).toBe(false);
    });
  });

  it('Finding 10: Ask failure opens Ask typing box even when Range box was open, and Ask range command closes Range box', async () => {
    // Part A: Ask voice fails (no-speech) while Range box is open
    const speak = vi.fn();
    const drivers = {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(() => true), stop: vi.fn() },
      audio: {
        unlock: vi.fn(),
        setTone: vi.fn(),
        setGuideTone: vi.fn(),
        beep: vi.fn(),
        playEarcon: vi.fn(),
        playClick: vi.fn(),
        state: 'running',
      },
      speech: {
        speak,
        listen: vi.fn().mockRejectedValue(new Error('no-speech')),
        stopSpeaking: vi.fn(),
        cancelListen: vi.fn(),
        isSpeaking: vi.fn(() => false),
        getRate: () => 'normal',
        canSpeak: true,
        canListen: true,
      },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(Explore, {
            scene: barchart,
            announced: 'Diagram',
            drivers,
            onBack: vi.fn(),
          }),
        );
      });

      const rangeBtn = container.querySelector<HTMLButtonElement>('[data-testid="explore-range"]')!;
      act(() => rangeBtn.click());
      expect(container.querySelector('[data-testid="explore-range-form"]')).not.toBeNull();

      const askBtn = container.querySelector<HTMLButtonElement>('.gt-explore__ask')!;
      await act(async () => {
        askBtn.click();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(container.querySelector('[data-testid="explore-range-form"]')).toBeNull();
      expect(container.querySelector('#gt-ask-input')).not.toBeNull();
    } finally {
      act(() => root.unmount());
      container.remove();
    }

    // Part B: Ask voice sets range while Range box is open -> closes stale Range box
    await withExplore({ scene: barchart }, async (rig) => {
      pressRange(rig);
      expect(rig.container.querySelector('[data-testid="explore-range-form"]')).not.toBeNull();
      await voice(rig, 'normal range 15 to 28');
      expect(rig.container.querySelector('[data-testid="explore-range-form"]')).toBeNull();
    });
  });

  it('Finding 12: bare "above 0" / "70 to 140" on graphs or geometry goes to Ask instead of bars-only refusal', async () => {
    for (const scene of [sine, triangle]) {
      const fetchSpy = vi.fn(
        async (_input?: RequestInfo | URL) =>
          new Response(JSON.stringify({ answer: 'From Ask backend.', source: 'facts' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );
      vi.stubGlobal('fetch', fetchSpy);

      await withExplore({ scene }, async (rig) => {
        rig.clearCalls();
        await voice(rig, 'above 0');
        expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/api/v1/ask'))).toBe(true);
        expect(rig.spoken().join(' ')).not.toContain('Range check works on bar charts only.');
      });
    }
  });

  it('Finding 1: short machine ids (b1, bar1, bar-1, bar_a) are never spoken in Explore range summary', async () => {
    const machineScene: DiagramScene = {
      version: 1,
      kind: 'bar_chart',
      title: 'Readings',
      bars: [
        { id: 'b1', label: '', value: 160, x0: 0.1, x1: 0.2, y_top: 0.2, y_base: 0.9 },
        { id: 'bar1', label: '', value: 50, x0: 0.3, x1: 0.4, y_top: 0.6, y_base: 0.9 },
        { id: 'bar-1', label: '', value: 180, x0: 0.5, x1: 0.6, y_top: 0.1, y_base: 0.9 },
        { id: 'bar_a', label: '', value: 100, x0: 0.7, x1: 0.8, y_top: 0.4, y_base: 0.9 },
      ],
    };
    await withExplore({ scene: machineScene }, async (rig) => {
      rig.clearCalls();
      await voice(rig, 'normal range 70 to 140');
      const msg = rig.spoken()[0] ?? '';
      expect(msg).not.toMatch(/\bb1\b|\bbar1\b|\bbar-1\b|\bbar_a\b/);
      expect(msg).toContain('bar 1 is above, by 20');
      expect(msg).toContain('bar 2 is below, by 20');
      expect(msg).toContain('bar 3 is above, by 40');
    });
  });

  it('Finding 11: landscape compact CSS allows wrapping so 8+ toolbar buttons do not overflow horizontally', async () => {
    const fsSpecifier = 'node:fs';
    const pathSpecifier = 'node:path';
    const fs = (await import(/* @vite-ignore */ fsSpecifier)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: 'utf8'): string;
    };
    const path = (await import(/* @vite-ignore */ pathSpecifier)) as {
      resolve(...parts: string[]): string;
    };
    const proc = (globalThis as { process?: { cwd?: () => string } }).process;
    const cwd = proc?.cwd?.() ?? '.';
    const candidate = path.resolve(cwd, 'src/styles/explore.css');
    const cssPath = fs.existsSync(candidate) ? candidate : path.resolve(cwd, 'frontend/src/styles/explore.css');
    const exploreCss = fs.readFileSync(cssPath, 'utf8');
    const landscapeIdx = exploreCss.indexOf('@media (orientation: landscape) and (max-height: 480px)');
    expect(landscapeIdx).toBeGreaterThan(-1);
    const landscapeBlock = exploreCss.slice(landscapeIdx);
    const actionsRuleMatch = landscapeBlock.match(/\.gt-explore\s+\.gt-explore__actions\s*\{[^}]*\}/);
    expect(actionsRuleMatch?.[0] ?? '').toContain('flex-wrap: wrap');
    expect(actionsRuleMatch?.[0] ?? '').not.toContain('flex-wrap: nowrap');
  });
});

describe('Range Check i18n parity and terminology', () => {
  const RANGE_KEYS = [
    'range.button',
    'range.prompt',
    'range.placeholder',
    'range.inputLabel',
    'range.set',
    'range.speak',
    'range.speakShort',
    'range.close',
    'range.invalid',
    'range.barsOnly',
    'range.cleared',
    'range.noneSet',
    'range.tag.in',
    'range.tag.above',
    'range.tag.below',
    'range.summary.count',
    'range.item.above',
    'range.item.below',
    'range.summary.moreOut',
    'range.item.noValue',
    'range.summary.moreNoValue',
    'help.range',
  ] as const;

  const BANNED = /verified|correct|checked|approved/i;

  it('all range keys exist in en, hi, gu, preserve placeholders, differ from en, and use स्तंभ/સ્તંભ for bars', () => {
    for (const key of RANGE_KEYS) {
      const enVal = tables.en[key] ?? '';
      expect(enVal.trim(), `en ${key}`).not.toBe('');
      expect(BANNED.test(enVal), `en ${key} banned`).toBe(false);
      const enPlaceholders = [...enVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

      for (const lang of ['hi', 'gu'] as const) {
        const val = tables[lang][key] ?? '';
        expect(val.trim(), `${lang} ${key}`).not.toBe('');
        expect(val, `${lang} ${key} differs from en`).not.toBe(enVal);
        expect(BANNED.test(val), `${lang} ${key} banned`).toBe(false);
        const langPlaceholders = [...val.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(langPlaceholders, `${lang} ${key} placeholders`).toEqual(enPlaceholders);
      }
    }

    expect(tables.hi['range.barsOnly']).toContain('स्तंभ');
    expect(tables.gu['range.barsOnly']).toContain('સ્તંભ');
  });
});
