// @vitest-environment jsdom
/**
 * Teacher Correction element list: a role="list" container may only hold role="listitem"
 * children, so TalkBack does not read invalid list structure. Element buttons must not sit
 * directly inside role="list" without listitem roles.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { MemoryDiagramStore, type Drivers } from '../src/drivers';
import { setLang } from '../src/i18n';
import { Correct } from '../src/screens/Correct';
import { _resetTeacherSettingForTesting, setStoredTeacherSetting } from '../src/flow/teach';

const sampleScene: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Right Triangle',
  points: [
    { id: 'A', x: 0.2, y: 0.8, label: 'A' },
    { id: 'B', x: 0.8, y: 0.8, label: 'B' },
  ],
  segments: [{ id: 's_ab', a: 'A', b: 'B', label: 'AB' }],
  polylines: [],
  bars: [],
};

describe('Correct element list ARIA structure', () => {
  let container: HTMLDivElement;
  let root: Root;
  let restoreContext: () => void;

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

  it('every child of a role="list" element list is a listitem (or the list role is dropped)', async () => {
    const drivers = {
      haptics: { supported: true, lastResult: null, vibrate: vi.fn(), stop: vi.fn() },
      audio: { unlock: vi.fn(), setTone: vi.fn(), beep: vi.fn(), playEarcon: vi.fn(), state: 'locked' },
      speech: { speak: vi.fn(), listen: vi.fn(), canSpeak: true, canListen: true },
      diagramStore: new MemoryDiagramStore(),
    } as unknown as Drivers;

    await act(async () => {
      root.render(
        createElement(Correct, {
          scene: sampleScene,
          photoUrl: null,
          drivers,
          onSave: vi.fn(),
          onCancel: vi.fn(),
          onDirtyChange: vi.fn(),
        }),
      );
    });

    const list = container.querySelector('.gt-correct__element-list')!;
    expect(list).not.toBeNull();
    expect(list.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
    if (list.getAttribute('role') === 'list') {
      for (const child of Array.from(list.children)) {
        expect(child.getAttribute('role')).toBe('listitem');
      }
    }
  });
});
