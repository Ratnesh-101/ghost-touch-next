/**
 * Find my mistake: the scene corner a Draw It Back verdict says is misplaced, as a Guide target.
 * No React and no browser APIs. Anything ambiguous is null.
 */
import { polygonTarget, type DrawBackVerdict } from '../core/drawBack';
import type { DiagramScene } from '../core/scene';
import { speakableName } from '../core/speakable';
import type { GuideTarget } from '../guide';

export function mistakeTarget(scene: DiagramScene, v: DrawBackVerdict): GuideTarget | null {
  if (v.status !== 'graded') return null;
  const error = v.errors.find((e) => e.type === 'misplacedCorner');
  if (!error || error.label === null) return null;
  const { label } = error;
  const target = polygonTarget(scene);
  if (!target) return null;
  const corners = target.pts.filter((_, i) => target.labels[i] === label);
  if (corners.length !== 1) return null;
  const { x, y } = corners[0]!;
  const points = (scene.points ?? []).filter(
    (p) => p.x === x && p.y === y && speakableName(p.label ?? undefined, p.id) === label,
  );
  return points.length === 1 ? { kind: 'element', elementId: points[0]!.id } : null;
}
