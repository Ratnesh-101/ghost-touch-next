/**
 * Result link codec for Reteach: encodes a DiagramScene + student strokes
 * into a compact #r=... hash using LZ-string, RDP simplification, and quantisation,
 * guaranteeing that gradeDrawing returns the exact same verdict before and after.
 */

import LZString from 'lz-string';
import {
  DRAW_BACK,
  gradeDrawing,
  inkRefused,
  rdp,
  type DrawBackVerdict,
  type Pt,
  type Stroke,
} from '../core/drawBack';
import type { DiagramScene } from '../core/scene';
import { cleanShareOrigin, decodeGuardedPayload, ShareError } from './guard';
import { LIMITS, SHARE_VERSION } from './limits';
import { validateShareScene } from './validate';

export interface ResultPayload {
  v: 1;
  k: 'result';
  scene: DiagramScene;
  strokes: Stroke[];
}

/** Far beyond any canvas; larger values would overflow the grader's distance maths. */
const MAX_COORD = 1e6;

export const RESULT_LIMITS = {
  maxStrokes: 200,
  maxPoints: DRAW_BACK.maxInkPoints,
} as const;

const SIMPLIFY_LEVELS: readonly { epsFrac: number; quantSteps: number | null }[] = [
  { epsFrac: 0.01, quantSteps: 1000 },
  { epsFrac: 0.005, quantSteps: 1000 },
  { epsFrac: 0.002, quantSteps: 2000 },
  { epsFrac: 0.001, quantSteps: 5000 },
  { epsFrac: 0, quantSteps: 10000 },
  { epsFrac: 0, quantSteps: null },
];

function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

function validateStrokesInput(strokes: readonly Stroke[]): Stroke[] {
  if (!Array.isArray(strokes)) {
    throw new ShareError('bad-format', 'Strokes must be an array');
  }
  if (strokes.length > RESULT_LIMITS.maxStrokes) {
    throw new ShareError(
      'too-large',
      `Stroke count ${strokes.length} exceeds maximum ${RESULT_LIMITS.maxStrokes}`,
    );
  }

  let totalPoints = 0;
  const clean: Stroke[] = [];

  for (const stroke of strokes) {
    if (!Array.isArray(stroke)) {
      throw new ShareError('bad-format', 'Each stroke must be an array of points');
    }
    totalPoints += stroke.length;
    if (totalPoints > RESULT_LIMITS.maxPoints) {
      throw new ShareError(
        'too-large',
        `Total stroke points exceed maximum ${RESULT_LIMITS.maxPoints}`,
      );
    }

    const pts: Pt[] = [];
    for (const pt of stroke) {
      if (
        !pt ||
        typeof pt !== 'object' ||
        typeof pt.x !== 'number' ||
        typeof pt.y !== 'number' ||
        !Number.isFinite(pt.x) ||
        !Number.isFinite(pt.y) ||
        Math.abs(pt.x) > MAX_COORD ||
        Math.abs(pt.y) > MAX_COORD
      ) {
        throw new ShareError('bad-format', 'Stroke points must have finite x and y numbers');
      }
      pts.push({ x: normalizeZero(pt.x), y: normalizeZero(pt.y) });
    }
    clean.push(pts);
  }

  return clean;
}

function countPoints(strokes: readonly Stroke[]): number {
  let n = 0;
  for (const s of strokes) n += s.length;
  return n;
}

function strokesDiag(strokes: readonly Stroke[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const p of s) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return 0;
  return Math.hypot(maxX - minX, maxY - minY);
}

function simplifyAndQuantise(
  strokes: readonly Stroke[],
  diag: number,
  epsFrac: number,
  quantSteps: number | null,
): Stroke[] {
  const eps = diag > 0 && epsFrac > 0 ? epsFrac * diag : 0;
  const decimals =
    diag > 0 && quantSteps !== null
      ? Math.min(10, Math.max(0, -Math.floor(Math.log10(diag / quantSteps))))
      : null;

  const q = (v: number): number => {
    if (decimals === null) return normalizeZero(v);
    return normalizeZero(Number(v.toFixed(decimals)));
  };

  return strokes.map((s) => {
    const simplified = eps > 0 && s.length >= 3 ? rdp(s, eps) : s;
    return simplified.map((p) => ({ x: q(p.x), y: q(p.y) }));
  });
}

function verdictsEqual(a: DrawBackVerdict, b: DrawBackVerdict): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Encode a DiagramScene and student strokes into a compressed URI component string.
 * Simplifies strokes with RDP and quantisation while preserving the exact gradeDrawing verdict.
 * Throws ShareError on invalid scene, non-finite/excessive strokes, or oversized output.
 */
export function encodeResult(scene: DiagramScene, strokes: readonly Stroke[]): string {
  if (!scene || typeof scene !== 'object') {
    throw new ShareError('bad-scene', 'Scene is required');
  }
  if (inkRefused(scene)) {
    throw new ShareError('bad-scene', 'Scene refused by ink check');
  }
  const valResult = validateShareScene(scene);
  if (!valResult.ok) {
    throw new ShareError('bad-scene', valResult.errors.join('; '));
  }

  const cleanStrokes = validateStrokesInput(strokes);
  const origPoints = countPoints(cleanStrokes);
  const diag = strokesDiag(cleanStrokes);
  const origVerdict = gradeDrawing(valResult.scene, cleanStrokes);

  let sawTooLarge = false;

  for (const level of SIMPLIFY_LEVELS) {
    const candidate = simplifyAndQuantise(
      cleanStrokes,
      diag,
      level.epsFrac,
      level.quantSteps,
    );

    if (origPoints >= DRAW_BACK.minInkPoints && countPoints(candidate) < DRAW_BACK.minInkPoints) {
      continue;
    }

    const payload: ResultPayload = {
      v: SHARE_VERSION,
      k: 'result',
      scene: valResult.scene,
      strokes: candidate,
    };

    const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
    if (!compressed) {
      throw new ShareError('bad-format', 'Compression produced empty output');
    }

    if (compressed.length > LIMITS.maxHashChars) {
      sawTooLarge = true;
      continue;
    }

    const decoded = decodeResult(compressed);
    const decodedVerdict = gradeDrawing(decoded.scene, decoded.strokes);
    if (verdictsEqual(origVerdict, decodedVerdict)) {
      return compressed;
    }
  }

  if (sawTooLarge) {
    throw new ShareError(
      'too-large',
      `Encoded result payload exceeds limit of ${LIMITS.maxHashChars} characters`,
    );
  }

  throw new ShareError('too-large', 'Result payload could not be encoded within limits');
}

/**
 * Total decode of a result hash string into a validated ResultPayload.
 * Accepts '#r=xxx', 'r=xxx', or raw compressed string.
 * Guarantees: throws only ShareError, never any other exception, for ANY input string.
 */
export function decodeResult(hash: string): ResultPayload {
  try {
    const { payload, scene } = decodeGuardedPayload(hash, 'r');

    if (payload.k !== 'result') {
      throw new ShareError('bad-format', 'Invalid result payload kind');
    }

    const strokes = validateStrokesInput(payload.strokes as readonly Stroke[]);

    return {
      v: SHARE_VERSION,
      k: 'result',
      scene,
      strokes,
    };
  } catch (err) {
    if (err instanceof ShareError) {
      throw err;
    }
    throw new ShareError(
      'bad-format',
      err instanceof Error ? err.message : 'Unknown result decode error',
    );
  }
}

/**
 * Build full result URL from origin and encoded payload.
 * Uses the same origin cleaning as shareUrl, returning `${origin}/#r=${encoded}`.
 */
export function resultUrl(origin: string, encoded: string): string {
  return `${cleanShareOrigin(origin)}/#r=${encoded}`;
}
