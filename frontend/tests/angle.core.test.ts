/**
 * NIGHT-angle: "what is the angle at B" answered offline from the scene (core/angle.ts).
 *
 * A printed angle in the facts wins. Otherwise the angle is measured between the corner's two
 * segments in the diagram's own proportions (x counts `scene.aspect` times, as in core/verify),
 * rounded to 5 degrees. Raw Mode, unknown corners, corners without exactly two segments, "not to
 * scale" diagrams and an unknown aspect that would change the answer are refused.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { angleAtCorner, cornerAngleDeg, roundAngle5 } from '../src/core/angle';
import type { DiagramScene } from '../src/core/scene';
import triangleJson from '../public/samples/triangle.json';
import { runs } from './support/runs';

const triangle = triangleJson as unknown as DiagramScene;

function tri(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  extra: Partial<DiagramScene> = {},
): DiagramScene {
  return {
    version: 1,
    kind: 'geometry',
    points: [
      { id: 'A', label: 'A', x: a[0], y: a[1] },
      { id: 'B', label: 'B', x: b[0], y: b[1] },
      { id: 'C', label: 'C', x: c[0], y: c[1] },
    ],
    segments: [
      { id: 'AB', a: 'A', b: 'B' },
      { id: 'BC', a: 'B', b: 'C' },
      { id: 'CA', a: 'C', b: 'A' },
    ],
    facts: [],
    aspect: 1,
    ...extra,
  };
}

describe('sample triangle', () => {
  it('angle at C is the printed 90 degrees, a right angle', () => {
    const r = angleAtCorner(triangle, 'C');
    expect(r).toMatchObject({ status: 'printed', degrees: 90, kind: 'right', label: 'C' });
  });

  it('with the facts removed, the drawing still gives 90 at C', () => {
    const r = angleAtCorner({ ...triangle, facts: [] }, 'C');
    expect(r).toMatchObject({ status: 'computed', degrees: 90, kind: 'right' });
  });

  it('angle at B is measured (no printed fact): about 55, acute', () => {
    // BA = (-0.45, -0.6), BC = (-0.45, 0): atan(0.6 / 0.45) = 53.13 -> 55.
    const r = angleAtCorner(triangle, 'b');
    expect(r).toMatchObject({ status: 'computed', degrees: 55, kind: 'acute', label: 'B' });
  });

  it('a three-letter name uses its middle corner: ACB is the angle at C', () => {
    expect(angleAtCorner(triangle, 'ACB')).toMatchObject({ status: 'printed', degrees: 90 });
  });
});

describe('printed facts', () => {
  const base = tri([0.2, 0.2], [0.8, 0.8], [0.2, 0.8]);

  it('"angle ABC = 40°" is printed for B even when the drawing says 45', () => {
    const r = angleAtCorner({ ...base, facts: ['angle ABC = 40°'] }, 'B');
    expect(r).toMatchObject({ status: 'printed', degrees: 40, kind: 'acute' });
  });

  it('"angle B is a right angle" counts as printed 90', () => {
    const r = angleAtCorner({ ...base, facts: ['angle B is a right angle'] }, 'B');
    expect(r).toMatchObject({ status: 'printed', degrees: 90, kind: 'right' });
  });

  it('a printed angle is used even when the corner has three segments', () => {
    const s: DiagramScene = {
      ...base,
      points: [...(base.points ?? []), { id: 'D', label: 'D', x: 0.9, y: 0.3 }],
      segments: [...(base.segments ?? []), { id: 'BD', a: 'B', b: 'D' }],
      facts: ['angle B = 120 degrees'],
    };
    expect(angleAtCorner(s, 'B')).toMatchObject({ status: 'printed', degrees: 120, kind: 'obtuse' });
  });

  it('a printed angle is used on a "not to scale" diagram', () => {
    const r = angleAtCorner({ ...base, facts: ['not to scale', 'angle C = 90 degrees'] }, 'C');
    expect(r).toMatchObject({ status: 'printed', degrees: 90 });
  });
});

describe('computed angles', () => {
  it('names an obtuse angle', () => {
    // A left of B, C up-right of B: 135 degrees.
    const s = tri([0.1, 0.5], [0.5, 0.5], [0.8, 0.2]);
    expect(angleAtCorner(s, 'B')).toMatchObject({ status: 'computed', degrees: 135, kind: 'obtuse' });
  });

  it('applies scene.aspect: a 45 degree corner in the unit square is 60 in a 1.732-wide diagram', () => {
    // BA = (-0.3, 0) and BC = (-0.3, -0.3) in the unit square: 45 degrees.
    const sq = tri([0.2, 0.8], [0.5, 0.8], [0.2, 0.5]);
    expect(angleAtCorner(sq, 'B')).toMatchObject({ degrees: 45 });
    // x counts 1/sqrt(3) times: tan = 0.3 / (0.3 / sqrt(3)) = sqrt(3) -> 60 degrees.
    const tall = { ...sq, aspect: 1 / Math.sqrt(3) };
    expect(angleAtCorner(tall, 'B')).toMatchObject({ status: 'computed', degrees: 60 });
  });

  it('rounds to the nearest 5 degrees', () => {
    expect(roundAngle5(53.13)).toBe(55);
    expect(roundAngle5(52.4)).toBe(50);
    expect(roundAngle5(91)).toBe(90);
    expect(roundAngle5(179.9)).toBe(180);
  });
});

describe('refusals', () => {
  const base = tri([0.2, 0.2], [0.8, 0.8], [0.2, 0.8]);

  it('Raw Mode (flag or kind unknown)', () => {
    expect(angleAtCorner(base, 'B', { raw: true })).toMatchObject({ status: 'refused', reason: 'raw' });
    expect(angleAtCorner({ ...base, kind: 'unknown' }, 'B')).toMatchObject({
      status: 'refused',
      reason: 'raw',
    });
  });

  it('not a geometry diagram', () => {
    expect(angleAtCorner({ ...base, kind: 'bar_chart' }, 'B')).toMatchObject({
      status: 'refused',
      reason: 'notGeometry',
    });
  });

  it('unknown corner', () => {
    expect(angleAtCorner(base, 'Z')).toMatchObject({ status: 'refused', reason: 'unknownCorner' });
  });

  it('a corner with one segment or three segments', () => {
    const one: DiagramScene = { ...base, segments: [{ id: 'AB', a: 'A', b: 'B' }] };
    expect(angleAtCorner(one, 'B')).toMatchObject({
      status: 'refused',
      reason: 'edgeCount',
      edgeCount: 1,
    });
    const three: DiagramScene = {
      ...base,
      points: [...(base.points ?? []), { id: 'D', label: 'D', x: 0.9, y: 0.3 }],
      segments: [...(base.segments ?? []), { id: 'BD', a: 'B', b: 'D' }],
    };
    expect(angleAtCorner(three, 'B')).toMatchObject({
      status: 'refused',
      reason: 'edgeCount',
      edgeCount: 3,
    });
  });

  it('"not to scale" with no printed angle', () => {
    expect(angleAtCorner({ ...base, facts: ['not drawn to scale'] }, 'B')).toMatchObject({
      status: 'refused',
      reason: 'notToScale',
    });
  });

  it('unknown aspect refuses when stretching would change the answer, answers when it would not', () => {
    const noAspect = { ...base } as DiagramScene;
    delete (noAspect as { aspect?: number }).aspect;
    expect(angleAtCorner(noAspect, 'B')).toMatchObject({ status: 'refused', reason: 'aspect' });
    // C has one horizontal and one vertical arm: 90 under any stretch.
    expect(angleAtCorner(noAspect, 'C')).toMatchObject({ status: 'computed', degrees: 90 });
  });
});

// ---------------------------------------------------------------------------
// Properties: the measured angle is a property of the shape, not of where it sits.
// ---------------------------------------------------------------------------

type Pt = readonly [number, number];
const coord = fc.double({ min: -5, max: 5, noNaN: true, noDefaultInfinity: true });
const ptArb = fc.tuple(coord, coord);
const aspectArb = fc.double({ min: 0.2, max: 5, noNaN: true, noDefaultInfinity: true });

/** Points far enough apart that the angle is well defined. */
const triArb = fc
  .tuple(ptArb, ptArb, ptArb)
  .filter(([a, b, c]) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.05 && Math.hypot(c[0] - b[0], c[1] - b[1]) > 0.05);

/** Apply a similarity in TRUE proportions (x scaled by aspect), then map back to scene coords. */
function similar(p: Pt, aspect: number, theta: number, k: number, tx: number, ty: number): Pt {
  const x = p[0] * aspect;
  const y = p[1];
  const rx = k * (x * Math.cos(theta) - y * Math.sin(theta)) + tx;
  const ry = k * (x * Math.sin(theta) + y * Math.cos(theta)) + ty;
  return [rx / aspect, ry];
}

describe('properties', () => {
  it('rotation, translation and uniform scale leave the angle unchanged (any known aspect)', () => {
    fc.assert(
      fc.property(
        triArb,
        aspectArb,
        fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
        fc.double({ min: 0.1, max: 10, noNaN: true }),
        coord,
        coord,
        ([a, b, c], aspect, theta, k, tx, ty) => {
          const before = cornerAngleDeg(tri(a, b, c, { aspect }), 'B');
          const t = (p: Pt) => similar(p, aspect, theta, k, tx, ty);
          const after = cornerAngleDeg(tri(t(a), t(b), t(c), { aspect }), 'B');
          expect(before).not.toBeNull();
          expect(after).not.toBeNull();
          expect(Math.abs((after as number) - (before as number))).toBeLessThan(1e-6);
          // Away from a rounding boundary the spoken answer is identical.
          const frac = ((before as number) % 5 + 5) % 5;
          if (Math.abs(frac - 2.5) > 1e-4) {
            expect(angleAtCorner(tri(t(a), t(b), t(c), { aspect }), 'B')).toEqual(
              angleAtCorner(tri(a, b, c, { aspect }), 'B'),
            );
          }
        },
      ),
      { numRuns: runs(300) },
    );
  });

  it('a computed answer is a multiple of 5 in [0, 180] and its kind matches the value', () => {
    fc.assert(
      fc.property(triArb, aspectArb, ([a, b, c], aspect) => {
        const r = angleAtCorner(tri(a, b, c, { aspect }), 'B');
        if (r.status !== 'computed') return;
        expect(r.degrees % 5).toBe(0);
        expect(r.degrees).toBeGreaterThanOrEqual(0);
        expect(r.degrees).toBeLessThanOrEqual(180);
        const want = r.degrees < 90 ? 'acute' : r.degrees === 90 ? 'right' : r.degrees < 180 ? 'obtuse' : 'straight';
        expect(r.kind).toBe(want);
      }),
      { numRuns: runs(300) },
    );
  });
});
