import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import { drawBackLines, gradeDrawing, type DrawBackVerdict, type Pt } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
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

  it('the new lines exist in all three languages', () => {
    for (const lang of ['en', 'hi', 'gu'] as const) {
      for (const key of ['drawBack.mirrorLeftRight', 'drawBack.mirrorUpDown', 'drawBack.turned']) {
        expect(tables[lang]?.[key], `${lang} ${key}`).toBeTruthy();
      }
    }
  });
});
