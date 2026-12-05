// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { exploreAnnouncement } from '../src/flow/navigation';
import { getLang, setLang, t } from '../src/i18n';
import { Explore, resetAliveForTesting } from '../src/screens/Explore';
import sineJson from '../public/samples/sine.json';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sineScene = sineJson as unknown as DiagramScene;
type InkCheckScene = DiagramScene & { ink_check?: 'match' | 'mismatch' | null };

function makeMockDrivers() {
  const speak = vi.fn();
  const vibrate = vi.fn(() => true);
  const stop = vi.fn();
  const unlock = vi.fn();
  const setTone = vi.fn();
  const beep = vi.fn();
  const playEarcon = vi.fn();

  const drivers: Drivers = {
    haptics: {
      supported: true,
      lastResult: null,
      vibrate,
      stop,
    },
    audio: {
      unlock,
      setTone,
      beep,
      playEarcon,
      state: 'running',
    },
    speech: {
      speak,
      listen: vi.fn(() => Promise.reject(new Error('not used'))),
      canSpeak: true,
      canListen: false,
      stopSpeaking: vi.fn(),
      cancelListen: vi.fn(),
    },
    diagramStore: new MemoryDiagramStore(),
  };

  return { drivers, speak, vibrate };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

describe('iw.inkWarning — Explore screen', () => {
  const initialLang = getLang();
  const originalVibrate = navigator.vibrate;
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  function renderIntoDom(element: ReactElement): HTMLDivElement {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(element);
    });
    return container;
  }

  function unmountDom(): void {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  }

  beforeEach(() => {
    setLang('en');
    resetAliveForTesting();
  });

  afterEach(() => {
    unmountDom();
    setLang(initialLang);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: originalVibrate,
    });
  });

  it('shows ink.mismatch in status text once and speaks it once inside the entry utterance', () => {
    const mismatchScene: InkCheckScene = { ...sineScene, ink_check: 'mismatch' };
    const entryUtterance = exploreAnnouncement(mismatchScene, 'ai');
    const warn = t('ink.mismatch');

    const { drivers, speak } = makeMockDrivers();
    // Simulate App speaking the entry utterance once on transition to Explore.
    drivers.speech.speak(entryUtterance, 'en-IN');

    const el = renderIntoDom(
      <Explore
        scene={mismatchScene}
        announced={entryUtterance}
        drivers={drivers}
        onBack={vi.fn()}
        onHome={vi.fn()}
      />,
    );

    const statusEl = el.querySelector('.gt-explore__status');
    expect(statusEl?.textContent).toContain(warn);
    expect(countOccurrences(statusEl?.textContent ?? '', warn)).toBe(1);

    const warnCalls = speak.mock.calls.filter(
      (call) => typeof call[0] === 'string' && call[0].includes(warn),
    );
    expect(warnCalls).toHaveLength(1);
    expect(warnCalls[0]?.[0]).toBe(entryUtterance);
    expect(countOccurrences(String(warnCalls[0]?.[0] ?? ''), warn)).toBe(1);
  });

  it('makes no extra navigator.vibrate or haptic driver calls compared to the same scene without ink_check', () => {
    const navVibratePlain = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: navVibratePlain,
    });

    const plainScene: InkCheckScene = { ...sineScene };
    const plainDrivers = makeMockDrivers();
    renderIntoDom(
      <Explore
        scene={plainScene}
        announced={exploreAnnouncement(plainScene, 'ai')}
        drivers={plainDrivers.drivers}
        onBack={vi.fn()}
        onHome={vi.fn()}
      />,
    );
    const plainDriverCalls = plainDrivers.vibrate.mock.calls.length;
    const plainNavCalls = navVibratePlain.mock.calls.length;

    unmountDom();
    resetAliveForTesting();

    const navVibrateMismatch = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: navVibrateMismatch,
    });

    const mismatchScene: InkCheckScene = { ...sineScene, ink_check: 'mismatch' };
    const mismatchDrivers = makeMockDrivers();
    renderIntoDom(
      <Explore
        scene={mismatchScene}
        announced={exploreAnnouncement(mismatchScene, 'ai')}
        drivers={mismatchDrivers.drivers}
        onBack={vi.fn()}
        onHome={vi.fn()}
      />,
    );

    expect(mismatchDrivers.vibrate.mock.calls.length).toBe(plainDriverCalls);
    expect(navVibrateMismatch.mock.calls.length).toBe(plainNavCalls);
  });
});
