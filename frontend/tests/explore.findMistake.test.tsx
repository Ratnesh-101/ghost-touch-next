// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import { isGuideActive } from '../src/config/features';
import type { DiagramScene } from '../src/core/scene';
import { setLang, t, tf } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;

type Corner = readonly [number, number];
/** C drawn too far right. */
const WRONG_C: Corner[] = [[0.15, 0.25], [0.6, 0.85], [0.4125, 0.85]];
const CORRECT: Corner[] = [[0.25, 0.25], [0.7, 0.85], [0.25, 0.85]];

async function sendCommand(rig: Rig, text: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(text);
  await rig.flush();
}

function button(rig: Rig, testId: string): HTMLButtonElement | null {
  return rig.container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
}
const guideMe = (rig: Rig) => button(rig, 'explore-guide-me');

function trace(rig: Rig, corners: Corner[]): void {
  const pts = [...corners, corners[0]!].map(([x, y]) => ({ x: x * SIZE, y: y * SIZE }));
  rig.down(pts[0]!.x, pts[0]!.y);
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]!, b = pts[k]!;
    for (let i = 1; i <= 4; i++) rig.move(a.x + ((b.x - a.x) * i) / 4, a.y + ((b.y - a.y) * i) / 4);
  }
  rig.up(pts[0]!.x, pts[0]!.y);
}

/** Draw the corners from memory, press Done and return what was spoken. */
async function drawAndFinish(rig: Rig, corners: Corner[]): Promise<string> {
  await sendCommand(rig, 'draw it back');
  trace(rig, corners);
  rig.clearCalls();
  act(() => button(rig, 'explore-draw-done')!.click());
  return rig.spoken().join(' ');
}

describe('Explore Find my mistake (Guide setting off)', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });

  afterEach(() => {
    setLang('en');
    teardownRigEnv();
  });

  it('1. says corner C belongs further left and offers Guide me', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      expect(isGuideActive()).toBe(false);
      expect(guideMe(rig)).toBeNull();

      const speech = await drawAndFinish(rig, WRONG_C);
      expect(speech).toContain(tf('drawBack.misplaced', { name: 'C', dir: t('drawBack.dir.left') }));
      expect(speech.endsWith(t('ask.guideOffer'))).toBe(true);
      expect(guideMe(rig)).not.toBeNull();
    });
  });

  it('2. pressing Guide me starts guiding to the real C', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await drawAndFinish(rig, WRONG_C);
      rig.clearCalls();
      act(() => guideMe(rig)!.click());

      expect(rig.spoken().join(' ')).toContain(t('guide.start').replace('{label}', 'C'));
      expect(guideMe(rig)).toBeNull();

      rig.clearCalls();
      rig.down(0.6 * SIZE, 0.3 * SIZE);
      rig.advance(200);
      expect(rig.spoken().join(' ')).not.toContain(t('guide.arrived').replace('{label}', 'C'));
      rig.move(0.25 * SIZE, 0.85 * SIZE);
      rig.advance(200);
      expect(rig.spoken().join(' ')).toContain(t('guide.arrived').replace('{label}', 'C'));
    });
  });

  it('2b. Guide me does not start by itself, and repeats the mistake first when tapped', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const speech = await drawAndFinish(rig, WRONG_C);
      expect(speech.startsWith(t('drawBack.fixOne'))).toBe(true);
      rig.advance(5000);
      expect(rig.spoken().join(' ')).not.toContain(t('guide.start').replace('{label}', 'C'));

      rig.clearCalls();
      act(() => guideMe(rig)!.click());
      const mistake = tf('drawBack.misplaced', { name: 'C', dir: t('drawBack.dir.left') });
      expect(rig.spoken().at(-1)).toBe(`${mistake} ${t('guide.start').replace('{label}', 'C')}`);
    });
  });

  it('2c. guiding started by voice also closes the result panel', async () => {
    await withExplore({ scene: triangle, guide: true }, async (rig) => {
      await drawAndFinish(rig, WRONG_C);
      expect(rig.container.querySelector('[data-testid="explore-draw-result"]')).not.toBeNull();
      await sendCommand(rig, 'guide me to C');
      expect(rig.container.querySelector('[data-testid="explore-draw-result"]')).toBeNull();
    });
  });

  it('3. a correct drawing gives no offer', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      const speech = await drawAndFinish(rig, CORRECT);
      expect(speech).toContain(t('drawBack.noBigErrors'));
      expect(speech).not.toContain(t('ask.guideOffer'));
      expect(guideMe(rig)).toBeNull();
    });
  });

  it('4. starting a new drawing removes the old offer', async () => {
    await withExplore({ scene: triangle }, async (rig) => {
      await drawAndFinish(rig, WRONG_C);
      expect(guideMe(rig)).not.toBeNull();

      await sendCommand(rig, 'draw it back');
      expect(button(rig, 'explore-draw-done')).not.toBeNull();
      expect(guideMe(rig)).toBeNull();

      act(() => button(rig, 'explore-draw-cancel')!.click());
      expect(guideMe(rig)).toBeNull();
    });
  });

  it('5. saying "stop" ends the guide and does not go to Ask', async () => {
    await withExplore({ scene: triangle, askAnswer: 'An answer' }, async (rig) => {
      await drawAndFinish(rig, WRONG_C);
      act(() => guideMe(rig)!.click());
      rig.clearCalls();
      vi.mocked(fetch).mockClear();

      await sendCommand(rig, 'stop');
      expect(rig.spoken()).toContain(t('guide.stopped'));
      expect(fetch).not.toHaveBeenCalled();

      rig.clearCalls();
      rig.down(0.6 * SIZE, 0.3 * SIZE);
      rig.move(0.25 * SIZE, 0.85 * SIZE);
      rig.advance(200);
      expect(rig.spoken().join(' ')).not.toContain(t('guide.arrived').replace('{label}', 'C'));
    });
  });

  it('6. gives no offer when Guide is switched off in the build', async () => {
    vi.stubEnv('VITE_FEATURE_GUIDE', '0');
    await withExplore({ scene: triangle }, async (rig) => {
      const speech = await drawAndFinish(rig, WRONG_C);
      expect(speech).toContain(tf('drawBack.misplaced', { name: 'C', dir: t('drawBack.dir.left') }));
      expect(speech).not.toContain(t('ask.guideOffer'));
      expect(guideMe(rig)).toBeNull();
    });
  });
});
