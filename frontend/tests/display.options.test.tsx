// @vitest-environment jsdom
// @ts-expect-error Node.js runtime fs module in Vitest jsdom environment
import fs from 'node:fs';
// @ts-expect-error Node.js runtime path module in Vitest jsdom environment
import path from 'node:path';
// @ts-expect-error Node.js runtime url module in Vitest jsdom environment
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabSettings } from '../src/components/LabSettings';
import {
  _resetHighContrastSettingForTesting,
  _resetLargePrintSettingForTesting,
  applyDisplaySettings,
  MemoryDiagramStore,
  prefersMoreContrast,
  setStoredHighContrastSetting,
  setStoredLargePrintSetting,
  STORAGE_KEY_HIGH_CONTRAST,
  STORAGE_KEY_LARGE_PRINT,
  getStoredHighContrastSetting,
  getStoredLargePrintSetting,
  subscribeSettings,
  type Drivers,
} from '../src/drivers';
import { getLang, setLang, tables, t, type Lang } from '../src/i18n';
import { renderHighlightElement } from '../src/screens/Explore';
import { makeInsetViewport } from '../src/core/geometry';
import { validateScreenMarkup } from './helpers/a11yDom';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const displayCss = fs.readFileSync(path.resolve(testDir, '../src/styles/display.css'), 'utf-8') as string;
const globalCss = fs.readFileSync(path.resolve(testDir, '../src/styles/global.css'), 'utf-8') as string;

function makeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

function stubMatchMedia(matchesMoreContrast: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-contrast: more)' ? matchesMoreContrast : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function makeDrivers(speakSpy = vi.fn()): Drivers {
  return {
    haptics: { supported: false, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
    audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'locked' },
    speech: {
      speak: speakSpy,
      listen: () => Promise.reject(new Error('unsupported')),
      canSpeak: true,
      canListen: false,
    },
    diagramStore: new MemoryDiagramStore(),
  };
}

describe('Display options storage & apply logic', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeLocalStorage());
    stubMatchMedia(false);
    _resetHighContrastSettingForTesting();
    _resetLargePrintSettingForTesting();
    document.documentElement.classList.remove('gt-high-contrast', 'gt-large-print');
  });

  afterEach(() => {
    _resetHighContrastSettingForTesting();
    _resetLargePrintSettingForTesting();
    document.documentElement.classList.remove('gt-high-contrast', 'gt-large-print');
    vi.unstubAllGlobals();
  });

  it('defaults both high contrast and large print to off when no preference or saved value exists', () => {
    expect(prefersMoreContrast()).toBe(false);
    expect(getStoredHighContrastSetting()).toBe(false);
    expect(getStoredLargePrintSetting()).toBe(false);

    applyDisplaySettings();
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(false);
    expect(document.documentElement.classList.contains('gt-large-print')).toBe(false);
  });

  it('respects OS prefers-contrast: more as initial default only when no choice is saved', () => {
    stubMatchMedia(true);
    expect(prefersMoreContrast()).toBe(true);
    expect(getStoredHighContrastSetting()).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY_HIGH_CONTRAST)).toBeNull();

    applyDisplaySettings();
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(true);

    // Explicit saved "false" overrides OS prefers-contrast: more
    setStoredHighContrastSetting(false);
    expect(localStorage.getItem(STORAGE_KEY_HIGH_CONTRAST)).toBe('false');
    expect(getStoredHighContrastSetting()).toBe(false);
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(false);
  });

  it('persists, applies root classes, and notifies subscribers on changes', () => {
    const listener = vi.fn();
    const unsub = subscribeSettings(listener);

    setStoredHighContrastSetting(true);
    expect(localStorage.getItem(STORAGE_KEY_HIGH_CONTRAST)).toBe('true');
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(true);
    expect(listener).toHaveBeenCalledWith(STORAGE_KEY_HIGH_CONTRAST);

    setStoredLargePrintSetting(true);
    expect(localStorage.getItem(STORAGE_KEY_LARGE_PRINT)).toBe('true');
    expect(document.documentElement.classList.contains('gt-large-print')).toBe(true);
    expect(listener).toHaveBeenCalledWith(STORAGE_KEY_LARGE_PRINT);

    setStoredHighContrastSetting(false);
    setStoredLargePrintSetting(false);
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(false);
    expect(document.documentElement.classList.contains('gt-large-print')).toBe(false);

    unsub();
  });

  it('handles garbage localStorage values and throwing storage safely', () => {
    localStorage.setItem(STORAGE_KEY_HIGH_CONTRAST, 'YES');
    localStorage.setItem(STORAGE_KEY_LARGE_PRINT, '140%');
    expect(getStoredHighContrastSetting()).toBe(false);
    expect(getStoredLargePrintSetting()).toBe(false);

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => setStoredHighContrastSetting(true)).not.toThrow();
    expect(() => setStoredLargePrintSetting(true)).not.toThrow();
  });
});

describe('LabSettings Display switches & i18n', () => {
  let prevLang: Lang;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    prevLang = getLang();
    setLang('en');
    vi.stubGlobal('localStorage', makeLocalStorage());
    stubMatchMedia(false);
    _resetHighContrastSettingForTesting();
    _resetLargePrintSettingForTesting();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    _resetHighContrastSettingForTesting();
    _resetLargePrintSettingForTesting();
    document.documentElement.classList.remove('gt-high-contrast', 'gt-large-print');
    setLang(prevLang);
    vi.unstubAllGlobals();
  });

  it('renders Display section with accessible High contrast and Large print switches', () => {
    const html = renderToStaticMarkup(
      createElement(LabSettings, { open: true, onClose: vi.fn(), drivers: makeDrivers() }),
    );
    expect(html).toContain('lab-settings-section-display');
    expect(html).toContain(t('lab.settings.display'));
    expect(html).toContain('lab-settings-high-contrast-switch');
    expect(html).toContain('lab-settings-large-print-switch');

    const a11y = validateScreenMarkup(html, { allowNoH1: true });
    expect(a11y.violations).toEqual([]);
  });

  it('toggles High contrast and Large print switches, updates root classes, persists, and speaks state', () => {
    const speakSpy = vi.fn();
    const drivers = makeDrivers(speakSpy);

    act(() => {
      root = createRoot(container);
      root.render(createElement(LabSettings, { open: true, onClose: vi.fn(), drivers }));
    });

    const hcSwitch = container.querySelector<HTMLButtonElement>('#lab-settings-high-contrast-switch');
    const lpSwitch = container.querySelector<HTMLButtonElement>('#lab-settings-large-print-switch');
    expect(hcSwitch).not.toBeNull();
    expect(lpSwitch).not.toBeNull();
    expect(hcSwitch!.getAttribute('role')).toBe('switch');
    expect(lpSwitch!.getAttribute('role')).toBe('switch');
    expect(hcSwitch!.getAttribute('aria-checked')).toBe('false');
    expect(lpSwitch!.getAttribute('aria-checked')).toBe('false');
    expect(hcSwitch!.textContent?.trim()).toBe('High contrast');
    expect(lpSwitch!.textContent?.trim()).toBe('Large print');

    speakSpy.mockClear();

    act(() => {
      hcSwitch!.click();
    });
    expect(hcSwitch!.getAttribute('aria-checked')).toBe('true');
    expect(hcSwitch!.textContent?.trim()).toBe('High contrast');
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY_HIGH_CONTRAST)).toBe('true');
    expect(speakSpy).toHaveBeenLastCalledWith('High contrast on.', 'en-IN');

    act(() => {
      hcSwitch!.click();
    });
    expect(hcSwitch!.getAttribute('aria-checked')).toBe('false');
    expect(document.documentElement.classList.contains('gt-high-contrast')).toBe(false);
    expect(speakSpy).toHaveBeenLastCalledWith('High contrast off.', 'en-IN');

    act(() => {
      lpSwitch!.click();
    });
    expect(lpSwitch!.getAttribute('aria-checked')).toBe('true');
    expect(lpSwitch!.textContent?.trim()).toBe('Large print');
    expect(document.documentElement.classList.contains('gt-large-print')).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY_LARGE_PRINT)).toBe('true');
    expect(speakSpy).toHaveBeenLastCalledWith('Large print on.', 'en-IN');

    act(() => {
      lpSwitch!.click();
    });
    expect(lpSwitch!.getAttribute('aria-checked')).toBe('false');
    expect(document.documentElement.classList.contains('gt-large-print')).toBe(false);
    expect(speakSpy).toHaveBeenLastCalledWith('Large print off.', 'en-IN');
  });

  it('provides en, hi, and gu translations for all Display option keys', () => {
    const keys = [
      'lab.settings.display',
      'lab.settings.highContrast',
      'lab.settings.highContrastHint',
      'lab.settings.highContrastOn',
      'lab.settings.highContrastOff',
      'lab.settings.largePrint',
      'lab.settings.largePrintHint',
      'lab.settings.largePrintOn',
      'lab.settings.largePrintOff',
    ] as const;

    for (const key of keys) {
      expect(tables.en[key]).toBeTruthy();
      expect(tables.hi[key]).toBeTruthy();
      expect(tables.gu[key]).toBeTruthy();
      expect(tables.hi[key]).not.toBe(tables.en[key]);
      expect(tables.gu[key]).not.toBe(tables.en[key]);
    }
  });

  it('imports display.css in global.css and defines high-contrast and 140% large-print rules', () => {
    expect(globalCss).toContain("@import './display.css';");
    expect(displayCss).toContain('html.gt-high-contrast');
    expect(displayCss).toContain('--gt-bg: #000000');
    expect(displayCss).toContain('--gt-text: #ffffff');
    expect(displayCss).toContain('#ffff00');
    expect(displayCss).toContain('html.gt-large-print');
    expect(displayCss).toContain('font-size: 140%');
  });

  it('uses bright yellow highlight on Explore canvas in high-contrast mode', () => {
    const strokes: Array<string | CanvasGradient | CanvasPattern> = [];
    const ctx = {
      strokeStyle: '',
      fillStyle: '',
      shadowColor: '',
      shadowBlur: 0,
      lineWidth: 1,
      font: '',
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(() => {
        strokes.push(ctx.strokeStyle);
      }),
      fill: vi.fn(),
      fillText: vi.fn(),
      strokeRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const scene = {
      kind: 'geometry' as const,
      title: 'Triangle',
      points: [
        { id: 'A', x: 0.2, y: 0.2, label: 'A' },
        { id: 'B', x: 0.8, y: 0.8, label: 'B' },
      ],
      segments: [{ id: 's1', a: 'A', b: 'B' }],
    };

    renderHighlightElement(ctx, makeInsetViewport(300, 300), scene, { kind: 'segment', id: 's1' }, true);
    expect(strokes).toContain('#ffff00');
  });
});
