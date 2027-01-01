/**
 * Backend client: `POST /api/v1/transcribe`.
 *
 * Sends a short 16 kHz mono WAV clip and language (`en-IN`, `hi-IN`, `gu-IN`)
 * for server-side transcription when browser speech recognition is unavailable.
 */

import {
  getTurnstileError,
  getTurnstileSiteKey,
  getTurnstileToken,
  isTurnstileInteractive,
  subscribeTurnstileInteractive,
  TURNSTILE_ERROR_HEADER,
  TURNSTILE_HEADER,
} from '../drivers/turnstile';

export const TRANSCRIBE_TIMEOUT_MS = 15_000;

export type TranscribeFailure =
  | 'timeout'
  | 'network'
  | 'not-found'
  | 'forbidden'
  | 'busy'
  | 'http'
  | 'bad-response'
  | 'aborted';

export class TranscribeRequestError extends Error {
  constructor(readonly failure: TranscribeFailure) {
    super(failure);
    this.name = 'TranscribeRequestError';
  }
}

export interface TranscribeRequestOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  getTurnstileToken?: (signal?: AbortSignal) => Promise<string | null>;
}

function defaultBaseUrl(): string {
  const configured: unknown = import.meta.env['VITE_API_URL'];
  return typeof configured === 'string' ? configured.replace(/\/+$/, '') : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/** Upload a short audio clip and return the transcribed text. */
export async function requestTranscribe(
  audioBlob: Blob,
  lang: string = 'en-IN',
  options: TranscribeRequestOptions = {},
): Promise<string> {
  const {
    baseUrl = defaultBaseUrl(),
    timeoutMs = TRANSCRIBE_TIMEOUT_MS,
    signal,
    fetchImpl,
  } = options;
  const doFetch = fetchImpl ?? fetch;

  if (signal?.aborted) {
    throw new TranscribeRequestError('aborted');
  }

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline = Date.now() + timeoutMs;
  let pausedRemainingMs: number | null = null;

  const startTimer = (ms: number): void => {
    if (timer !== undefined) clearTimeout(timer);
    deadline = Date.now() + ms;
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, ms));
  };
  const pauseTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      pausedRemainingMs = Math.max(1, deadline - Date.now());
    }
  };
  const resumeTimer = (): void => {
    if (pausedRemainingMs !== null) {
      const rem = pausedRemainingMs;
      pausedRemainingMs = null;
      startTimer(rem);
    }
  };

  startTimer(timeoutMs);
  if (isTurnstileInteractive()) {
    pauseTimer();
  }
  const unsubscribeInteractive = subscribeTurnstileInteractive((active) => {
    if (active) {
      pauseTimer();
    } else {
      resumeTimer();
    }
  });

  const onExternalAbort = (): void => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    let turnstileToken: string | null = null;
    if (options.getTurnstileToken) {
      turnstileToken = await raceWithSignal(
        options.getTurnstileToken(controller.signal),
        controller.signal,
      );
    } else if (getTurnstileSiteKey()) {
      turnstileToken = await raceWithSignal(
        getTurnstileToken({ signal: controller.signal }),
        controller.signal,
      );
    }
    if (timedOut) {
      throw new TranscribeRequestError('timeout');
    }
    if (signal?.aborted || controller.signal.aborted) {
      throw new TranscribeRequestError('aborted');
    }

    const form = new FormData();
    form.append('audio', audioBlob, 'clip.wav');
    form.append('lang', lang);

    const headers: Record<string, string> = {};
    if (turnstileToken) {
      headers[TURNSTILE_HEADER] = turnstileToken;
    } else if (getTurnstileSiteKey()) {
      headers[TURNSTILE_ERROR_HEADER] = getTurnstileError() || 'none';
    }

    const response = await doFetch(`${baseUrl}/api/v1/transcribe`, {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal,
    });

    if (response.status === 404) {
      throw new TranscribeRequestError('not-found');
    }
    if (response.status === 403) {
      throw new TranscribeRequestError('forbidden');
    }
    if (response.status === 429 || response.status === 503) {
      throw new TranscribeRequestError('busy');
    }
    if (!response.ok) {
      throw new TranscribeRequestError('http');
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new TranscribeRequestError('bad-response');
    }
    if (!isRecord(data) || typeof data['text'] !== 'string') {
      throw new TranscribeRequestError('bad-response');
    }
    return data['text'].trim();
  } catch (error) {
    if (error instanceof TranscribeRequestError) throw error;
    if (timedOut) throw new TranscribeRequestError('timeout');
    if (controller.signal.aborted) throw new TranscribeRequestError('aborted');
    throw new TranscribeRequestError('network');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    unsubscribeInteractive();
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
