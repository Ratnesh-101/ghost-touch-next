/**
 * Built-in example result for `#r=demo` (no phone, login, backend, or photo needed).
 * Quadrilateral ABCD with corner C drawn out of place so gradeDrawing names corner C.
 */
import type { Stroke } from '../core/drawBack';
import type { DiagramScene } from '../core/scene';

function lerpEdge(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  steps = 6,
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    pts.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t });
  }
  return pts;
}

export const DEMO_SCENE: DiagramScene = {
  version: 1,
  kind: 'geometry',
  aspect: 1,
  title: 'Square ABCD',
  points: [
    { id: 'A', label: 'A', x: 0.2, y: 0.2 },
    { id: 'B', label: 'B', x: 0.8, y: 0.2 },
    { id: 'C', label: 'C', x: 0.8, y: 0.8 },
    { id: 'D', label: 'D', x: 0.2, y: 0.8 },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B' },
    { id: 'BC', a: 'B', b: 'C' },
    { id: 'CD', a: 'C', b: 'D' },
    { id: 'DA', a: 'D', b: 'A' },
  ],
  polylines: [],
  bars: [],
  facts: ['Square ABCD with four equal sides and four right angles.'],
};

/**
 * Student drawing: A(0.2,0.2), B(0.8,0.2), C moved to (0.94,0.48), D(0.2,0.8), closed back to A.
 */
export const DEMO_STROKES: Stroke[] = [
  [
    ...lerpEdge(0.2, 0.2, 0.8, 0.2),
    ...lerpEdge(0.8, 0.2, 0.94, 0.48),
    ...lerpEdge(0.94, 0.48, 0.2, 0.8),
    ...lerpEdge(0.2, 0.8, 0.2, 0.2),
    { x: 0.2, y: 0.2 },
  ],
];
