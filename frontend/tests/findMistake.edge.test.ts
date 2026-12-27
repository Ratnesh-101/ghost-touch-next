/**
 * Edge-case tests for mistakeTarget (frontend/src/flow/findMistake.ts) that the
 * base suite does not cover: first-error selection, skipping of other error
 * types, scenes with no points, id-as-spoken-name fallback for unlabeled
 * points, case-sensitive label matching, and non-mutation of the scene.
 */
import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import type { DrawBackError, DrawBackVerdict } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { mistakeTarget } from '../src/flow/findMistake';

const triangle = triangleJson as unknown as DiagramScene;

type ScenePoint = NonNullable<DiagramScene['points']>[number];

const graded = (...errors: DrawBackError[]): DrawBackVerdict => ({
  status: 'graded',
  kind: 'polygon',
  expected: 3,
  got: 3,
  errors,
});

const misplaced = (label: string | null): DrawBackError => ({ type: 'misplacedCorner', label, direction: 'left' });

describe('mistakeTarget edge cases', () => {
  it('uses only the first misplacedCorner error when several are listed', () => {
    const verdict = graded(misplaced('B'), misplaced('C'));
    expect(mistakeTarget(triangle, verdict)).toEqual({ kind: 'element', elementId: 'B' });
  });

  it('skips an error of another type listed before the misplaced corner', () => {
    const verdict = graded({ type: 'cornerCount', expected: 3, got: 4 }, misplaced('C'));
    expect(mistakeTarget(triangle, verdict)).toEqual({ kind: 'element', elementId: 'C' });
  });

  it('is null for a scene with no points', () => {
    const empty: DiagramScene = { ...triangle, points: [], segments: [] };
    expect(mistakeTarget(empty, graded(misplaced('C')))).toBeNull();
  });

  it('matches a corner point without a label whose id is the spoken name', () => {
    const unlabeled: ScenePoint[] = (triangle.points ?? []).map((p) => ({ ...p, label: null }));
    const scene: DiagramScene = { ...triangle, points: unlabeled };
    expect(mistakeTarget(scene, graded(misplaced('C')))).toEqual({ kind: 'element', elementId: 'C' });
  });

  it('is null when the label differs only in case', () => {
    expect(mistakeTarget(triangle, graded(misplaced('c')))).toBeNull();
  });

  it('does not mutate the scene', () => {
    const snapshot = JSON.parse(JSON.stringify(triangle)) as DiagramScene;
    expect(mistakeTarget(triangle, graded(misplaced('C')))).toEqual({ kind: 'element', elementId: 'C' });
    expect(mistakeTarget(triangle, graded(misplaced('c')))).toBeNull();
    expect(triangle).toEqual(snapshot);
  });
});
