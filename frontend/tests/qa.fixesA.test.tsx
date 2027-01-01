// @vitest-environment jsdom
/**
 * QA Fixes A — regression tests for live-site bugs 1, 2, 3, and 7.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type AppProps } from '../src/App';
import { SettingsLauncher } from '../src/components/SettingsLauncher';
import { StatusSheet } from '../src/components/StatusSheet';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import {
  _resetNavigationState,
  onBack,
  onCaptureBack,
  pushCaptureEntry,
  pushExploreEntry,
} from '../src/drivers/navigation';
import { setLang, t } from '../src/i18n';
import { encodeShare, type SharePayload } from '../src/share';

function makeDrivers(overrides?: Partial<Drivers>): Drivers {
  return {
    haptics: {
      supported: false,
      lastResult: null,
      vibrate: () => false,
      stop: () => {},
    },
    audio: {
      unlock: () => {},
      setTone: () => {},
      beep: () => {},
      playEarcon: () => {},
      state: 'unlocked',
    },
    speech: {
      speak: vi.fn(),
      listen: () => Promise.reject(new Error('unsupported')),
      canSpeak: true,
      canListen: false,
    },
    diagramStore: new MemoryDiagramStore(),
    ...overrides,
  };
}

const sampleScene: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Right Triangle ABC',
  points: [
    { id: 'A', x: 0.1, y: 0.1, label: 'A' },
    { id: 'B', x: 0.8, y: 0.8, label: 'B' },
    { id: 'C', x: 0.1, y: 0.8, label: 'C' },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B', label: 'AB' },
    { id: 'BC', a: 'B', b: 'C', label: 'BC' },
    { id: 'CA', a: 'C', b: 'A', label: 'CA' },
  ],
  polylines: [],
  bars: [],
};

describe('QA Fixes A', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    _resetNavigationState();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', window.location.pathname || '/');
    setLang('en');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    _resetNavigationState();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('Bug 1: Phone Back closes Settings or Read all sheet without leaving screen', () => {
    it('closes SettingsLauncher sheet on phone Back on Explore and stays on Explore', () => {
      const drivers = makeDrivers();
      const onExploreBack = vi.fn();
      pushCaptureEntry();
      pushExploreEntry();
      const unsub = onBack(onExploreBack);

      act(() => {
        root.render(createElement(SettingsLauncher, { drivers }));
      });

      const launcherBtn = container.querySelector('.gt-settings-launcher__button') as HTMLButtonElement;
      expect(launcherBtn).not.toBeNull();
      act(() => {
        launcherBtn.click();
      });

      expect(document.querySelector('[role="dialog"]')).not.toBeNull();

      // Simulate phone Back popping the sheet entry back to explore
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'explore' } }));
      });

      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(onExploreBack).not.toHaveBeenCalled();

      // Second phone Back leaves Explore
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'capture' } }));
      });
      expect(onExploreBack).toHaveBeenCalledTimes(1);

      unsub();
    });

    it('closes StatusSheet ("Read all") on phone Back on Explore and stays on Explore', () => {
      const onExploreBack = vi.fn();
      const onClose = vi.fn(() => {
        act(() => {
          root.render(createElement('div'));
        });
      });
      pushCaptureEntry();
      pushExploreEntry();
      const unsub = onBack(onExploreBack);

      act(() => {
        root.render(
          createElement(StatusSheet, {
            text: 'Full status text',
            title: 'Full message',
            closeLabel: 'Close',
            onClose,
          }),
        );
      });

      expect(document.querySelector('[role="dialog"]')).not.toBeNull();

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'explore' } }));
      });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onExploreBack).not.toHaveBeenCalled();

      // Second phone Back leaves Explore
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: { screen: 'capture' } }));
      });
      expect(onExploreBack).toHaveBeenCalledTimes(1);

      unsub();
    });

    it('closes LabSettings on phone Back on Capture, stays on Capture, and next Back goes to Start', () => {
      const drivers = makeDrivers();

      act(() => {
        root.render(createElement<AppProps>(App, { drivers }));
      });

      // Tap Start to enter Capture
      const startBtn = container.querySelector('.gt-start-surface') as HTMLButtonElement;
      expect(startBtn).not.toBeNull();
      act(() => {
        startBtn.click();
      });

      expect(container.querySelector('.gt-capture')).not.toBeNull();

      // Open Settings on Capture
      const settingsBtn = container.querySelector('.gt-capture__button--settings') as HTMLButtonElement;
      expect(settingsBtn).not.toBeNull();
      act(() => {
        settingsBtn.click();
      });
      expect(document.querySelector('.gt-lab-settings [role="dialog"]')).not.toBeNull();

      // Simulate phone Back
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });

      // Settings must be closed and we must still be on Capture
      expect(document.querySelector('.gt-lab-settings [role="dialog"]')).toBeNull();
      expect(container.querySelector('.gt-capture')).not.toBeNull();
      expect(container.querySelector('.gt-start-surface')).toBeNull();

      // Next phone Back goes to Start
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });
      expect(container.querySelector('.gt-start-surface')).not.toBeNull();
    });
  });

  describe('Bug 2: Reload after opening shared #s= link returns to share gate with note', () => {
    it('keeps shared #s= in sessionStorage across reload until user leaves the diagram', () => {
      vi.stubEnv('VITE_FEATURE_SHARE', '1');
      const payload: SharePayload = {
        v: 1,
        scene: sampleScene,
        verifiedBy: 'Ms. Rao',
        note: 'Focus on angle C',
        verifiedAt: '2026-10-31',
      };
      const hash = `#s=${encodeShare(payload)}`;
      window.history.replaceState(null, '', `${window.location.pathname || '/'}${hash}`);

      const drivers = makeDrivers();
      act(() => {
        root.render(createElement<AppProps>(App, { drivers }));
      });

      // Should show ShareGate with title and note indicator
      expect(container.textContent).toContain('Right Triangle ABC');
      expect(container.textContent).toContain('teacher note');
      const openBtn = container.querySelector('.gt-share-gate button') as HTMLButtonElement;
      expect(openBtn).not.toBeNull();

      // Open the shared diagram -> clearHash() runs, Explore opens with teacher's note
      act(() => {
        openBtn.click();
      });
      expect(window.location.hash).toBe('');
      expect(container.querySelector('.gt-explore')).not.toBeNull();
      const readNoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Read note'),
      );
      expect(readNoteBtn).toBeDefined();
      act(() => {
        readNoteBtn!.click();
      });
      expect(container.textContent).toContain('Focus on angle C');

      // Must NOT be in localStorage
      const allLocalKeys = Object.keys(localStorage);
      for (const key of allLocalKeys) {
        expect(localStorage.getItem(key) ?? '').not.toContain('#s=');
      }

      // Simulate page reload (unmount + reset navigation + remount with empty hash)
      act(() => {
        root.unmount();
      });
      _resetNavigationState();
      root = createRoot(container);

      act(() => {
        root.render(createElement<AppProps>(App, { drivers }));
      });

      // Should return to ShareGate with the diagram and note!
      const reloadedOpenBtn = container.querySelector('.gt-share-gate button') as HTMLButtonElement;
      expect(reloadedOpenBtn).not.toBeNull();
      expect(container.textContent).toContain('Right Triangle ABC');

      act(() => {
        reloadedOpenBtn.click();
      });
      expect(container.querySelector('.gt-explore')).not.toBeNull();
      const reloadedReadNoteBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Read note'),
      );
      expect(reloadedReadNoteBtn).toBeDefined();
      act(() => {
        reloadedReadNoteBtn!.click();
      });
      expect(container.textContent).toContain('Focus on angle C');

      // Now leave the shared diagram via Back
      const backBtn = container.querySelector('.gt-explore__back') as HTMLButtonElement;
      expect(backBtn).not.toBeNull();
      act(() => {
        backBtn.click();
      });
      expect(container.querySelector('.gt-start-surface')).not.toBeNull();

      // Reload after leaving -> should NOT return to ShareGate
      act(() => {
        root.unmount();
      });
      _resetNavigationState();
      root = createRoot(container);
      act(() => {
        root.render(createElement<AppProps>(App, { drivers }));
      });
      expect(container.querySelector('.gt-start-surface')).not.toBeNull();
      expect(container.querySelector('.gt-share-gate button')).toBeNull();

      // Tampered sessionStorage entry is validated through decodeShare and dropped
      sessionStorage.setItem('gt.activeShareHash', '#s=invalid-corrupt-payload');
      act(() => {
        root.unmount();
      });
      _resetNavigationState();
      root = createRoot(container);
      act(() => {
        root.render(createElement<AppProps>(App, { drivers }));
      });
      expect(container.querySelector('.gt-start-surface')).not.toBeNull();
      expect(sessionStorage.getItem('gt.activeShareHash')).toBeNull();

      vi.unstubAllEnvs();
    });
  });

  describe('Bug 3: Reload on a diagram, tapping Start then Back on Capture goes to Start on first Back', () => {
    it('goes to Start on the first Back after reload on an explore history entry', () => {
      // Simulate a real browser history stack after reload on Explore: [capture, explore]
      const stack: unknown[] = [{ screen: 'capture' }, { screen: 'explore' }];
      const origPush = window.history.pushState.bind(window.history);
      const origReplace = window.history.replaceState.bind(window.history);
      vi.spyOn(window.history, 'pushState').mockImplementation((state, title, url) => {
        stack.push(state);
        origPush(state, title, url);
      });
      vi.spyOn(window.history, 'replaceState').mockImplementation((state, title, url) => {
        stack[stack.length - 1] = state;
        origReplace(state, title, url);
      });
      origReplace({ screen: 'explore' }, '', window.location.href);
      _resetNavigationState();

      const captureBackHandler = vi.fn();
      pushCaptureEntry();
      const unsub = onCaptureBack(captureBackHandler);

      // Simulate first phone Back: browser pops top entry and dispatches popstate with new top
      act(() => {
        stack.pop();
        const top = stack[stack.length - 1] ?? null;
        window.dispatchEvent(new PopStateEvent('popstate', { state: top }));
      });

      expect(captureBackHandler).toHaveBeenCalledTimes(1);
      unsub();
    });
  });

  describe('Bug 7: host.ask.next mentions typing only when no speech recognition', () => {
    it.each(['en', 'hi', 'gu'] as const)(
      'host.ask.next in %s mentions typing/Send only, never Ask to speak',
      (lang) => {
        setLang(lang);
        const line = t('host.ask.next');
        expect(line).not.toMatch(/Ask to speak|बोलने के लिए पूछें|બોલવા માટે પૂછો/i);
        expect(line).toMatch(/Send|भेजें|મોકલો/);
      },
    );
  });
});
