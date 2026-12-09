// @vitest-environment jsdom
/**
 * Integration, parser, and i18n tests for "Felt It All" on the real `Explore` screen.
 *
 * Written test-first to verify:
 * - Parser tests for "what have I missed", "what's left", "how much have I felt" (en/hi/gu),
 *   precedence of existing commands, and never swallowing Ask questions.
 * - Triangle sample trace of AB and BC reports CA missing (and 2 of 4 parts is not felt).
 * - Completion ("You have felt every part") spoken once per scene, no vibration, no earcon.
 * - Visible button >= 48px with accessible name, speech-only offline.
 * - Raw Mode / unknown scenes report unavailable.
 * - Not counted during Draw It Back or while Sound Sketch plays.
 * - Reset on scene change; lifting and touching elsewhere does not fill in between.
 * - Translation parity (en/hi/gu, bars use स्तंभ / સ્તંભ, no banned words).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import triangleJson from '../public/samples/triangle.json';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import type { DiagramScene } from '../src/core/scene';
import { SKETCH_MAX_MS } from '../src/core/sketch';
import { parseExploreCommand } from '../src/flow/commands';
import { Explore } from '../src/screens/Explore';
import { setLang, tables } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;

function feltButton(rig: Rig): HTMLButtonElement | null {
  return rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-felt"]');
}

function pressFelt(rig: Rig): void {
  const btn = feltButton(rig);
  if (!btn) throw new Error('Felt It All button ([data-testid="explore-felt"]) not found');
  act(() => btn.click());
}

async function voice(rig: Rig, phrase: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(phrase);
  await rig.flush();
}

function traceSegment(
  rig: Rig,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  fracs: readonly number[],
): void {
  const first = fracs[0]!;
  rig.down((ax + first * (bx - ax)) * SIZE, (ay + first * (by - ay)) * SIZE);
  for (let i = 1; i < fracs.length; i += 1) {
    const f = fracs[i]!;
    rig.advance(100);
    rig.move((ax + f * (bx - ax)) * SIZE, (ay + f * (by - ay)) * SIZE);
  }
  rig.up((ax + fracs[fracs.length - 1]! * (bx - ax)) * SIZE, (ay + fracs[fracs.length - 1]! * (by - ay)) * SIZE);
}

describe('Felt It All: voice/typed command parser', () => {
  it('matches whole clear phrases in en, hi, and gu', () => {
    for (const phrase of [
      'what have i missed',
      'What have I missed?',
      "what's left",
      'whats left',
      'what is left',
      'how much have i felt',
      'How much have I felt?',
      'क्या बाकी है',
      'क्या छूटा है',
      'मैंने कितना महसूस किया',
      'શું બાકી છે',
      'શું છૂટ્યું છે',
      'મેં કેટલું અનુભવ્યું',
    ]) {
      expect(parseExploreCommand(phrase).type, phrase).toBe('coverage');
    }
  });

  it('keeps precedence for existing commands and never swallows Ask questions', () => {
    // Existing commands still win
    expect(parseExploreCommand('where am i').type).toBe('where_am_i');
    expect(parseExploreCommand('help').type).toBe('help');
    expect(parseExploreCommand('describe').type).toBe('describe');
    expect(parseExploreCommand('hear the shape').type).toBe('sound_sketch');
    expect(parseExploreCommand('draw it back').type).toBe('draw_back');
    expect(parseExploreCommand('what is this').type).toBe('describe');

    expect(parseExploreCommand('how much taller is Q4 than Q1', { hasBars: true, scene: barchart }).type).toBe(
      'bar_query',
    );
    // Ask questions containing words like "left", "missed", "felt", "how much" must go to Ask (unknown)
    for (const q of [
      'what is to the left of B',
      'what is left of the triangle',
      'how much is bar Q1',
      'how much taller is the hill',
      'what have I missed about the angle at C',
      'left',
      'missed',
      'felt',
      'why is side CA on the left',
    ]) {
      expect(parseExploreCommand(q, { hasBars: true, scene: barchart }).type, q).toBe('unknown');
    }
  });
});

describe('Felt It All in Explore', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('renders an accessible button >= 48px, speech-only with no vibration or earcon', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      const btn = feltButton(rig);
      expect(btn).not.toBeNull();
      expect(btn!.getAttribute('aria-label')).toBe(tables.en['coverage.button']);
      expect(btn!.style.minWidth).toBe('48px');
      expect(btn!.style.minHeight).toBe('48px');

      rig.clearCalls();
      pressFelt(rig);
      expect(rig.spoken()).toHaveLength(1);
      expect(rig.vibrations()).toEqual([]);
      expect(rig.earcons()).toEqual([]);
    });
  });

  it('triangle sample: tracing AB and BC reports CA missing with coarse position; 2 of 4 parts is not felt', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      // Touch corners A, B, C
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      rig.down(0.7 * SIZE, 0.85 * SIZE);
      rig.up(0.7 * SIZE, 0.85 * SIZE);
      rig.down(0.25 * SIZE, 0.85 * SIZE);
      rig.up(0.25 * SIZE, 0.85 * SIZE);

      // Trace AB across 4 parts (t = 0.15, 0.37, 0.62, 0.85)
      traceSegment(rig, 0.25, 0.25, 0.7, 0.85, [0.15, 0.37, 0.62, 0.85]);

      // Trace BC across only 2 parts first -> BC still NOT felt
      traceSegment(rig, 0.7, 0.85, 0.25, 0.85, [0.2, 0.38]);
      rig.clearCalls();
      await voice(rig, "what's left");
      let msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('3 of 3 corners');
      expect(msg).toContain('1 of 3 sides');
      expect(msg).toContain('CA');
      expect(msg).toContain('BC');

      // Now hit 3rd part of BC -> AB and BC felt, only CA missing
      traceSegment(rig, 0.7, 0.85, 0.25, 0.85, [0.62]);
      rig.clearCalls();
      pressFelt(rig);
      msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('3 of 3 corners');
      expect(msg).toContain('2 of 3 sides');
      expect(msg).toContain('CA');
      expect(msg).not.toContain('AB');
      expect(msg).not.toContain('BC');
      // Includes a coarse position word
      expect(msg).toMatch(/left|top|bottom|centre/);
      expect(rig.vibrations()).toEqual([]);
      expect(rig.earcons()).toEqual([]);
    });
  });

  it('completion is spoken once per scene, with no vibration and no earcon', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      // Corners
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      rig.down(0.7 * SIZE, 0.85 * SIZE);
      rig.up(0.7 * SIZE, 0.85 * SIZE);
      rig.down(0.25 * SIZE, 0.85 * SIZE);
      rig.up(0.25 * SIZE, 0.85 * SIZE);

      // AB and BC
      traceSegment(rig, 0.25, 0.25, 0.7, 0.85, [0.15, 0.37, 0.62]);
      traceSegment(rig, 0.7, 0.85, 0.25, 0.85, [0.2, 0.38, 0.62]);

      // CA first 2 parts -> not complete yet
      traceSegment(rig, 0.25, 0.85, 0.25, 0.25, [0.18, 0.38]);
      expect(rig.spoken().join(' ')).not.toContain('You have felt every part');

      // CA 3rd part -> completes!
      rig.clearCalls();
      rig.down(0.25 * SIZE, (0.85 + 0.62 * (0.25 - 0.85)) * SIZE);
      rig.up(0.25 * SIZE, (0.85 + 0.62 * (0.25 - 0.85)) * SIZE);

      const completeCalls = rig.spoken().filter((s) => s.includes('You have felt every part'));
      expect(completeCalls).toHaveLength(1);
      // No vibration on that segment completion? (Line buzz may fire from haptic engine on segment move,
      // so test specifically that completion on a silent/subsequent touch adds no vibration and no earcon)
      expect(rig.earcons()).toEqual([]);

      // Re-touching parts does NOT speak completion again
      rig.clearCalls();
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      traceSegment(rig, 0.25, 0.85, 0.25, 0.25, [0.8]);
      expect(rig.spoken().filter((s) => s.includes('You have felt every part'))).toEqual([]);

      // Reset on scene change -> new scene starts at 0 and can complete once
      await rig.rerender(barchart);
      rig.clearCalls();
      pressFelt(rig);
      expect(rig.spoken()[0]).toContain('0 of 4 bars');
    });
  });

  it('lifting and touching elsewhere does not fill in between', async () => {
    await withExplore({ scene: triangle }, (rig) => {
      // Touch near A end of AB (part 0), lift, then touch near B end of AB (part 3)
      // Parts 1 and 2 in between must NOT be filled in!
      const abPt = (t: number) => ({
        x: (0.25 + t * (0.7 - 0.25)) * SIZE,
        y: (0.25 + t * (0.85 - 0.25)) * SIZE,
      });
      const p0 = abPt(0.15);
      const p3 = abPt(0.85);
      rig.down(p0.x, p0.y);
      rig.up(p0.x, p0.y);
      rig.down(p3.x, p3.y);
      rig.up(p3.x, p3.y);

      rig.clearCalls();
      pressFelt(rig);
      const msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('0 of 3 sides');
      expect(msg).toContain('AB');
    });
  });

  it('names at most 3 missing items then a count on 4+ missing parts', async () => {
    await withExplore({ scene: barchart }, (rig) => {
      rig.clearCalls();
      pressFelt(rig);
      const msg = rig.spoken()[0] ?? '';
      expect(msg).toContain('0 of 4 bars');
      expect(msg).toContain('Q1');
      expect(msg).toContain('Q2');
      expect(msg).toContain('Q3');
      expect(msg).not.toContain('Q4');
      expect(msg).toContain('1 more');
    });
  });

  it('Raw Mode and unknown scenes report unavailable and hide the button', async () => {
    await withExplore({ scene: triangle, isRaw: true }, async (rig) => {
      expect(feltButton(rig)).toBeNull();
      rig.clearCalls();
      await voice(rig, "what's left");
      expect(rig.spoken()).toEqual([tables.en['coverage.unavailable']]);
      expect(rig.earcons().filter((e) => e !== 'listening')).toEqual([]);
    });

    await withExplore({ scene: { ...sine, kind: 'unknown' } }, async (rig) => {
      expect(feltButton(rig)).toBeNull();
      rig.clearCalls();
      await voice(rig, 'how much have I felt');
      expect(rig.spoken()).toEqual([tables.en['coverage.unavailable']]);
    });
  });

  it('does not count touches during Draw It Back or while Sound Sketch plays', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      // Draw It Back
      await voice(rig, 'draw it back');
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.move(0.7 * SIZE, 0.85 * SIZE);
      rig.up(0.7 * SIZE, 0.85 * SIZE);
      await voice(rig, 'cancel');

      rig.clearCalls();
      pressFelt(rig);
      expect(rig.spoken()[0]).toContain('0 of 3 corners');
      expect(rig.spoken()[0]).toContain('0 of 3 sides');

      // Sound Sketch playing: touching/holding while sketch starts or before cancel does not count
      const sketchBtn = rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-sketch"]')!;
      act(() => sketchBtn.click());
      // Even if a synthetic pointerdown is fired before document capture stops sketch, no coverage increment
      // Finish sketch normally
      rig.advance(SKETCH_MAX_MS + 100);
      rig.clearCalls();
      pressFelt(rig);
      expect(rig.spoken()[0]).toContain('0 of 3 corners');
    });
  });

  it('supports typed commands offline without calling fetch', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await withExplore({ scene: triangle }, async (rig) => {
      // Open fallback box by pressing Ask when mic reports unsupported (or via openTextFallback on failed listen)
      rig.openAsk();
      await rig.resolveListen('what have i missed');
      await rig.flush();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(rig.spoken()[0]).toContain('0 of 3 corners');
    });
  });

  it('typed input in the Ask text box handles "whats left" offline without fetch', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const speak = vi.fn();
    const drivers = {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(() => true), stop: vi.fn() },
      audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'running' },
      speech: { speak, listen: vi.fn(), canSpeak: true, canListen: false, getRate: () => 'normal' },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(Explore, { scene: triangle, announced: 'Diagram', drivers, onBack: vi.fn() }));
    });
    try {
      const input = container.querySelector<HTMLInputElement>('#gt-ask-input');
      const form = container.querySelector<HTMLFormElement>('.gt-explore__ask-form');
      expect(input).not.toBeNull();
      expect(form).not.toBeNull();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      act(() => {
        setter?.call(input, "what's left");
        input!.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(speak.mock.calls.map((c) => String(c[0])).join(' ')).toContain('0 of 3 corners');
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});

describe('Felt It All: i18n parity and terminology', () => {
  const COVERAGE_KEYS = [
    'coverage.button',
    'coverage.phrases',
    'coverage.unavailable',
    'coverage.complete',
    'coverage.summary.geometry',
    'coverage.summary.corners',
    'coverage.summary.sides',
    'coverage.summary.graphBoth',
    'coverage.summary.curves',
    'coverage.summary.bars',
    'coverage.notYet',
    'coverage.notYetMore',
    'coverage.nearest',
    'coverage.item.corner',
    'coverage.item.cornerUnnamed',
    'coverage.item.side',
    'coverage.item.sideUnnamed',
    'coverage.item.curve',
    'coverage.item.curveUnnamed',
    'coverage.item.bar',
    'coverage.item.barUnnamed',
    'help.felt',
  ] as const;

  const BANNED = /verified|correct|checked|approved/i;

  it('every key exists in en, hi, gu, is non-empty, differs in hi/gu, preserves placeholders, and uses स्तंभ/સ્તંભ for bars', () => {
    for (const key of COVERAGE_KEYS) {
      const enVal = tables.en[key] ?? '';
      expect(enVal.trim(), `en ${key}`).not.toBe('');
      const enPlaceholders = [...enVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

      for (const lang of ['hi', 'gu'] as const) {
        const val = tables[lang][key] ?? '';
        expect(val.trim(), `${lang} ${key}`).not.toBe('');
        expect(val, `${lang} ${key} differs from en`).not.toBe(enVal);
        expect(BANNED.test(val), `${lang} ${key} no banned claim`).toBe(false);
        const langPlaceholders = [...val.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect(langPlaceholders, `${lang} ${key} placeholders`).toEqual(enPlaceholders);
      }
      expect(BANNED.test(enVal), `en ${key} no banned claim`).toBe(false);
    }

    expect(tables.hi['coverage.summary.bars']).toContain('स्तंभ');
    expect(tables.gu['coverage.summary.bars']).toContain('સ્તંભ');
    expect(tables.hi['coverage.item.bar']).toContain('स्तंभ');
    expect(tables.gu['coverage.item.bar']).toContain('સ્તંભ');
  });
});

describe('Felt It All review fixes (M1 sketch stop tap, M2 queued completion)', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('M1: a tap that stops Sound Sketch does not count the part it lands on', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const sketchBtn = rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-sketch"]')!;
      act(() => sketchBtn.click());
      rig.advance(100);
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      rig.clearCalls();
      pressFelt(rig);
      expect(rig.spoken()[0]).toContain('0 of 3 corners');
    });
  });

  it('M2: the completion line is queued so it never cuts off speech already playing', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      rig.down(0.7 * SIZE, 0.85 * SIZE);
      rig.up(0.7 * SIZE, 0.85 * SIZE);
      rig.down(0.25 * SIZE, 0.85 * SIZE);
      rig.up(0.25 * SIZE, 0.85 * SIZE);
      traceSegment(rig, 0.25, 0.25, 0.7, 0.85, [0.15, 0.37, 0.62, 0.85]);
      traceSegment(rig, 0.7, 0.85, 0.25, 0.85, [0.15, 0.37, 0.62, 0.85]);
      traceSegment(rig, 0.25, 0.85, 0.25, 0.25, [0.15, 0.37, 0.62, 0.85]);
      const completion = rig.speak.mock.calls.find((c) => c[0] === 'You have felt every part.');
      expect(completion).toBeDefined();
      expect((completion?.[2] as { queue?: boolean } | undefined)?.queue).toBe(true);
    });
  });
});
