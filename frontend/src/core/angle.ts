/**
 * Angle at a corner, answered offline (NIGHT-angle).
 *
 * Pure core (tech.md rule 1): no DOM, React, or browser API.
 *
 * Order of answers:
 * 1. Raw Mode (or kind "unknown") and non-geometry scenes are refused.
 * 2. The corner is found by point id or label (case ignored). A three-letter name such as "ABC"
 *    means its middle corner, as in "angle ABC".
 * 3. A printed angle in the facts (core/verify `parseFacts`) wins and is spoken as printed.
 * 4. Otherwise the corner needs exactly two segments, the diagram must not be "not to scale",
 *    and the angle is measured in the diagram's own proportions: x differences count
 *    `scene.aspect` times, as `verifyScene` does (18.6). Rounded to the nearest 5 degrees.
 * 5. With no valid aspect, the angle is measured at 3:4, 1:1 and 4:3; if the rounded values
 *    differ, the photo's proportions matter and the answer is refused.
 */

import type { DiagramScene, Point } from './scene';
import { parseFacts } from './verify';

export type AngleKind = 'acute' | 'right' | 'obtuse' | 'straight';

export type AngleRefusal =
  | 'raw'
  | 'notGeometry'
  | 'unknownCorner'
  | 'edgeCount'
  | 'notToScale'
  | 'aspect';

export type AngleAnswer =
  | {
      readonly status: 'printed' | 'computed';
      readonly vertexId: string;
      readonly label: string;
      readonly degrees: number;
      readonly kind: AngleKind | null;
    }
  | {
      readonly status: 'refused';
      readonly reason: AngleRefusal;
      readonly label?: string;
      readonly edgeCount?: number;
    };

/** Aspects tried when the scene has none: a typical photo either way round. */
const UNKNOWN_ASPECTS: readonly number[] = [3 / 4, 1, 4 / 3];

export function roundAngle5(deg: number): number {
  return Math.round(deg / 5) * 5;
}

export function angleKind(deg: number): AngleKind | null {
  if (deg < 90) return 'acute';
  if (deg === 90) return 'right';
  if (deg < 180) return 'obtuse';
  if (deg === 180) return 'straight';
  return null;
}

function validAspect(scene: DiagramScene): number | null {
  const a = scene.aspect;
  return typeof a === 'number' && Number.isFinite(a) && a > 0 ? a : null;
}

function findCorner(scene: DiagramScene, name: string): { point: Point; code: string } | null {
  const q = name.trim().toLowerCase();
  if (q === '') return null;
  const points = scene.points ?? [];
  const match = (s: string): Point | undefined =>
    points.find((p) => p.id.toLowerCase() === s || (p.label ?? '').trim().toLowerCase() === s);
  const direct = match(q);
  if (direct) return { point: direct, code: q };
  if (q.length === 3) {
    const middle = match(q.charAt(1));
    if (middle && match(q.charAt(0)) && match(q.charAt(2))) return { point: middle, code: q };
  }
  return null;
}

/** True when `name` is a corner of this scene (point id or label, or "ABC" for its middle). */
export function hasCorner(scene: DiagramScene, name: string): boolean {
  return findCorner(scene, name) !== null;
}

function cornerNames(p: Point): string[] {
  const names = [p.id.toLowerCase()];
  const l = (p.label ?? '').trim().toLowerCase();
  if (l !== '') names.push(l);
  return names;
}

/** The single printed value for this corner, or null when none (or the facts disagree). */
function printedAngle(scene: DiagramScene, p: Point): number | null {
  const names = cornerNames(p);
  const values = new Set<number>();
  for (const f of parseFacts(scene.facts ?? undefined, scene).angles) {
    const v = f.vertex.toLowerCase();
    const vertex = v.length === 3 && !names.includes(v) ? v.charAt(1) : v;
    if (names.includes(vertex) && f.value > 0) values.add(f.value);
  }
  return values.size === 1 ? [...values][0]! : null;
}

function incident(scene: DiagramScene, p: Point): Point[] | number {
  const segs = (scene.segments ?? []).filter((s) => s.a === p.id || s.b === p.id);
  if (segs.length !== 2) return segs.length;
  const byId = new Map((scene.points ?? []).map((q) => [q.id, q]));
  const ends = segs.map((s) => byId.get(s.a === p.id ? s.b : s.a));
  if (!ends[0] || !ends[1]) return 0;
  return [ends[0], ends[1]];
}

function measure(v: Point, a: Point, b: Point, aspect: number): number | null {
  const ax = (a.x - v.x) * aspect;
  const ay = a.y - v.y;
  const bx = (b.x - v.x) * aspect;
  const by = b.y - v.y;
  if (!(Math.hypot(ax, ay) > 0) || !(Math.hypot(bx, by) > 0)) return null;
  // atan2 of cross and dot stays accurate near 0 and 180 degrees, where acos does not.
  return (Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by) * 180) / Math.PI;
}

/**
 * The unrounded drawn angle (degrees) between a corner's two segments, using `scene.aspect`
 * (1 when missing). Null when the corner is unknown or does not have exactly two segments.
 */
export function cornerAngleDeg(scene: DiagramScene, name: string): number | null {
  const found = findCorner(scene, name);
  if (!found) return null;
  const ends = incident(scene, found.point);
  if (typeof ends === 'number') return null;
  return measure(found.point, ends[0]!, ends[1]!, validAspect(scene) ?? 1);
}

export function angleAtCorner(
  scene: DiagramScene,
  name: string,
  opts?: { readonly raw?: boolean },
): AngleAnswer {
  if (opts?.raw || scene.kind === 'unknown') return { status: 'refused', reason: 'raw' };
  if (scene.kind !== 'geometry') return { status: 'refused', reason: 'notGeometry' };

  const found = findCorner(scene, name);
  if (!found) return { status: 'refused', reason: 'unknownCorner' };
  const p = found.point;
  const label = (p.label ?? '').trim() || p.id;

  const printed = printedAngle(scene, p);
  if (printed !== null) {
    return { status: 'printed', vertexId: p.id, label, degrees: printed, kind: angleKind(printed) };
  }

  const ends = incident(scene, p);
  if (typeof ends === 'number') {
    return { status: 'refused', reason: 'edgeCount', label, edgeCount: ends };
  }
  if (parseFacts(scene.facts ?? undefined, scene).hasNotToScale) {
    return { status: 'refused', reason: 'notToScale', label };
  }

  const aspect = validAspect(scene);
  const tries = (aspect === null ? UNKNOWN_ASPECTS : [aspect]).map((a) =>
    measure(p, ends[0]!, ends[1]!, a),
  );
  if (tries.some((d) => d === null)) {
    return { status: 'refused', reason: 'edgeCount', label, edgeCount: 2 };
  }
  const rounded = tries.map((d) => roundAngle5(d as number));
  if (rounded.some((r) => r !== rounded[0])) return { status: 'refused', reason: 'aspect', label };
  const degrees = rounded[0]!;
  return { status: 'computed', vertexId: p.id, label, degrees, kind: angleKind(degrees) };
}
