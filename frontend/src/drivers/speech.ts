/**
 * SpeechDriver — text-to-speech (`speechSynthesis`) and voice questions
 * (`SpeechRecognition`). The only place those APIs are touched.
 *
 * Every `speak` cancels the previous utterance (tech.md: "speech is cancelled
 * and replaced on each new target"). `listen` always settles exactly once and
 * never leaves the recogniser running.
 *
 * Supports speech rate settings (slow / normal / fast) persisted in localStorage,
 * system voice picking by language (en-IN, hi-IN, gu-IN) with fallback and
 * missing voice notice.
 */

import { englishOnly, LANG_NAMES } from '../i18n';
import {
  getStoredVoiceForLang,
  safeGet,
  safeSet,
  setStoredVoiceForLang,
  voiceStorageKey,
} from './storage';

/**
 * The language's English name for a spoken notice ("Hindi", not "HI"), GH-06.
 * Falls back to the upper-case code for a language the app has no name for.
 */
export function voiceLangName(lang: string): string {
  const prefix = (lang.split(/[-_]/u)[0] ?? lang).toLowerCase();
  const names: Readonly<Record<string, { english: string } | undefined>> = LANG_NAMES;
  return names[prefix]?.english ?? prefix.toUpperCase();
}

export type ListenFailure =
  | 'unsupported'
  | 'timeout'
  | 'no-speech'
  | 'denied'
  | 'failed'
  | 'cancelled';

/** Rejection type of `listen`; `message` and `reason` hold the failure code. */
export class ListenError extends Error {
  constructor(readonly reason: ListenFailure) {
    super(reason);
    this.name = 'ListenError';
  }
}

export type SpeechRateSetting = 'slow' | 'normal' | 'fast';

export const BASE_SPEECH_RATE = 1.1;

export const SPEECH_RATE_MULTIPLIERS: Record<SpeechRateSetting, number> = {
  slow: 0.8,
  normal: 1.0,
  fast: 1.25,
};

export const STORAGE_KEY_RATE = 'gt_speech_rate';

export function getStoredSpeechRate(): SpeechRateSetting {
  const val = safeGet(STORAGE_KEY_RATE);
  if (val === 'slow' || val === 'normal' || val === 'fast') return val;
  return 'normal';
}

export function setStoredSpeechRate(rate: SpeechRateSetting): void {
  safeSet(STORAGE_KEY_RATE, rate);
}

export interface SpeechVoiceLike {
  readonly localService?: boolean;
  readonly lang: string;
  readonly name: string;
  readonly default?: boolean;
  readonly voiceURI?: string;
}

export interface SpeakOptions {
  queue?: boolean;
  /** Called as the voice begins. Not called for an utterance that was cancelled or replaced. */
  onStart?: () => void;
  /**
   * Called when this utterance has been spoken to its end (GH-05). It is NOT called when the
   * utterance was cancelled or replaced by a newer, non-queued `speak` or by `stopSpeaking`.
   */
  onEnd?: () => void;
}

export interface SpeechDriver {
  /** Cancel anything being spoken (unless queue is true), then speak `text`. No-op without speech synthesis. */
  speak(text: string, lang?: string, options?: SpeakOptions): void;
  /** Listen for one phrase. Rejects with a `ListenError`. */
  listen(lang?: string): Promise<string>;
  /** Cancel anything being spoken without starting new speech. */
  stopSpeaking?(): void;
  /** Abort a listen in progress (it rejects); no-op when idle. */
  cancelListen?(): void;
  readonly canSpeak: boolean;
  readonly canListen: boolean;
  /** True when `speak` calls `onStart` as the voice begins, so text can be shown with it. */
  readonly reportsStart?: boolean;

  /** Set speech rate setting: 'slow' | 'normal' | 'fast' */
  setRate?(rate: SpeechRateSetting): void;
  /** Get current speech rate setting */
  getRate?(): SpeechRateSetting;
  /** Retrieve the most recently spoken line of text */
  getLastSpoken?(): string;
  /** Check whether a system voice exists for the given language */
  hasVoiceFor?(lang: string): boolean;
  /** Reset missing voice notice warning for a language */
  resetVoiceNotice?(lang?: string): void;
  /** Check whether speech synthesis is actively speaking */
  isSpeaking?(): boolean;
  /** List installed voices from the speech synthesis engine */
  getVoices?(): readonly SpeechVoiceLike[];
  /** Get the saved preferred voice ID for a language, or null for Automatic */
  getVoiceForLang?(lang: string): string | null;
  /** Save a preferred voice ID for a language, or null to reset to Automatic */
  setVoiceForLang?(lang: string, voiceId: string | null): void;
  /** Subscribe to voice list updates (`voiceschanged`) */
  subscribeVoices?(listener: () => void): () => void;
  /** Teardown lifecycle listeners and cancel speech if any */
  dispose?(): void;
}

// --- minimal browser surface (so tests can pass fakes) ----------------------
export interface UtteranceLike {
  rate: number;
  lang: string;
  voice?: SpeechVoiceLike | null;
  text?: string;
  /** `never` keeps the real `SpeechSynthesisUtterance` (handler takes an event) assignable. */
  onend?: ((ev: never) => void) | null;
  onstart?: ((ev: never) => void) | null;
}
export interface SynthesisLike {
  cancel(): void;
  speak(utterance: never): void;
  getVoices?(): SpeechVoiceLike[];
  addEventListener?(type: string, listener: (ev: unknown) => void): void;
  removeEventListener?(type: string, listener: (ev: unknown) => void): void;
  onvoiceschanged?: ((ev: unknown) => void) | null;
  readonly speaking?: boolean;
}
export interface RecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
export interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: RecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
export interface SpeechHost {
  synth?: SynthesisLike;
  createUtterance?: (text: string) => UtteranceLike;
  createRecognition?: () => RecognitionLike;
  window?: {
    addEventListener(type: string, listener: (ev: unknown) => void): void;
    removeEventListener(type: string, listener: (ev: unknown) => void): void;
  };
  document?: {
    addEventListener(type: string, listener: (ev: unknown) => void): void;
    removeEventListener(type: string, listener: (ev: unknown) => void): void;
    readonly hidden?: boolean;
    readonly visibilityState?: string;
  };
}

export const DEFAULT_SPEECH_LANG = 'en-IN';
export const LISTEN_TIMEOUT_MS = 6000;

const DENIED_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);

export interface VoiceMatchResult {
  voice?: SpeechVoiceLike;
  matchType: 'exact' | 'prefix' | 'default' | 'none';
  hasVoiceForLang: boolean;
}

/**
 * How natural a system voice is likely to sound, judged by its name. Network voices are not preferred:
 * they fall silent offline.
 */
function voiceQuality(v: SpeechVoiceLike): number {
  if (/espeak|eloquence|compact/iu.test(v.name)) return -1;
  if (v.localService === false) return 0;
  return /natural|neural|premium|enhanced|siri/iu.test(v.name) ? 1 : 0;
}

/** The best-sounding voice; the platform's own order breaks ties. */
function best(voices: readonly SpeechVoiceLike[]): SpeechVoiceLike | undefined {
  return [...voices].sort((a, b) => voiceQuality(b) - voiceQuality(a))[0];
}

/** Stable identifier for a speech voice (`voiceURI` when present, else `name`). */
export function getVoiceId(voice: SpeechVoiceLike): string {
  return voice.voiceURI && voice.voiceURI.length > 0 ? voice.voiceURI : voice.name;
}

/** Find a voice by its `voiceURI` or `name`. */
export function findMatchingVoice(
  voices: readonly SpeechVoiceLike[] | undefined,
  voiceId: string,
): SpeechVoiceLike | undefined {
  if (!voices || voices.length === 0 || !voiceId) return undefined;
  return (
    voices.find((v) => v.voiceURI !== undefined && v.voiceURI === voiceId) ??
    voices.find((v) => v.name === voiceId)
  );
}

/** List installed voices matching `targetLang` (exact locale first, then same language prefix). */
export function getVoicesForLang(
  voices: readonly SpeechVoiceLike[] | undefined,
  targetLang: string,
): SpeechVoiceLike[] {
  if (!voices || voices.length === 0) return [];
  const normalizedTarget = targetLang.toLowerCase().replace('_', '-');
  const targetPrefix = normalizedTarget.split('-')[0] ?? normalizedTarget;
  const exact: SpeechVoiceLike[] = [];
  const otherPrefix: SpeechVoiceLike[] = [];
  for (const v of voices) {
    const vNorm = v.lang.toLowerCase().replace('_', '-');
    if (vNorm === normalizedTarget) {
      exact.push(v);
    } else if (vNorm.startsWith(targetPrefix + '-') || vNorm === targetPrefix) {
      otherPrefix.push(v);
    }
  }
  return [...exact, ...otherPrefix];
}

/** Pure helper to pick a system voice by language with optional saved preference, prefix fallback and default. */
export function findVoiceForLang(
  voices: readonly SpeechVoiceLike[] | undefined,
  targetLang: string,
  preferredVoiceId?: string | null,
): VoiceMatchResult {
  if (!voices || voices.length === 0) {
    return { matchType: 'none', hasVoiceForLang: false };
  }
  const normalizedTarget = targetLang.toLowerCase().replace('_', '-');
  const targetPrefix = normalizedTarget.split('-')[0] ?? normalizedTarget;

  const isExact = (v: SpeechVoiceLike): boolean =>
    v.lang.toLowerCase().replace('_', '-') === normalizedTarget;
  const isPrefix = (v: SpeechVoiceLike): boolean => {
    const vNorm = v.lang.toLowerCase().replace('_', '-');
    return vNorm.startsWith(targetPrefix + '-') || vNorm === targetPrefix;
  };

  if (preferredVoiceId) {
    const langVoices = voices.filter((v) => isExact(v) || isPrefix(v));
    const preferred = findMatchingVoice(langVoices, preferredVoiceId);
    if (preferred) {
      return {
        voice: preferred,
        matchType: isExact(preferred) ? 'exact' : 'prefix',
        hasVoiceForLang: true,
      };
    }
    // Saved voice is missing: fall back to Automatic silently.
  }

  // 1. Exact match (e.g. 'en-in' or 'hi-in')
  const exact = best(voices.filter(isExact));
  if (exact) {
    return { voice: exact, matchType: 'exact', hasVoiceForLang: true };
  }

  // 2. Prefix match (e.g. 'hi' matches 'hi-IN' or 'hi-any')
  const prefix = best(voices.filter(isPrefix));
  if (prefix) {
    return { voice: prefix, matchType: 'prefix', hasVoiceForLang: true };
  }

  // 3. Fallback to default voice or first available
  const defaultVoice = voices.find((v) => v.default) ?? voices[0];
  return { voice: defaultVoice, matchType: 'default', hasVoiceForLang: false };
}

function defaultHost(): SpeechHost {
  if (typeof window === 'undefined') return {};
  const w = window as Window & {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : undefined;
  return {
    synth: synth as unknown as SynthesisLike | undefined,
    createUtterance:
      synth === undefined ? undefined : (text) => new SpeechSynthesisUtterance(text),
    createRecognition: Recognition === undefined ? undefined : () => new Recognition(),
    window: typeof window !== 'undefined' ? window : undefined,
    document: typeof document !== 'undefined' ? document : undefined,
  };
}

function failureFor(error: string): ListenFailure {
  if (error === 'no-speech') return 'no-speech';
  if (DENIED_ERRORS.has(error)) return 'denied';
  if (error === 'language-not-supported') return 'unsupported';
  return 'failed';
}

export class WebSpeechDriver implements SpeechDriver {
  readonly reportsStart = true;
  /** Ends the listen session in progress, if any (only one at a time). */
  private cancelActive: ((reason?: ListenFailure, aborted?: boolean) => void) | undefined;
  private rateSetting: SpeechRateSetting = getStoredSpeechRate();
  private lastSpokenText = '';
  private warnedMissingLangs = new Set<string>();
  private isSpeakingNotice = false;
  /** Bumped on every cancel; an utterance's `onEnd` only fires if its epoch is still current. */
  private speakEpoch = 0;
  /** Keeps the utterance alive: Chrome on Android can garbage-collect it and drop its `end`. */
  liveUtterance?: unknown;
  private readonly win?: {
    addEventListener(type: string, listener: (ev: unknown) => void): void;
    removeEventListener(type: string, listener: (ev: unknown) => void): void;
  };
  private readonly doc?: {
    addEventListener(type: string, listener: (ev: unknown) => void): void;
    removeEventListener(type: string, listener: (ev: unknown) => void): void;
    readonly hidden?: boolean;
    readonly visibilityState?: string;
  };
  private readonly onVisibilityChange?: () => void;
  private readonly onPageHide?: () => void;
  private disposed = false;
  private voiceListeners = new Set<() => void>();
  private voiceFallbackStorage = new Map<string, string | null>();
  private onVoicesChanged?: (ev: unknown) => void;
  private prevOnVoicesChanged?: ((ev: unknown) => void) | null;
  private attachedVoicesViaProp = false;

  constructor(private readonly host: SpeechHost = defaultHost()) {
    this.win = host.window ?? (typeof window !== 'undefined' ? window : undefined);
    this.doc = host.document ?? (typeof document !== 'undefined' ? document : undefined);

    this.onVisibilityChange = () => {
      if (this.doc && (this.doc.hidden === true || this.doc.visibilityState === 'hidden')) {
        this.speakEpoch += 1;
        this.host.synth?.cancel();
      }
    };
    this.onPageHide = () => {
      this.speakEpoch += 1;
      this.host.synth?.cancel();
    };

    this.doc?.addEventListener('visibilitychange', this.onVisibilityChange);
    this.win?.addEventListener('pagehide', this.onPageHide);
  }

  get canSpeak(): boolean {
    return this.host.synth !== undefined && this.host.createUtterance !== undefined;
  }

  get canListen(): boolean {
    return this.host.createRecognition !== undefined;
  }

  getRate(): SpeechRateSetting {
    return this.rateSetting;
  }

  setRate(rate: SpeechRateSetting): void {
    this.rateSetting = rate;
    setStoredSpeechRate(rate);
  }

  getLastSpoken(): string {
    return this.lastSpokenText;
  }

  isSpeaking(): boolean {
    return Boolean(this.host.synth?.speaking);
  }

  getVoices(): readonly SpeechVoiceLike[] {
    return this.host.synth?.getVoices?.() ?? [];
  }

  getVoiceForLang(lang: string): string | null {
    const key = voiceStorageKey(lang);
    const stored = getStoredVoiceForLang(lang);
    if (stored !== null) return stored;
    if (this.voiceFallbackStorage.has(key)) {
      return this.voiceFallbackStorage.get(key) ?? null;
    }
    return null;
  }

  setVoiceForLang(lang: string, voiceId: string | null): void {
    const normalized = voiceId && voiceId.trim() !== '' ? voiceId : null;
    setStoredVoiceForLang(lang, normalized);
    const key = voiceStorageKey(lang);
    const stored = getStoredVoiceForLang(lang);
    if (stored === normalized) {
      this.voiceFallbackStorage.delete(key);
    } else {
      this.voiceFallbackStorage.set(key, normalized);
    }
    this.resetVoiceNotice(lang);
  }

  subscribeVoices(listener: () => void): () => void {
    if (this.disposed) return () => {};
    this.voiceListeners.add(listener);
    this.attachVoicesListener();
    return () => {
      this.voiceListeners.delete(listener);
      if (this.voiceListeners.size === 0) {
        this.detachVoicesListener();
      }
    };
  }

  private attachVoicesListener(): void {
    if (this.onVoicesChanged || !this.host.synth) return;
    const synth = this.host.synth;
    const handler = (ev: unknown): void => {
      if (this.attachedVoicesViaProp && this.prevOnVoicesChanged) {
        this.prevOnVoicesChanged(ev);
      }
      for (const listener of this.voiceListeners) {
        try {
          listener();
        } catch {
          // ignore listener errors
        }
      }
    };
    this.onVoicesChanged = handler;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', handler);
    } else {
      this.attachedVoicesViaProp = true;
      this.prevOnVoicesChanged = synth.onvoiceschanged ?? null;
      synth.onvoiceschanged = handler;
    }
  }

  private detachVoicesListener(): void {
    if (!this.onVoicesChanged || !this.host.synth) return;
    const synth = this.host.synth;
    if (this.attachedVoicesViaProp) {
      if (synth.onvoiceschanged === this.onVoicesChanged) {
        synth.onvoiceschanged = this.prevOnVoicesChanged ?? null;
      }
      this.attachedVoicesViaProp = false;
      this.prevOnVoicesChanged = undefined;
    } else if (typeof synth.removeEventListener === 'function') {
      synth.removeEventListener('voiceschanged', this.onVoicesChanged);
    }
    this.onVoicesChanged = undefined;
  }

  hasVoiceFor(lang: string): boolean {
    const voices = this.host.synth?.getVoices?.();
    if (!voices || voices.length === 0) return true; // Cannot determine: assume true
    return findVoiceForLang(voices, lang, this.getVoiceForLang(lang)).hasVoiceForLang;
  }

  resetVoiceNotice(lang?: string): void {
    if (lang) {
      this.warnedMissingLangs.delete(lang);
    } else {
      this.warnedMissingLangs.clear();
    }
  }

  speak(
    text: string,
    lang: string = DEFAULT_SPEECH_LANG,
    options?: SpeakOptions,
  ): void {
    const { synth, createUtterance } = this.host;
    if (synth === undefined || createUtterance === undefined) return;
    this.lastSpokenText = text;

    const rate = BASE_SPEECH_RATE * SPEECH_RATE_MULTIPLIERS[this.rateSetting];
    const voices = synth.getVoices?.();
    const match = findVoiceForLang(voices, lang, this.getVoiceForLang(lang));

    const shouldQueue = options?.queue ?? false;

    // Cancel anything being spoken unless queued
    if (!shouldQueue) {
      this.speakEpoch += 1;
      synth.cancel();
    }
    const epoch = this.speakEpoch;

    // Speak a notice when no voice for the chosen language exists (once per language session)
    if (
      voices &&
      voices.length > 0 &&
      !match.hasVoiceForLang &&
      !this.warnedMissingLangs.has(lang) &&
      !this.isSpeakingNotice
    ) {
      this.warnedMissingLangs.add(lang);
      this.isSpeakingNotice = true;
      try {
        // The language's name, not its code: a voice reads "HI" as the word "hi" (GH-06).
        const langDisplay = voiceLangName(lang);
        // Text comes from the language tables, not from this file (CORE-10, rule 7).
        const noticeUtterance = createUtterance(
          (englishOnly('speech.noVoiceNotice') ?? '').replace('{lang}', langDisplay),
        );
        noticeUtterance.rate = rate;
        noticeUtterance.lang = match.voice?.lang ?? DEFAULT_SPEECH_LANG;
        if (match.voice) noticeUtterance.voice = match.voice;
        synth.speak(noticeUtterance as never);
      } finally {
        this.isSpeakingNotice = false;
      }
    }

    const utterance = createUtterance(text);
    utterance.rate = rate;
    utterance.lang = match.voice?.lang ?? lang;
    if (match.voice) {
      utterance.voice = match.voice;
    }
    const onStart = options?.onStart;
    if (onStart !== undefined) {
      utterance.onstart = () => {
        if (epoch === this.speakEpoch) onStart();
      };
    }
    const onEnd = options?.onEnd;
    if (onEnd !== undefined) {
      utterance.onend = () => {
        // A cancelled or replaced utterance may still report `end`; it was not heard.
        if (epoch === this.speakEpoch) onEnd();
      };
    }
    this.liveUtterance = utterance;
    synth.speak(utterance as never);
  }

  stopSpeaking(): void {
    this.speakEpoch += 1;
    this.host.synth?.cancel();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.speakEpoch += 1;
    if (this.onVisibilityChange && this.doc) {
      this.doc.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (this.onPageHide && this.win) {
      this.win.removeEventListener('pagehide', this.onPageHide);
    }
    this.detachVoicesListener();
    this.voiceListeners.clear();
    this.host.synth?.cancel();
  }

  cancelListen(): void {
    this.cancelActive?.('cancelled');
  }

  listen(lang: string = DEFAULT_SPEECH_LANG): Promise<string> {
    const { createRecognition } = this.host;
    if (createRecognition === undefined) {
      return Promise.reject(new ListenError('unsupported'));
    }
    // A second call (for example a double-tap) replaces the first session.
    this.cancelActive?.('failed', true);

    const win = this.win;
    const doc = this.doc;

    return new Promise<string>((resolve, reject) => {
      const recognition = createRecognition();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const cleanupListeners = (): void => {
        win?.removeEventListener('pagehide', onPageHide);
        doc?.removeEventListener('visibilitychange', onVisibilityChange);
      };

      const finish = (
        outcome: { text: string } | { failure: ListenFailure },
        aborted = false,
      ): void => {
        if (settled) return;
        settled = true;
        this.cancelActive = undefined;
        if (timer !== undefined) clearTimeout(timer);
        cleanupListeners();
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          if (aborted && typeof recognition.abort === 'function') {
            recognition.abort();
          } else {
            recognition.stop();
          }
        } catch {
          // stop() or abort() throws if recognition already ended; nothing left to stop.
        }
        if ('text' in outcome) resolve(outcome.text);
        else reject(new ListenError(outcome.failure));
      };

      const onPageHide = (): void => {
        finish({ failure: 'cancelled' }, true);
      };

      const onVisibilityChange = (): void => {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) {
          finish({ failure: 'cancelled' }, true);
        }
      };

      win?.addEventListener('pagehide', onPageHide);
      doc?.addEventListener('visibilitychange', onVisibilityChange);

      recognition.lang = lang;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript?.trim() ?? '';
        finish(text === '' ? { failure: 'no-speech' } : { text });
      };
      recognition.onerror = (event) => finish({ failure: failureFor(event.error) });
      recognition.onend = () => finish({ failure: 'no-speech' });
      timer = setTimeout(() => finish({ failure: 'timeout' }), LISTEN_TIMEOUT_MS);
      this.cancelActive = (reason = 'cancelled', aborted = true) =>
        finish({ failure: reason }, aborted);
      try {
        recognition.start();
      } catch {
        finish({ failure: 'failed' });
      }
    });
  }
}
