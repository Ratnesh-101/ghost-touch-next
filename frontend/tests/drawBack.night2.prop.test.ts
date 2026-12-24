/**
 * NIGHT2 grading: taps, overshot corners, wrong drawings.
 * (a) a tap or tiny stroke never changes the verdict; (b) overshot corners still count;
 * (c) a clearly wrong drawing never gets "No big errors", a faithful shaky one is never criticised.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { gradeDrawing, type DrawBackVerdict, type Pt, type Stroke } from '../src/core/drawBack';
import PINNED from './fixtures/drawBack.pinned.json';
import sineJson from '../public/samples/sine.json';

const sine = sineJson as unknown as DiagramScene;

function poly(title: string, pts: Pt[]): DiagramScene {
  return {
    version: 1, kind: 'geometry', title,
    points: pts.map((p, i) => ({ id: `P${i}`, x: p.x, y: p.y, label: String.fromCharCode(65 + i) })),
    segments: pts.map((_, i) => ({ id: `S${i}`, a: `P${i}`, b: `P${(i + 1) % pts.length}` })),
    polylines: [], bars: [], axes: null, facts: [], aspect: 1,
  };
}
const TRI: Pt[] = [{ x: 0.25, y: 0.25 }, { x: 0.7, y: 0.85 }, { x: 0.25, y: 0.85 }];
const SQ: Pt[] = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];
const triangle = poly('Right Triangle ABC', TRI);
const square = poly('Square', SQ);

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
function line(a: Pt, b: Pt): Pt[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.01));
  return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
}
const path = (pts: Pt[]): Pt[] => pts.slice(1).flatMap((p, i) => line(pts[i]!, p).slice(i > 0 ? 1 : 0));
const loop = (pts: Pt[]): Pt[] => path([...pts, pts[0]!]);
const sides = (pts: Pt[]): Stroke[] => pts.map((p, i) => line(p, pts[(i + 1) % pts.length]!));
/** Each side as its own stroke, running past both corners by `e` of the side length. */
const overshot = (pts: Pt[], e: number | number[]): Stroke[] =>
  pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length]!;
    const e0 = Array.isArray(e) ? e[2 * i]! : e, e1 = Array.isArray(e) ? e[2 * i + 1]! : e;
    return line(lerp(p, q, -e0), lerp(p, q, 1 + e1));
  });
const circle = (cx: number, cy: number, r: number, n = 120): Pt[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: cx + r * Math.cos((2 * Math.PI * i) / n), y: cy + r * Math.sin((2 * Math.PI * i) / n) }));

const NO_ERRORS = (n: number): DrawBackVerdict => ({ status: 'graded', kind: 'polygon', expected: n, got: n, errors: [] });
const praised = (v: DrawBackVerdict): boolean => v.status === 'graded' && v.errors.length === 0;
const criticised = (v: DrawBackVerdict): boolean => v.status === 'graded' && v.errors.length > 0;

function isValidConvexPolygon(pts: readonly Pt[]): boolean {
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (!(diag > 0)) return false;
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, c = pts[(i + 2) % pts.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.25 * diag) return false;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(cross); else if (Math.sign(cross) !== sign) return false;
    const u = { x: a.x - b.x, y: a.y - b.y }, v = { x: c.x - b.x, y: c.y - b.y };
    const ang = (Math.acos((u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y))) * 180) / Math.PI;
    if (ang > 140) return false;
  }
  return true;
}
/** Same family as P-DB1 (convex, sides >= 1/4 of the diagonal, angles <= 140 deg). */
const polyPtsArb = (min = 3, max = 6) => fc.integer({ min, max }).chain((n) =>
  fc.array(fc.record({ j: fc.double({ min: -0.25, max: 0.25, noNaN: true }), r: fc.double({ min: 0.25, max: 0.4, noNaN: true }) }), { minLength: n, maxLength: n })
    .map((s) => s.map((q, i) => { const th = (i + q.j) * (2 * Math.PI) / n; return { x: 0.5 + q.r * Math.cos(th), y: 0.5 + q.r * Math.sin(th) }; })),
).filter(isValidConvexPolygon);

/** Hand shake: smooth wobble plus per-point noise, both in scene units (polygon diagonal ~0.5-0.8). */
const shakeArb = fc.record({
  amp: fc.double({ min: 0, max: 0.008, noNaN: true }),
  freq: fc.double({ min: 1, max: 9, noNaN: true }),
  phase: fc.double({ min: 0, max: 6.3, noNaN: true }),
  noise: fc.array(fc.double({ min: -0.006, max: 0.006, noNaN: true }), { minLength: 7, maxLength: 23 }),
});
function shake(strokes: Stroke[], s: { amp: number; freq: number; phase: number; noise: number[] }): Stroke[] {
  let k = 0;
  return strokes.map((st) => st.map((p) => {
    k++;
    return {
      x: p.x + s.amp * Math.sin(s.freq * k * 0.05 + s.phase) + s.noise[k % s.noise.length]!,
      y: p.y + s.amp * Math.cos(s.freq * k * 0.043 + s.phase) + s.noise[(k * 7 + 3) % s.noise.length]!,
    };
  }));
}

describe('drawBack NIGHT2 grading', () => {
  it('N2-1. a tap inside or outside the drawing is not a corner and does not move the bbox', () => {
    const base = sides(TRI);
    for (const tap of [[{ x: 0.4, y: 0.6 }], [{ x: 0.95, y: 0.05 }, { x: 0.951, y: 0.052 }], [{ x: -3, y: 9 }]])
      for (const at of [0, 3]) {
        const s = [...base]; s.splice(at, 0, tap);
        expect(gradeDrawing(triangle, s)).toEqual(NO_ERRORS(3));
      }
    // a TalkBack double-tap alone is still "nothing drawn"
    expect(gradeDrawing(triangle, [[{ x: 10, y: 10 }], [{ x: 200, y: 300 }], [{ x: 50, y: 90 }, { x: 51, y: 90 }]])).toEqual({ status: 'empty' });
  });

  it('N2-2 prop: a plain tap or tiny stroke never changes the verdict', () => {
    const scribbleArb = fc.array(fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: 2, maxLength: 15 });
    const baseArb = fc.oneof(
      fc.tuple(polyPtsArb(), shakeArb, fc.boolean()).map(([p, s, asLoop]) => ({ scene: poly('P', p), strokes: shake(asLoop ? [loop(p)] : sides(p), s) })),
      fc.tuple(polyPtsArb(), polyPtsArb()).map(([p, q]) => ({ scene: poly('P', p), strokes: sides(q) })),
      fc.array(scribbleArb, { minLength: 1, maxLength: 3 }).map((st) => ({ scene: triangle, strokes: st as Stroke[] })),
      shakeArb.map((s) => ({ scene: sine, strokes: shake([sine.polylines![0]!.points.map(([x, y]) => ({ x, y }))], s) })),
    );
    const tapArb = fc.record({
      cx: fc.double({ min: -1, max: 2, noNaN: true }), cy: fc.double({ min: -1, max: 2, noNaN: true }),
      pts: fc.array(fc.record({ dx: fc.double({ min: -1, max: 1, noNaN: true }), dy: fc.double({ min: -1, max: 1, noNaN: true }) }), { minLength: 1, maxLength: 6 }),
      at: fc.nat(),
    });
    fc.assert(fc.property(baseArb, fc.array(tapArb, { minLength: 1, maxLength: 3 }), fc.constantFrom(1, 300), ({ scene, strokes }, taps, k) => {
      const scale = (ss: Stroke[]) => ss.map((s) => s.map((p) => ({ x: k * p.x, y: k * p.y })));
      // tap radius: 1% of the largest stroke (a finger twitch on a phone-sized drawing)
      const r = 0.01 * Math.max(0, ...strokes.map((s) => {
        const xs = s.map((p) => p.x), ys = s.map((p) => p.y);
        return s.length ? Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0;
      }));
      const withTaps = [...strokes];
      for (const t of taps) withTaps.splice(t.at % (withTaps.length + 1), 0, t.pts.map((d) => ({ x: t.cx + r * d.dx, y: t.cy + r * d.dy })));
      expect(gradeDrawing(scene, scale(withTaps))).toEqual(gradeDrawing(scene, scale(strokes)));
    }), { numRuns: 200 });
  });

  it('N2-3. overshot triangle and square corners (15 to 25% of a side) still count every corner', () => {
    for (const e of [0.15, 0.2, 0.25]) {
      expect(gradeDrawing(triangle, overshot(TRI, e))).toEqual(NO_ERRORS(3));
      expect(gradeDrawing(square, overshot(SQ, e))).toEqual(NO_ERRORS(4));
    }
  });

  it('N2-4 prop: an overshot triangle (15 to 25% at each end) counts 3 corners and is not criticised', () => {
    fc.assert(fc.property(polyPtsArb(3, 3), fc.array(fc.double({ min: 0.15, max: 0.25, noNaN: true }), { minLength: 6, maxLength: 6 }), (p, e) => {
      const v = gradeDrawing(poly('T', p), overshot(p, e));
      expect(v).toEqual(NO_ERRORS(3));
    }), { numRuns: 200 });
  });

  it('N2-5. clearly wrong drawings never get "No big errors"', () => {
    const mirrorX = (pts: Pt[]) => pts.map((p) => ({ x: 1 - p.x, y: p.y }));
    const cases: [string, DiagramScene, Stroke[]][] = [
      ['square for the triangle', triangle, [loop(SQ)]],
      ['circle for the triangle', triangle, [circle(0.5, 0.5, 0.3)]],
      ['circle for the square', square, [circle(0.5, 0.5, 0.3)]],
      ['zigzag for the triangle', triangle, [path([{ x: 0.1, y: 0.8 }, { x: 0.3, y: 0.2 }, { x: 0.5, y: 0.8 }, { x: 0.7, y: 0.2 }, { x: 0.9, y: 0.8 }])]],
      ['V (open triangle) for the triangle', triangle, [path([TRI[0]!, TRI[1]!, TRI[2]!])]],
      ['Z for the square', square, [path([SQ[0]!, SQ[1]!, SQ[3]!, SQ[2]!])]],
      ['bow-tie for the square', square, [loop([SQ[0]!, SQ[1]!, SQ[3]!, SQ[2]!])]],
      ['mirrored right triangle', triangle, [loop(mirrorX(TRI))]],
      ['upside-down right triangle', triangle, [loop(TRI.map((p) => ({ x: p.x, y: 1.1 - p.y })))]],
    ];
    const bad = cases.filter(([, sc, st]) => praised(gradeDrawing(sc, st))).map(([name]) => name);
    expect(bad).toEqual([]);
  });

  it('N2-6 prop: an open zigzag (left to right, never doubling back) never gets "No big errors" on a closed shape', () => {
    const zigArb = fc.array(fc.record({ dx: fc.double({ min: 0.08, max: 0.3, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: 3, maxLength: 9 })
      .map((z) => { let x = 0; return z.map((q) => ({ x: (x += q.dx), y: q.y })); });
    fc.assert(fc.property(polyPtsArb(), zigArb, (p, z) => {
      expect(praised(gradeDrawing(poly('P', p), [path(z)]))).toBe(false);
    }), { numRuns: 200 });
  });

  it('N2-7 prop: a polygon with a different number of corners never gets "No big errors"', () => {
    fc.assert(fc.property(polyPtsArb(), polyPtsArb(), (p, q) => {
      fc.pre(p.length !== q.length);
      expect(praised(gradeDrawing(poly('P', p), sides(q)))).toBe(false);
      expect(praised(gradeDrawing(poly('P', p), [loop(q)]))).toBe(false);
    }), { numRuns: 200 });
  });

  it('N2-8 prop: a faithful but shaky drawing (any start, overshoot up to 25%) is never criticised', () => {
    fc.assert(fc.property(polyPtsArb(), shakeArb, fc.nat(), fc.array(fc.double({ min: 0, max: 0.25, noNaN: true }), { minLength: 12, maxLength: 12 }), fc.constantFrom('sides', 'loop', 'overshot'), (p, s, start, e, how) => {
      const r = start % p.length, rp = [...p.slice(r), ...p.slice(0, r)];
      const strokes = how === 'sides' ? sides(rp) : how === 'loop' ? [loop(rp)] : overshot(rp, e);
      const v = gradeDrawing(poly('P', p), shake(strokes, s));
      expect(criticised(v)).toBe(false);
    }), { numRuns: 200 });
  });

  // Was it.fails: a big wobble (amp ~0.011, ~2% of the drawing) cut an obtuse corner into two RDP vertices further
  // apart than the merge allowed, so a faithful pentagon was told "6 corners". NIGHT3: the bevel merge fixes it.
  it('N2-9 a heavy wobble does not split one pentagon corner into two', () => {
    const p: Pt[] = [{ x: 0.75, y: 0.5 }, { x: 0.5869998892414972, y: 0.7677581268546261 }, { x: 0.29774575140626314, y: 0.6469463130731183 }, { x: 0.29774575140626314, y: 0.35305368692688177 }, { x: 0.5824578154437348, y: 0.24622093889738195 }];
    const rp = [...p.slice(3), ...p.slice(0, 3)]; // start 1050197338 % 5
    const v = gradeDrawing(poly('P', p), shake([loop(rp)], { amp: 0.011172343920609219, freq: 3.9999999893433853, phase: 0, noise: [0, 0, 0, 0, 0, 0, 0] }));
    expect(criticised(v)).toBe(false);
  });
  it('N3-1 prop: a faithful drawing with a heavy wobble (amp up to 0.012) is never criticised', () => {
    const heavy = fc.record({ amp: fc.double({ min: 0.008, max: 0.012, noNaN: true }), freq: fc.double({ min: 1, max: 9, noNaN: true }), phase: fc.double({ min: 0, max: 6.3, noNaN: true }), noise: fc.array(fc.double({ min: -0.006, max: 0.006, noNaN: true }), { minLength: 7, maxLength: 23 }) });
    fc.assert(fc.property(polyPtsArb(), heavy, fc.nat(), fc.constantFrom('sides', 'loop'), (p, s, start, how) => {
      const r = start % p.length, rp = [...p.slice(r), ...p.slice(0, r)];
      expect(criticised(gradeDrawing(poly('P', p), shake(how === 'sides' ? sides(rp) : [loop(rp)], s)))).toBe(false);
    }), { numRuns: 200 });
  });

  it('N3-1b pinned: an acute triangle corner cut wide by a wobble (seed 229651) is still one corner', () => {
    const p: Pt[] = [{ x: 0.8013656487600324, y: 0.5 }, { x: 0.3679866079831947, y: 0.7286539022526144 }, { x: 0.37211756538181257, y: 0.28518360650051633 }];
    const v = gradeDrawing(poly('P', p), shake([loop(p)], { amp: 0.009854695784984716, freq: 7.838484807010951, phase: 0, noise: [-0.0038011828677572412, 0, 0, -0.005999999906307092, 0, 0, 0, 0, 0, 0] }));
    expect(v).toEqual(NO_ERRORS(3));
  });

  it('N3-2 prop: a shaky polygon with a different number of corners is still never praised', () => {
    fc.assert(fc.property(polyPtsArb(), polyPtsArb(), shakeArb, fc.boolean(), (p, q, s, asLoop) => {
      fc.pre(p.length !== q.length);
      expect(praised(gradeDrawing(poly('P', p), shake(asLoop ? [loop(q)] : sides(q), s)))).toBe(false);
    }), { numRuns: 200 });
  });

  it('N3-3. a pentagon with one corner cut off by a drawn bevel is 6 corners, not praised', () => {
    const P5: Pt[] = Array.from({ length: 5 }, (_, i) => ({ x: 0.5 + 0.35 * Math.cos(-Math.PI / 2 + (2 * Math.PI * i) / 5), y: 0.5 + 0.35 * Math.sin(-Math.PI / 2 + (2 * Math.PI * i) / 5) }));
    // Bevels up to ~0.25 of a side were already read as one rounded corner before NIGHT3; the bevel merge must not
    // stretch that further.
    for (const f of [0.3, 0.4, 0.5]) {
      const cut = [lerp(P5[0]!, P5[4]!, f), lerp(P5[0]!, P5[1]!, f), P5[1]!, P5[2]!, P5[3]!, P5[4]!];
      for (const st of [[loop(cut)], sides(cut)]) expect(praised(gradeDrawing(poly('P', P5), st))).toBe(false);
    }
  });
});

// Every fast-check failure found on 24 Dec over seeds 1..1500 (numRuns 200): seed, path and counterexample.
describe('drawBack pinned polygon failures', () => {
  it.each(PINNED as { prop: string; seed: number; path: string; args: any[] }[])('$prop seed $seed is not criticised', ({ prop, args }) => {
    const [p, s, start] = args as [Pt[], Parameters<typeof shake>[1], number];
    const r = start % p.length, rp = [...p.slice(r), ...p.slice(0, r)], how = args[args.length - 1] as string;
    const strokes = how === 'sides' ? sides(rp) : how === 'loop' ? [loop(rp)] : overshot(rp, args[3] as number[]);
    expect(prop.startsWith('N')).toBe(true);
    expect(criticised(gradeDrawing(poly('P', p), shake(strokes, s)))).toBe(false);
  });

  it('a triangle with one corner dragged far out is not praised', () => {
    const t: Pt[] = [0, 1, 2].map((i) => ({ x: 0.5 + 0.33 * Math.cos((2 * Math.PI * i) / 3), y: 0.5 + 0.33 * Math.sin((2 * Math.PI * i) / 3) }));
    for (let k = 0; k < 3; k++) {
      const moved = t.map((q, i) => (i === k ? { x: 0.5 + (q.x - 0.5) * 2.2, y: 0.5 + (q.y - 0.5) * 2.2 } : q));
      expect(gradeDrawing(poly('P', t), [loop(moved)])).not.toEqual(NO_ERRORS(3));
    }
  });
});
