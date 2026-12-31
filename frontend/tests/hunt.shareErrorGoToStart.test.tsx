// @vitest-environment jsdom
import { act, createElement, type FC } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type AppProps } from '../src/App';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { setLang, t } from '../src/i18n';
import { createUpdateWatcher } from '../src/drivers/swUpdate';

vi.mock('../src/screens/Capture', () => ({
  Capture: () => null,
}));

vi.mock('../src/config/features', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/config/features')>();
  return {
    ...actual,
    isShareEnvOn: () => true,
    isAskMockFallbackOn: () => false,
    isGhostwriterOn: () => true,
  };
});

function createDrivers(speak: ReturnType<typeof vi.fn>): Drivers {
  return {
    haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
    audio: {
      unlock: vi.fn(),
      setTone: vi.fn(),
      beep: vi.fn(),
      playEarcon: vi.fn(),
      state: 'locked',
    },
    speech: {
      speak,
      listen: vi.fn(),
      canSpeak: true,
      canListen: true,
      getRate: vi.fn(() => 'normal' as const),
      setRate: vi.fn(),
    },
    diagramStore: new MemoryDiagramStore(),
  } as unknown as Drivers;
}

describe('hunt: share error spoken once when a bad link is opened inside the app', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setLang('en');
    window.location.hash = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    window.location.hash = '';
    globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
    vi.restoreAllMocks();
  });

  it('does not repeat the error when Go to start is tapped after a hashchange error', async () => {
    const speak = vi.fn();
    const drivers = createDrivers(speak);
    const watcher = createUpdateWatcher({ sw: null, storage: null, reload: vi.fn() });

    await act(async () => {
      root.render(createElement(App as FC<AppProps>, { drivers, watcher }));
    });

    await act(async () => {
      window.location.hash = '#s=bad';
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('.gt-share-error')).not.toBeNull();

    const errorSpeaks = (): number =>
      speak.mock.calls.filter(([text]) => typeof text === 'string' && text.length > 0).length;
    const before = speak.mock.calls.length;
    const errorText = speak.mock.calls[before - 1]?.[0] as string;
    expect(errorText).toBeTruthy();

    speak.mockClear();
    const startBtn = container.querySelector('.gt-share-error__start-btn') as HTMLButtonElement;
    expect(startBtn).not.toBeNull();
    await act(async () => {
      startBtn.click();
    });

    const repeats = speak.mock.calls.filter(([text]) => text === errorText).length;
    expect(repeats).toBe(0);
    expect(errorSpeaks()).toBeGreaterThan(0);
    expect(t('host.start.next')).toBeTruthy();
  });
});
