// @vitest-environment jsdom
/**
 * Shared diagram restore after reload: every way out of the diagram forgets it, a fresh visit
 * never brings it back, and Back works on the restored gate.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type AppProps } from '../src/App';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { _resetNavigationState } from '../src/drivers/navigation';
import { createUpdateWatcher } from '../src/drivers/swUpdate';
import { setStoredTeacherSetting } from '../src/flow/teach';
import { setLang, t } from '../src/i18n';
import { encodeShare } from '../src/share';

const KEY = 'gt.activeShareHash';

function link(title: string): string {
  const scene: DiagramScene = {
    version: 1,
    kind: 'geometry',
    title,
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
  return `#s=${encodeShare({ v: 1, scene, verifiedBy: 'Ms. Rao', note: 'Angle C', verifiedAt: '2026-10-31' })}`;
}

describe('shared diagram restore after reload', () => {
  let container: HTMLDivElement;
  let root: Root;
  let drivers: Drivers;

  const mount = (): void => {
    root = createRoot(container);
    act(() => root.render(createElement<AppProps>(App, { drivers })));
  };
  const reload = (): void => {
    act(() => root.unmount());
    _resetNavigationState();
    mount();
  };
  const click = (selector: string): void => {
    const el = container.querySelector<HTMLElement>(selector);
    expect(el, selector).not.toBeNull();
    act(() => el!.click());
  };
  const clickText = (text: string): void => {
    const el = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    expect(el, text).toBeDefined();
    act(() => el!.click());
  };
  /** What Chrome does on Back or an in-page link: move the URL, then popstate, then hashchange. */
  const navigate = (hash: string, state: unknown, hashChanged = true): void => {
    act(() => {
      window.history.replaceState(state, '', `/${hash}`);
      window.dispatchEvent(new PopStateEvent('popstate', { state }));
      if (hashChanged) window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
  };
  const has = (selector: string): boolean => container.querySelector(selector) !== null;
  const openShared = (): void => {
    window.history.replaceState(null, '', `/${link('First triangle')}`);
    mount();
    click('.gt-share-gate button');
    expect(has('.gt-explore')).toBe(true);
  };

  beforeEach(() => {
    vi.stubEnv('VITE_FEATURE_SHARE', '1');
    _resetNavigationState();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    setLang('en');
    container = document.createElement('div');
    document.body.appendChild(container);
    drivers = {
      haptics: { supported: false, lastResult: null, vibrate: () => false, stop: () => {} },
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
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    _resetNavigationState();
    setStoredTeacherSetting(false);
    localStorage.clear();
    sessionStorage.clear();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('phone Back on the restored gate goes to Start, says so, and forgets the diagram', () => {
    openShared();
    reload();
    expect(has('.gt-share-gate')).toBe(true);
    navigate('', null, false);
    expect(has('.gt-start-surface')).toBe(true);
    expect(drivers.speech.speak).toHaveBeenLastCalledWith(t('host.start.next'), expect.anything());
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('a fresh visit in the same tab (no history state) starts at Start', () => {
    openShared();
    act(() => root.unmount());
    _resetNavigationState();
    window.history.replaceState(null, '', '/');
    mount();
    expect(has('.gt-start-surface')).toBe(true);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('leaving after a cancelled correction forgets the diagram', () => {
    setStoredTeacherSetting(true);
    openShared();
    clickText(t('explore.correct'));
    expect(has('.gt-correct')).toBe(true);
    clickText(t('correct.cancel'));
    click('.gt-explore__back');
    expect(has('.gt-capture')).toBe(true);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('saving a correction forgets the uncorrected original', async () => {
    setStoredTeacherSetting(true);
    openShared();
    clickText(t('explore.correct'));
    clickText(t('correct.save'));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(has('.gt-explore')).toBe(true);
    });
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('Back from a broken second link forgets the first diagram', () => {
    openShared();
    navigate('#s=broken', null);
    expect(has('.gt-share-error')).toBe(true);
    navigate('', { screen: 'explore' });
    expect(has('.gt-start-surface')).toBe(true);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('a second link opened over the first shows the second, and keeps it on reload', () => {
    openShared();
    navigate(link('Second triangle'), null);
    expect(container.querySelector('.gt-share-gate')?.textContent).toContain('Second triangle');
    click('.gt-share-gate button');
    reload();
    expect(container.querySelector('.gt-share-gate')?.textContent).toContain('Second triangle');
  });

  it('starts normally and forgets the diagram when sharing is switched off', () => {
    openShared();
    vi.stubEnv('VITE_FEATURE_SHARE', '0');
    reload();
    expect(has('.gt-start-surface')).toBe(true);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('the update watcher starts when the browser refuses session storage altogether', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    try {
      expect(() => createUpdateWatcher({ sw: null })).not.toThrow();
    } finally {
      vi.restoreAllMocks();
    }
    mount();
  });

  it('still opens shared links when session storage throws', () => {
    const blocked = (): never => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    openShared();
    reload();
    expect(has('.gt-start-surface')).toBe(true);
  });
});
