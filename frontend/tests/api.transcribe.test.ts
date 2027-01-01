// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestTranscribe, TranscribeRequestError } from '../src/api/transcribe';
import {
  _resetTurnstileForTesting,
  TURNSTILE_ERROR_HEADER,
  TURNSTILE_HEADER,
  TURNSTILE_SCRIPT_URL,
  type TurnstileApi,
  type TurnstileRenderOptions,
} from '../src/drivers/turnstile';

function headerValue(headers: HeadersInit | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
    return found?.[1];
  }
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

function installMockTurnstile(
  behavior: 'hang' | 'error' | 'interactive-then-token' = 'hang',
): {
  renderCalls: TurnstileRenderOptions[];
  restore: () => void;
} {
  const renderCalls: TurnstileRenderOptions[] = [];
  let lastOptions: TurnstileRenderOptions | null = null;

  const api: TurnstileApi = {
    render(_container, options) {
      renderCalls.push(options);
      lastOptions = options;
      return 'widget-1';
    },
    execute() {
      if (behavior === 'error') {
        queueMicrotask(() => lastOptions?.['error-callback']?.('bad'));
      } else if (behavior === 'interactive-then-token') {
        queueMicrotask(() => lastOptions?.['before-interactive-callback']?.());
      }
    },
    reset() {},
    remove() {
      lastOptions = null;
    },
  };

  const origAppendChild = document.head.appendChild.bind(document.head);
  const headSpy = vi.spyOn(document.head, 'appendChild').mockImplementation(((node: Node) => {
    const res = origAppendChild(node);
    if (node instanceof HTMLScriptElement && node.src.startsWith(TURNSTILE_SCRIPT_URL)) {
      (window as unknown as { turnstile?: TurnstileApi }).turnstile = api;
      queueMicrotask(() => node.dispatchEvent(new Event('load')));
    }
    return res;
  }) as typeof document.head.appendChild);

  return {
    renderCalls,
    restore() {
      headSpy.mockRestore();
      delete (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    },
  };
}

describe('requestTranscribe', () => {
  let restoreMock: (() => void) | null = null;

  beforeEach(() => {
    _resetTurnstileForTesting();
    vi.unstubAllEnvs();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  afterEach(() => {
    restoreMock?.();
    restoreMock = null;
    _resetTurnstileForTesting();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('sends X-Turnstile-Error when site key is configured and no token is obtained', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile('error');
    restoreMock = mock.restore;

    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: 'hello' }), { status: 200 }),
    );

    const text = await requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
      baseUrl: 'https://api.example',
      fetchImpl,
    });

    expect(text).toBe('hello');
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(init.headers, TURNSTILE_HEADER)).toBeUndefined();
    expect(headerValue(init.headers, TURNSTILE_ERROR_HEADER)).toBe('widget-bad');
  });

  it('covers the Turnstile token wait with the request timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn();
    const pending = requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
      baseUrl: 'https://api.example',
      timeoutMs: 3000,
      fetchImpl,
      getTurnstileToken: () => new Promise<string | null>(() => {}),
    });

    const assertion = expect(pending).rejects.toMatchObject({
      name: 'TranscribeRequestError',
      failure: 'timeout',
    });
    await vi.advanceTimersByTimeAsync(3000);
    await assertion;
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('ends the token wait immediately when the caller aborts', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn();

    const pending = requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
      baseUrl: 'https://api.example',
      signal: controller.signal,
      fetchImpl,
      getTurnstileToken: () => new Promise<string | null>(() => {}),
    });

    controller.abort();
    await expect(pending).rejects.toMatchObject({
      name: 'TranscribeRequestError',
      failure: 'aborted',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('converts token provider errors into TranscribeRequestError', async () => {
    const fetchImpl = vi.fn();
    const pending = requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
      baseUrl: 'https://api.example',
      fetchImpl,
      getTurnstileToken: async () => {
        throw new Error('turnstile exploded');
      },
    });

    await expect(pending).rejects.toBeInstanceOf(TranscribeRequestError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('does not abort while Cloudflare is waiting for the person to act interactively', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile('interactive-then-token');
    restoreMock = mock.restore;
    vi.useFakeTimers();

    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ text: 'after interactive' }), { status: 200 }),
    );

    const pending = requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
      baseUrl: 'https://api.example',
      timeoutMs: 5000,
      fetchImpl,
    });

    // Advance past script load & execute -> enters interactive mode, then well past 5000ms timeout
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.renderCalls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);

    // Person taps verify checkbox at 20s -> request proceeds with the token
    mock.renderCalls[0]!.callback?.('tok-human');
    await expect(pending).resolves.toBe('after interactive');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(init.headers, TURNSTILE_HEADER)).toBe('tok-human');
  });

  it('maps 403 to forbidden and 429/503 to busy', async () => {
    await expect(
      requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
        fetchImpl: vi.fn().mockResolvedValue(new Response('{}', { status: 403 })),
      }),
    ).rejects.toMatchObject({ failure: 'forbidden' });

    for (const status of [429, 503]) {
      await expect(
        requestTranscribe(new Blob(['wav'], { type: 'audio/wav' }), 'en-IN', {
          fetchImpl: vi.fn().mockResolvedValue(new Response('{}', { status })),
        }),
      ).rejects.toMatchObject({ failure: 'busy' });
    }
  });
});
