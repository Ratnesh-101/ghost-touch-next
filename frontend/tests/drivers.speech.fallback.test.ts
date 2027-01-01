import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TranscribeRequestError } from '../src/api/transcribe';
import {
  ListenError,
  LISTEN_TIMEOUT_MS,
  MIC_PERMISSION_TIMEOUT_MS,
  POST_RECORD_TIMEOUT_MS,
  SILENCE_POLL_MS,
  SILENCE_STOP_MS,
  WebSpeechDriver,
  type MediaRecorderLike,
  type MediaStreamLike,
  type RecognitionLike,
  type SpeechHost,
} from '../src/drivers/speech';
import { encodeWav16kMono, mixToMono, WAV_TARGET_SAMPLE_RATE } from '../src/drivers/wav';
import { askErrorMessage } from '../src/flow/ask';
import { setLang, t } from '../src/i18n';

class FakeRecognition implements RecognitionLike {
  lang = '';
  interimResults = false;
  maxAlternatives = 1;
  continuous = false;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
}

function makeFakeStream() {
  const track = { stop: vi.fn() };
  const stream: MediaStreamLike = { getTracks: () => [track] };
  return { stream, track };
}

function makeFakeRecorder(mimeType = 'audio/wav'): MediaRecorderLike & {
  emitChunk: (blob: Blob) => void;
} {
  let state = 'inactive';
  const rec: MediaRecorderLike & { emitChunk: (blob: Blob) => void } = {
    get state() {
      return state;
    },
    mimeType,
    ondataavailable: null,
    onerror: null,
    onstop: null,
    start: vi.fn(() => {
      state = 'recording';
    }),
    stop: vi.fn(() => {
      state = 'inactive';
      rec.onstop?.();
    }),
    emitChunk(blob: Blob) {
      rec.ondataavailable?.({ data: blob });
    },
  };
  return rec;
}

/** A driver in Brave's state: a recogniser exists but has already failed with "network". */
function braveDriver(host: ConstructorParameters<typeof WebSpeechDriver>[0]): WebSpeechDriver {
  const driver = new WebSpeechDriver({ createRecognition: () => { throw new Error('not used'); }, ...host });
  (driver as unknown as { useRecorderFallback: boolean }).useRecorderFallback = true;
  return driver;
}

describe('wav 16 kHz mono encoding', () => {
  it('mixes stereo to mono and encodes a 16 kHz 16-bit PCM RIFF/WAVE header', () => {
    const left = new Float32Array(480).fill(0.5);
    const right = new Float32Array(480).fill(-0.5);
    const mono = mixToMono([left, right]);
    expect(mono.length).toBe(480);
    expect(mono[0]).toBeCloseTo(0, 5);

    const wav = encodeWav16kMono(new Float32Array(4800).fill(0.25), 48_000);
    const view = new DataView(wav);
    const riff = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3),
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11),
    );
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(WAV_TARGET_SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    // 4800 samples at 48 kHz -> 1600 samples at 16 kHz -> 3200 bytes PCM
    expect(view.getUint32(40, true)).toBe(3200);
    expect(wav.byteLength).toBe(44 + 3200);
  });
});

describe('WebSpeechDriver Brave recording fallback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    setLang('en');
    vi.useRealTimers();
  });

  it('does not record in a browser with no recogniser: canListen=false, so the typing box shows', () => {
    const { stream } = makeFakeStream();
    const driver = new WebSpeechDriver({
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => makeFakeRecorder(),
    });
    expect(driver.canListen).toBe(false);
  });

  it('switches to recording mode only after two recognition "network" errors in a row, converts to 16k WAV, and resets on success', async () => {
    const rec1 = new FakeRecognition();
    const rec2 = new FakeRecognition();
    const recs = [rec1, rec2];
    let recCall = 0;
    const createRecognition = vi.fn(() => recs[recCall++]!);
    const { stream, track } = makeFakeStream();
    const recorder1 = makeFakeRecorder('audio/webm');
    const recorder2 = makeFakeRecorder('audio/webm');
    const recorder3 = makeFakeRecorder('audio/webm');
    let recIdx = 0;
    const recorders = [recorder1, recorder2, recorder3];
    const transcribeAudio = vi.fn().mockResolvedValue('How long is AB?');
    const synthCancel = vi.fn();
    const onRecordStop = vi.fn();
    const closeCtx = vi.fn();

    const host: SpeechHost = {
      synth: { cancel: synthCancel, speak: vi.fn() },
      createUtterance: (text) => ({ text, rate: 1, lang: '' }),
      createRecognition,
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: vi.fn(() => recorders[recIdx++]!),
      createAudioContext: () => ({
        decodeAudioData: async () => ({
          sampleRate: 48_000,
          numberOfChannels: 1,
          length: 1600,
          getChannelData: () => new Float32Array(1600).fill(0.1),
        }),
        close: closeCtx,
      }),
      transcribeAudio,
      onRecordStop,
    };

    const driver = new WebSpeechDriver(host);

    // First listen triggers webkitSpeechRecognition -> fails with "network" -> falls back for this call only
    const p1 = driver.listen('en-IN');
    expect(createRecognition).toHaveBeenCalledTimes(1);
    rec1.onerror?.({ error: 'network' });
    expect(rec1.abort).toHaveBeenCalledTimes(1);

    // Wait for getUserMedia microtask
    await vi.advanceTimersByTimeAsync(0);
    expect(synthCancel).toHaveBeenCalled();
    expect(recorder1.start).toHaveBeenCalledTimes(1);

    recorder1.emitChunk(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }));
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
    await expect(p1).resolves.toBe('How long is AB?');

    expect(onRecordStop).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalled();
    expect(closeCtx).toHaveBeenCalled();
    expect(transcribeAudio).toHaveBeenCalledTimes(1);
    const uploadedBlob = transcribeAudio.mock.calls[0]![0] as Blob;
    expect(uploadedBlob.type).toBe('audio/wav');
    expect(transcribeAudio.mock.calls[0]![1]).toBe('en-IN');

    // Second listen STILL tries createRecognition because a single network error must not switch the session
    const p2 = driver.listen('hi-IN');
    expect(createRecognition).toHaveBeenCalledTimes(2);
    rec2.onerror?.({ error: 'network' });
    await vi.advanceTimersByTimeAsync(0);
    recorder2.emitChunk(new Blob([new Uint8Array([4, 5, 6])], { type: 'audio/webm' }));
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
    await expect(p2).resolves.toBe('How long is AB?');

    // Third listen skips createRecognition after two network errors in a row
    const p3 = driver.listen('en-IN');
    expect(createRecognition).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(0);
    recorder3.emitChunk(new Blob([new Uint8Array([7, 8, 9])], { type: 'audio/webm' }));
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
    await expect(p3).resolves.toBe('How long is AB?');
  });

  it('resets recognition network error streak on a recognition success', async () => {
    const rec1 = new FakeRecognition();
    const rec2 = new FakeRecognition();
    const rec3 = new FakeRecognition();
    const rec4 = new FakeRecognition();
    const recs = [rec1, rec2, rec3, rec4];
    let recCall = 0;
    const createRecognition = vi.fn(() => recs[recCall++]!);
    const { stream } = makeFakeStream();

    const driver = new WebSpeechDriver({
      createRecognition,
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => makeFakeRecorder('audio/wav'),
      transcribeAudio: vi.fn().mockResolvedValue('fallback answer'),
    });

    // 1. Network error -> falls back once
    const p1 = driver.listen('en-IN');
    rec1.onerror?.({ error: 'network' });
    await vi.advanceTimersByTimeAsync(0);
    // Emit chunk on active recorder by letting timeout finish with no-speech or mocked recorder
    // Simpler: verify rec2 is still called, and succeeds
    driver.cancelListen();
    await expect(p1).rejects.toMatchObject({ reason: 'cancelled' });

    // 2. Recognition succeeds -> resets streak
    const p2 = driver.listen('en-IN');
    expect(createRecognition).toHaveBeenCalledTimes(2);
    rec2.onresult?.({ results: [[{ transcript: 'what is AB' }]] });
    await expect(p2).resolves.toBe('what is AB');

    // 3. Another single network error -> must NOT lock into recorder mode
    const p3 = driver.listen('en-IN');
    expect(createRecognition).toHaveBeenCalledTimes(3);
    rec3.onerror?.({ error: 'network' });
    driver.cancelListen();
    await expect(p3).rejects.toMatchObject({ reason: 'cancelled' });

    // 4. Fourth listen still uses createRecognition
    const p4 = driver.listen('en-IN');
    expect(createRecognition).toHaveBeenCalledTimes(4);
    rec4.onresult?.({ results: [[{ transcript: 'triangle' }]] });
    await expect(p4).resolves.toBe('triangle');
  });

  it('speaks a plain localized notice once per session before the first recording is uploaded', async () => {
    for (const [langCode, bcp47] of [
      ['en', 'en-IN'],
      ['hi', 'hi-IN'],
      ['gu', 'gu-IN'],
    ] as const) {
      setLang(langCode);
      const { stream } = makeFakeStream();
      const recorders = [makeFakeRecorder('audio/wav'), makeFakeRecorder('audio/wav')];
      let idx = 0;
      const events: string[] = [];
      const spoken: Array<{ text: string; lang: string }> = [];

      const driver = braveDriver({
        synth: {
          cancel: vi.fn(),
          speak: vi.fn((u: { text?: string; lang?: string }) => {
            events.push(`speak:${u.text ?? ''}`);
            spoken.push({ text: u.text ?? '', lang: u.lang ?? '' });
          }),
        },
        createUtterance: (text) => ({ text, rate: 1, lang: '' }),
        getUserMedia: vi.fn().mockResolvedValue(stream),
        createMediaRecorder: () => recorders[idx++]!,
        transcribeAudio: vi.fn(async () => {
          events.push('upload');
          return 'Point A';
        }),
      });

      const p1 = driver.listen(bcp47);
      await vi.advanceTimersByTimeAsync(0);
      recorders[0]!.emitChunk(new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }));
      vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
      await expect(p1).resolves.toBe('Point A');

      expect(spoken).toHaveLength(1);
      expect(spoken[0]!.text).toBe(t('speech.recorderNotice'));
      expect(events[0]).toMatch(/^speak:/);
      expect(events[1]).toBe('upload');

      // Second recording upload in same session does NOT repeat the notice
      const p2 = driver.listen(bcp47);
      await vi.advanceTimersByTimeAsync(0);
      recorders[1]!.emitChunk(new Blob([new Uint8Array([3, 4])], { type: 'audio/wav' }));
      vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
      await expect(p2).resolves.toBe('Point A');

      expect(spoken).toHaveLength(1);
    }
  });

  it('waits for the notice utterance to finish speaking before resolving when synth reports onstart/onend', async () => {
    const { stream } = makeFakeStream();
    const recorder = makeFakeRecorder('audio/wav');
    let activeUtterance: { onstart?: (() => void) | null; onend?: (() => void) | null } | null = null;
    let speaking = false;

    const driver = braveDriver({
      synth: {
        cancel: vi.fn(),
        get speaking() {
          return speaking;
        },
        speak: vi.fn((u: { onstart?: (() => void) | null; onend?: (() => void) | null }) => {
          activeUtterance = u;
          speaking = true;
          u.onstart?.();
        }),
      },
      createUtterance: (text) => ({ text, rate: 1, lang: '' }),
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => recorder,
      transcribeAudio: vi.fn().mockResolvedValue('Point B'),
    });

    let resolved = false;
    const p = driver.listen('en-IN').then((res) => {
      resolved = true;
      return res;
    });
    await vi.advanceTimersByTimeAsync(0);
    recorder.emitChunk(new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }));
    await vi.advanceTimersByTimeAsync(LISTEN_TIMEOUT_MS);

    expect(resolved).toBe(false);
    speaking = false;
    activeUtterance!.onend?.();
    await expect(p).resolves.toBe('Point B');
  });

  it('stops recording on silence after speech has started', async () => {
    const { stream, track } = makeFakeStream();
    const recorder = makeFakeRecorder('audio/wav');
    const transcribeAudio = vi.fn().mockResolvedValue('next peak');
    let sampleVal = 0.05; // loud speech

    const driver = braveDriver({
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => recorder,
      createAudioContext: () => ({
        createMediaStreamSource: () => ({ connect: vi.fn() }),
        createAnalyser: () => ({
          fftSize: 8,
          getFloatTimeDomainData: (arr: Float32Array) => arr.fill(sampleVal),
        }),
        decodeAudioData: async () => ({
          sampleRate: 16_000,
          numberOfChannels: 1,
          length: 160,
          getChannelData: () => new Float32Array(160),
        }),
        close: vi.fn(),
      }),
      transcribeAudio,
    });

    const p = driver.listen('en-IN');
    await vi.advanceTimersByTimeAsync(0);
    recorder.emitChunk(new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }));

    // One poll during speech
    vi.advanceTimersByTime(SILENCE_POLL_MS);
    expect(recorder.stop).not.toHaveBeenCalled();

    // Now silence for SILENCE_STOP_MS
    sampleVal = 0.0;
    vi.advanceTimersByTime(SILENCE_POLL_MS + SILENCE_STOP_MS + SILENCE_POLL_MS);
    await expect(p).resolves.toBe('next peak');
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalled();
  });

  it('releases microphone on cancelListen, pagehide, visibilitychange, and double-tap', async () => {
    const windowListeners = new Map<string, (ev: unknown) => void>();
    const documentListeners = new Map<string, (ev: unknown) => void>();
    let hidden = false;

    const makeHost = () => {
      const { stream, track } = makeFakeStream();
      const recorder = makeFakeRecorder('audio/wav');
      const host: SpeechHost = {
        getUserMedia: vi.fn().mockResolvedValue(stream),
        createMediaRecorder: () => recorder,
        transcribeAudio: vi.fn<() => Promise<string>>(() => new Promise(() => {})),
        window: {
          addEventListener: (t, l) => windowListeners.set(t, l),
          removeEventListener: (t) => windowListeners.delete(t),
        },
        document: {
          addEventListener: (t, l) => documentListeners.set(t, l),
          removeEventListener: (t) => documentListeners.delete(t),
          get hidden() {
            return hidden;
          },
          get visibilityState() {
            return hidden ? 'hidden' : 'visible';
          },
        },
      };
      return { host, track, recorder };
    };

    // 1. cancelListen
    const c1 = makeHost();
    const d1 = braveDriver(c1.host);
    const p1 = d1.listen();
    await vi.advanceTimersByTimeAsync(0);
    d1.cancelListen();
    await expect(p1).rejects.toMatchObject({ reason: 'cancelled' });
    expect(c1.track.stop).toHaveBeenCalled();

    // 2. pagehide
    const c2 = makeHost();
    const d2 = braveDriver(c2.host);
    const p2 = d2.listen();
    await vi.advanceTimersByTimeAsync(0);
    windowListeners.get('pagehide')?.({});
    await expect(p2).rejects.toMatchObject({ reason: 'cancelled' });
    expect(c2.track.stop).toHaveBeenCalled();

    // 3. visibilitychange hidden
    const c3 = makeHost();
    const d3 = braveDriver(c3.host);
    const p3 = d3.listen();
    await vi.advanceTimersByTimeAsync(0);
    hidden = true;
    documentListeners.get('visibilitychange')?.({});
    await expect(p3).rejects.toMatchObject({ reason: 'cancelled' });
    expect(c3.track.stop).toHaveBeenCalled();

    // 4. double-tap (second listen cancels first and releases first mic)
    const c4 = makeHost();
    const d4 = braveDriver(c4.host);
    const first = d4.listen();
    await vi.advanceTimersByTimeAsync(0);
    const second = d4.listen();
    await expect(first).rejects.toMatchObject({ reason: 'failed' });
    expect(c4.track.stop).toHaveBeenCalled();
    d4.cancelListen();
    await expect(second).rejects.toMatchObject({ reason: 'cancelled' });
  });

  it('rejects with "unavailable" on 404, 403, busy, or network failure and localizes spoken error in en, hi, gu', async () => {
    for (const failure of ['not-found', 'network', 'forbidden', 'busy'] as const) {
      const { stream } = makeFakeStream();
      const recorder = makeFakeRecorder('audio/wav');
      const driver = braveDriver({
        getUserMedia: vi.fn().mockResolvedValue(stream),
        createMediaRecorder: () => recorder,
        transcribeAudio: vi.fn().mockRejectedValue(new TranscribeRequestError(failure)),
      });

      const p = driver.listen('en-IN');
      await vi.advanceTimersByTimeAsync(0);
      recorder.emitChunk(new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }));
      vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
      await expect(p).rejects.toMatchObject({ reason: 'unavailable' });
    }

    setLang('en');
    expect(askErrorMessage(new ListenError('unavailable'))).toContain('Chrome');
    expect(askErrorMessage(new ListenError('unavailable'))).not.toContain('I missed that');
    setLang('hi');
    expect(askErrorMessage(new ListenError('unavailable'))).toContain('Chrome');
    setLang('gu');
    expect(askErrorMessage(new ListenError('unavailable'))).toContain('Chrome');
  });

  it('calls recorder.stop() before stopping media tracks', async () => {
    const order: string[] = [];
    const track = { stop: vi.fn(() => order.push('track.stop')) };
    const stream: MediaStreamLike = { getTracks: () => [track] };
    let state = 'inactive';
    const recorder: MediaRecorderLike = {
      get state() {
        return state;
      },
      mimeType: 'audio/wav',
      ondataavailable: null,
      onerror: null,
      onstop: null,
      start: vi.fn(() => {
        state = 'recording';
      }),
      stop: vi.fn(() => {
        order.push('recorder.stop');
        state = 'inactive';
        recorder.onstop?.();
      }),
    };

    const driver = braveDriver({
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => recorder,
      transcribeAudio: vi.fn().mockResolvedValue('Point A'),
    });

    const p = driver.listen('en-IN');
    await vi.advanceTimersByTimeAsync(0);
    recorder.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }) });
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
    await expect(p).resolves.toBe('Point A');

    expect(order[0]).toBe('recorder.stop');
    expect(order).toContain('track.stop');
  });

  it('enforces deadlines when getUserMedia (30 s), decodeAudioData, or upload/turnstile hangs', async () => {
    // 1. getUserMedia hangs -> waits 30 s for TalkBack user, not 6 s, then rejects with timeout
    expect(MIC_PERMISSION_TIMEOUT_MS).toBe(30_000);
    const hangingGumDriver = braveDriver({
      getUserMedia: vi.fn(() => new Promise<MediaStreamLike>(() => {})),
      createMediaRecorder: () => makeFakeRecorder(),
    });
    let settledEarly = false;
    const gumPromise = hangingGumDriver.listen('en-IN').catch((err) => {
      settledEarly = true;
      throw err;
    });
    const gumExpect = expect(gumPromise).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(LISTEN_TIMEOUT_MS);
    expect(settledEarly).toBe(false);
    await vi.advanceTimersByTimeAsync(MIC_PERMISSION_TIMEOUT_MS - LISTEN_TIMEOUT_MS);
    await gumExpect;

    // 2. decodeAudioData hangs after recording stops -> rejects with unavailable and stops tracks
    const s1 = makeFakeStream();
    const r1 = makeFakeRecorder('audio/webm');
    const hangingDecodeDriver = braveDriver({
      getUserMedia: vi.fn().mockResolvedValue(s1.stream),
      createMediaRecorder: () => r1,
      createAudioContext: () => ({
        decodeAudioData: () => new Promise(() => {}),
        close: vi.fn(),
      }),
      transcribeAudio: vi.fn().mockResolvedValue('unused'),
    });
    const decodePromise = hangingDecodeDriver.listen('en-IN');
    const decodeExpect = expect(decodePromise).rejects.toMatchObject({ reason: 'unavailable' });
    await vi.advanceTimersByTimeAsync(0);
    r1.emitChunk(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }));
    await vi.advanceTimersByTimeAsync(LISTEN_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(POST_RECORD_TIMEOUT_MS);
    await decodeExpect;
    expect(s1.track.stop).toHaveBeenCalled();

    // 3. upload / turnstile token hangs after recording stops -> aborts and rejects with unavailable
    const s2 = makeFakeStream();
    const r2 = makeFakeRecorder('audio/wav');
    let receivedSignal: AbortSignal | undefined;
    const hangingUploadDriver = braveDriver({
      getUserMedia: vi.fn().mockResolvedValue(s2.stream),
      createMediaRecorder: () => r2,
      transcribeAudio: vi.fn((_blob, _lang, signal) => {
        receivedSignal = signal;
        return new Promise<string>(() => {});
      }),
    });
    const uploadPromise = hangingUploadDriver.listen('en-IN');
    const uploadExpect = expect(uploadPromise).rejects.toMatchObject({ reason: 'unavailable' });
    await vi.advanceTimersByTimeAsync(0);
    r2.emitChunk(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' }));
    await vi.advanceTimersByTimeAsync(LISTEN_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(POST_RECORD_TIMEOUT_MS);
    await uploadExpect;
    expect(receivedSignal?.aborted).toBe(true);
  });

  it('calls AudioContext.resume() and supports the callback form of decodeAudioData', async () => {
    const { stream } = makeFakeStream();
    const recorder = makeFakeRecorder('audio/webm');
    const resume = vi.fn().mockResolvedValue(undefined);
    const decodeAudioData = vi.fn(
      (
        _buf: ArrayBuffer,
        onSuccess?: (decoded: {
          sampleRate: number;
          numberOfChannels: number;
          length: number;
          getChannelData: (c: number) => Float32Array;
        }) => void,
        _onError?: (err: unknown) => void,
      ) => {
        onSuccess?.({
          sampleRate: 16_000,
          numberOfChannels: 1,
          length: 160,
          getChannelData: () => new Float32Array(160).fill(0.2),
        });
        return undefined;
      },
    );
    const transcribeAudio = vi.fn().mockResolvedValue('callback decoded');

    const driver = braveDriver({
      getUserMedia: vi.fn().mockResolvedValue(stream),
      createMediaRecorder: () => recorder,
      createAudioContext: () => ({
        state: 'suspended',
        resume,
        decodeAudioData,
        close: vi.fn(),
      }),
      transcribeAudio,
    });

    const p = driver.listen('en-IN');
    await vi.advanceTimersByTimeAsync(0);
    recorder.emitChunk(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }));
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS);
    await expect(p).resolves.toBe('callback decoded');
    expect(resume).toHaveBeenCalled();
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
    expect(typeof decodeAudioData.mock.calls[0]?.[1]).toBe('function');
    expect(typeof decodeAudioData.mock.calls[0]?.[2]).toBe('function');
  });
});
