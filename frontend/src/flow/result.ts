/**
 * Pure flow helpers for the teacher Result screen (`screens/Result.tsx`).
 * No React and no browser APIs.
 */
import {
  polygonTarget,
  type DrawBackError,
  type DrawBackVerdict,
  type Pt,
  type Stroke,
} from '../core/drawBack';
import type { DiagramScene } from '../core/scene';
import { speakableName } from '../core/speakable';
import { t, tf } from '../i18n';

export type ResultHeadingKind = 'match' | 'mismatch' | 'unsure';

export function resultHeadingKind(verdict: DrawBackVerdict): ResultHeadingKind {
  if (verdict.status === 'graded') {
    return verdict.errors.length === 0 ? 'match' : 'mismatch';
  }
  return 'unsure';
}

export function resultHeadingText(verdict: DrawBackVerdict): string {
  const kind = resultHeadingKind(verdict);
  if (kind === 'match') return t('result.heading.match');
  if (kind === 'mismatch') return t('result.heading.mismatch');
  return t('result.heading.unsure');
}

export function isTriangleMisplacedCorner(
  scene: DiagramScene,
  verdict: DrawBackVerdict,
): boolean {
  if (verdict.status !== 'graded' || verdict.kind !== 'polygon') return false;
  const hasMisplaced = verdict.errors.some((e) => e.type === 'misplacedCorner');
  if (!hasMisplaced) return false;
  if (verdict.expected === 3) return true;
  const poly = polygonTarget(scene);
  return poly !== null && poly.pts.length === 3;
}

export function misplacedCornerLabels(verdict: DrawBackVerdict): string[] {
  if (verdict.status !== 'graded') return [];
  const out: string[] = [];
  for (const err of verdict.errors) {
    if (err.type === 'misplacedCorner' && err.label) {
      out.push(err.label);
    }
  }
  return out;
}

function formatTeacherError(err: DrawBackError): string {
  switch (err.type) {
    case 'misplacedCorner': {
      const dir = t(`drawBack.dir.${err.direction}`);
      if (err.label) {
        return tf('result.err.misplaced', { name: err.label, dir });
      }
      return tf('result.err.misplacedUnnamed', { dir });
    }
    case 'cornerCount':
      return tf('result.err.cornerCount', {
        got: String(err.got),
        expected: String(err.expected),
      });
    case 'peakCount':
      return tf('result.err.peakCount', {
        got: String(err.got),
        expected: String(err.expected),
      });
    case 'troughCount':
      return tf('result.err.troughCount', {
        got: String(err.got),
        expected: String(err.expected),
      });
    case 'direction': {
      const dir = t(`drawBack.dir.${err.direction}`);
      return tf('result.err.direction', { dir });
    }
    case 'mirrored':
      return t(
        err.axis === 'leftRight'
          ? 'result.err.mirrorLeftRight'
          : 'result.err.mirrorUpDown',
      );
    case 'turned':
      return t('result.err.turned');
  }
}

/**
 * Third-person summary of the verdict for the teacher (and default send-back note).
 * Never uses "you drew" / "your drawing".
 */
export function formatTeacherVerdict(verdict: DrawBackVerdict): string {
  switch (verdict.status) {
    case 'graded':
      if (verdict.errors.length === 0) {
        return t('result.verdict.match');
      }
      return verdict.errors.map(formatTeacherError).join(' ');
    case 'unsure':
      return t('result.verdict.unsure');
    case 'empty':
      return t('result.verdict.empty');
    case 'refused':
      return t('result.verdict.refused');
  }
}

export interface SvgViewport {
  width: number;
  height: number;
}

/**
 * Compute SVG viewBox dimensions for the Result screen.
 * Explore (`core/geometry.ts` `makeInsetViewport`) maps normalized [0, 1] x [0, 1]
 * coordinates into a 1:1 square regardless of `scene.aspect`, and `drawBack` grades
 * in that same 1:1 normalized space. Using a 1:1 box here keeps the Original and
 * Student panels in consistent proportions even when `scene.aspect !== 1`.
 */
export function sceneSvgBox(_scene: DiagramScene, base = 200): SvgViewport {
  return { width: base, height: base };
}

/**
 * Map student strokes uniformly into a target SVG box with padding.
 * Preserves aspect ratio of the student's drawing without stretching.
 */
export function fitStrokesUniformly(
  strokes: readonly Stroke[],
  box: SvgViewport,
  pad = 16,
): Pt[][] {
  const all = strokes.flat().filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (all.length === 0) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of all) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bw = maxX - minX;
  const bh = maxY - minY;
  const availW = Math.max(1, box.width - 2 * pad);
  const availH = Math.max(1, box.height - 2 * pad);
  const scale = bw === 0 && bh === 0 ? 1 : Math.min(bw > 0 ? availW / bw : Infinity, bh > 0 ? availH / bh : Infinity);
  const drawnW = bw * scale;
  const drawnH = bh * scale;
  const offsetX = pad + (availW - drawnW) / 2;
  const offsetY = pad + (availH - drawnH) / 2;

  return strokes.map((s) =>
    s
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({
        x: offsetX + (p.x - minX) * scale,
        y: offsetY + (p.y - minY) * scale,
      })),
  );
}

/**
 * Text alternative for the Original diagram SVG.
 */
export function originalSvgAlt(scene: DiagramScene, flaggedLabels: readonly string[]): string {
  const title = scene.title?.trim() || t(`kind.${scene.kind}`);
  if (scene.kind === 'geometry') {
    const ptLabels = (scene.points ?? [])
      .map((p) => speakableName(p.label ?? undefined, p.id))
      .filter(Boolean);
    const segCount = (scene.segments ?? []).length;
    const base = tf('result.alt.originalGeo', {
      title,
      points: ptLabels.join(', ') || String((scene.points ?? []).length),
      segments: String(segCount),
    });
    if (flaggedLabels.length > 0) {
      return `${base} ${tf('result.alt.flaggedCorner', { corner: flaggedLabels.join(', ') })}`;
    }
    return base;
  }
  if (scene.kind === 'function_graph') {
    const curveCount = (scene.polylines ?? []).length;
    return tf('result.alt.originalGraph', {
      title,
      curves: String(curveCount),
    });
  }
  return tf('result.alt.originalGeneric', { title });
}

/**
 * Text alternative for the Student's drawing SVG.
 */
export function studentSvgAlt(strokes: readonly Stroke[], verdict: DrawBackVerdict): string {
  const totalPoints = strokes.reduce((sum, s) => sum + s.length, 0);
  return tf('result.alt.studentDrawing', {
    strokes: String(strokes.length),
    points: String(totalPoints),
    summary: formatTeacherVerdict(verdict),
  });
}
