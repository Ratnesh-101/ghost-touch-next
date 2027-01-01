// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { gradeDrawing, type Stroke } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { App, type AppProps } from '../src/App';
import * as features from '../src/config/features';
import * as clipboard from '../src/drivers/clipboard';
import { SUPPORTED_LANGS, setLang, tables, t } from '../src/i18n';
import { Result } from '../src/screens/Result';
import { DEMO_SCENE, DEMO_STROKES } from '../src/share/demoResult';
import { encodeResult, resultUrl } from '../src/share/result';
import { Explore } from '../src/screens/Explore';
import type { Drivers } from '../src/drivers';

function makeStubDrivers(spoken: string[] = []): Drivers {
  return {
    haptics: {
      isSupported: true,
      vibrate: vi.fn(),
      stop: vi.fn(),
    },
    audio: {
      unlock: vi.fn(),
      setTone: vi.fn(),
      playEarcon: vi.fn(),
      playGuideTone: vi.fn(),
    },
    speech: {
      canSpeak: true,
      speak: vi.fn((text: string) => {
        spoken.push(text);
      }),
      stopSpeaking: vi.fn(),
    },
    listen: {
      canListen: false,
      start: vi.fn(),
      stop: vi.fn(),
    },
    storage: {
      get: vi.fn(() => null),
      set: vi.fn(),
      remove: vi.fn(),
    },
  } as unknown as Drivers;
}

describe('Reteach Result & Send to teacher UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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
    vi.restoreAllMocks();
    setLang('en');
  });

  it('DEMO_SCENE + DEMO_STROKES grades as misplaced corner C', () => {
    const v = gradeDrawing(DEMO_SCENE, DEMO_STROKES);
    expect(v.status).toBe('graded');
    if (v.status === 'graded') {
      expect(v.kind).toBe('polygon');
      expect(v.errors.some((e) => e.type === 'misplacedCorner' && e.label === 'C')).toBe(true);
    }
  });

  it('renders #r=demo with example badge, side-by-side SVGs, ringed corner C, and disclaimer', () => {
    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });

    expect(container.querySelector('[data-testid="result-demo-badge"]')?.textContent).toContain(
      'Example. Not a real student.',
    );
    expect(container.querySelector('[data-testid="result-heading"]')?.textContent).toBe(
      'Worth another look',
    );
    expect(container.querySelector('[data-testid="result-disclaimer"]')?.textContent).toContain(
      'This compares shape only, not lengths, angles or understanding. It can be wrong.',
    );
    const verdict = container.querySelector('[data-testid="result-verdict"]')?.textContent ?? '';
    expect(verdict).toContain('Corner C was drawn out of place. It should be further');
    expect(verdict.toLowerCase()).not.toContain('you drew');
    expect(container.querySelector('[data-testid="result-heading"]')).toBe(document.activeElement);
    expect(container.querySelector('[data-testid="result-status"]')?.getAttribute('role')).toBe('status');
    expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe('');
    expect(container.querySelector('[data-testid="result-move-on"]')?.hasAttribute('aria-pressed')).toBe(false);
    expect(container.querySelector('[data-testid="result-ring-C"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="result-original-svg"]')?.getAttribute('role')).toBe(
      'img',
    );
    expect(container.querySelector('[data-testid="result-student-svg"]')?.getAttribute('role')).toBe(
      'img',
    );
  });

  it('shows triangle caveat when a triangle has a misplaced corner', () => {
    const tri: DiagramScene = {
      version: 1,
      kind: 'geometry',
      aspect: 1,
      title: 'Triangle ABC',
      points: [
        { id: 'A', label: 'A', x: 0.5, y: 0.15 },
        { id: 'B', label: 'B', x: 0.15, y: 0.85 },
        { id: 'C', label: 'C', x: 0.85, y: 0.85 },
      ],
      segments: [
        { id: 'AB', a: 'A', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'CA', a: 'C', b: 'A' },
      ],
      polylines: [],
      bars: [],
      facts: [],
    };
    const lerp = (ax: number, ay: number, bx: number, by: number, n = 6) =>
      Array.from({ length: n }, (_, i) => ({
        x: ax + ((bx - ax) * i) / n,
        y: ay + ((by - ay) * i) / n,
      }));
    const strokes: Stroke[] = [
      [
        ...lerp(0.5, 0.15, 0.15, 0.85),
        ...lerp(0.15, 0.85, 0.85, 0.45),
        ...lerp(0.85, 0.45, 0.5, 0.15),
        { x: 0.5, y: 0.15 },
      ],
    ];
    const hash = `#r=${encodeResult(tri, strokes)}`;
    act(() => {
      root.render(createElement(Result, { hash, onGoToStart: vi.fn() }));
    });
    expect(container.querySelector('[data-testid="result-triangle-caveat"]')?.textContent).toBe(
      'On triangles it can name the wrong corner.',
    );
  });

  it('shows friendly error on bad #r= link and invokes onGoToStart', () => {
    const onGoToStart = vi.fn();
    act(() => {
      root.render(createElement(Result, { hash: '#r=not-valid-payload!!!', onGoToStart }));
    });
    expect(container.querySelector('[data-testid="result-screen"]')).toBeNull();
    expect(container.querySelector('.gt-share-error__card')?.getAttribute('role')).toBe('alert');
    const errMsg = container.querySelector('.gt-share-error__message');
    expect(errMsg?.getAttribute('role')).toBe('status');
    expect(errMsg?.getAttribute('aria-live')).toBe('polite');
    const startBtn = container.querySelector<HTMLButtonElement>('.gt-share-error__start-btn');
    expect(startBtn).not.toBeNull();
    act(() => {
      startBtn!.click();
    });
    expect(onGoToStart).toHaveBeenCalledTimes(1);
  });

  it('announces bad #r= link via alert/live region even when speechSynthesis exists in window', () => {
    const hadSpeech = 'speechSynthesis' in window;
    const origDesc = Object.getOwnPropertyDescriptor(window, 'speechSynthesis');
    Object.defineProperty(window, 'speechSynthesis', {
      value: {},
      configurable: true,
      writable: true,
    });
    try {
      act(() => {
        root.render(createElement(Result, { hash: '#r=not-valid-payload!!!', onGoToStart: vi.fn() }));
      });
      expect(container.querySelector('.gt-share-error__card')?.getAttribute('role')).toBe('alert');
      const errMsg = container.querySelector('.gt-share-error__message');
      expect(errMsg?.getAttribute('role')).toBe('status');
      expect(errMsg?.getAttribute('aria-live')).toBe('polite');
    } finally {
      if (hadSpeech && origDesc) {
        Object.defineProperty(window, 'speechSynthesis', origDesc);
      } else {
        delete (window as unknown as Record<string, unknown>).speechSynthesis;
      }
    }
  });

  it('Move on shows short confirmation without pretending to save', () => {
    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });
    const moveOn = container.querySelector<HTMLButtonElement>('[data-testid="result-move-on"]')!;
    act(() => {
      moveOn.click();
    });
    const status = container.querySelector('[data-testid="result-status"]')?.textContent ?? '';
    expect(status).toContain('Nothing was saved');
  });

  it('Send back with a note produces a #s= link whose note the student hears through App, ShareGate, and Read note', async () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(true);
    let copiedUrl = '';
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(false);
    vi.spyOn(clipboard, 'copyToClipboard').mockImplementation(async (text) => {
      copiedUrl = text;
      return true;
    });

    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });

    const textarea = container.querySelector<HTMLTextAreaElement>('[data-testid="result-note-input"]')!;
    expect(textarea.value).toContain('Corner C was drawn out of place. It should be further');

    const customNote = 'Please feel corner C again and check the bottom right.';
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, customNote);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const sendBtn = container.querySelector<HTMLButtonElement>('[data-testid="result-send-back"]')!;
    await act(async () => {
      sendBtn.click();
    });

    expect(copiedUrl).toContain('#s=');
    const hashPart = copiedUrl.slice(copiedUrl.indexOf('#s='));
    window.location.hash = hashPart;

    const spoken: string[] = [];
    const drivers = makeStubDrivers(spoken);
    act(() => {
      root.render(createElement<AppProps>(App, { drivers }));
    });

    // ShareGate announces that a note is attached
    expect(container.querySelector('[data-testid="share-gate-note-cue"]')?.textContent).toBe(
      t('share.noteAttached'),
    );
    const openBtn = container.querySelector<HTMLButtonElement>('.gt-share-gate__open-btn')!;
    expect(openBtn).not.toBeNull();

    act(() => {
      openBtn.click();
    });

    // Opening the shared diagram speaks the note cue in the entry announcement
    expect(spoken.some((s) => s.includes(t('share.noteAttached')))).toBe(true);

    const readNoteBtn = container.querySelector<HTMLButtonElement>('.gt-verified-banner__note-btn')!;
    expect(readNoteBtn).not.toBeNull();
    act(() => {
      readNoteBtn.click();
    });
    expect(container.querySelector('.gt-verified-banner__note-text')?.textContent).toBe(customNote);
    expect(spoken).toContain(customNote);

    // Second tap hides the note AND stops speech so speech never runs while note is hidden
    act(() => {
      readNoteBtn.click();
    });
    expect(container.querySelector('.gt-verified-banner__note-text')).toBeNull();
    expect(drivers.speech.stopSpeaking).toHaveBeenCalled();

    window.location.hash = '';
  });

  it('hides Send back with a note when sharing is off and never mentions VITE_FEATURE_SHARE', () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(false);
    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });
    expect(container.querySelector('[data-testid="result-send-back"]')).toBeNull();
    expect(container.querySelector('[data-testid="result-note-input"]')).toBeNull();
    expect(container.querySelector('[data-testid="result-share-unavailable"]')?.textContent).toBe(
      t('result.shareFlagNote'),
    );
    expect(container.textContent).not.toContain('VITE_FEATURE_SHARE');
  });

  it('ignores re-taps while Result share is in progress and clears stale status on cancel', async () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(true);
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(false);
    vi.spyOn(clipboard, 'copyToClipboard').mockResolvedValue(true);

    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });

    const sendBtn = container.querySelector<HTMLButtonElement>('[data-testid="result-send-back"]')!;
    await act(async () => {
      sendBtn.click();
    });
    expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe(
      t('result.copiedConfirm'),
    );

    // Now simulate Web Share in-flight + cancel
    let resolveShare!: (ok: boolean) => void;
    const shareSpy = vi.spyOn(clipboard, 'shareViaWebShare').mockImplementation(
      () => new Promise((res) => { resolveShare = res; }),
    );
    shareSpy.mockClear();
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(true);

    await act(async () => {
      sendBtn.click();
      sendBtn.click();
    });
    expect(shareSpy).toHaveBeenCalledTimes(1);
    expect(sendBtn.disabled).toBe(true);

    await act(async () => {
      resolveShare(false);
    });
    expect(sendBtn.disabled).toBe(false);
    // Stale "Link copied" cleared and cancel not reported as an error
    expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe('');
  });

  it('resets Result state on hash change, updates default note on language switch, and clamps edge labels', () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(true);
    const edgeScene: DiagramScene = {
      version: 1,
      kind: 'geometry',
      aspect: 2,
      title: 'Wide square',
      points: [
        { id: 'A', label: 'A', x: 0.2, y: 0.2 },
        { id: 'B', label: 'B', x: 0.99, y: 0.02 },
        { id: 'C', label: 'C', x: 0.8, y: 0.8 },
        { id: 'D', label: 'D', x: 0.2, y: 0.8 },
      ],
      segments: [
        { id: 'AB', a: 'A', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'CD', a: 'C', b: 'D' },
        { id: 'DA', a: 'D', b: 'A' },
      ],
      polylines: [],
      bars: [],
      facts: [],
    };
    const otherHash = `#r=${encodeResult(edgeScene, DEMO_STROKES)}`;

    act(() => {
      root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
    });

    // Both panels use 1:1 200x200 viewBox even for aspect: 2
    expect(container.querySelector('[data-testid="result-original-svg"]')?.getAttribute('viewBox')).toBe(
      '0 0 200 200',
    );
    expect(container.querySelector('[data-testid="result-student-svg"]')?.getAttribute('viewBox')).toBe(
      '0 0 200 200',
    );

    // Default note follows language switch when unedited
    act(() => {
      setLang('hi');
    });
    const hiTextarea = container.querySelector<HTMLTextAreaElement>('[data-testid="result-note-input"]')!;
    expect(hiTextarea.value).toContain('गलत जगह पर बना है');

    // Edit note and trigger status, then switch hash -> resets
    act(() => {
      setLang('en');
    });
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(hiTextarea, 'Custom edit');
      hiTextarea.dispatchEvent(new Event('input', { bubbles: true }));
      container.querySelector<HTMLButtonElement>('[data-testid="result-move-on"]')!.click();
    });
    expect(container.querySelector('[data-testid="result-status"]')?.textContent).toContain('Nothing was saved');

    act(() => {
      root.render(createElement(Result, { hash: otherHash, onGoToStart: vi.fn() }));
    });
    expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe('');
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="result-note-input"]')!.value).not.toBe(
      'Custom edit',
    );

    // Edge label B at (0.99, 0.02) stays inside 200x200 viewBox
    const labels = Array.from(container.querySelectorAll('[data-testid="result-original-svg"] text.gt-result__svg-label'));
    const bLabel = labels.find((el) => el.textContent === 'B')!;
    expect(bLabel).toBeDefined();
    expect(bLabel.getAttribute('text-anchor')).toBe('end');
    expect(Number(bLabel.getAttribute('y'))).toBeGreaterThanOrEqual(16);

    // Consistent 200x200 proportions for aspect: 2
    expect(container.querySelector('[data-testid="result-original-svg"]')?.getAttribute('viewBox')).toBe(
      '0 0 200 200',
    );
    expect(container.querySelector('[data-testid="result-student-svg"]')?.getAttribute('viewBox')).toBe(
      '0 0 200 200',
    );
  });

  it('Explore hides Send to teacher when share flag is off', () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(false);
    const drivers = makeStubDrivers();
    act(() => {
      root.render(
        createElement(Explore, {
          scene: DEMO_SCENE,
          announced: 'Square ABCD',
          drivers,
          onBack: vi.fn(),
        }),
      );
    });
    expect(container.querySelector('[data-testid="explore-send-to-teacher"]')).toBeNull();
  });

  it('Explore does not announce sent when Web Share is cancelled, and copies when unavailable', async () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(true);
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(true);
    vi.spyOn(clipboard, 'shareViaWebShare').mockResolvedValue(false);
    const spoken: string[] = [];
    const drivers = makeStubDrivers(spoken);

    act(() => {
      root.render(
        createElement(Explore, {
          scene: DEMO_SCENE,
          announced: 'Square ABCD',
          drivers,
          onBack: vi.fn(),
        }),
      );
    });

    // Trigger Draw it back -> draw -> Done
    const drawBtn = container.querySelector<HTMLButtonElement>('[data-testid="explore-draw-back"]')!;
    act(() => {
      drawBtn.click();
    });

    const canvas = container.querySelector<HTMLCanvasElement>('canvas')!;
    // Mock bounding rect for pointer coordinates
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 300,
      right: 300,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    act(() => {
      canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 60, clientY: 60, pointerId: 1, bubbles: true }));
      const pts: [number, number][] = [
        [120, 60], [180, 60], [240, 60],
        [255, 90], [270, 120], [280, 140],
        [210, 175], [140, 210], [60, 240],
        [60, 180], [60, 120], [60, 60],
      ];
      for (const [x, y] of pts) {
        canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
      }
      canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: 60, clientY: 60, pointerId: 1, bubbles: true }));
    });

    const doneBtn = container.querySelector<HTMLButtonElement>('[data-testid="explore-draw-done"]')!;
    expect(doneBtn).not.toBeNull();
    act(() => {
      doneBtn.click();
    });

    const sendTeacherBtn = container.querySelector<HTMLButtonElement>('[data-testid="explore-send-to-teacher"]')!;
    expect(sendTeacherBtn).not.toBeNull();
    spoken.length = 0;

    await act(async () => {
      sendTeacherBtn.click();
    });
    expect(spoken).not.toContain(t('drawBack.sentToTeacher'));
    expect(spoken).not.toContain(t('drawBack.linkCopied'));

    // Now test clipboard fallback when Web Share is unavailable
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(false);
    let copied = '';
    vi.spyOn(clipboard, 'copyToClipboard').mockImplementation(async (txt) => {
      copied = txt;
      return true;
    });
    await act(async () => {
      sendTeacherBtn.click();
    });
    expect(copied).toContain('#r=');
    expect(resultUrl('https://ghost-touch.xyz', 'abc')).toBe('https://ghost-touch.xyz/#r=abc');
    expect(spoken).toContain(t('drawBack.linkCopied'));

    // Re-tap while Web Share is in flight is ignored; cancel clears stale status and does not error
    let resolveShare!: (ok: boolean) => void;
    const shareSpy = vi.spyOn(clipboard, 'shareViaWebShare').mockImplementation(
      () => new Promise((res) => { resolveShare = res; }),
    );
    shareSpy.mockClear();
    vi.spyOn(clipboard, 'canWebShare').mockReturnValue(true);
    spoken.length = 0;

    await act(async () => {
      sendTeacherBtn.click();
      sendTeacherBtn.click();
    });
    expect(shareSpy).toHaveBeenCalledTimes(1);
    expect(sendTeacherBtn.disabled).toBe(true);

    await act(async () => {
      resolveShare(false);
    });
    expect(sendTeacherBtn.disabled).toBe(false);
    expect(spoken).not.toContain(t('drawBack.sendFailed'));
    expect(spoken).not.toContain(t('drawBack.sentToTeacher'));
  });

  it('falls back to clipboard on non-AbortError share failure in Result and Explore, and reports sendFailed if copy also fails', async () => {
    vi.spyOn(features, 'isShareEnvOn').mockReturnValue(true);
    const origShare = (globalThis.navigator as unknown as { share?: unknown }).share;
    const dataErr = Object.assign(new Error('Share target rejected URL'), { name: 'DataError' });
    const abortErr = Object.assign(new Error('User cancelled'), { name: 'AbortError' });
    const shareMock = vi.fn().mockRejectedValue(dataErr);
    Object.defineProperty(globalThis.navigator, 'share', {
      value: shareMock,
      configurable: true,
      writable: true,
    });

    try {
      const copySpy = vi.spyOn(clipboard, 'copyToClipboard').mockResolvedValue(true);

      // 1. Result "Send back with a note": DataError -> copies link -> result.copiedConfirm
      act(() => {
        root.render(createElement(Result, { hash: '#r=demo', onGoToStart: vi.fn() }));
      });
      const sendBackBtn = container.querySelector<HTMLButtonElement>('[data-testid="result-send-back"]')!;
      await act(async () => {
        sendBackBtn.click();
      });
      expect(copySpy).toHaveBeenCalledTimes(1);
      expect(copySpy.mock.calls[0]?.[0]).toContain('#s=');
      expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe(
        t('result.copiedConfirm'),
      );

      // Result "Send back with a note": DataError + copy fails -> result.sendFailed
      copySpy.mockResolvedValueOnce(false);
      await act(async () => {
        sendBackBtn.click();
      });
      expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe(
        t('result.sendFailed'),
      );

      // Result "Send back with a note": AbortError -> no copy, clears status
      copySpy.mockClear();
      shareMock.mockRejectedValueOnce(abortErr);
      await act(async () => {
        sendBackBtn.click();
      });
      expect(copySpy).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid="result-status"]')?.textContent).toBe('');

      // 2. Explore "Send to teacher": DataError -> copies link -> drawBack.linkCopied
      const spoken: string[] = [];
      const drivers = makeStubDrivers(spoken);
      act(() => {
        root.render(
          createElement(Explore, {
            scene: DEMO_SCENE,
            announced: 'Square ABCD',
            drivers,
            onBack: vi.fn(),
          }),
        );
      });
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="explore-draw-back"]')!.click();
      });
      const canvas = container.querySelector<HTMLCanvasElement>('canvas')!;
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
        right: 300,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      act(() => {
        canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX: 60, clientY: 60, pointerId: 1, bubbles: true }));
        for (const [x, y] of [
          [120, 60], [180, 60], [240, 60],
          [255, 90], [270, 120], [280, 140],
          [210, 175], [140, 210], [60, 240],
          [60, 180], [60, 120], [60, 60],
        ] as [number, number][]) {
          canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
        }
        canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: 60, clientY: 60, pointerId: 1, bubbles: true }));
      });
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="explore-draw-done"]')!.click();
      });

      const sendTeacherBtn = container.querySelector<HTMLButtonElement>('[data-testid="explore-send-to-teacher"]')!;
      copySpy.mockClear();
      spoken.length = 0;
      await act(async () => {
        sendTeacherBtn.click();
      });
      expect(copySpy).toHaveBeenCalledTimes(1);
      expect(copySpy.mock.calls[0]?.[0]).toContain('#r=');
      expect(spoken).toContain(t('drawBack.linkCopied'));

      // Explore "Send to teacher": DataError + copy fails -> drawBack.sendFailed
      copySpy.mockResolvedValueOnce(false);
      spoken.length = 0;
      await act(async () => {
        sendTeacherBtn.click();
      });
      expect(spoken).toContain(t('drawBack.sendFailed'));

      // Explore "Send to teacher": AbortError -> no copy, says nothing
      copySpy.mockClear();
      spoken.length = 0;
      shareMock.mockRejectedValueOnce(abortErr);
      await act(async () => {
        sendTeacherBtn.click();
      });
      expect(copySpy).not.toHaveBeenCalled();
      expect(spoken).toEqual([]);
    } finally {
      Object.defineProperty(globalThis.navigator, 'share', {
        value: origShare,
        configurable: true,
        writable: true,
      });
    }
  });

  it('has en, hi, gu translations for all new result.* and drawBack.send* keys', () => {
    const requiredKeys = Object.keys(tables.en).filter(
      (k) => k.startsWith('result.') || k.startsWith('drawBack.send') || k === 'drawBack.linkCopied',
    );
    expect(requiredKeys.length).toBeGreaterThan(20);
    for (const lang of SUPPORTED_LANGS) {
      for (const key of requiredKeys) {
        expect(tables[lang][key]?.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
