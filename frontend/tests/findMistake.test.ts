import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import type { DrawBackError, DrawBackVerdict } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { mistakeTarget } from '../src/flow/findMistake';
import { resolveTarget } from '../src/guide';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;

const graded = (...errors: DrawBackError[]): DrawBackVerdict => ({
  status: 'graded',
  kind: 'polygon',
  expected: 3,
  got: 3,
  errors,
});
const misplaced = (label: string | null): DrawBackError => ({ type: 'misplacedCorner', label, direction: 'left' });

type ScenePoint = NonNullable<DiagramScene['points']>[number];
const withPoints = (map: (p: ScenePoint) => ScenePoint, extra: ScenePoint[] = []): DiagramScene => ({
  ...triangle,
  points: [...(triangle.points ?? []).map(map), ...extra],
});

describe('mistakeTarget', () => {
  it('resolves a misplaced corner C to the real corner C', () => {
    const target = mistakeTarget(triangle, graded(misplaced('C')));
    expect(target).toEqual({ kind: 'element', elementId: 'C' });
    expect(resolveTarget(triangle, target!)).toEqual({ x: 0.25, y: 0.85, label: 'C' });
  });

  it('returns the point id when it differs from the spoken label', () => {
    const scene: DiagramScene = {
      ...withPoints((p) => (p.id === 'C' ? { ...p, id: 'p3', label: ' C ' } : p)),
      segments: [
        { id: 's1', a: 'p3', b: 'A' },
        { id: 's2', a: 'A', b: 'B' },
        { id: 's3', a: 'B', b: 'p3' },
      ],
    };
    expect(mistakeTarget(scene, graded(misplaced('C')))).toEqual({ kind: 'element', elementId: 'p3' });
  });

  it.each<[string, DrawBackVerdict]>([
    ['empty', { status: 'empty' }],
    ['unsure', { status: 'unsure' }],
    ['refused', { status: 'refused', reason: 'unsupported' }],
  ])('is null when the verdict is %s, not graded', (_name, v) => {
    expect(mistakeTarget(triangle, v)).toBeNull();
  });

  it.each<[string, DrawBackVerdict]>([
    ['no errors', graded()],
    ['a corner count error', graded({ type: 'cornerCount', expected: 3, got: 4 })],
    ['a graph error', graded({ type: 'peakCount', expected: 2, got: 1 })],
  ])('is null without a misplaced corner: %s', (_name, v) => {
    expect(mistakeTarget(triangle, v)).toBeNull();
  });

  it('is null when the label is null', () => {
    expect(mistakeTarget(triangle, graded(misplaced(null)))).toBeNull();
  });

  it('is null when more than one corner has the label', () => {
    const scene = withPoints((p) => (p.id === 'B' ? { ...p, label: 'C' } : p));
    expect(mistakeTarget(scene, graded(misplaced('C')))).toBeNull();
  });

  it('is null when two points share the corner and its name', () => {
    const scene = withPoints((p) => p, [{ id: 'C2', x: 0.25, y: 0.85, label: 'C' }]);
    expect(mistakeTarget(scene, graded(misplaced('C')))).toBeNull();
  });

  it('is null when no corner has the label or the scene has no polygon', () => {
    expect(mistakeTarget(triangle, graded(misplaced('Z')))).toBeNull();
    expect(mistakeTarget(sine, graded(misplaced('C')))).toBeNull();
  });
});
