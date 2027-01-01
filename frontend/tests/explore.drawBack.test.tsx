// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { setLang, t, tf } from '../src/i18n';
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

  it('9. NIGHT-bughunt: focus moves to Done on entry, to Hear again after Done, and to the canvas on close', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      expect(document.activeElement).toBe(findButtonByLabel(rig, t('drawBack.done')));

      traceTriangle(rig);
      act(() => findButtonByLabel(rig, t('drawBack.done'))!.click());
      expect(document.activeElement).toBe(findButtonByLabel(rig, t('drawBack.hearAgain')));
      act(() => findButtonByLabel(rig, t('drawBack.close'))!.click());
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

  const byId = (rig: Rig, id: string) => rig.container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  const panel = (rig: Rig) => rig.container.querySelector('[data-testid="explore-draw-result"]');
  const heading = (rig: Rig) => panel(rig)?.querySelector('h2')?.textContent;
  const panelText = (rig: Rig) =>
    `${heading(rig)} ${panel(rig)!.querySelector('p')!.textContent}`;
  async function finishTriangle(rig: Rig): Promise<void> {
    act(() => byId(rig, 'explore-draw-back')!.click());
    traceTriangle(rig);
    rig.clearCalls();
    act(() => byId(rig, 'explore-draw-done')!.click());
    await rig.flush();
  }

  it('11. the Draw it back button starts drawing, and is absent where it cannot work', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const btn = byId(rig, 'explore-draw-back')!;
      expect(btn.getAttribute('aria-label')).toBe(t('drawBack.button'));
      expect(parseFloat(btn.style.minWidth)).toBeGreaterThanOrEqual(48);
      expect(parseFloat(btn.style.minHeight)).toBeGreaterThanOrEqual(48);
      rig.clearCalls();
      act(() => btn.click());
      expect(rig.spoken()).toContain(t('drawBack.start'));
      expect(byId(rig, 'explore-draw-done')).not.toBeNull();
    });
    await withExplore({ scene: barchart }, async (rig) => {
      expect(byId(rig, 'explore-draw-back')).toBeNull();
    });
  });

  it('12. the result panel leads with the verdict, speaks its own text and stays until closed', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await finishTriangle(rig);
      expect(heading(rig)).toBe(t('drawBack.wellDone'));
      expect(panelText(rig)).toContain(tf('drawBack.cornersMatch', { n: '3' }));
      expect(rig.spoken()).toEqual([panelText(rig)]);
      expect(byId(rig, 'explore-guide-me')).toBeNull();
      // TalkBack must not reach the corner list hidden behind the panel.
      expect(byId(rig, 'explore-a11y-tree')).toBeNull();

      rig.advance(10_000);
      expect(panel(rig)).not.toBeNull();
      rig.clearCalls();
      act(() => byId(rig, 'explore-hear-again')!.click());
      expect(rig.spoken()).toEqual([panelText(rig)]);

      act(() => byId(rig, 'explore-result-close')!.click());
      expect(panel(rig)).toBeNull();
    });
  });

  it('13. Draw again replaces the panel with a new drawing', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await finishTriangle(rig);
      act(() => byId(rig, 'explore-draw-again')!.click());
      expect(panel(rig)).toBeNull();
      expect(byId(rig, 'explore-draw-done')).not.toBeNull();
    });
  });

  it('14. an unsure drawing keeps "Not sure" and offers no Guide me', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      act(() => byId(rig, 'explore-draw-back')!.click());
      // One straight line cannot be matched to a triangle.
      rig.down(0.2 * SIZE, 0.2 * SIZE);
      for (let i = 1; i <= 8; i++) rig.move((0.2 + 0.07 * i) * SIZE, 0.2 * SIZE);
      rig.up(0.76 * SIZE, 0.2 * SIZE);
      act(() => byId(rig, 'explore-draw-done')!.click());
      expect(heading(rig)).toBe(t('drawBack.unsure'));
      expect(byId(rig, 'explore-guide-me')).toBeNull();
    });
  });

  it('15. the click that trails a touch tap on Done presses nothing underneath', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      act(() => byId(rig, 'explore-draw-back')!.click());
      traceTriangle(rig);
      const done = byId(rig, 'explore-draw-done')!;
      for (const type of ['pointerdown', 'pointerup']) {
        const e = new MouseEvent(type, { bubbles: true });
        Object.assign(e, { pointerId: 9, pointerType: 'touch' });
        act(() => {
          done.dispatchEvent(e);
        });
      }
      rig.clearCalls();
      act(() => byId(rig, 'explore-draw-again')!.click()); // the ghost click
      expect(panel(rig)).not.toBeNull();
      expect(rig.spoken()).toEqual([]);

      act(() => byId(rig, 'explore-draw-again')!.click()); // a real one
      expect(panel(rig)).toBeNull();
    });
  });

  it('16. lifting the drawing finger after Done does not stop the result speech', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      act(() => byId(rig, 'explore-draw-back')!.click());
      traceTriangle(rig);
      rig.down(0.25 * SIZE, 0.25 * SIZE, 7);
      act(() => byId(rig, 'explore-draw-done')!.click());
      rig.setSpeaking(true);
      rig.stopSpeaking.mockClear();
      rig.up(0.25 * SIZE, 0.25 * SIZE, 7);
      rig.advance(1000);
      expect(rig.stopSpeaking).not.toHaveBeenCalled();
    });
  });

  it('17. the panel is in Hindi and Gujarati too', async () => {
    for (const lang of ['hi', 'gu'] as const) {
      setLang(lang);
      await withExplore({ scene: triangle }, async (rig) => {
        await finishTriangle(rig);
        expect(heading(rig)).toBe(t('drawBack.wellDone'));
        expect(byId(rig, 'explore-hear-again')!.textContent).toBe(t('drawBack.hearAgain'));
        expect(rig.spoken()).toEqual([panelText(rig)]);
      });
    }
  });

  it('18. Walk me through closes the panel, so the walk can be touched', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await finishTriangle(rig);
      act(() => byId(rig, 'explore-walk')!.click());
      expect(panel(rig)).toBeNull();
    });
  });

  it('19. a typed "done" puts focus on Hear again', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      act(() => byId(rig, 'explore-draw-back')!.click());
      traceTriangle(rig);
      await sendCommand(rig, 'done');
      rig.advance(10);
      expect(document.activeElement).toBe(byId(rig, 'explore-hear-again'));
    });
  });

  it('20. starting Draw It Back by voice or typing keeps focus on Done (not hidden Ask button)', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'draw it back');
      rig.advance(10);
      expect(document.activeElement).toBe(byId(rig, 'explore-draw-done'));

      act(() => byId(rig, 'explore-draw-cancel')!.click());
      rig.openAsk();
      const input = rig.container.querySelector<HTMLInputElement>('input[type="text"]');
      const sendBtn = rig.container.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (input && sendBtn) {
        act(() => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
          setter.call(input, 'draw it back');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        act(() => {
          sendBtn.click();
        });
        await rig.flush();
        rig.advance(10);
        expect(document.activeElement).toBe(byId(rig, 'explore-draw-done'));
      }
    });
  });

  it('21. Hindi "रद्द करें" (Cancel button label) cancels Draw It Back', async () => {
    setLang('hi');
    await withExplore({ scene: triangle }, async (rig) => {
      await sendCommand(rig, 'याद से बनाओ');
      expect(byId(rig, 'explore-draw-done')).not.toBeNull();
      rig.clearCalls();
      await sendCommand(rig, 'रद्द करें');
      expect(byId(rig, 'explore-draw-done')).toBeNull();
      expect(rig.spoken().join(' ')).toContain(t('drawBack.cancelled'));
    });
  });
});
