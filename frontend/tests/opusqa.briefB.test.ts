// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import type { AudioDriver, SpeechDriver } from '../src/drivers';
import {
  _resetTurnstileForTesting,
  getTurnstileToken,
  isTurnstileInteractive,
  TURNSTILE_CONTAINER_ID,
  TURNSTILE_INTERACTIVE_MS,
  TURNSTILE_SCRIPT_URL,
  type TurnstileApi,
  type TurnstileRenderOptions,
} from '../src/drivers/turnstile';
import { AskManager, ASK_TOTAL_BUDGET_MS, type AskDeps } from '../src/flow/ask';
import { loadSceneFromShareInput } from '../src/flow/teach';
import { setLang, t } from '../src/i18n';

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

function createMockDeps(overrides: Partial<AskDeps> = {}): AskDeps {
  const audio: AudioDriver = {
    beep: vi.fn(),
    setTone: vi.fn(),
    unlock: vi.fn(),
    playEarcon: vi.fn(),
    state: 'running',
  };
  const speech: SpeechDriver = {
    speak: vi.fn(),
    listen: vi.fn(async () => 'How long is AC?'),
    cancelListen: vi.fn(),
    stopSpeaking: vi.fn(),
    canSpeak: true,
    canListen: true,
  };
  return {
    audio,
    speech,
    scene: sampleScene,
    lang: 'en-IN',
    say: vi.fn(),
    onStatusChange: vi.fn(),
    onFallbackNeeded: vi.fn(),
    ...overrides,
  };
}

function installInteractiveTurnstile() {
  let lastOptions: TurnstileRenderOptions | null = null;
  const api: TurnstileApi = {
    render(_container, options) {
      lastOptions = options;
      return 'widget-interactive';
    },
    execute() {
      // Wait for test to trigger callbacks.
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
    triggerInteractive() {
      lastOptions?.['before-interactive-callback']?.();
    },
    resolveToken(token: string) {
      lastOptions?.callback?.(token);
    },
    restore() {
      headSpy.mockRestore();
      delete (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      document
        .querySelectorAll(`script[src^="${TURNSTILE_SCRIPT_URL}"]`)
        .forEach((el) => el.remove());
    },
  };
}

describe('Bug 4: loadSceneFromShareInput returns translated teach.loadError on bad link', () => {
  afterEach(() => {
    setLang('en');
  });

  it('returns translated teach.loadError instead of raw decompression error', () => {
    setLang('en');
    const res = loadSceneFromShareInput('#s=corrupted_lz_string');
    expect(res.ok).toBe(false);
    expect(res.error).toBe(t('teach.loadError'));
    expect(res.error).not.toMatch(/Decompression/i);
  });

  it('uses active language translation for teach.loadError', () => {
    setLang('hi');
    const res = loadSceneFromShareInput('https://ghost-touch.org/#s=invalid!!!');
    expect(res.ok).toBe(false);
    expect(res.error).toBe(t('teach.loadError'));
  });
});

describe('Bug 5: Turnstile container width on phones', () => {
  let mock: ReturnType<typeof installInteractiveTurnstile> | null = null;

  beforeEach(() => {
    _resetTurnstileForTesting();
  });

  afterEach(() => {
    _resetTurnstileForTesting();
    mock?.restore();
    mock = null;
  });

  it('gives the Turnstile container at least 300px width with viewport maxWidth', async () => {
    mock = installInteractiveTurnstile();
    const ac = new AbortController();
    const tokenPromise = getTurnstileToken({ siteKey: 'test-site-key', signal: ac.signal });

    try {
      // Flush microtasks so script loads and widget renders into container.
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }

      const container = document.getElementById(TURNSTILE_CONTAINER_ID);
      expect(container).not.toBeNull();
      expect(container?.style.width).toBe('300px');
      expect(container?.style.maxWidth).toContain('100vw');

      mock.resolveToken('tok-ok');
      await expect(tokenPromise).resolves.toBe('tok-ok');
    } finally {
      ac.abort();
      await tokenPromise.catch(() => undefined);
    }
  });
});

describe('Bug 6: Ask budget pauses while Turnstile interactive check is waiting', () => {
  let mock: ReturnType<typeof installInteractiveTurnstile> | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    _resetTurnstileForTesting();
    mock = installInteractiveTurnstile();
  });

  afterEach(() => {
    _resetTurnstileForTesting();
    mock?.restore();
    mock = null;
    vi.useRealTimers();
  });

  it('does not count Turnstile interactive wait against submitTextAsk 45s budget', async () => {
    const manager = new AskManager();
    const deps = createMockDeps({
      typed: true,
      request: async (_scene, _q, _lang, signal) => {
        const token = await getTurnstileToken({ siteKey: 'test-site-key', signal });
        if (signal.aborted || !token) {
          throw new Error('aborted or missing token');
        }
        return { answer: 'AC is 5 cm.', source: 'facts' };
      },
    });

    const outcomePromise = manager.submitTextAsk('How long is AC?', deps);

    // Flush script load & widget render.
    await vi.advanceTimersByTimeAsync(10_000);
    mock!.triggerInteractive();
    expect(isTurnstileInteractive()).toBe(true);

    // Wait 50s while user completes interactive challenge (total 60s > 45s ASK_TOTAL_BUDGET_MS).
    await vi.advanceTimersByTimeAsync(50_000);
    mock!.resolveToken('tok-after-50s');

    await vi.advanceTimersByTimeAsync(1_000);
    const outcome = await outcomePromise;
    expect(outcome.kind).toBe('success');
  });

  it('does not count Turnstile interactive wait against startVoiceAsk 45s budget', async () => {
    const manager = new AskManager();
    const deps = createMockDeps({
      request: async (_scene, _q, _lang, signal) => {
        const token = await getTurnstileToken({ siteKey: 'test-site-key', signal });
        if (signal.aborted || !token) {
          throw new Error('aborted or missing token');
        }
        return { answer: 'AC is 5 cm.', source: 'facts' };
      },
    });

    const outcomePromise = manager.startVoiceAsk(deps);

    await vi.advanceTimersByTimeAsync(10_000);
    mock!.triggerInteractive();
    expect(isTurnstileInteractive()).toBe(true);

    await vi.advanceTimersByTimeAsync(50_000);
    mock!.resolveToken('tok-voice-50s');

    await vi.advanceTimersByTimeAsync(1_000);
    const outcome = await outcomePromise;
    expect(outcome.kind).toBe('success');
  });

  it('preserves no-hang guarantee if interactive check times out and request still hangs', async () => {
    const manager = new AskManager();
    const deps = createMockDeps({
      typed: true,
      request: (_scene, _q, _lang, signal) =>
        new Promise((_resolve, reject) => {
          void getTurnstileToken({ siteKey: 'test-site-key', signal });
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });

    const outcomePromise = manager.submitTextAsk('How long is AC?', deps);

    await vi.advanceTimersByTimeAsync(5_000);
    mock!.triggerInteractive();
    expect(isTurnstileInteractive()).toBe(true);

    // Advance past Turnstile's 60s interactive timeout + full 45s Ask budget.
    await vi.advanceTimersByTimeAsync(TURNSTILE_INTERACTIVE_MS + ASK_TOTAL_BUDGET_MS + 1_000);

    const outcome = await outcomePromise;
    expect(outcome.kind).toBe('failed');
    expect(manager.isBusy()).toBe(false);
  });

  it('still enforces 45s budget when Turnstile interactive check is not active', async () => {
    const manager = new AskManager();
    const deps = createMockDeps({
      typed: true,
      request: (_scene, _q, _lang, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    });

    const outcomePromise = manager.submitTextAsk('How long is AC?', deps);
    await vi.advanceTimersByTimeAsync(ASK_TOTAL_BUDGET_MS);

    const outcome = await outcomePromise;
    expect(outcome.kind).toBe('failed');
    expect(manager.isBusy()).toBe(false);
  });
});
