// @vitest-environment jsdom
/**
 * Walk me through hands off to Guide on a wrong answer. The Guide start must not be cut off by the
 * touch-result speech that follows it in the same pointer move.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { tf } from '../src/i18n';
import { setupRigEnv, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;

const CA = { x: 100, y: 220 };
const BC = { x: 190, y: 340 };
const AB = { x: 190, y: 220 };
const VERTEX_C = { x: 100, y: 340 };

function walkButton(rig: Rig): HTMLButtonElement | null {
  const all = Array.from(rig.container.querySelectorAll<HTMLButtonElement>('button'));
  return all.find((b) => /walk me through/i.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`)) ?? null;
}

async function say(rig: Rig, phrase: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(phrase);
  await rig.flush();
}

function tap(rig: Rig, p: { x: number; y: number }): void {
  rig.down(p.x, p.y);
  rig.advance(100);
  rig.up(p.x, p.y);
  rig.advance(600);
}

async function toYourTurn(rig: Rig): Promise<void> {
  const b = walkButton(rig);
  if (b === null) throw new Error('Walk me through button not found');
  act(() => b.click());
  tap(rig, CA);
  await say(rig, 'next step');
  tap(rig, BC);
  await say(rig, 'next step');
  tap(rig, VERTEX_C);
  await say(rig, 'next step');
  tap(rig, AB);
  await say(rig, 'next step');
}

describe('walk hands off to guide on a wrong answer', () => {
  beforeEach(setupRigEnv);
  afterEach(teardownRigEnv);

  it('the last speech after the guide starts is the guide start, not the wrong-part answer', async () => {
    await withExplore({ scene: triangle, guide: true }, async (rig) => {
      await toYourTurn(rig);
      rig.clearCalls();
      const answer = tf('walk.turn.answer', { name: 'AB' });

      rig.down(CA.x, CA.y);
      rig.advance(1400);
      rig.move(BC.x, BC.y);
      rig.advance(1400);

      const spoken = rig.spoken();
      const guideIdx = spoken.findIndex((s) => /guid/i.test(s));
      expect(guideIdx).toBeGreaterThanOrEqual(0);
      // Nothing spoken after the guide start may replace it.
      expect(spoken.slice(guideIdx + 1).filter((s) => s.includes(answer))).toHaveLength(0);
      expect(spoken[spoken.length - 1]).toBe(tf('guide.start', { label: 'AB' }));
    });
  });
});

describe('starting walk while guide runs', () => {
  beforeEach(setupRigEnv);
  afterEach(teardownRigEnv);

  it('Walk me through stops the running guide so the walk step can be reached by touch', async () => {
    await withExplore({ scene: triangle, guide: true }, async (rig) => {
      rig.openAsk();
      await rig.resolveListen('guide me to AB');
      await rig.flush();
      expect(rig.spoken()).toContain(tf('guide.start', { label: 'AB' }));

      const b = walkButton(rig);
      if (b === null) throw new Error('Walk me through button not found');
      act(() => b.click());
      rig.clearCalls();

      tap(rig, CA);
      expect(rig.spoken().some((s) => /Side CA is 4/i.test(s))).toBe(true);
    });
  });
});

describe('Ask while guide runs', () => {
  beforeEach(setupRigEnv);
  afterEach(teardownRigEnv);

  it('touches while Ask is listening do not drive the guide tone', async () => {
    await withExplore({ scene: triangle, guide: true }, async (rig) => {
      rig.openAsk();
      await rig.resolveListen('guide me to AB');
      await rig.flush();
      expect(rig.spoken()).toContain(tf('guide.start', { label: 'AB' }));

      rig.openAsk();
      rig.clearCalls();
      rig.down(VERTEX_C.x, VERTEX_C.y);
      rig.move(BC.x, BC.y);
      rig.advance(200);
      rig.up(BC.x, BC.y);
      rig.advance(200);

      expect(rig.setGuideTone.mock.calls.filter((c) => c[0] !== null)).toHaveLength(0);
    });
  });
});
