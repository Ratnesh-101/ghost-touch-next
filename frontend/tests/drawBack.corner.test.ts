import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import { gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { mistakeTarget } from '../src/flow/findMistake';

const triangle = triangleJson as unknown as DiagramScene;

function loopStroke(pts: readonly Pt[], k = 1, dx = 0, dy = 0): Stroke {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const steps = Math.max(4, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.015));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      out.push({ x: k * (a.x + t * (b.x - a.x)) + dx, y: k * (a.y + t * (b.y - a.y)) + dy });
    }
  }
  out.push({ x: k * pts[0]!.x + dx, y: k * pts[0]!.y + dy });
  return out;
}

const quad: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Quad',
  points: [
    { id: 'A', x: 0.2, y: 0.2, label: 'A' },
    { id: 'B', x: 0.8, y: 0.25, label: 'B' },
    { id: 'C', x: 0.75, y: 0.8, label: 'C' },
    { id: 'D', x: 0.25, y: 0.75, label: 'D' },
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

describe('drawBack corner accuracy regressions', () => {
  it('names the moved corner on the built-in sample triangle', () => {
    const pts = triangle.points!.map((p) => (p.id === 'B' ? { x: p.x + 0.2, y: p.y - 0.15 } : { x: p.x, y: p.y }));
    const v = gradeDrawing(triangle, [loopStroke(pts)]);
    expect(v.status).toBe('graded');
    if (v.status === 'graded') {
      expect(v.errors).toHaveLength(1);
      expect(v.errors[0]).toMatchObject({ type: 'misplacedCorner', label: 'B' });
    }
    expect(mistakeTarget(triangle, v)).toEqual({ kind: 'element', elementId: 'B' });
  });

  it('praises an accurate drawing of the built-in sample triangle', () => {
    const pts = triangle.points!.map((p) => ({ x: p.x, y: p.y }));
    const v = gradeDrawing(triangle, [loopStroke(pts, 250, 30, 50)]);
    expect(v).toEqual({ status: 'graded', kind: 'polygon', expected: 3, got: 3, errors: [] });
    expect(mistakeTarget(triangle, v)).toBeNull();
  });

  it('names the moved corner on a quadrilateral without spreading its error', () => {
    const pts = quad.points!.map((p) => (p.id === 'C' ? { x: p.x + 0.28, y: p.y + 0.1 } : { x: p.x, y: p.y }));
    const v = gradeDrawing(quad, [loopStroke(pts)]);
    expect(v.status).toBe('graded');
    if (v.status === 'graded') {
      expect(v.errors).toHaveLength(1);
      expect(v.errors[0]).toMatchObject({ type: 'misplacedCorner', label: 'C' });
    }
    expect(mistakeTarget(quad, v)).toEqual({ kind: 'element', elementId: 'C' });
  });

  it('stays unsure when a triangle is ambiguous (two corners fit equally well)', () => {
    const eq: DiagramScene = {
      ...quad,
      title: 'Equilateral',
      points: [
        { id: 'A', x: 0.5, y: 0.2, label: 'A' },
        { id: 'B', x: 0.8, y: 0.72, label: 'B' },
        { id: 'C', x: 0.2, y: 0.72, label: 'C' },
      ],
      segments: [
        { id: 'AB', a: 'A', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'CA', a: 'C', b: 'A' },
      ],
    };
    // Move A straight up: fitting AB or AC requires the exact same rotation/resize, so neither clearly wins.
    const moved = [
      { x: 0.5, y: 0.05 },
      { x: 0.8, y: 0.72 },
      { x: 0.2, y: 0.72 },
    ];
    const v = gradeDrawing(eq, [loopStroke(moved)]);
    expect(v).toEqual({ status: 'unsure' });
    expect(mistakeTarget(eq, v)).toBeNull();
  });

  it('is invariant to drawing position and scale', () => {
    const pts = quad.points!.map((p) => (p.id === 'A' ? { x: p.x - 0.25, y: p.y - 0.15 } : { x: p.x, y: p.y }));
    const v1 = gradeDrawing(quad, [loopStroke(pts)]);
    const v2 = gradeDrawing(quad, [loopStroke(pts, 400, 150, 90)]);
    expect(v2).toEqual(v1);
    expect(mistakeTarget(quad, v2)).toEqual({ kind: 'element', elementId: 'A' });
  });
});
