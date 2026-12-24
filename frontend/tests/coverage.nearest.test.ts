/**
 * "What's left" must point at an unfelt part, not at a felt middle.
 * nearestPolylinePoint used to test only each segment's midpoint bin, so a 2-point polyline
 * whose middle was felt fell back to the closest point anywhere (inside the felt part).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { init, nearestUnfelt, recordHit, POLYLINE_BINS, type CoverageState } from '../src/core/coverage';
import type { DiagramScene } from '../src/core/scene';

function polyScene(points: [number, number][]): DiagramScene {
  return {
    kind: 'function_graph',
    points: [],
    polylines: [{ id: 'curve', points }],
    axes: [],
  } as unknown as DiagramScene;
}

function feltAt(state: CoverageState, xs: number[]): CoverageState {
  let s = state;
  for (const x of xs) {
    s = recordHit(s, { kind: 'line', id: 'curve', elementKind: 'polyline' } as never, { x, y: 0.5 });
  }
  return s;
}

function binOf(x: number, minX: number, maxX: number): number {
  const u = Math.min(1, Math.max(0, (x - minX) / (maxX - minX)));
  return Math.min(POLYLINE_BINS - 1, Math.floor(u * POLYLINE_BINS));
}

describe('nearestUnfelt on a 2-point polyline with a felt middle', () => {
  // Right-to-left segment: x runs 0.9 -> 0.1. Bins are 0.1 wide over [0.1, 0.9].
  const scene = polyScene([
    [0.9, 0.2],
    [0.1, 0.8],
  ]);

  it('returns a point in an unfelt bin when the finger is on the felt middle', () => {
    let state = init(scene);
    // Felt middle bins 2..5 (x in 0.3..0.7). Bins 0,1,6,7 remain unfelt.
    state = feltAt(state, [0.35, 0.45, 0.55, 0.65]);
    const ref = { x: 0.5, y: 0.55 }; // on the curve, dead centre of the felt part
    const near = nearestUnfelt(state, ref);
    expect(near).not.toBeNull();
    expect(near!.kind).toBe('polyline');
    const bin = binOf(near!.position.x, 0.1, 0.9);
    expect([0, 1, 6, 7]).toContain(bin);
    // Strictly inside an unfelt bin, not on the boundary of a felt one.
    expect(near!.position.x).toBeGreaterThan(0.1 + bin * 0.1);
    expect(near!.position.x).toBeLessThan(0.1 + (bin + 1) * 0.1);
  });

  it('returns the point on the curve inside the unfelt part (right-to-left segment)', () => {
    const state = feltAt(init(scene), [0.35, 0.45, 0.55, 0.65]);
    const near = nearestUnfelt(state, { x: 0.5, y: 0.55 });
    // The curve is y = 0.2 + (0.9 - x) * 0.75; the returned point must lie on it.
    const p = near!.position;
    expect(p.y).toBeCloseTo(0.2 + (0.9 - p.x) * 0.75, 9);
  });
});

describe('nearestUnfelt polyline property', () => {
  it('the returned x always falls in an unfelt bin', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { maxLength: 6 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (x0, x1, hitXs, rx, ry) => {
          fc.pre(Math.abs(x0 - x1) > 0.05);
          const scene = polyScene([
            [x0, 0.1],
            [x1, 0.9],
          ]);
          const minX = Math.min(x0, x1);
          const maxX = Math.max(x0, x1);
          let state = feltAt(init(scene), hitXs.map((x) => minX + x * (maxX - minX)));
          const felt = state.available ? state.polylineMasks.get('curve') ?? 0 : 0;
          const unfeltBins = Array.from({ length: POLYLINE_BINS }, (_, k) => k).filter(
            (k) => (felt & (1 << k)) === 0,
          );
          fc.pre(unfeltBins.length > 0);
          const near = nearestUnfelt(state, { x: rx, y: ry });
          expect(near).not.toBeNull();
          const bin = binOf(near!.position.x, minX, maxX);
          expect(unfeltBins).toContain(bin);
        },
      ),
      { numRuns: 300 },
    );
  });
});
