// @vitest-environment jsdom
// @ts-expect-error Node.js runtime fs module in Vitest node/jsdom environment
import fs from 'node:fs';
// @ts-expect-error Node.js runtime path module in Vitest node/jsdom environment
import path from 'node:path';
// @ts-expect-error Node.js runtime url module in Vitest node/jsdom environment
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LabSettings } from '../src/components/LabSettings';
import { VoiceSelector } from '../src/components/VoiceSelector';
import {
  MemoryDiagramStore,
  WebSpeechDriver,
  getStoredVoiceForLang,
  setStoredVoiceForLang,
  type Drivers,
  type SpeechRateSetting,
  type SpeechVoiceLike,
} from '../src/drivers';
import type { SpeechHost, SynthesisLike, UtteranceLike } from '../src/drivers/speech';
import { getLang, setLang, t, tables, type Lang } from '../src/i18n';
import { validateScreenMarkup } from './helpers/a11yDom';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const settingsCss = fs.readFileSync(path.resolve(testDir, '../src/styles/settings.css'), 'utf-8') as string;
const exploreCss = fs.readFileSync(path.resolve(testDir, '../src/styles/explore.css'), 'utf-8') as string;
const csvText = fs.readFileSync(path.resolve(testDir, '../../docs/user-test/translation-review.csv'), 'utf-8') as string;
const mdText = fs.readFileSync(path.resolve(testDir, '../../docs/user-test/translation-review.md'), 'utf-8') as string;

function selectOption(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  if (setter) {
    setter.call(select, value);
  } else {
    select.value = value;
  }
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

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

function createVoiceHarness(initialVoices: SpeechVoiceLike[]) {
  let voices = [...initialVoices];
  const utterances: Array<UtteranceLike & { text: string }> = [];
  const rawListeners = new Set<(ev: unknown) => void>();

  const synth: SynthesisLike = {
    cancel: vi.fn(),
    speak: vi.fn((u: never) => {
      utterances.push(u as unknown as UtteranceLike & { text: string });
    }),
    getVoices: () => voices,
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (type === 'voiceschanged') rawListeners.add(cb);
    },
    removeEventListener: (type: string, cb: (ev: unknown) => void) => {
      if (type === 'voiceschanged') rawListeners.delete(cb);
    },
  };

  const host: SpeechHost = {
    synth,
    createUtterance: (text: string) => ({ text, rate: 1, lang: '' }),
  };

  const speech = new WebSpeechDriver(host);
  const speakSpy = vi.spyOn(speech, 'speak');

  const drivers: Drivers = {
    haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
    audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'locked' },
    speech,
    diagramStore: new MemoryDiagramStore(),
  };

  return {
    drivers,
    speech,
    speakSpy,
    utterances,
    setVoices(next: SpeechVoiceLike[]) {
      voices = next;
      for (const cb of rawListeners) cb({});
    },
  };
}

describe('VoiceSelector & LabSettings integration', () => {
  let prevLang: Lang;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    prevLang = getLang();
    setLang('en');
    vi.stubGlobal('localStorage', makeLocalStorage());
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
    setLang(prevLang);
    vi.unstubAllGlobals();
  });

  it('hides the voice control when no voice list is available or speech is unsupported', () => {
    const emptyDrivers = createVoiceHarness([]).drivers;
    const htmlEmpty = renderToStaticMarkup(
      createElement(LabSettings, { open: true, onClose: vi.fn(), drivers: emptyDrivers }),
    );
    expect(htmlEmpty).not.toContain('gt-voice-select');
    expect(htmlEmpty).not.toContain('gt-voice-selector');

    const noVoicesMethodDrivers: Drivers = {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
      audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'locked' },
      speech: {
        speak: vi.fn(),
        listen: vi.fn(),
        canSpeak: true,
        canListen: true,
        getRate: (): SpeechRateSetting => 'normal',
      },
      diagramStore: new MemoryDiagramStore(),
    };
    const htmlNoMethod = renderToStaticMarkup(
      createElement(VoiceSelector, { drivers: noVoicesMethodDrivers }),
    );
    expect(htmlNoMethod).toBe('');

    const cannotSpeakDrivers: Drivers = {
      ...emptyDrivers,
      speech: {
        ...emptyDrivers.speech,
        canSpeak: false,
        getVoices: () => [{ name: 'Rishi', lang: 'en-IN', localService: true }],
      },
    };
    expect(
      renderToStaticMarkup(createElement(VoiceSelector, { drivers: cannotSpeakDrivers })),
    ).toBe('');
  });

  it('places the voice picker right after Speech speed in LabSettings and passes a11y checks', () => {
    const { drivers } = createVoiceHarness([
      { name: 'Rishi', lang: 'en-IN', localService: true },
      { name: 'Google English', lang: 'en-US', localService: false },
    ]);

    const html = renderToStaticMarkup(
      createElement(LabSettings, { open: true, onClose: vi.fn(), drivers }),
    );

    const rateIdx = html.indexOf('lab-settings-section-rate');
    const voiceIdx = html.indexOf('lab-settings-section-voice');
    const presetsIdx = html.indexOf('lab-settings-section-presets');
    expect(rateIdx).toBeGreaterThan(-1);
    expect(voiceIdx).toBeGreaterThan(rateIdx);
    expect(presetsIdx).toBeGreaterThan(voiceIdx);

    expect(html).toContain('<select');
    expect(html).toContain('gt-voice-selector__preview');
    expect(html.replace(/&#x27;/g, "'")).toContain(t('voice.ttsHint'));

    const a11y = validateScreenMarkup(html, { allowNoH1: true });
    expect(a11y.violations).toEqual([]);
  });

  it('lists Automatic first, filters by current language, and labels network voices as needing internet', () => {
    const { drivers } = createVoiceHarness([
      { name: 'Samantha', lang: 'en-US', localService: true, voiceURI: 'uri-sam' },
      { name: 'Isha (Premium)', lang: 'en-IN', localService: true, voiceURI: 'uri-isha' },
      { name: 'Cloud English', lang: 'en-IN', localService: false, voiceURI: 'uri-cloud-en' },
      { name: 'Lekha', lang: 'hi-IN', localService: true, voiceURI: 'uri-lekha' },
      { name: 'Cloud Hindi', lang: 'hi-IN', localService: false, voiceURI: 'uri-cloud-hi' },
    ]);

    act(() => {
      root = createRoot(container);
      root.render(createElement(VoiceSelector, { drivers }));
    });

    const select = container.querySelector<HTMLSelectElement>('#gt-voice-select');
    expect(select).not.toBeNull();
    const enOptions = Array.from(select!.options).map((o) => ({
      value: o.value,
      text: o.textContent,
    }));

    expect(enOptions).toEqual([
      { value: '', text: 'Automatic' },
      { value: 'uri-isha', text: 'Isha (Premium)' },
      { value: 'uri-cloud-en', text: 'Cloud English (needs internet)' },
      { value: 'uri-sam', text: 'Samantha' },
    ]);

    act(() => {
      setLang('hi');
    });

    const hiOptions = Array.from(select!.options).map((o) => ({
      value: o.value,
      text: o.textContent,
    }));
    expect(hiOptions).toEqual([
      { value: '', text: tables.hi['voice.automatic'] },
      { value: 'uri-lekha', text: 'Lekha' },
      { value: 'uri-cloud-hi', text: 'Cloud Hindi (इंटरनेट ज़रूरी है)' },
    ]);
  });

  it('persists selection per language, speaks confirmation, and speaks sample on Preview', () => {
    const { drivers, utterances } = createVoiceHarness([
      { name: 'Isha (Premium)', lang: 'en-IN', localService: true, voiceURI: 'uri-isha' },
      { name: 'Samantha', lang: 'en-US', localService: true, voiceURI: 'uri-sam' },
      { name: 'Lekha', lang: 'hi-IN', localService: true, voiceURI: 'uri-lekha' },
    ]);

    act(() => {
      root = createRoot(container);
      root.render(createElement(VoiceSelector, { drivers }));
    });

    const select = container.querySelector<HTMLSelectElement>('#gt-voice-select')!;
    const previewBtn = container.querySelector<HTMLButtonElement>('.gt-voice-selector__preview')!;

    // Select Samantha for English
    act(() => {
      selectOption(select, 'uri-sam');
    });
    expect(getStoredVoiceForLang('en')).toBe('uri-sam');
    expect(utterances.at(-1)?.text).toBe('Voice set to Samantha.');
    expect(utterances.at(-1)?.voice?.name).toBe('Samantha');

    // Click Preview in English
    act(() => {
      previewBtn.click();
    });
    expect(utterances.at(-1)?.text).toBe('Point B, 3 centimetres.');
    expect(utterances.at(-1)?.voice?.name).toBe('Samantha');

    // Switch to Hindi: selection starts at Automatic, selects Lekha, speaks Hindi sample
    act(() => {
      setLang('hi');
    });
    expect(select.value).toBe('');
    act(() => {
      selectOption(select, 'uri-lekha');
    });
    expect(getStoredVoiceForLang('hi')).toBe('uri-lekha');
    expect(getStoredVoiceForLang('en')).toBe('uri-sam');
    expect(utterances.at(-1)?.text).toBe('आवाज़ Lekha पर सेट की गई।');
    expect(utterances.at(-1)?.voice?.name).toBe('Lekha');

    act(() => {
      previewBtn.click();
    });
    expect(utterances.at(-1)?.text).toBe('बिंदु B, 3 सेंटीमीटर।');
    expect(utterances.at(-1)?.voice?.name).toBe('Lekha');

    // Switch back to English: Samantha is still selected
    act(() => {
      setLang('en');
    });
    expect(select.value).toBe('uri-sam');

    // Switch back to Automatic
    act(() => {
      selectOption(select, '');
    });
    expect(getStoredVoiceForLang('en')).toBeNull();
    expect(utterances.at(-1)?.text).toBe('Voice set to automatic.');
  });

  it('falls back to Automatic silently if saved voice is missing, and refreshes on voiceschanged', () => {
    setStoredVoiceForLang('en', 'uri-late');
    const harness = createVoiceHarness([]);

    act(() => {
      root = createRoot(container);
      root.render(createElement(VoiceSelector, { drivers: harness.drivers }));
    });

    // Initially no voices loaded -> control is hidden, no speech emitted
    expect(container.querySelector('#gt-voice-select')).toBeNull();
    expect(harness.utterances).toHaveLength(0);

    // First batch of voices loads without the saved voice -> falls back silently to Automatic
    act(() => {
      harness.setVoices([{ name: 'Rishi', lang: 'en-IN', localService: true, voiceURI: 'uri-rishi' }]);
    });

    const select = container.querySelector<HTMLSelectElement>('#gt-voice-select');
    expect(select).not.toBeNull();
    expect(select!.value).toBe('');
    expect(harness.utterances).toHaveLength(0);

    // Saved voice arrives on a later voiceschanged event -> selected automatically
    act(() => {
      harness.setVoices([
        { name: 'Rishi', lang: 'en-IN', localService: true, voiceURI: 'uri-rishi' },
        { name: 'Late Voice', lang: 'en-IN', localService: true, voiceURI: 'uri-late' },
      ]);
    });

    expect(select!.value).toBe('uri-late');
  });

  it('enforces >= 48px touch targets and visible focus rings in settings.css without altering Explore canvas CSS', () => {
    expect(settingsCss).toMatch(/\.gt-voice-selector__select\s*\{[^}]*min-height:\s*var\(--gt-target,\s*48px\)/s);
    expect(settingsCss).toMatch(/\.gt-voice-selector__select\s*\{[^}]*min-width:\s*var\(--gt-target,\s*48px\)/s);
    expect(settingsCss).toMatch(/\.gt-voice-selector__preview\s*\{[^}]*min-height:\s*var\(--gt-target,\s*48px\)/s);
    expect(settingsCss).toMatch(/\.gt-voice-selector__preview\s*\{[^}]*min-width:\s*var\(--gt-target,\s*48px\)/s);
    expect(settingsCss).toMatch(/\.gt-voice-selector__select:focus-visible\s*\{[^}]*outline:\s*3px\s+solid/s);

    // Explore canvas layout rules stay intact
    expect(exploreCss).toMatch(/\.gt-explore__canvas\s*\{[^}]*position:\s*absolute/s);
    expect(exploreCss).toMatch(/\.gt-lab-specimen-table\s*\{[^}]*flex:\s*1\s+1\s+0/s);
  });

  it('keeps voice.* translations across en, hi, gu and matching rows in translation-review.csv and .md', () => {
    const voiceKeys = [
      'voice.label',
      'voice.automatic',
      'voice.preview',
      'voice.sample',
      'voice.networkOption',
      'voice.ttsHint',
      'voice.setAutomatic',
      'voice.setVoice',
    ] as const;

    for (const key of voiceKeys) {
      const en = tables.en[key];
      const hi = tables.hi[key];
      const gu = tables.gu[key];
      expect(en).toBeTruthy();
      expect(hi).toBeTruthy();
      expect(gu).toBeTruthy();
      expect(hi).not.toBe(en);
      expect(gu).not.toBe(en);
      expect(csvText).toContain(`"${key}`);
      expect(csvText).toContain(en!);
      expect(mdText).toContain(`\`${key}`);
      expect(mdText).toContain(en!);
    }
  });
});
