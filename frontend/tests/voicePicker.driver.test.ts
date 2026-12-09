import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findVoiceForLang,
  getStoredVoiceForLang,
  getVoiceId,
  getVoicesForLang,
  setStoredVoiceForLang,
  voiceStorageKey,
  WebSpeechDriver,
  type SpeechVoiceLike,
} from '../src/drivers';
import type { SpeechHost, SynthesisLike, UtteranceLike } from '../src/drivers/speech';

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

function makeFakeSynth(initialVoices: SpeechVoiceLike[] = []): {
  synth: SynthesisLike;
  voices: SpeechVoiceLike[];
  utterances: Array<UtteranceLike & { text: string }>;
  host: SpeechHost;
  emitVoicesChanged: () => void;
} {
  let voices = [...initialVoices];
  const utterances: Array<UtteranceLike & { text: string }> = [];
  const listeners = new Map<string, Set<(ev: unknown) => void>>();

  const synth: SynthesisLike = {
    cancel: vi.fn(),
    speak: vi.fn((u: never) => {
      utterances.push(u as unknown as UtteranceLike & { text: string });
    }),
    getVoices: () => voices,
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener: (type: string, cb: (ev: unknown) => void) => {
      listeners.get(type)?.delete(cb);
    },
  };

  const host: SpeechHost = {
    synth,
    createUtterance: (text: string) => ({ text, rate: 1, lang: '' }),
  };

  return {
    synth,
    get voices() {
      return voices;
    },
    set voices(next: SpeechVoiceLike[]) {
      voices = next;
    },
    utterances,
    host,
    emitVoicesChanged: () => {
      for (const cb of listeners.get('voiceschanged') ?? []) {
        cb({});
      }
    },
  };
}

describe('voiceStorageKey & storage persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeLocalStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('maps app languages and BCP-47 tags to the same per-language storage key', () => {
    expect(voiceStorageKey('en')).toBe('gt_speech_voice_en');
    expect(voiceStorageKey('en-IN')).toBe('gt_speech_voice_en');
    expect(voiceStorageKey('en_US')).toBe('gt_speech_voice_en');
    expect(voiceStorageKey('hi-IN')).toBe('gt_speech_voice_hi');
    expect(voiceStorageKey('gu-IN')).toBe('gt_speech_voice_gu');
  });

  it('persists and clears voices independently per language', () => {
    expect(getStoredVoiceForLang('en')).toBeNull();
    expect(getStoredVoiceForLang('hi')).toBeNull();

    setStoredVoiceForLang('en', 'Isha (Premium)');
    setStoredVoiceForLang('hi', 'Lekha');

    expect(getStoredVoiceForLang('en-IN')).toBe('Isha (Premium)');
    expect(getStoredVoiceForLang('hi-IN')).toBe('Lekha');
    expect(getStoredVoiceForLang('gu-IN')).toBeNull();

    setStoredVoiceForLang('en-IN', null);
    expect(getStoredVoiceForLang('en')).toBeNull();
    expect(getStoredVoiceForLang('hi')).toBe('Lekha');
  });

  it('no-ops safely when localStorage throws', () => {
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
    expect(() => setStoredVoiceForLang('en', 'Rishi')).not.toThrow();
    expect(getStoredVoiceForLang('en')).toBeNull();
  });
});

describe('getVoicesForLang & findVoiceForLang with saved voice', () => {
  const voices: SpeechVoiceLike[] = [
    { name: 'Rishi (compact)', lang: 'en-IN', localService: true, voiceURI: 'uri-rishi-c' },
    { name: 'Samantha', lang: 'en-US', localService: true, voiceURI: 'uri-samantha' },
    { name: 'Isha (Premium)', lang: 'en-IN', localService: true, voiceURI: 'uri-isha' },
    { name: 'Cloud English', lang: 'en-IN', localService: false, voiceURI: 'uri-cloud-en' },
    { name: 'Lekha', lang: 'hi-IN', localService: true, voiceURI: 'uri-lekha' },
    { name: 'Google Gujarati', lang: 'gu-IN', localService: false, voiceURI: 'uri-gu' },
  ];

  it('filters voices by language with exact locale first and other regions after', () => {
    const enVoices = getVoicesForLang(voices, 'en-IN');
    expect(enVoices.map((v) => v.name)).toEqual([
      'Rishi (compact)',
      'Isha (Premium)',
      'Cloud English',
      'Samantha',
    ]);
    expect(getVoicesForLang(voices, 'hi-IN').map((v) => v.name)).toEqual(['Lekha']);
    expect(getVoicesForLang(voices, 'gu-IN').map((v) => v.name)).toEqual(['Google Gujarati']);
  });

  it('uses preferred voice when present and matches by voiceURI or name', () => {
    const byUri = findVoiceForLang(voices, 'en-IN', 'uri-samantha');
    expect(byUri.voice?.name).toBe('Samantha');
    expect(byUri.matchType).toBe('prefix');
    expect(byUri.hasVoiceForLang).toBe(true);

    const byName = findVoiceForLang(voices, 'en-IN', 'Cloud English');
    expect(byName.voice?.name).toBe('Cloud English');
    expect(byName.matchType).toBe('exact');
    expect(byName.hasVoiceForLang).toBe(true);
  });

  it('falls back silently to Automatic findVoiceForLang when saved voice is missing', () => {
    const fallback = findVoiceForLang(voices, 'en-IN', 'Missing Voice');
    expect(fallback.voice?.name).toBe('Isha (Premium)');
    expect(fallback.matchType).toBe('exact');
    expect(fallback.hasVoiceForLang).toBe(true);
  });

  it('getVoiceId prefers non-empty voiceURI and falls back to name', () => {
    expect(getVoiceId({ name: 'Lekha', lang: 'hi-IN', voiceURI: 'uri-lekha' })).toBe('uri-lekha');
    expect(getVoiceId({ name: 'Lekha', lang: 'hi-IN' })).toBe('Lekha');
  });
});

describe('WebSpeechDriver voice selection, persistence, and voiceschanged', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeLocalStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('speaks using the persisted voice per language and falls back silently if missing', () => {
    const initial: SpeechVoiceLike[] = [
      { name: 'Isha (Premium)', lang: 'en-IN', localService: true, voiceURI: 'uri-isha' },
      { name: 'Samantha', lang: 'en-US', localService: true, voiceURI: 'uri-samantha' },
      { name: 'Lekha', lang: 'hi-IN', localService: true, voiceURI: 'uri-lekha' },
    ];
    const fixture = makeFakeSynth(initial);
    const driver = new WebSpeechDriver(fixture.host);

    driver.setVoiceForLang('en', 'uri-samantha');
    driver.setVoiceForLang('hi', 'uri-lekha');

    driver.speak('Hello', 'en-IN');
    expect(fixture.utterances.at(-1)?.voice?.name).toBe('Samantha');
    expect(fixture.utterances.at(-1)?.lang).toBe('en-US');

    driver.speak('नमस्ते', 'hi-IN');
    expect(fixture.utterances.at(-1)?.voice?.name).toBe('Lekha');
    expect(fixture.utterances.at(-1)?.lang).toBe('hi-IN');

    // A new driver instance picks up persisted choices from storage.ts
    const driver2 = new WebSpeechDriver(fixture.host);
    expect(driver2.getVoiceForLang('en')).toBe('uri-samantha');
    expect(driver2.getVoiceForLang('hi')).toBe('uri-lekha');
    driver2.speak('Hello again', 'en-IN');
    expect(fixture.utterances.at(-1)?.voice?.name).toBe('Samantha');

    // Saved voice disappears -> silently falls back to Automatic (Isha) without warning notice
    fixture.voices = [initial[0]!, initial[2]!];
    const countBefore = fixture.utterances.length;
    driver2.speak('Fallback check', 'en-IN');
    expect(fixture.utterances.length - countBefore).toBe(1);
    expect(fixture.utterances.at(-1)?.voice?.name).toBe('Isha (Premium)');
    expect(fixture.utterances.at(-1)?.text).toBe('Fallback check');
  });

  it('notifies subscribers on voiceschanged (both addEventListener and onvoiceschanged) and detaches on dispose', () => {
    const fixture = makeFakeSynth([]);
    const driver = new WebSpeechDriver(fixture.host);
    const onChange = vi.fn();
    const unsub = driver.subscribeVoices(onChange);

    expect(driver.getVoices()).toEqual([]);
    fixture.voices = [{ name: 'Rishi', lang: 'en-IN', localService: true }];
    fixture.emitVoicesChanged();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(driver.getVoices().map((v) => v.name)).toEqual(['Rishi']);

    unsub();
    fixture.emitVoicesChanged();
    expect(onChange).toHaveBeenCalledTimes(1);

    // Fallback when synth only supports onvoiceschanged property
    let propSynthFired = 0;
    const propSynth: SynthesisLike = {
      cancel: vi.fn(),
      speak: vi.fn(),
      getVoices: () => [{ name: 'Lekha', lang: 'hi-IN' }],
      onvoiceschanged: null,
    };
    const propDriver = new WebSpeechDriver({ synth: propSynth, createUtterance: (t) => ({ text: t, rate: 1, lang: '' }) });
    propDriver.subscribeVoices(() => {
      propSynthFired += 1;
    });
    expect(typeof propSynth.onvoiceschanged).toBe('function');
    propSynth.onvoiceschanged?.({});
    expect(propSynthFired).toBe(1);

    propDriver.dispose();
    expect(propSynth.onvoiceschanged).toBeNull();
  });
});
