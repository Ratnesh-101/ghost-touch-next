// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { setLang, t } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;

async function sendCommand(rig: Rig, text: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(text);
  await rig.flush();
}

function findButtonByLabel(rig: Rig, label: string): HTMLButtonElement | undefined {
  const buttons = Array.from(rig.container.querySelectorAll<HTMLButtonElement>('button'));
  return buttons.find((b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label);
}

function traceTriangle(rig: Rig): void {
  const pts = [
    { x: 0.25 * SIZE, y: 0.25 * SIZE },
    { x: 0.7 * SIZE, y: 0.85 * SIZE },
    { x: 0.25 * SIZE, y: 0.85 * SIZE },
  ];
  const interp = (a: { x: number; y: number }, b: { x: number; y: number }, steps: number) => {
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      rig.move(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
    }
  };

  rig.down(pts[0]!.x, pts[0]!.y);
  interp(pts[0]!, pts[1]!, 4);
  interp(pts[1]!, pts[2]!, 4);
  interp(pts[2]!, pts[0]!, 4);
  rig.up(pts[0]!.x, pts[0]!.y);
}

describe('Explore Draw It Back UI (DB-B)', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('1. starts draw mode via typed command, preserves canvas attrs, and renders >=48px Done/Cancel buttons', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const canvas = rig.container.querySelector('canvas')!;
      const widthBefore = canvas.getAttribute('width');
      const heightBefore = canvas.getAttribute('height');
      const styleBefore = canvas.getAttribute('style');

      rig.clearCalls();
      await sendCommand(rig, 'draw it back');

      expect(rig.spoken()).toContain(t('drawBack.start'));
      expect(canvas.getAttribute('width')).toBe(widthBefore);
      expect(canvas.getAttribute('height')).toBe(heightBefore);
      expect(canvas.getAttribute('style')).toBe(styleBefore);

      const doneBtn = findButtonByLabel(rig, t('drawBack.done'));
      const cancelBtn = findButtonByLabel(rig, t('drawBack.cancel'));
      expect(doneBtn).toBeDefined();
      expect(cancelBtn).toBeDefined();
      expect(doneBtn!.getAttribute('aria-label')).toBe(t('drawBack.done'));
      expect(cancelBtn!.getAttribute('aria-label')).toBe(t('drawBack.cancel'));
      expect(parseFloat(doneBtn!.style.minWidth)).toBeGreaterThanOrEqual(48);
      expect(parseFloat(doneBtn!.style.minHeight)).toBeGreaterThanOrEqual(48);
      expect(parseFloat(cancelBtn!.style.minWidth)).toBeGreaterThanOrEqual(48);
      expect(parseFloat(cancelBtn!.style.minHeight)).toBeGreaterThanOrEqual(48);
    });
  });

  it('2. grades a traced triangle on Done without vibrating during drawing', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.clearCalls();

      traceTriangle(rig);
      expect(rig.vibrations()).toEqual([]);

      const doneBtn = findButtonByLabel(rig, t('drawBack.done'));
      expect(doneBtn).toBeDefined();
      act(() => doneBtn!.click());

      const speech = rig.spoken().join(' ');
      expect(speech).toContain(t('drawBack.noBigErrors'));
      expect(speech).toContain(t('drawBack.restored'));
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeUndefined();
    });
  });

  it('3. cancels drawing on Cancel and restores exploring', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.clearCalls();

      const cancelBtn = findButtonByLabel(rig, t('drawBack.cancel'));
      expect(cancelBtn).toBeDefined();
      act(() => cancelBtn!.click());

      expect(rig.spoken().join(' ')).toContain(t('drawBack.cancelled'));
      expect(findButtonByLabel(rig, t('drawBack.cancel'))).toBeUndefined();

      rig.clearCalls();
      rig.down(0.25 * SIZE, 0.25 * SIZE);
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      expect(rig.vibrations().length).toBeGreaterThan(0);
    });
  });

  it('4. system Back cancels drawing on first press and leaves Explore on second press', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.clearCalls();

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });
      expect(rig.onBack).not.toHaveBeenCalled();
      expect(rig.spoken().join(' ')).toContain(t('drawBack.cancelled'));
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeUndefined();

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });
      expect(rig.onBack).toHaveBeenCalledTimes(1);
    });
  });

  it('5. pressing Done with no ink speaks drawBack.empty and stays in draw mode', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.clearCalls();

      const doneBtn = findButtonByLabel(rig, t('drawBack.done'));
      expect(doneBtn).toBeDefined();
      act(() => doneBtn!.click());

      expect(rig.spoken()).toEqual([t('drawBack.empty')]);
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeDefined();
    });
  });

  it('6. refuses bars scene and ink_check mismatch scene', async () => {
    await withExplore({ scene: barchart }, async (rig) => {
      rig.clearCalls();
      await sendCommand(rig, 'draw it back');
      expect(rig.spoken()).toContain(t('drawBack.unsupported'));
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeUndefined();
    });

    const mismatchScene = { ...triangle, ink_check: 'mismatch' } as unknown as DiagramScene;
    await withExplore({ scene: mismatchScene }, async (rig) => {
      rig.clearCalls();
      await sendCommand(rig, 'draw it back');
      expect(rig.spoken()).toContain(t('drawBack.refuseInk'));
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeUndefined();
    });
  });

  it('7. ignores a second finger during drawing (no Ask, long press, or two-finger back)', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.clearCalls();

      rig.down(100, 100, 1);
      rig.down(200, 100, 2);
      // Long-press duration
      rig.advance(1000);
      // Two-finger swipe down
      rig.move(100, 350, 1);
      rig.move(200, 350, 2);
      rig.up(100, 350, 1);
      rig.up(200, 350, 2);

      expect(rig.onBack).not.toHaveBeenCalled();
      expect(rig.spoken()).toEqual([]);
      expect(findButtonByLabel(rig, t('drawBack.done'))).toBeDefined();
    });
  });
  it('8. NIGHT-bughunt: hides the corner list from TalkBack while drawing and brings it back after', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const tree = () => rig.container.querySelector('[data-testid="explore-a11y-tree"]');
      const canvas = rig.container.querySelector('canvas')!;
      const sceneLabel = canvas.getAttribute('aria-label');
      expect(tree()?.querySelectorAll('button').length).toBeGreaterThan(0);

      await sendCommand(rig, 'draw it back');
      expect(tree()).toBeNull();
      expect(canvas.getAttribute('aria-label')).not.toBe(sceneLabel);

      act(() => findButtonByLabel(rig, t('drawBack.cancel'))!.click());
      expect(tree()?.querySelectorAll('button').length).toBeGreaterThan(0);
      expect(canvas.getAttribute('aria-label')).toBe(sceneLabel);
    });
  });

  it('9. NIGHT-bughunt: focus moves to Done on entry and to the canvas on exit', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      expect(document.activeElement).toBe(findButtonByLabel(rig, t('drawBack.done')));

      traceTriangle(rig);
      act(() => findButtonByLabel(rig, t('drawBack.done'))!.click());
      expect(document.activeElement).toBe(rig.container.querySelector('canvas'));

      await sendCommand(rig, 'draw it back');
      act(() => findButtonByLabel(rig, t('drawBack.cancel'))!.click());
      expect(document.activeElement).toBe(rig.container.querySelector('canvas'));
    });
  });

  it('10. NIGHT-bughunt: a window blur mid-stroke (lost pointerup) does not jam drawing', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.down(0.25 * SIZE, 0.25 * SIZE, 5);
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      rig.clearCalls();

      traceTriangle(rig);
      act(() => findButtonByLabel(rig, t('drawBack.done'))!.click());
      expect(rig.spoken().join(' ')).toContain(t('drawBack.noBigErrors'));
    });
  });
});
