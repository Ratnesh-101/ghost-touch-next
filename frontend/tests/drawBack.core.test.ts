import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import {
  canDrawBack,
  drawBackLines,
  gradeDrawing,
  type Pt,
  type Stroke,
} from '../src/core/drawBack';
import sineJson from '../public/samples/sine.json';

const sine = sineJson as unknown as DiagramScene;

const triangle: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Right Triangle ABC',
  points: [
    { id: 'A', x: 0.25, y: 0.25, label: 'A' },
    { id: 'B', x: 0.7, y: 0.85, label: 'B' },
    { id: 'C', x: 0.25, y: 0.85, label: 'C' },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B', label: 'AB' },
    { id: 'BC', a: 'B', b: 'C', label: 'BC' },
    { id: 'CA', a: 'C', b: 'A', label: 'CA' },
  ],
  polylines: [],
  bars: [],
  axes: null,
  facts: [],
  aspect: 1,
};

const square: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Square',
  points: [
    { id: 'A', x: 0.2, y: 0.2, label: 'A' },
    { id: 'B', x: 0.8, y: 0.2, label: 'B' },
    { id: 'C', x: 0.8, y: 0.8, label: 'C' },
    { id: 'D', x: 0.2, y: 0.8, label: 'D' },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B' },
    { id: 'BC', a: 'B', b: 'C' },
    { id: 'CD', a: 'C', b: 'D' },
    { id: 'DA', a: 'D', b: 'A' },
  ],
  polylines: [],
  bars: [],
  axes: null,
  facts: [],
  aspect: 1,
};

const barChart: DiagramScene = {
  version: 1,
  kind: 'bar_chart',
  title: 'Bars',
  points: [],
  segments: [],
  polylines: [],
  bars: [{ id: 'b1', label: 'One', value: 10, x0: 0.2, x1: 0.4, y_base: 0.8, y_top: 0.3 }],
  axes: null,
  facts: [],
  aspect: 1,
};

function densify(a: Pt, b: Pt, k = 1, dx = 0, dy = 0): Pt[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(len / 0.01));
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: k * (a.x + t * (b.x - a.x)) + dx,
      y: k * (a.y + t * (b.y - a.y)) + dy,
    });
  }
  return pts;
}

function segStrokes(scene: DiagramScene, k = 1, dx = 0, dy = 0): Stroke[] {
  const byId = new Map((scene.points ?? []).map((p) => [p.id, p]));
  return (scene.segments ?? []).map((s) => {
    const a = byId.get(s.a)!;
    const b = byId.get(s.b)!;
    return densify(a, b, k, dx, dy);
  });
}

function loopStroke(corners: readonly Pt[], k = 1, dx = 0, dy = 0): Stroke {
  const pts: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    const seg = densify(a, b, k, dx, dy);
    if (i > 0) seg.shift();
    pts.push(...seg);
  }
  return pts;
}

function rotateAboutCentroid(pts: readonly Pt[], deg: number): Pt[] {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return pts.map((p) => ({
    x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
    y: cy + (p.x - cx) * sin + (p.y - cy) * cos,
  }));
}

describe('drawBack core', () => {
  it('1. grades exact triangle as segment strokes and as one loop in screen px', () => {
    const expected = { status: 'graded', kind: 'polygon', expected: 3, got: 3, errors: [] };
    expect(gradeDrawing(triangle, segStrokes(triangle, 300, 40, 90))).toEqual(expected);
    const corners = triangle.points!;
    expect(gradeDrawing(triangle, [loopStroke(corners, 300, 40, 90)])).toEqual(expected);
  });

  it('2. tolerates 10 deg rotation, rejects 90 deg rotation', () => {
    const corners = triangle.points!;
    const rot10 = rotateAboutCentroid(corners, 10);
    expect(gradeDrawing(triangle, [loopStroke(rot10)])).toEqual({
      status: 'graded',
      kind: 'polygon',
      expected: 3,
      got: 3,
      errors: [],
    });

    const rot90 = rotateAboutCentroid(corners, 90);
    const v90 = gradeDrawing(triangle, [loopStroke(rot90)]);
    expect(v90.status).not.toBe('empty');
    expect(v90).not.toEqual({ status: 'graded', kind: 'polygon', expected: 3, got: 3, errors: [] });
  });

  it('3. square drawn as a triangle reports cornerCount 4 -> 3', () => {
    const v = gradeDrawing(square, segStrokes(triangle));
    expect(v).toEqual({
      status: 'graded',
      kind: 'polygon',
      expected: 4,
      got: 3,
      errors: [{ type: 'cornerCount', expected: 4, got: 3 }],
    });
  });

  it('4. triangle with corner C moved far right reports misplacedCorner C left', () => {
    const diag = Math.hypot(0.7 - 0.25, 0.85 - 0.25);
    const moved: DiagramScene = {
      ...triangle,
      points: triangle.points!.map((p) => (p.id === 'C' ? { ...p, x: p.x + 0.35 * diag } : p)),
    };
    const v = gradeDrawing(triangle, segStrokes(moved));
    expect(v).toEqual({
      status: 'graded',
      kind: 'polygon',
      expected: 3,
      got: 3,
      errors: [{ type: 'misplacedCorner', label: 'C', direction: 'left' }],
    });
  });

  it('5. random seeded scribble gives unsure', () => {
    let seed = 12345;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const scribble: Pt[] = [];
    for (let i = 0; i < 300; i++) {
      scribble.push({ x: next() * 300, y: next() * 300 });
    }
    expect(gradeDrawing(triangle, [scribble])).toEqual({ status: 'unsure' });
  });

  it('6. fewer than 8 ink points or identical points gives empty', () => {
    const seven: Pt[] = Array.from({ length: 7 }, (_, i) => ({ x: i * 10, y: i * 5 }));
    expect(gradeDrawing(triangle, [seven])).toEqual({ status: 'empty' });

    const identical: Pt[] = Array.from({ length: 20 }, () => ({ x: 50, y: 50 }));
    expect(gradeDrawing(triangle, [identical])).toEqual({ status: 'empty' });
  });

  it('7. grades sine.json polyline, half-period gives peakCount, vertical line gives unsure', () => {
    const rawPts = sine.polylines![0]!.points;
    const stroke: Pt[] = rawPts.map(([x, y]) => ({ x: x * 300 + 20, y: y * 300 + 40 }));
    expect(gradeDrawing(sine, [stroke])).toEqual({
      status: 'graded',
      kind: 'graph',
      expected: 1,
      got: 1,
      errors: [],
    });

    // Second half of sine.json contains only the trough (0 peaks)
    const halfStroke: Pt[] = rawPts.slice(Math.floor(rawPts.length / 2)).map(([x, y]) => ({ x, y }));
    expect(gradeDrawing(sine, [halfStroke])).toEqual({
      status: 'graded',
      kind: 'graph',
      expected: 1,
      got: 0,
      errors: [{ type: 'peakCount', expected: 1, got: 0 }],
    });

    const vertical: Pt[] = Array.from({ length: 30 }, (_, i) => ({ x: 0.5, y: 0.1 + i * 0.02 }));
    expect(gradeDrawing(sine, [vertical])).toEqual({ status: 'unsure' });
  });

  it('8. ink_check guard, unsupported kind, and raw mode', () => {
    const strokes = segStrokes(triangle);
    const mismatch = { ...triangle, ink_check: 'mismatch' } as unknown as DiagramScene;
    expect(gradeDrawing(mismatch, strokes)).toEqual({ status: 'refused', reason: 'inkMismatch' });
    expect(canDrawBack(mismatch)).toEqual({ status: 'refused', reason: 'inkMismatch' });

    const match = { ...triangle, ink_check: 'match' } as unknown as DiagramScene;
    const nullCheck = { ...triangle, ink_check: null } as unknown as DiagramScene;
    expect(gradeDrawing(match, strokes).status).toBe('graded');
    expect(gradeDrawing(nullCheck, strokes).status).toBe('graded');
    expect(canDrawBack(triangle)).toBeNull();

    expect(gradeDrawing(barChart, strokes)).toEqual({ status: 'refused', reason: 'unsupported' });
    expect(gradeDrawing(triangle, strokes, { raw: true })).toEqual({
      status: 'refused',
      reason: 'unsupported',
    });
  });

  it('9. collinear midpoint D on AB expects 3 corners', () => {
    const withMid: DiagramScene = {
      ...triangle,
      points: [
        ...triangle.points!,
        { id: 'D', x: (0.25 + 0.7) / 2, y: (0.25 + 0.85) / 2, label: 'D' },
      ],
      segments: [
        { id: 'AD', a: 'A', b: 'D' },
        { id: 'DB', a: 'D', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'CA', a: 'C', b: 'A' },
      ],
    };
    expect(gradeDrawing(withMid, segStrokes(triangle))).toEqual({
      status: 'graded',
      kind: 'polygon',
      expected: 3,
      got: 3,
      errors: [],
    });
  });

  it('10. drawBackLines produces expected i18n keys for each status', () => {
    expect(drawBackLines({ status: 'refused', reason: 'inkMismatch' }).map((l) => l.key)).toEqual([
      'drawBack.refuseInk',
    ]);
    expect(drawBackLines({ status: 'refused', reason: 'unsupported' }).map((l) => l.key)).toEqual([
      'drawBack.unsupported',
    ]);
    expect(drawBackLines({ status: 'empty' }).map((l) => l.key)).toEqual(['drawBack.empty']);
    expect(drawBackLines({ status: 'unsure' }).map((l) => l.key)).toEqual(['drawBack.unsure']);
    expect(
      drawBackLines({ status: 'graded', kind: 'polygon', expected: 3, got: 3, errors: [] }).map(
        (l) => l.key,
      ),
    ).toEqual(['drawBack.cornersMatch', 'drawBack.noBigErrors']);
    expect(
      drawBackLines({
        status: 'graded',
        kind: 'polygon',
        expected: 4,
        got: 3,
        errors: [{ type: 'cornerCount', expected: 4, got: 3 }],
      }).map((l) => l.key),
    ).toEqual(['drawBack.cornerCount']);
    expect(
      drawBackLines({
        status: 'graded',
        kind: 'polygon',
        expected: 3,
        got: 3,
        errors: [{ type: 'misplacedCorner', label: 'C', direction: 'left' }],
      }).map((l) => l.key),
    ).toEqual(['drawBack.cornersMatch', 'drawBack.misplaced']);
    expect(
      drawBackLines({
        status: 'graded',
        kind: 'polygon',
        expected: 3,
        got: 3,
        errors: [{ type: 'misplacedCorner', label: null, direction: 'up' }],
      }).map((l) => l.key),
    ).toEqual(['drawBack.cornersMatch', 'drawBack.misplacedUnnamed']);
    expect(
      drawBackLines({ status: 'graded', kind: 'graph', expected: 1, got: 1, errors: [] }).map(
        (l) => l.key,
      ),
    ).toEqual(['drawBack.peaksMatch', 'drawBack.noBigErrors']);
    expect(
      drawBackLines({
        status: 'graded',
        kind: 'graph',
        expected: 1,
        got: 0,
        errors: [{ type: 'peakCount', expected: 1, got: 0 }],
      }).map((l) => l.key),
    ).toEqual(['drawBack.peakCount']);
  });
  it('11. NIGHT-bughunt: a loop started mid-side is not an extra corner (triangle and square)', () => {
    const exact = (sc: DiagramScene) => ({ status: 'graded', kind: 'polygon', expected: sc.points!.length, got: sc.points!.length, errors: [] });
    for (const sc of [triangle, square]) {
      const c = sc.points!;
      const m = { x: (c[0]!.x + c[1]!.x) / 2, y: (c[0]!.y + c[1]!.y) / 2 };
      const pts: Pt[] = [...densify(m, c[1]!)];
      for (let i = 1; i < c.length; i++) pts.push(...densify(c[i]!, c[(i + 1) % c.length]!).slice(1));
      pts.push(...densify(c[0]!, m).slice(1));
      expect(gradeDrawing(sc, [pts])).toEqual(exact(sc));
      // the same side drawn as two strokes that meet mid-side
      const split = segStrokes(sc);
      const ab = split.shift()!;
      const half = Math.floor(ab.length / 2);
      expect(gradeDrawing(sc, [ab.slice(0, half + 1), ...split, ab.slice(half).reverse()])).toEqual(exact(sc));
    }
  });

  it('12. NIGHT-bughunt: running past the start to close the loop is not an extra corner', () => {
    for (const sc of [triangle, square]) {
      const c = sc.points!;
      const m = { x: (c[0]!.x + c[1]!.x) / 2, y: (c[0]!.y + c[1]!.y) / 2 };
      const pts = [...loopStroke(c), ...densify(c[0]!, m).slice(1)];
      expect(gradeDrawing(sc, [pts])).toEqual({ status: 'graded', kind: 'polygon', expected: c.length, got: c.length, errors: [] });
    }
  });
  it('13. NIGHT-bughunt: a stroke ending on a side (altitude foot) is still a corner', () => {
    const alt: DiagramScene = {
      ...triangle,
      points: [
        { id: 'A', x: 0.2, y: 0.8, label: 'A' },
        { id: 'B', x: 0.5, y: 0.2, label: 'B' },
        { id: 'C', x: 0.8, y: 0.8, label: 'C' },
        { id: 'D', x: 0.5, y: 0.8, label: 'D' },
      ],
      segments: [
        { id: 'AB', a: 'A', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'AD', a: 'A', b: 'D' },
        { id: 'DC', a: 'D', b: 'C' },
        { id: 'BD', a: 'B', b: 'D' },
      ],
    };
    const [a, b, c, d] = alt.points!;
    expect(gradeDrawing(alt, [loopStroke([a!, b!, c!]), densify(d!, b!)])).toEqual({
      status: 'graded', kind: 'polygon', expected: 4, got: 4, errors: [],
    });
  });
});
