// @vitest-environment jsdom
/**
 * Voice "next peak" after a lift starts from where the finger was, not from the reset cursor a lift leaves.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { setupRigEnv, teardownRigEnv, withExplore } from './support/exploreRig';

// A two-peak curve: peaks (top of the graph) at x = 0.2 and x = 0.6.
const curve: [number, number][] = [];
for (let i = 0; i <= 80; i++) {
  const x = 0.1 + (0.8 * i) / 80;
  curve.push([x, 0.5 - 0.3 * Math.sin((2 * Math.PI * (x - 0.1)) / 0.4)]);
}
const twoPeaks = {
  version: 1,
  kind: 'function_graph',
  title: 'Two peaks',
  points: [],
  segments: [],
  polylines: [{ id: 'curve', points: curve, label: 'curve' }],
  axes: { x_axis_y: 0.5, y_axis_x: 0.08 },
  facts: [],
} as unknown as DiagramScene;

describe('voice next peak after a lift', () => {
  beforeEach(setupRigEnv);
  afterEach(teardownRigEnv);

  it('starts from the finger position after the lift, past peak 1', async () => {
    await withExplore({ scene: twoPeaks }, async (rig) => {
      rig.down(0.15 * 400, 0.288 * 400);
      rig.advance(100);
      rig.move(0.2 * 400, 0.2 * 400);
      rig.advance(100);
      rig.move(0.3 * 400, 0.5 * 400);
      rig.advance(100);
      rig.up(0.3 * 400, 0.5 * 400);
      rig.advance(600);

      const before = rig.spoken().length;
      rig.openAsk();
      await rig.resolveListen('next peak');
      await rig.flush();

      const after = rig.spoken().slice(before).join(' ');
      expect(after).toMatch(/peak 2 of 2/);
      expect(after).not.toMatch(/peak 1 of 2/);
    });
  });
});
