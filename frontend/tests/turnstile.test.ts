// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAsk, AskRequestError } from '../src/api/ask';
import { loadSample, requestScene, SceneRequestError } from '../src/api/scene';
import type { DiagramScene } from '../src/core/scene';
import { lintHostLine } from '../src/core/hostPolicy';
import {
  _resetTurnstileForTesting,
  getTurnstileToken,
  TURNSTILE_SCRIPT_URL,
  TURNSTILE_TIMEOUT_MS,
  type TurnstileApi,
  type TurnstileRenderOptions,
} from '../src/drivers/turnstile';
import { AskManager, askErrorMessage } from '../src/flow/ask';
import { captureErrorMessage } from '../src/flow/capture';
import { createHostFlow } from '../src/flow/host';
import { setLang, tables, type Lang } from '../src/i18n';
import type { AudioDriver, SpeechDriver } from '../src/drivers';

const sampleScene: DiagramScene = {
  kind: 'geometry',
  title: 'Right Triangle',
  points: [
    { id: 'A', x: 0.2, y: 0.2, label: 'A' },
    { id: 'B', x: 0.2, y: 0.8, label: 'B' },
    { id: 'C', x: 0.8, y: 0.8, label: 'C' },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B' },
    { id: 'BC', a: 'B', b: 'C' },
    { id: 'AC', a: 'A', b: 'C' },
  ],
  facts: ['AB = 3 cm', 'BC = 4 cm', 'AC = 5 cm'],
};

const okSceneBody = {
  scene: {
    kind: 'geometry',
    title: 'Triangle',
    points: [],
    segments: [],
    polylines: [],
    bars: [],
  },
  mode: 'ai',
};

function installMockTurnstile(
  tokens: Array<string | 'hang' | 'error'> = ['tok-1'],
): {
  renderCalls: Array<{ container: HTMLElement | string; options: TurnstileRenderOptions }>;
  executeCalls: number;
  resetCalls: number;
  scriptsAdded: HTMLScriptElement[];
  restore: () => void;
} {
  const renderCalls: Array<{ container: HTMLElement | string; options: TurnstileRenderOptions }> = [];
  const scriptsAdded: HTMLScriptElement[] = [];
  let executeCalls = 0;
  let resetCalls = 0;
  let lastOptions: TurnstileRenderOptions | null = null;
  let callIndex = 0;

  const api: TurnstileApi = {
    render(container, options) {
      renderCalls.push({ container, options });
      lastOptions = options;
      return 'widget-1';
    },
    execute() {
      executeCalls += 1;
      const item = tokens[Math.min(callIndex, tokens.length - 1)] ?? 'tok-default';
      callIndex += 1;
      if (item === 'hang') {
        return;
      }
      if (item === 'error') {
        queueMicrotask(() => lastOptions?.['error-callback']?.('network'));
        return;
      }
      queueMicrotask(() => lastOptions?.callback?.(item));
    },
    reset() {
      resetCalls += 1;
    },
    remove() {
      lastOptions = null;
    },
  };

  const origAppendChild = document.head.appendChild.bind(document.head);
  const headSpy = vi.spyOn(document.head, 'appendChild').mockImplementation(((node: Node) => {
    const res = origAppendChild(node);
    if (node instanceof HTMLScriptElement && node.src.startsWith(TURNSTILE_SCRIPT_URL)) {
      scriptsAdded.push(node);
      (window as unknown as { turnstile?: TurnstileApi }).turnstile = api;
      queueMicrotask(() => node.dispatchEvent(new Event('load')));
    }
    return res;
  }) as typeof document.head.appendChild);

  return {
    renderCalls,
    get executeCalls() {
      return executeCalls;
    },
    get resetCalls() {
      return resetCalls;
    },
    scriptsAdded,
    restore() {
      headSpy.mockRestore();
      delete (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    },
  };
}

function setOnline(online: boolean): void {
  Object.defineProperty(navigator, 'onLine', {
    value: online,
    configurable: true,
  });
}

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

describe('Cloudflare Turnstile frontend integration', () => {
  let restoreMock: (() => void) | null = null;

  beforeEach(() => {
    _resetTurnstileForTesting();
    vi.unstubAllEnvs();
    setOnline(true);
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  afterEach(() => {
    restoreMock?.();
    restoreMock = null;
    _resetTurnstileForTesting();
    vi.unstubAllEnvs();
    vi.useRealTimers();
    setOnline(true);
  });

  it('is off by default when VITE_TURNSTILE_SITE_KEY is unset', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(okSceneBody), { status: 200 }),
    );
    await requestScene(new Blob(['img'], { type: 'image/jpeg' }), {
      baseUrl: 'https://api.example',
      fetchImpl,
    });
    await requestAsk(sampleScene, 'What is AB?', 'en', {
      baseUrl: 'https://api.example',
      fetchImpl: vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ answer: '3 cm', source: 'facts' }), { status: 200 }),
      ),
    });

    expect(document.querySelectorAll('script')).toHaveLength(0);
    const [, sceneInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(sceneInit.headers, 'X-Turnstile-Token')).toBeUndefined();
  });

  it('loads api.js lazily, renders interaction-only + execute in a screen-reader reachable container, sends header, and resets after use', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['tok-scene-1', 'tok-ask-1']);
    restoreMock = mock.restore;

    // Not loaded before a request is made
    expect(mock.scriptsAdded).toHaveLength(0);

    const sceneFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(okSceneBody), { status: 200 }),
    );
    await requestScene(new Blob(['img'], { type: 'image/jpeg' }), {
      baseUrl: 'https://api.example',
      fetchImpl: sceneFetch,
    });

    expect(mock.scriptsAdded).toHaveLength(1);
    expect(mock.scriptsAdded[0]?.src).toBe(`${TURNSTILE_SCRIPT_URL}?render=explicit`);
    expect(mock.renderCalls).toHaveLength(1);
    const renderCall = mock.renderCalls[0]!;
    expect(renderCall.options.sitekey).toBe('0x4AAAAAAtestkey');
    expect(renderCall.options.appearance).toBe('interaction-only');
    expect(renderCall.options.execution).toBe('execute');

    const container = renderCall.container as HTMLElement;
    expect(container).toBeInstanceOf(HTMLElement);
    expect(document.body.contains(container)).toBe(true);
    expect(container.getAttribute('aria-hidden')).not.toBe('true');
    expect(container.hidden).toBe(false);
    expect(container.inert).not.toBe(true);
    expect(container.style.display).not.toBe('none');
    expect(container.style.visibility).not.toBe('hidden');

    const [, sceneInit] = sceneFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(sceneInit.headers, 'X-Turnstile-Token')).toBe('tok-scene-1');
    expect(mock.resetCalls).toBe(2); // before execute, and after use

    const askFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ answer: '3 cm', source: 'facts' }), { status: 200 }),
    );
    await requestAsk(sampleScene, 'How long is AB?', 'en', {
      baseUrl: 'https://api.example',
      fetchImpl: askFetch,
    });
    const [, askInit] = askFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(askInit.headers, 'X-Turnstile-Token')).toBe('tok-ask-1');
    expect(mock.scriptsAdded).toHaveLength(1);
    expect(mock.resetCalls).toBeGreaterThanOrEqual(2);
  });

  it('gets a fresh token for every retry on requestScene and AskManager', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['tok-try-1', 'tok-try-2', 'tok-ask-1', 'tok-ask-2']);
    restoreMock = mock.restore;

    vi.useFakeTimers();

    const sceneFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{}', { status: 503, headers: { 'Retry-After': '1' } }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(okSceneBody), { status: 200 }));

    const pendingScene = requestScene(new Blob(['img'], { type: 'image/jpeg' }), {
      baseUrl: 'https://api.example',
      fetchImpl: sceneFetch,
    });

    await vi.advanceTimersByTimeAsync(1500);
    await pendingScene;

    expect(sceneFetch).toHaveBeenCalledTimes(2);
    const [, firstInit] = sceneFetch.mock.calls[0] as unknown as [string, RequestInit];
    const [, secondInit] = sceneFetch.mock.calls[1] as unknown as [string, RequestInit];
    expect(headerValue(firstInit.headers, 'X-Turnstile-Token')).toBe('tok-try-1');
    expect(headerValue(secondInit.headers, 'X-Turnstile-Token')).toBe('tok-try-2');

    // AskManager retry on 503 also gets a fresh token
    let askAttempt = 0;
    const askFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/api/v1/health')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      askAttempt += 1;
      if (askAttempt === 1) {
        return new Response('{}', { status: 503, headers: { 'Retry-After': '1' } });
      }
      return new Response(JSON.stringify({ answer: '5 cm', source: 'facts' }), { status: 200 });
    });

    const audio = {
      beep: vi.fn(),
      setTone: vi.fn(),
      stop: vi.fn(),
    } as unknown as AudioDriver;
    const speech = {
      supported: true,
      canListen: false,
      speak: vi.fn(),
      listen: vi.fn(),
    } as unknown as SpeechDriver;
    const manager = new AskManager();
    const pendingAsk = manager.submitTextAsk('How long is AC?', {
      audio,
      speech,
      scene: sampleScene,
      say: vi.fn(),
      fetchImpl: askFetch,
    });

    await vi.advanceTimersByTimeAsync(1500);
    const outcome = await pendingAsk;
    expect(outcome.kind).toBe('success');
    const askPostCalls = askFetch.mock.calls.filter(([url]) => String(url).endsWith('/api/v1/ask'));
    expect(askPostCalls).toHaveLength(2);
    const [, askFirstInit] = askPostCalls[0] as unknown as [string, RequestInit];
    const [, askSecondInit] = askPostCalls[1] as unknown as [string, RequestInit];
    expect(headerValue(askFirstInit.headers, 'X-Turnstile-Token')).toBe('tok-ask-1');
    expect(headerValue(askSecondInit.headers, 'X-Turnstile-Token')).toBe('tok-ask-2');
  });

  it('gives up after two full tries and sends the request without a token', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['hang', 'hang']);
    restoreMock = mock.restore;

    vi.useFakeTimers();

    const sceneFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(okSceneBody), { status: 200 }),
    );
    const pending = requestScene(new Blob(['img'], { type: 'image/jpeg' }), {
      baseUrl: 'https://api.example',
      fetchImpl: sceneFetch,
    });

    await vi.advanceTimersByTimeAsync(TURNSTILE_TIMEOUT_MS * 2);
    const res = await pending;
    expect(res.mode).toBe('ai');
    expect(sceneFetch).toHaveBeenCalledTimes(1);
    const [, init] = sceneFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(headerValue(init.headers, 'X-Turnstile-Token')).toBeUndefined();
    expect(mock.resetCalls).toBeGreaterThanOrEqual(2);
  });

  it('never touches Turnstile for samples or when offline', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['tok-unused']);
    restoreMock = mock.restore;

    const sample = await loadSample('triangle');
    expect(sample.kind).toBe('geometry');
    expect(mock.scriptsAdded).toHaveLength(0);
    expect(mock.executeCalls).toBe(0);

    setOnline(false);
    const token = await getTurnstileToken();
    expect(token).toBeNull();
    expect(mock.scriptsAdded).toHaveLength(0);
    expect(mock.executeCalls).toBe(0);
  });

  it('maps 403 responses to forbidden errors and speaks localized en/hi/gu messages', async () => {
    const fetch403 = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Security check failed. Please try again.' }), {
        status: 403,
      }),
    );

    await expect(
      requestScene(new Blob(['img'], { type: 'image/jpeg' }), {
        baseUrl: 'https://api.example',
        fetchImpl: fetch403,
      }),
    ).rejects.toMatchObject({ failure: 'forbidden' });

    await expect(
      requestAsk(sampleScene, 'What is AB?', 'en', {
        baseUrl: 'https://api.example',
        fetchImpl: fetch403,
      }),
    ).rejects.toMatchObject({ failure: 'forbidden' });

    for (const lang of ['en', 'hi', 'gu'] as const satisfies readonly Lang[]) {
      setLang(lang);
      const capMsg = captureErrorMessage(new SceneRequestError('forbidden'), createHostFlow());
      const askVoiceMsg = askErrorMessage(new AskRequestError('forbidden'), createHostFlow());
      const askTypedMsg = askErrorMessage(
        new AskRequestError('forbidden'),
        createHostFlow(),
        () => false,
        { typed: true },
      );

      expect(capMsg).toBe(tables[lang]['capture.errorForbidden']);
      expect(askVoiceMsg).toBe(tables[lang]['ask.errorForbidden']);
      expect(askTypedMsg).toBe(tables[lang]['ask.errorForbidden.typed']);
      expect(capMsg.trim().length).toBeGreaterThan(0);
      expect(askVoiceMsg.trim().length).toBeGreaterThan(0);
      expect(askTypedMsg.trim().length).toBeGreaterThan(0);

      expect(lintHostLine(capMsg, lang, 'error').problems).toEqual([]);
      expect(lintHostLine(askVoiceMsg, lang, 'error').problems).toEqual([]);
      expect(lintHostLine(askTypedMsg, lang, 'error').problems).toEqual([]);
    }
    setLang('en');
  });

  it('a failed first try is followed by a second one with a new widget', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['error', 'tok-second']);
    restoreMock = mock.restore;
    vi.useFakeTimers();
    const pending = getTurnstileToken();
    await vi.advanceTimersByTimeAsync(TURNSTILE_TIMEOUT_MS);
    expect(await pending).toBe('tok-second');
    expect(mock.renderCalls).toHaveLength(2);
  });

  it('waits for the app to be back in front before asking for a token', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['tok-1']);
    restoreMock = mock.restore;
    vi.useFakeTimers();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const pending = getTurnstileToken();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mock.executeCalls).toBe(0);
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(10);
    expect(await pending).toBe('tok-1');
    state.mockRestore();
  });

  it('announces the interactive checkbox to TalkBack via a polite live region when before-interactive-callback fires', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['hang']);
    restoreMock = mock.restore;

    const pending = getTurnstileToken({ timeoutMs: 5000 });
    await new Promise((r) => setTimeout(r, 0));

    expect(mock.renderCalls).toHaveLength(1);
    const liveBefore = document.querySelector('[role="status"][aria-live="polite"]');
    expect(liveBefore).not.toBeNull();
    expect(liveBefore?.textContent).toBe('');

    const opts = mock.renderCalls[0]!.options;
    opts['before-interactive-callback']?.();

    const live = document.querySelector('[role="status"][aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live?.textContent?.trim().length).toBeGreaterThan(0);

    opts.callback?.('tok-interactive');
    expect(await pending).toBe('tok-interactive');
    expect(live?.textContent?.trim()).toBe('');
  });

  it('ends waiting for a token immediately when caller aborts even if queued behind another request', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['hang']);
    restoreMock = mock.restore;

    const first = getTurnstileToken({ timeoutMs: 10_000 });
    const abortController = new AbortController();
    const second = getTurnstileToken({ signal: abortController.signal, timeoutMs: 10_000 });

    abortController.abort();
    expect(await second).toBeNull();

    // Clean up first pending run
    await new Promise((r) => setTimeout(r, 0));
    mock.renderCalls[0]?.options.callback?.('tok-first');
    expect(await first).toBe('tok-first');
  });

  it('does not retry after an interactive timeout', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAAAAtestkey');
    const mock = installMockTurnstile(['hang', 'tok-unused']);
    restoreMock = mock.restore;
    vi.useFakeTimers();

    const pending = getTurnstileToken({ timeoutMs: 5000 });
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.renderCalls).toHaveLength(1);

    mock.renderCalls[0]!.options['before-interactive-callback']?.();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await pending).toBeNull();
    expect(mock.renderCalls).toHaveLength(1);
    expect(mock.executeCalls).toBe(1);
  });
});
