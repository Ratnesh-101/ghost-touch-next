// @vitest-environment jsdom
/**
 * Integration and i18n tests for "Read table" on the real `Explore` screen.
 *
 * Verifies:
 * - Visible Read table button (>= 48x48, accessible name) on bar charts and graphs with landmarks;
 *   hidden on geometry, empty bar charts, flat graphs without landmarks, unknown, and Raw Mode.
 * - Pressing Read table speaks values in order offline (no fetch, no haptics, no tones).
 * - Voice/typed commands ("read table", "read the values", "read all values") work offline and
 *   speak unavailable on Raw Mode / unknown / geometry.
 * - Help button includes Read table on bar charts and graphs, never on geometry or Raw Mode.
 * - i18n parity across en, hi, gu (bars use स्तंभ / સ્તંભ, placeholders match, no banned words).
 */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import barchartJson from '../public/samples/barchart.json';
import sineJson from '../public/samples/sine.json';
import triangleJson from '../public/samples/triangle.json';
import { HELP_I18N_KEYS, HELP_READ_TABLE_KEY } from '../src/core/help';
import type { DiagramScene } from '../src/core/scene';
import { setLang, tables } from '../src/i18n';
import { setupRigEnv, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const barchart = barchartJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const triangle = triangleJson as unknown as DiagramScene;

function readTableButton(rig: Rig): HTMLButtonElement | null {
  return rig.container.querySelector<HTMLButtonElement>('[data-testid="explore-read-table"]');
}

function pressReadTable(rig: Rig): void {
  const btn = readTableButton(rig);
  if (!btn) throw new Error('Read table button ([data-testid="explore-read-table"]) not found');
  act(() => btn.click());
}

function pressHelp(rig: Rig): string {
  const btn = rig.container.querySelector<HTMLButtonElement>('.gt-explore__help');
  if (!btn) throw new Error('Help button (.gt-explore__help) not found');
  rig.clearCalls();
  act(() => btn.click());
  return rig.spoken()[0] ?? '';
}

async function voice(rig: Rig, phrase: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(phrase);
  await rig.flush();
}

describe('Read table in Explore', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('shows accessible >= 48px Read table button on bar charts and graphs with landmarks, hidden elsewhere', async () => {
    for (const scene of [barchart, sine]) {
      await withExplore({ scene }, (rig) => {
        const btn = readTableButton(rig);
        expect(btn).not.toBeNull();
        expect(btn!.getAttribute('aria-label')).toBe(tables.en['readTable.button']);
        expect(btn!.style.minWidth).toBe('48px');
        expect(btn!.style.minHeight).toBe('48px');
        expect(btn!.closest('.gt-explore__status-card')).not.toBeNull();
        expect(btn!.closest('.gt-explore__actions')).toBeNull();
      });
    }

    const flatGraph: DiagramScene = {
      ...sine,
      axes: null,
      polylines: [{ id: 'flat', points: [[0.1, 0.4], [0.5, 0.4], [0.9, 0.4]] }],
    };
    const emptyBar: DiagramScene = { ...barchart, bars: [] };

    for (const [scene, isRaw] of [
      [triangle, false],
      [emptyBar, false],
      [flatGraph, false],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
      [barchart, true],
      [sine, true],
    ] as const) {
      await withExplore({ scene, isRaw }, (rig) => {
        expect(readTableButton(rig)).toBeNull();
      });
    }
  });

  it('speaks all bar values left-to-right offline with no fetch, haptics, or tones', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await withExplore({ scene: barchart }, (rig) => {
      rig.clearCalls();
      pressReadTable(rig);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(rig.vibrations()).toEqual([]);
      expect(rig.tones()).toEqual([]);
      expect(rig.spoken()).toEqual([
        'Bar 1 of 4: Q1, 10. Bar 2 of 4: Q2, 25. Bar 3 of 4: Q3, 18. Bar 4 of 4: Q4, 32. Total 4 bars.',
      ]);
      expect(rig.container.querySelector('.gt-explore__status')?.textContent).toBe(
        'Bar 1 of 4: Q1, 10. Bar 2 of 4: Q2, 25. Bar 3 of 4: Q3, 18. Bar 4 of 4: Q4, 32. Total 4 bars.',
      );
    });
  });

  it('speaks graph landmarks left-to-right on sine graph via button and voice commands', async () => {
    await withExplore({ scene: sine }, async (rig) => {
      rig.clearCalls();
      pressReadTable(rig);
      const buttonSpeech = rig.spoken()[0] ?? '';
      expect(buttonSpeech).toContain('1 of 5: x-axis crossing, left.');
      expect(buttonSpeech).toContain('2 of 5: peak, top left.');
      expect(buttonSpeech).toContain('4 of 5: trough, bottom right.');
      expect(buttonSpeech).toContain('Total 5 landmarks.');

      rig.clearCalls();
      await voice(rig, 'read the values');
      expect(rig.spoken()[0]).toBe(buttonSpeech);
    });
  });

  it('speaks unavailable message for voice commands in Raw Mode, unknown, and geometry', async () => {
    for (const [scene, isRaw] of [
      [triangle, false],
      [{ ...barchart, kind: 'unknown' } as DiagramScene, false],
      [barchart, true],
    ] as const) {
      await withExplore({ scene, isRaw }, async (rig) => {
        rig.clearCalls();
        await voice(rig, 'read all values');
        expect(rig.spoken()[0]).toBe(tables.en['readTable.unavailable']);
      });
    }
  });

  it('includes Read table in Help on bar chart and graph, not on geometry or Raw Mode', async () => {
    expect(HELP_I18N_KEYS).toContain(HELP_READ_TABLE_KEY);
    await withExplore({ scene: barchart }, (rig) => {
      expect(pressHelp(rig)).toContain(tables.en['help.readTable']);
    });
    await withExplore({ scene: sine }, (rig) => {
      expect(pressHelp(rig)).toContain(tables.en['help.readTable']);
    });
    await withExplore({ scene: triangle }, (rig) => {
      expect(pressHelp(rig)).not.toContain(tables.en['help.readTable']);
    });
    await withExplore({ scene: barchart, isRaw: true }, (rig) => {
      expect(pressHelp(rig)).not.toContain(tables.en['help.readTable']);
    });
  });
});

describe('Read table i18n parity and terminology', () => {
  const KEYS = [
    'readTable.button',
    'readTable.unavailable',
    'readTable.barItem',
    'readTable.barNoValue',
    'readTable.barTotal.one',
    'readTable.barTotal.many',
    'readTable.barMore',
    'readTable.graphItem',
    'readTable.graphTotal.one',
    'readTable.graphTotal.many',
    'readTable.graphMore',
    'help.readTable',
  ] as const;

  const BANNED = /verified|correct|checked|approved/i;

  it('all readTable keys exist in en, hi, gu, preserve placeholders, differ from en, and use स्तंभ/સ્તંભ for bars', () => {
    for (const key of KEYS) {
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

    for (const key of ['readTable.barItem', 'readTable.barNoValue', 'readTable.barTotal.one', 'readTable.barTotal.many', 'readTable.barMore'] as const) {
      expect(tables.hi[key]).toContain('स्तंभ');
      expect(tables.gu[key]).toContain('સ્તંભ');
    }
  });
});
