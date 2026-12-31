// @vitest-environment jsdom
/**
 * Teach: a curve (polyline) or bar tapped on the canvas is selected, speaks what it is,
 * and Delete removes it (the same as points and segments).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { setLang, t } from '../src/i18n';
import { Teach } from '../src/screens/Teach';

const SIZE = 400;

const curveScene: DiagramScene = {
  version: 1,
  kind: 'function_graph',
  title: 'Flat curve',
  points: [],
  segments: [],
  polylines: [
    {
      id: 'curve1',
      points: [
        [0, 0.5],
        [1, 0.5],
      ],
      label: 'Flat',
    },
  ],
};

describe('Teach selects and deletes a curve', () => {
  let container: HTMLDivElement;
  let root: Root;
  let restoreRect: () => void;
  let restoreContext: () => void;
  let speak: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setLang('en');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const proto = HTMLCanvasElement.prototype;
    const originalRect = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function rect(): DOMRect {
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: SIZE,
        bottom: SIZE,
        width: SIZE,
        height: SIZE,
        toJSON: () => ({}),
      } as DOMRect;
    };
    restoreRect = () => {
      proto.getBoundingClientRect = originalRect;
    };
    const originalContext = proto.getContext;
    proto.getContext = (() => null) as typeof proto.getContext;
    restoreContext = () => {
      proto.getContext = originalContext;
    };
    speak = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    restoreRect();
    restoreContext();
    globalThis.IS_REACT_ACT_ENVIRONMENT = undefined;
  });

  function drivers(): Drivers {
    return {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
      audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'locked' },
      speech: { speak, listen: vi.fn(), canSpeak: true, canListen: true, getRate: vi.fn(() => 'normal'), setRate: vi.fn() },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;
  }

  function tap(canvas: HTMLCanvasElement, x: number, y: number): void {
    for (const type of ['pointerdown', 'pointerup']) {
      act(() => {
        canvas.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1 }),
        );
      });
    }
  }

  it('speaks the curve on selection and Delete removes it', async () => {
    await act(async () => {
      root.render(createElement(Teach, { initialScene: curveScene, drivers: drivers(), onBack: vi.fn() }));
    });
    const canvas = container.querySelector<HTMLCanvasElement>('canvas')!;
    // Middle of the flat curve (y = 0.5) on the square canvas.
    tap(canvas, 0.5 * SIZE, 0.5 * SIZE);

    expect(speak.mock.calls.some((c) => String(c[0]).startsWith(t('correct.selectedPolyline')))).toBe(true);

    const del = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === t('teach.delete'),
    );
    expect(del?.disabled).toBe(false);
    act(() => del!.click());
    expect(speak.mock.calls.some((c) => c[0] === `${t('teach.delete')}: curve1`)).toBe(true);
  });
});
