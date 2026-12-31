// @vitest-environment jsdom
/**
 * Teacher Correction keyboard redo: browsers report Ctrl+Shift+Z with key 'Z' (capital),
 * so the canvas handler must match the key case-insensitively and redo.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { setLang, t } from '../src/i18n';
import { Correct } from '../src/screens/Correct';
import { _resetTeacherSettingForTesting, setStoredTeacherSetting } from '../src/flow/teach';

const sampleScene: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Right Triangle',
  points: [
    { id: 'A', x: 0.2, y: 0.8, label: 'A' },
    { id: 'B', x: 0.8, y: 0.8, label: 'B' },
    { id: 'C', x: 0.2, y: 0.2, label: 'C' },
  ],
  segments: [{ id: 's_ab', a: 'A', b: 'B', label: 'AB' }],
  polylines: [],
  bars: [],
};

describe('Correct keyboard undo/redo shortcuts', () => {
  let container: HTMLDivElement;
  let root: Root;
  let restoreContext: () => void;
  let speak: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('VITE_FEATURE_SHARE', '1');
    setStoredTeacherSetting(true);
    setLang('en');
    const proto = HTMLCanvasElement.prototype;
    const originalContext = proto.getContext;
    proto.getContext = (() => null) as typeof proto.getContext;
    restoreContext = () => {
      proto.getContext = originalContext;
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    speak = vi.fn();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    _resetTeacherSettingForTesting();
    restoreContext();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  function drivers(): Drivers {
    return {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
      audio: {
        unlock: vi.fn(),
        setTone: vi.fn(),
        beep: vi.fn(),
        playEarcon: vi.fn(),
        state: 'locked',
      },
      speech: { speak, listen: vi.fn(), canSpeak: true, canListen: true },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;
  }

  function key(el: Element, init: KeyboardEventInit): void {
    act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    });
  }

  it('Ctrl+Shift+Z (key reported as "Z") redoes the last undone edit', async () => {
    await act(async () => {
      root.render(
        createElement(Correct, {
          scene: sampleScene,
          photoUrl: null,
          drivers: drivers(),
          onSave: vi.fn(),
          onCancel: vi.fn(),
          onDirtyChange: vi.fn(),
        }),
      );
    });

    // Select point A from the element list, then move it so there is an edit to undo.
    const pointBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('A'),
    );
    expect(pointBtn).toBeTruthy();
    act(() => pointBtn!.click());
    const canvas = container.querySelector<HTMLCanvasElement>('canvas')!;
    key(canvas, { key: 'ArrowRight' });

    key(canvas, { key: 'z', ctrlKey: true });
    expect(speak).toHaveBeenLastCalledWith(t('correct.undo'), expect.any(String));

    speak.mockClear();
    key(canvas, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(speak).toHaveBeenLastCalledWith(t('correct.redo'), expect.any(String));
  });
});
