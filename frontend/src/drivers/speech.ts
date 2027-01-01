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

import { requestTranscribe, TranscribeRequestError } from '../api/transcribe';
import { englishOnly, LANG_NAMES, t, tables, type Lang } from '../i18n';
import {
  getStoredVoiceForLang,
  safeGet,
  safeSet,
  setStoredVoiceForLang,
  voiceStorageKey,
} from './storage';
import { isTurnstileInteractive, subscribeTurnstileInteractive } from './turnstile';
import { type AudioBufferLike, blobToWav16kMono } from './wav';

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
  | 'unavailable'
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
export interface MediaStreamTrackLike {
  stop(): void;
}
export interface MediaStreamLike {
  getTracks(): readonly MediaStreamTrackLike[];
}
export interface MediaRecorderLike {
  readonly state?: string;
  readonly mimeType?: string;
  ondataavailable: ((event: { data: Blob }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onstop: (() => void) | null;
  start(): void;
  stop(): void;
}
export interface AnalyserNodeLike {
  fftSize: number;
  getFloatTimeDomainData?(array: Float32Array<ArrayBuffer>): void;
}
export interface RecorderAudioContextLike {
  readonly state?: string;
  resume?(): Promise<void> | void;
  createMediaStreamSource?(stream: MediaStreamLike): { connect(dest: never): void };
  createAnalyser?(): AnalyserNodeLike;
  decodeAudioData(
    audioData: ArrayBuffer,
    successCallback?: (decodedData: AudioBufferLike) => void,
    errorCallback?: (error: unknown) => void,
  ): Promise<AudioBufferLike> | void;
  close?(): Promise<void> | void;
}
export interface SpeechHost {
  synth?: SynthesisLike;
  createUtterance?: (text: string) => UtteranceLike;
  createRecognition?: () => RecognitionLike;
  getUserMedia?: (constraints: { audio: boolean }) => Promise<MediaStreamLike>;
  createMediaRecorder?: (stream: MediaStreamLike) => MediaRecorderLike;
  createAudioContext?: () => RecorderAudioContextLike;
  transcribeAudio?: (wavBlob: Blob, lang: string, signal?: AbortSignal) => Promise<string>;
  onRecordStop?: () => void;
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
export const MIC_PERMISSION_TIMEOUT_MS = 30_000;
export const POST_RECORD_TIMEOUT_MS = 20_000;
export const SILENCE_STOP_MS = 1200;
export const SILENCE_POLL_MS = 80;
const SPEECH_RMS_THRESHOLD = 0.015;
const SILENCE_RMS_THRESHOLD = 0.01;

function decodeAudioWithContext(
  ctx: RecorderAudioContextLike,
  buf: ArrayBuffer,
): Promise<AudioBufferLike> {
  return new Promise<AudioBufferLike>((resolve, reject) => {
    let settled = false;
    const onSuccess = (decoded: AudioBufferLike): void => {
      if (settled) return;
      settled = true;
      resolve(decoded);
    };
    const onError = (err: unknown): void => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error('decodeAudioData failed'));
    };
    try {
      const maybePromise = ctx.decodeAudioData(buf, onSuccess, onError);
      if (maybePromise && typeof (maybePromise as Promise<AudioBufferLike>).then === 'function') {
        (maybePromise as Promise<AudioBufferLike>).then(onSuccess, onError);
      }
    } catch (err) {
      onError(err);
    }
  });
}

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

export function defaultSpeechHost(): SpeechHost {
  if (typeof window === 'undefined') return {};
  const w = window as unknown as Window & {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
    AudioContext?: new () => RecorderAudioContextLike;
    webkitAudioContext?: new () => RecorderAudioContextLike;
  };
  const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  const synth = 'speechSynthesis' in window ? window.speechSynthesis : undefined;
  const mediaDevices =
    typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  const AudioCtx = w.AudioContext ?? w.webkitAudioContext;
  return {
    synth: synth as unknown as SynthesisLike | undefined,
    createUtterance:
      synth === undefined ? undefined : (text) => new SpeechSynthesisUtterance(text),
    createRecognition: Recognition === undefined ? undefined : () => new Recognition(),
    getUserMedia:
      mediaDevices && typeof mediaDevices.getUserMedia === 'function'
        ? (constraints) =>
            mediaDevices.getUserMedia(constraints) as unknown as Promise<MediaStreamLike>
        : undefined,
    createMediaRecorder:
      typeof MediaRecorder !== 'undefined'
        ? (stream) => new MediaRecorder(stream as unknown as MediaStream) as unknown as MediaRecorderLike
        : undefined,
    createAudioContext:
      AudioCtx === undefined
        ? undefined
        : () => new AudioCtx() as unknown as RecorderAudioContextLike,
    transcribeAudio: (wavBlob, lang, signal) => requestTranscribe(wavBlob, lang, { signal }),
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
  private useRecorderFallback = false;
  private consecutiveNetworkErrors = 0;
  private hasAnnouncedRecorderUpload = false;

  constructor(private readonly host: SpeechHost = defaultSpeechHost()) {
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

  private get canRecord(): boolean {
    return this.host.getUserMedia !== undefined && this.host.createMediaRecorder !== undefined;
  }

  get canListen(): boolean {
    // Recording only stands in for a recogniser that exists and cannot reach its service (Brave).
    // A browser with none keeps the typing box up front.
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

  listen(langArg?: string): Promise<string> {
    const explicitLang = langArg !== undefined;
    const lang = langArg ?? DEFAULT_SPEECH_LANG;
    // A second call (for example a double-tap) replaces the first session.
    this.cancelActive?.('failed', true);

    const { createRecognition } = this.host;
    if (createRecognition === undefined) {
      return Promise.reject(new ListenError('unsupported'));
    }
    if (this.useRecorderFallback) {
      if (this.canRecord) {
        return this.listenWithRecorder(lang, explicitLang);
      }
      return Promise.reject(new ListenError('unsupported'));
    }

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

      const teardownRecognition = (aborted: boolean): void => {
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
      };

      const finish = (
        outcome: { text: string } | { failure: ListenFailure },
        aborted = false,
      ): void => {
        if (settled) return;
        settled = true;
        this.cancelActive = undefined;
        teardownRecognition(aborted);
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
        if (text !== '') {
          this.consecutiveNetworkErrors = 0;
        }
        finish(text === '' ? { failure: 'no-speech' } : { text });
      };
      recognition.onerror = (event) => {
        if (event.error === 'network' && this.canRecord && !settled) {
          this.consecutiveNetworkErrors += 1;
          if (this.consecutiveNetworkErrors >= 2) {
            this.useRecorderFallback = true;
          }
          settled = true;
          this.cancelActive = undefined;
          teardownRecognition(true);
          this.listenWithRecorder(lang, explicitLang).then(resolve, reject);
          return;
        }
        if (event.error !== 'network') {
          this.consecutiveNetworkErrors = 0;
        }
        finish({ failure: failureFor(event.error) });
      };
      recognition.onend = () => {
        this.consecutiveNetworkErrors = 0;
        finish({ failure: 'no-speech' });
      };
      timer = setTimeout(() => {
        this.consecutiveNetworkErrors = 0;
        finish({ failure: 'timeout' });
      }, LISTEN_TIMEOUT_MS);
      this.cancelActive = (reason = 'cancelled', aborted = true) =>
        finish({ failure: reason }, aborted);
      try {
        recognition.start();
      } catch {
        finish({ failure: 'failed' });
      }
    });
  }

  private recorderNoticeText(lang: string, explicitLang: boolean): string {
    if (explicitLang) {
      const prefix = (lang.split(/[-_]/u)[0] ?? '').toLowerCase() as Lang;
      if (prefix in tables) {
        return tables[prefix]['speech.recorderNotice'] ?? t('speech.recorderNotice');
      }
    }
    return t('speech.recorderNotice');
  }

  private listenWithRecorder(lang: string, explicitLang = true): Promise<string> {
    const { getUserMedia, createMediaRecorder, createAudioContext, transcribeAudio, onRecordStop } =
      this.host;
    if (!getUserMedia || !createMediaRecorder) {
      return Promise.reject(new ListenError('unsupported'));
    }

    // Never record the app's own speech.
    this.stopSpeaking();

    const win = this.win;
    const doc = this.doc;
    const upload =
      transcribeAudio ??
      ((wavBlob: Blob, l: string, signal?: AbortSignal) =>
        requestTranscribe(wavBlob, l, { signal }));

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      let stoppedRecording = false;
      let stream: MediaStreamLike | undefined;
      let recorder: MediaRecorderLike | undefined;
      let audioCtx: RecorderAudioContextLike | undefined;
      let maxTimer: ReturnType<typeof setTimeout> | undefined;
      let getUserMediaTimer: ReturnType<typeof setTimeout> | undefined;
      let postRecordTimer: ReturnType<typeof setTimeout> | undefined;
      let postRecordDeadline = 0;
      let postRecordPausedRemaining: number | null = null;
      let silenceInterval: ReturnType<typeof setInterval> | undefined;
      const abortController = new AbortController();
      const chunks: Blob[] = [];
      let resolveNoticeWait: (() => void) | undefined;

      const startPostRecordTimer = (ms: number = POST_RECORD_TIMEOUT_MS): void => {
        if (postRecordTimer !== undefined) {
          clearTimeout(postRecordTimer);
        }
        postRecordDeadline = Date.now() + ms;
        postRecordTimer = setTimeout(() => {
          if (isTurnstileInteractive()) {
            postRecordPausedRemaining = POST_RECORD_TIMEOUT_MS;
            postRecordTimer = undefined;
            return;
          }
          finish({ failure: 'unavailable' });
        }, Math.max(1, ms));
      };

      const unsubscribeInteractive = subscribeTurnstileInteractive((active) => {
        if (settled) return;
        if (active) {
          if (postRecordTimer !== undefined) {
            clearTimeout(postRecordTimer);
            postRecordTimer = undefined;
            postRecordPausedRemaining = Math.max(1, postRecordDeadline - Date.now());
          }
        } else if (postRecordPausedRemaining !== null) {
          const rem = postRecordPausedRemaining;
          postRecordPausedRemaining = null;
          startPostRecordTimer(rem);
        }
      });

      const stopStream = (s: MediaStreamLike | undefined): void => {
        if (!s) return;
        for (const track of s.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore track stop errors
          }
        }
      };

      const closeAudioCtx = (): void => {
        const ctx = audioCtx;
        audioCtx = undefined;
        if (ctx && typeof ctx.close === 'function') {
          try {
            void Promise.resolve(ctx.close()).catch(() => {});
          } catch {
            // ignore close errors
          }
        }
      };

      const clearTimers = (): void => {
        if (maxTimer !== undefined) {
          clearTimeout(maxTimer);
          maxTimer = undefined;
        }
        if (getUserMediaTimer !== undefined) {
          clearTimeout(getUserMediaTimer);
          getUserMediaTimer = undefined;
        }
        if (postRecordTimer !== undefined) {
          clearTimeout(postRecordTimer);
          postRecordTimer = undefined;
        }
        if (silenceInterval !== undefined) {
          clearInterval(silenceInterval);
          silenceInterval = undefined;
        }
      };

      const cleanupListeners = (): void => {
        unsubscribeInteractive();
        win?.removeEventListener('pagehide', onPageHide);
        doc?.removeEventListener('visibilitychange', onVisibilityChange);
      };

      const finish = (outcome: { text: string } | { failure: ListenFailure }): void => {
        if (settled) return;
        settled = true;
        this.cancelActive = undefined;
        resolveNoticeWait?.();
        clearTimers();
        cleanupListeners();
        abortController.abort();
        if (recorder) {
          recorder.ondataavailable = null;
          recorder.onerror = null;
          recorder.onstop = null;
          try {
            if (recorder.state !== 'inactive') {
              recorder.stop();
            }
          } catch {
            // ignore
          }
        }
        stopStream(stream);
        closeAudioCtx();
        if ('text' in outcome) resolve(outcome.text);
        else reject(new ListenError(outcome.failure));
      };

      const onPageHide = (): void => {
        finish({ failure: 'cancelled' });
      };

      const onVisibilityChange = (): void => {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) {
          finish({ failure: 'cancelled' });
        }
      };

      win?.addEventListener('pagehide', onPageHide);
      doc?.addEventListener('visibilitychange', onVisibilityChange);
      this.cancelActive = (reason = 'cancelled') => finish({ failure: reason });

      const stopRecording = (): void => {
        if (settled || stoppedRecording) return;
        stoppedRecording = true;
        clearTimers();
        try {
          onRecordStop?.();
        } catch {
          // ignore
        }
        if (recorder && recorder.state !== 'inactive') {
          startPostRecordTimer(POST_RECORD_TIMEOUT_MS);
          if (isTurnstileInteractive() && postRecordTimer !== undefined) {
            clearTimeout(postRecordTimer);
            postRecordTimer = undefined;
            postRecordPausedRemaining = POST_RECORD_TIMEOUT_MS;
          }
          try {
            recorder.stop();
          } catch {
            finish({ failure: 'failed' });
          }
        } else {
          finish({ failure: 'no-speech' });
        }
      };

      getUserMediaTimer = setTimeout(() => {
        finish({ failure: 'timeout' });
      }, MIC_PERMISSION_TIMEOUT_MS);

      getUserMedia({ audio: true })
        .then((mediaStream) => {
          if (getUserMediaTimer !== undefined) {
            clearTimeout(getUserMediaTimer);
            getUserMediaTimer = undefined;
          }
          if (settled) {
            stopStream(mediaStream);
            return;
          }
          stream = mediaStream;
          recorder = createMediaRecorder(mediaStream);

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              chunks.push(ev.data);
            }
          };
          recorder.onerror = () => {
            finish({ failure: 'failed' });
          };
          recorder.onstop = () => {
            if (settled) return;
            stopStream(stream);
            if (maxTimer !== undefined) {
              clearTimeout(maxTimer);
              maxTimer = undefined;
            }
            if (silenceInterval !== undefined) {
              clearInterval(silenceInterval);
              silenceInterval = undefined;
            }
            if (chunks.length === 0) {
              finish({ failure: 'no-speech' });
              return;
            }
            if (postRecordTimer === undefined && postRecordPausedRemaining === null) {
              startPostRecordTimer(POST_RECORD_TIMEOUT_MS);
              if (isTurnstileInteractive() && postRecordTimer !== undefined) {
                clearTimeout(postRecordTimer);
                postRecordTimer = undefined;
                postRecordPausedRemaining = POST_RECORD_TIMEOUT_MS;
              }
            }
            const rawBlob = new Blob(chunks, {
              type: recorder?.mimeType || chunks[0]?.type || 'audio/webm',
            });
            const convertAndUpload = async (): Promise<void> => {
              let wavBlob: Blob;
              if (rawBlob.type === 'audio/wav' && !audioCtx && !createAudioContext) {
                wavBlob = rawBlob;
              } else {
                const ctx = audioCtx ?? createAudioContext?.();
                if (!ctx || typeof ctx.decodeAudioData !== 'function') {
                  if (rawBlob.type === 'audio/wav') {
                    wavBlob = rawBlob;
                  } else {
                    throw new ListenError('unsupported');
                  }
                } else {
                  audioCtx = ctx;
                  if (typeof ctx.resume === 'function') {
                    await Promise.resolve(ctx.resume()).catch(() => {});
                  }
                  wavBlob = await blobToWav16kMono(rawBlob, (buf) =>
                    decodeAudioWithContext(ctx, buf),
                  );
                }
              }
              closeAudioCtx();
              if (settled) return;

              let noticeStarted = false;
              let noticeEnded = false;
              let noticeDone: Promise<void> | undefined;
              if (!this.hasAnnouncedRecorderUpload) {
                this.hasAnnouncedRecorderUpload = true;
                const notice = this.recorderNoticeText(lang, explicitLang);
                if (this.canSpeak) {
                  noticeDone = new Promise<void>((res) => {
                    resolveNoticeWait = res;
                  });
                  this.speak(notice, lang, {
                    onStart: () => {
                      noticeStarted = true;
                    },
                    onEnd: () => {
                      noticeEnded = true;
                      resolveNoticeWait?.();
                    },
                  });
                }
              }

              const text = (await upload(wavBlob, lang, abortController.signal)).trim();
              if (settled) return;
              if (
                noticeDone &&
                noticeStarted &&
                !noticeEnded &&
                this.host.synth?.speaking !== false
              ) {
                if (postRecordTimer !== undefined) {
                  clearTimeout(postRecordTimer);
                  postRecordTimer = undefined;
                }
                postRecordPausedRemaining = null;
                let noticeTimeout: ReturnType<typeof setTimeout> | undefined;
                await Promise.race([
                  noticeDone,
                  new Promise<void>((res) => {
                    noticeTimeout = setTimeout(res, 10_000);
                  }),
                ]);
                if (noticeTimeout !== undefined) clearTimeout(noticeTimeout);
                if (settled) return;
              }
              if (!text) {
                finish({ failure: 'no-speech' });
              } else {
                finish({ text });
              }
            };

            convertAndUpload().catch((err: unknown) => {
              if (settled) return;
              if (err instanceof ListenError) {
                finish({ failure: err.reason });
              } else if (err instanceof TranscribeRequestError) {
                if (
                  err.failure === 'network' ||
                  err.failure === 'timeout' ||
                  err.failure === 'not-found' ||
                  err.failure === 'forbidden' ||
                  err.failure === 'busy'
                ) {
                  finish({ failure: 'unavailable' });
                } else if (err.failure === 'aborted') {
                  finish({ failure: 'cancelled' });
                } else {
                  finish({ failure: 'failed' });
                }
              } else {
                finish({ failure: 'failed' });
              }
            });
          };

          // Silence detection via Web Audio AnalyserNode when available.
          if (createAudioContext) {
            try {
              const ctx = createAudioContext();
              audioCtx = ctx;
              if (typeof ctx.resume === 'function') {
                void Promise.resolve(ctx.resume()).catch(() => {});
              }
              if (ctx.createMediaStreamSource && ctx.createAnalyser) {
                const source = ctx.createMediaStreamSource(mediaStream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 2048;
                source.connect(analyser as never);
                const buf = new Float32Array(analyser.fftSize);
                let hasSpoken = false;
                let silenceStart: number | null = null;
                silenceInterval = setInterval(() => {
                  if (settled || stoppedRecording || !analyser.getFloatTimeDomainData) return;
                  analyser.getFloatTimeDomainData(buf);
                  let sumSq = 0;
                  for (let i = 0; i < buf.length; i++) {
                    const v = buf[i]!;
                    sumSq += v * v;
                  }
                  const rms = Math.sqrt(sumSq / buf.length);
                  if (rms >= SPEECH_RMS_THRESHOLD) {
                    hasSpoken = true;
                    silenceStart = null;
                  } else if (hasSpoken && rms < SILENCE_RMS_THRESHOLD) {
                    const now = Date.now();
                    if (silenceStart === null) {
                      silenceStart = now;
                    } else if (now - silenceStart >= SILENCE_STOP_MS) {
                      stopRecording();
                    }
                  }
                }, SILENCE_POLL_MS);
              }
            } catch {
              // Silence detection is best-effort; maxTimer still stops recording.
            }
          }

          maxTimer = setTimeout(() => {
            stopRecording();
          }, LISTEN_TIMEOUT_MS);

          try {
            recorder.start();
          } catch {
            finish({ failure: 'failed' });
          }
        })
        .catch((err: unknown) => {
          if (settled) return;
          const name = err instanceof Error ? err.name : '';
          if (
            name === 'NotAllowedError' ||
            name === 'PermissionDeniedError' ||
            name === 'NotFoundError'
          ) {
            finish({ failure: 'denied' });
          } else {
            finish({ failure: 'failed' });
          }
        });
    });
  }
}
