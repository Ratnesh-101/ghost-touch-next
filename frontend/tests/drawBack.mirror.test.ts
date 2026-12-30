import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import { drawBackLines, gradeDrawing, type DrawBackVerdict, type Pt } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { drawBackMistake, drawBackResultLines } from '../src/flow/drawBack';
import { mistakeTarget } from '../src/flow/findMistake';
import { tables } from '../src/i18n';

const triangle = triangleJson as unknown as DiagramScene;
const TRI: Pt[] = [{ x: 0.25, y: 0.25 }, { x: 0.7, y: 0.85 }, { x: 0.25, y: 0.85 }];
const QUAD: Pt[] = [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.3 }, { x: 0.6, y: 0.8 }, { x: 0.2, y: 0.6 }];

const poly = (pts: Pt[]): DiagramScene => ({
  ...triangle,
  points: pts.map((p, i) => ({ id: `P${i}`, x: p.x, y: p.y, label: String.fromCharCode(65 + i) })),
  segments: pts.map((_, i) => ({ id: `S${i}`, a: `P${i}`, b: `P${(i + 1) % pts.length}`, label: null })),
}) as unknown as DiagramScene;

/** One closed stroke, with a deterministic hand wobble. */
function draw(pts: Pt[], seed = 0, amp = 0): Pt[][] {
  let s = seed * 7919 + 1;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 2 * amp;
  const out: Pt[] = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    for (let k = 0; k < 30; k++) out.push({ x: a.x + ((b.x - a.x) * k) / 30 + rnd(), y: a.y + ((b.y - a.y) * k) / 30 + rnd() });
  });
  out.push({ ...pts[0]! });
  return [out];
}

const flipX = (p: Pt[]) => p.map((q) => ({ x: 1 - q.x, y: q.y }));
const flipY = (p: Pt[]) => p.map((q) => ({ x: q.x, y: 1 - q.y }));
const turn180 = (p: Pt[]) => p.map((q) => ({ x: 1 - q.x, y: 1 - q.y }));
const keys = (v: DrawBackVerdict) => drawBackLines(v).map((l) => l.key);
const praised = (v: DrawBackVerdict) => v.status === 'graded' && v.errors.length === 0;
const misplaced = (v: DrawBackVerdict) => keys(v).some((k) => k.startsWith('drawBack.misplaced'));

describe('draw it back: mirrored and turned drawings', () => {
  it.each([
    ['triangle, left-right', TRI, flipX, 'drawBack.mirrorLeftRight'],
    ['triangle, top-bottom', TRI, flipY, 'drawBack.mirrorUpDown'],
    ['triangle, upside down', TRI, turn180, 'drawBack.turned'],
    ['quadrilateral, left-right', QUAD, flipX, 'drawBack.mirrorLeftRight'],
    ['quadrilateral, top-bottom', QUAD, flipY, 'drawBack.mirrorUpDown'],
  ])('%s is named, not blamed on one corner', (_n, shape, f, key) => {
    const v = gradeDrawing(poly(shape), draw(f(shape)));
    expect(keys(v)).toEqual([key]);
  });

  it('the sample triangle mirrored says it is mirrored', () => {
    expect(keys(gradeDrawing(triangle, draw(flipX(TRI))))).toEqual(['drawBack.mirrorLeftRight']);
  });

  it('wobbly mirrored drawings are never praised and never blamed on one corner', () => {
    for (const amp of [0.005, 0.015, 0.03]) {
      for (let seed = 0; seed < 100; seed++) {
        for (const shape of [TRI, QUAD]) {
          const v = gradeDrawing(poly(shape), draw(flipX(shape), seed, amp));
          expect({ amp, seed, bad: praised(v) || misplaced(v) }).toEqual({ amp, seed, bad: false });
        }
      }
    }
  });

  it('a lightly wobbly mirrored triangle is still named', () => {
    let named = 0;
    for (let seed = 0; seed < 100; seed++) {
      if (keys(gradeDrawing(triangle, draw(flipX(TRI), seed, 0.01))).includes('drawBack.mirrorLeftRight')) named++;
    }
    expect(named).toBeGreaterThanOrEqual(95);
  });

  it('correct drawings are never called mirrored or turned', () => {
    for (let seed = 0; seed < 100; seed++) {
      for (const shape of [TRI, QUAD]) {
        const k = keys(gradeDrawing(poly(shape), draw(shape, seed, 0.015)));
        expect(k.some((x) => x.startsWith('drawBack.mirror') || x === 'drawBack.turned')).toBe(false);
      }
    }
    expect(praised(gradeDrawing(triangle, draw(TRI)))).toBe(true);
  });

  it.each([
    ['square', [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }]],
    ['isosceles triangle', [{ x: 0.5, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }]],
  ])('a %s mirrored left-right is the same shape, so it is praised', (_n, shape) => {
    expect(praised(gradeDrawing(poly(shape), draw(flipX(shape))))).toBe(true);
  });

  it('one misplaced corner is still reported as that', () => {
    const moved = [{ x: 0.25, y: 0.25 }, { x: 0.8, y: 0.85 }, { x: 0.25, y: 0.85 }, { x: 0.25, y: 0.55 }];
    expect(keys(gradeDrawing(poly(QUAD), draw(moved))).some((k) => k.startsWith('drawBack.mirror'))).toBe(false);
  });

  it('a mirrored sine wave is named', () => {
    const wave = (f: (u: number) => number) => Array.from({ length: 80 }, (_, i) => ({ x: 0.1 + (0.8 * i) / 79, y: 0.5 - 0.3 * f(i / 79) }));
    const sine = (u: number) => Math.sin(2 * Math.PI * u);
    const scene = { ...triangle, kind: 'function_graph', points: [], segments: [], polylines: [{ id: 'a', label: null, points: wave(sine).map((p) => [p.x, p.y]) }] } as unknown as DiagramScene;
    const k = keys(gradeDrawing(scene, [wave((u) => sine(1 - u))]));
    expect(k).toHaveLength(1);
    expect(['drawBack.mirrorLeftRight', 'drawBack.mirrorUpDown']).toContain(k[0]);
    expect(praised(gradeDrawing(scene, [wave(sine)]))).toBe(true);
  });

  const rotate = (p: Pt[], deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180), n = Math.sin((deg * Math.PI) / 180);
    return p.map((q) => ({ x: 0.5 + c * (q.x - 0.5) - n * (q.y - 0.5), y: 0.5 + n * (q.x - 0.5) + c * (q.y - 0.5) }));
  };

  it.each([
    ['sample triangle, mirrored and turned -45', TRI, rotate(flipX(TRI), -45)],
    ['sample triangle, mirrored and turned -60', TRI, rotate(flipX(TRI), -60)],
    ['sample triangle, turned 45', TRI, rotate(TRI, 45)],
    ['sample triangle, turned -45', TRI, rotate(TRI, -45)],
    ['sample triangle, flipped along the diagonal', TRI, TRI.map((q) => ({ x: q.y, y: q.x }))],
    ['quadrilateral, flipped along the other diagonal', QUAD, QUAD.map((q) => ({ x: 1 - q.y, y: 1 - q.x }))],
  ])('%s: none of the lines is true, so it is unsure', (_n, shape, drawn) => {
    for (let seed = 0; seed < 20; seed++) {
      expect(keys(gradeDrawing(poly(shape), draw(drawn, seed, seed ? 0.008 : 0)))).toEqual(['drawBack.unsure']);
    }
  });

  it('a triangle drawn for a quadrilateral is a missing corner, not a turned drawing', () => {
    for (let k = 0; k < 4; k++) {
      expect(keys(gradeDrawing(poly(QUAD), draw(QUAD.filter((_, i) => i !== k))))).toEqual(['drawBack.cornerCount']);
    }
  });

  it('a wide right triangle drawn top to bottom is not praised for being nearly a small turn', () => {
    const wide = [{ x: 0.1, y: 0.4 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }];
    const rough = [{ x: 0.12, y: 0.63 }, { x: 0.94, y: 0.24 }, { x: 0.06, y: 0.19 }];
    expect(praised(gradeDrawing(poly(wide), draw(flipY(wide))))).toBe(false);
    expect(praised(gradeDrawing(poly(wide), draw(rough)))).toBe(false);
  });

  it('a mirrored sample triangle that is also stretched is called mirrored, not turned', () => {
    for (const drawn of [
      flipX(TRI).map((q) => ({ x: q.x * 1.25, y: q.y })),
      [{ x: 0.95, y: 0.26 }, { x: 0.34, y: 0.86 }, { x: 0.97, y: 0.87 }],
      [{ x: 0.97, y: 0.24 }, { x: 0.36, y: 0.89 }, { x: 0.97, y: 0.83 }],
    ]) expect(keys(gradeDrawing(triangle, draw(drawn)))).toEqual(['drawBack.mirrorLeftRight']);
  });

  it('the result panel gives one thing to fix and offers no corner to guide to', () => {
    for (const f of [flipX, flipY, turn180]) {
      const v = gradeDrawing(triangle, draw(f(TRI)));
      expect(drawBackResultLines(v)).toHaveLength(2);
      expect(drawBackResultLines(v)[0]).toBe(tables.en!['drawBack.fixOne']);
      expect(mistakeTarget(triangle, v)).toBeNull();
      expect(drawBackMistake(v)).toBe('');
    }
  });

  it('the new lines exist in all three languages', () => {
    for (const lang of ['en', 'hi', 'gu'] as const) {
      for (const key of ['drawBack.mirrorLeftRight', 'drawBack.mirrorUpDown', 'drawBack.turned']) {
        expect(tables[lang]?.[key], `${lang} ${key}`).toBeTruthy();
      }
    }
  });
});
