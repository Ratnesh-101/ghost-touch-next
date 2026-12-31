// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import type { DiagramScene } from '../src/core/scene';
import { setLang } from '../src/i18n';
import { setupRigEnv, SIZE, teardownRigEnv, withExplore, type Rig } from './support/exploreRig';

const triangle = triangleJson as unknown as DiagramScene;

async function ask(rig: Rig, text: string): Promise<void> {
  rig.openAsk();
  await rig.resolveListen(text);
  await rig.flush();
}

describe('"where am I" after moving while being guided', () => {
  beforeEach(() => {
    setupRigEnv();
    setLang('en');
  });
  afterEach(teardownRigEnv);

  it('speaks the finger\'s last position, not where it was before guiding', async () => {
    await withExplore({ scene: triangle, guide: true }, async (rig) => {
      rig.down(0.25 * SIZE, 0.25 * SIZE); // corner A
      rig.up(0.25 * SIZE, 0.25 * SIZE);
      await ask(rig, 'guide me to AB');
      rig.down(0.5 * SIZE, 0.5 * SIZE);
      rig.move(0.7 * SIZE, 0.85 * SIZE); // bottom right, corner B
      rig.up(0.7 * SIZE, 0.85 * SIZE);
      rig.clearCalls();
      await ask(rig, 'where am I');
      expect(rig.spoken().join(' ').toLowerCase()).toContain('bottom right');
    });
  });
});
