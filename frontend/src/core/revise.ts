/**
 * Revise from memory: pure spaced-repetition Leitner scheduling, question generation,
 * and touch grading over saved diagrams (offline and deterministic).
 *
 * Pure core (tech.md rule 1): no DOM, React, browser APIs, audio, speech, storage,
 * `Date.now()`, or `Math.random()`. Total: junk input never throws.
 */

import { angleAtCorner, cornerAngleDeg } from './angle';
import { answerBarQuery } from './barQuery';
import type { LineElementKind } from './hitTest';
import { findLandmarks } from './landmarks';
import type { Bar, DiagramScene, Point } from './scene';
import { parseFacts, verifyScene } from './verify';

// ---------------------------------------------------------------------------
// Constants (none are haptic values)
// ---------------------------------------------------------------------------

export const MIN_BOX = 1;
export const MAX_BOX = 5;
export const MS_PER_DAY = 86_400_000;

/** Due intervals in days for boxes 1..5. */
export const LEITNER_INTERVAL_DAYS: readonly number[] = [1, 2, 4, 8, 16];

export const MAX_QUESTIONS_PER_SCENE = 3;
export const MIN_CHOICES = 2;
export const MAX_CHOICES = 6;

/** Normalised Euclidean touch tolerance for curve landmark targets. */
export const CURVE_TOUCH_TOLERANCE = 0.08;

/** Strict tolerance (degrees) around 90 for an unprinted drawn right angle. */
const RIGHT_ANGLE_STRICT_TOL_DEG = 2;
/** Tolerance (degrees) within which another corner counts as near-right (ambiguous). */
const RIGHT_ANGLE_NEAR_TOL_DEG = 5;
/** Minimum normalised separation between two geometry points to avoid overlap ambiguity. */
const MIN_POINT_SEPARATION = 0.02;
/** Minimum relative value gap between the winning bar and any other bar. */
const BAR_NEAR_TIE_RATIO = 0.05;
/** Minimum drawn-height margin before a drawing contradicts a bar value ordering. */
const BAR_HEIGHT_CONTRADICTION_EPS = 0.02;
/** Minimum normalised y separation between the global curve extreme and other peaks/endpoints. */
const CURVE_EXTREME_TIE_Y = 0.04;

export const REVISE_PROMPT_KEYS = [
  'revise.prompt.rightAngle',
  'revise.prompt.choice.rightAngle',
  'revise.prompt.corner',
  'revise.prompt.tallestBar',
  'revise.prompt.choice.tallestBar',
  'revise.prompt.shortestBar',
  'revise.prompt.choice.shortestBar',
  'revise.prompt.bar',
  'revise.prompt.curveHighest',
  'revise.prompt.curveLowest',
  'revise.prompt.curveZero',
] as const;

export type RevisePromptKey = (typeof REVISE_PROMPT_KEYS)[number];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DiagramProgress {
  readonly box: number;
  readonly dueAt: number;
  readonly lastReviewedAt: number;
}

export interface ReviseState {
  readonly version: 1;
  readonly boxes: Readonly<Record<string, DiagramProgress>>;
}

export interface QuizDiagram {
  readonly id: string;
  readonly scene: DiagramScene;
  readonly createdAt?: number;
  readonly title?: string;
}

export type ReviseTarget =
  | { readonly kind: 'point'; readonly pointId: string }
  | { readonly kind: 'bar'; readonly barId: string }
  | {
      readonly kind: 'curve';
      readonly polylineId: string;
      readonly x: number;
      readonly y: number;
      readonly tolerance: number;
    };

export type ReviseQuestionMode = 'choice' | 'touch';

export interface ReviseChoice {
  readonly id: string;
  readonly label: string;
}

export interface ReviseQuestion {
  readonly id: string;
  readonly mode: ReviseQuestionMode;
  readonly promptKey: RevisePromptKey;
  readonly params: Readonly<Record<string, string>>;
  readonly target: ReviseTarget;
  readonly choices?: readonly ReviseChoice[];
}

/**
 * Touch input accepted by `grade`. Compatible with `hitTest`'s `Target`
 * as well as direct `{ kind: 'point' | 'bar' | 'curve' }` payloads.
 */
export type TouchedTarget =
  | { readonly kind: 'point'; readonly id: string }
  | { readonly kind: 'vertex'; readonly id: string }
  | { readonly kind: 'bar'; readonly id: string }
  | {
      readonly kind: 'line';
      readonly id: string;
      readonly elementKind: LineElementKind;
      readonly x?: number;
      readonly y?: number;
    }
  | {
      readonly kind: 'curve';
      readonly x: number;
      readonly y: number;
      readonly polylineId?: string;
    }
  | { readonly kind: 'none' };

// ---------------------------------------------------------------------------
// Shared small guards
// ---------------------------------------------------------------------------

// Only `__proto__` can change a plain object's prototype. Other names are safe as own keys,
// because every read in this file uses hasOwnProperty.
const UNSAFE_KEYS = new Set(['__proto__']);
const RAW_ID_RE = /^raw_/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isUnit(v: unknown): v is number {
  return isFiniteNum(v) && v >= 0 && v <= 1;
}

function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && id.trim() !== '' && !UNSAFE_KEYS.has(id);
}

/**
 * Build labelled choices in diagram order when all items have distinct non-empty labels,
 * count is in [MIN_CHOICES, MAX_CHOICES], and exactly one matches `targetId`.
 */
function buildChoices(
  items: readonly { readonly id: string; readonly label?: string | null }[],
  targetId: string,
): readonly ReviseChoice[] | null {
  if (items.length < MIN_CHOICES || items.length > MAX_CHOICES) return null;
  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  const choices: ReviseChoice[] = [];
  let targetMatches = 0;

  for (const item of items) {
    if (!isSafeId(item.id) || seenIds.has(item.id)) return null;
    seenIds.add(item.id);
    if (typeof item.label !== 'string') return null;
    const label = item.label.trim();
    if (label === '') return null;
    const norm = label.toLowerCase();
    if (seenLabels.has(norm)) return null;
    seenLabels.add(norm);
    if (item.id === targetId) targetMatches += 1;
    choices.push({ id: item.id, label });
  }

  return targetMatches === 1 ? choices : null;
}

// ---------------------------------------------------------------------------
// Leitner spaced-repetition state & scheduling
// ---------------------------------------------------------------------------

export function emptyReviseState(): ReviseState {
  return { version: 1, boxes: {} };
}

/** Due interval in days for a Leitner box (clamped to MIN_BOX..MAX_BOX). */
export function intervalDaysForBox(box: number): number {
  const idx = isFiniteNum(box)
    ? Math.max(MIN_BOX, Math.min(MAX_BOX, Math.floor(box))) - 1
    : 0;
  return LEITNER_INTERVAL_DAYS[idx] ?? LEITNER_INTERVAL_DAYS[0]!;
}

/**
 * Normalise unknown/possibly-corrupt persisted state into a clean `ReviseState`.
 * Invalid box entries are dropped individually; non-object inputs become empty state.
 */
export function sanitizeReviseState(raw: unknown): ReviseState {
  try {
    if (!isRecord(raw) || !isRecord(raw['boxes'])) return emptyReviseState();
    const cleanBoxes: Record<string, DiagramProgress> = {};
    for (const [id, entry] of Object.entries(raw['boxes'])) {
      if (!isSafeId(id) || !isRecord(entry)) continue;
      const box = entry['box'];
      const dueAt = entry['dueAt'];
      const lastReviewedAt = entry['lastReviewedAt'];
      if (
        typeof box !== 'number' ||
        !Number.isInteger(box) ||
        box < MIN_BOX ||
        box > MAX_BOX ||
        !isFiniteNum(dueAt) ||
        !isFiniteNum(lastReviewedAt)
      ) {
        continue;
      }
      cleanBoxes[id] = { box, dueAt, lastReviewedAt };
    }
    return { version: 1, boxes: cleanBoxes };
  } catch {
    return emptyReviseState();
  }
}

function idSetOf(validDiagramsOrIds: readonly (QuizDiagram | string)[]): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(validDiagramsOrIds)) return ids;
  for (const item of validDiagramsOrIds) {
    if (typeof item === 'string') {
      if (isSafeId(item)) ids.add(item);
    } else if (isRecord(item) && isSafeId(item['id'])) {
      ids.add(item['id']);
    }
  }
  return ids;
}

/** Remove entries whose diagram ids no longer exist; also sanitizes corrupt state. */
export function pruneReviseState(
  state: unknown,
  validDiagramsOrIds: readonly (QuizDiagram | string)[],
): ReviseState {
  const clean = sanitizeReviseState(state);
  const keep = idSetOf(validDiagramsOrIds);
  const boxes: Record<string, DiagramProgress> = {};
  for (const [id, progress] of Object.entries(clean.boxes)) {
    if (keep.has(id)) boxes[id] = progress;
  }
  return { version: 1, boxes };
}

/**
 * Update Leitner box for `diagramId` at timestamp `now` (ms).
 * Right answers move up one box (up to MAX_BOX); wrong answers return to box 1.
 */
export function recordAnswer(
  state: unknown,
  diagramId: string,
  correct: boolean,
  now: number,
  validDiagramsOrIds?: readonly (QuizDiagram | string)[],
): ReviseState {
  const base = validDiagramsOrIds
    ? pruneReviseState(state, validDiagramsOrIds)
    : sanitizeReviseState(state);
  if (!isSafeId(diagramId)) return base;

  const prev = Object.prototype.hasOwnProperty.call(base.boxes, diagramId)
    ? base.boxes[diagramId]
    : undefined;
  const prevBox = prev ? prev.box : MIN_BOX;
  const nextBox = correct ? Math.min(MAX_BOX, prevBox + 1) : MIN_BOX;
  const safeNow = isFiniteNum(now) ? now : 0;
  const dueAt = safeNow + intervalDaysForBox(nextBox) * MS_PER_DAY;

  return {
    version: 1,
    boxes: {
      ...base.boxes,
      [diagramId]: {
        box: nextBox,
        dueAt,
        lastReviewedAt: safeNow,
      },
    },
  };
}

/**
 * Return all quizzable diagrams due at `now` in deterministic priority order:
 * unreviewed first, then lower box, earlier dueAt, older createdAt, and id.
 */
export function listDue<T extends QuizDiagram>(
  diagrams: readonly T[],
  state: unknown,
  now: number,
): T[] {
  try {
    if (!Array.isArray(diagrams) || !isFiniteNum(now)) return [];
    const clean = sanitizeReviseState(state);
    const seen = new Set<string>();
    const due: Array<{
      diagram: T;
      unreviewed: number;
      box: number;
      dueAt: number;
      createdAt: number;
    }> = [];

    for (const diagram of diagrams) {
      const raw: unknown = diagram;
      if (!isRecord(raw) || !isSafeId(raw['id'])) continue;
      if (seen.has(raw['id'])) continue;
      seen.add(raw['id']);
      if (makeQuestions(diagram.scene).length === 0) continue;

      const progress = Object.prototype.hasOwnProperty.call(clean.boxes, raw['id'])
        ? clean.boxes[raw['id']]
        : undefined;
      if (progress !== undefined && progress.dueAt > now) continue;

      due.push({
        diagram,
        unreviewed: progress === undefined ? 0 : 1,
        box: progress?.box ?? MIN_BOX,
        dueAt: progress?.dueAt ?? -Infinity,
        createdAt: isFiniteNum(diagram.createdAt) ? diagram.createdAt : 0,
      });
    }

    due.sort(
      (a, b) =>
        a.unreviewed - b.unreviewed ||
        a.box - b.box ||
        a.dueAt - b.dueAt ||
        a.createdAt - b.createdAt ||
        (a.diagram.id < b.diagram.id ? -1 : a.diagram.id > b.diagram.id ? 1 : 0),
    );
    return due.map((item) => item.diagram);
  } catch {
    return [];
  }
}

/** Pick the highest-priority due diagram at `now`, or `null` if none are due. */
export function pickDue<T extends QuizDiagram>(
  diagrams: readonly T[],
  state: unknown,
  now: number,
): T | null {
  return listDue(diagrams, state, now)[0] ?? null;
}

// ---------------------------------------------------------------------------
// Question generation: makeQuestions(scene)
// ---------------------------------------------------------------------------

function hasRawElementId(scene: DiagramScene): boolean {
  const lists = [scene.points, scene.segments, scene.polylines, scene.bars];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (isRecord(item) && typeof item['id'] === 'string' && RAW_ID_RE.test(item['id'])) {
        return true;
      }
    }
  }
  return false;
}

function hasInkMismatch(scene: DiagramScene): boolean {
  return (scene as { ink_check?: unknown }).ink_check === 'mismatch';
}

function geometryQuestions(scene: DiagramScene): ReviseQuestion[] {
  const rawPoints = Array.isArray(scene.points) ? scene.points : [];
  if (rawPoints.length === 0) return [];

  const idCounts = new Map<string, number>();
  const labelCounts = new Map<string, number>();
  const validPoints: Point[] = [];

  for (const p of rawPoints) {
    if (!isRecord(p) || !isSafeId(p.id)) continue;
    idCounts.set(p.id, (idCounts.get(p.id) ?? 0) + 1);
    if (typeof p.label === 'string' && p.label.trim() !== '') {
      const normLabel = p.label.trim().toLowerCase();
      labelCounts.set(normLabel, (labelCounts.get(normLabel) ?? 0) + 1);
    }
    if (isUnit(p.x) && isUnit(p.y)) {
      validPoints.push(p);
    }
  }

  const uniquePoints = validPoints.filter((p) => idCounts.get(p.id) === 1);
  if (uniquePoints.length === 0) return [];

  const overlapsAnother = (p: Point): boolean =>
    uniquePoints.some(
      (other) =>
        other.id !== p.id && Math.hypot(other.x - p.x, other.y - p.y) <= MIN_POINT_SEPARATION,
    );

  const hasNotToScale = parseFacts(scene.facts ?? undefined, scene).hasNotToScale;

  // 1. Right-angle corner (strict tolerance, exactly one, no near-right competitors)
  interface AngleInfo {
    point: Point;
    strictRight: boolean;
    nearRight: boolean;
  }
  const angleInfos: AngleInfo[] = [];
  for (const p of uniquePoints) {
    const ans = angleAtCorner(scene, p.id);
    if (ans.status !== 'refused' && ans.vertexId !== p.id) {
      angleInfos.push({ point: p, strictRight: false, nearRight: false });
      continue;
    }
    if (ans.status === 'printed') {
      const diff = Math.abs(ans.degrees - 90);
      angleInfos.push({
        point: p,
        strictRight: diff < 1e-6,
        nearRight: diff < 1e-6,
      });
      continue;
    }
    if (ans.status === 'computed') {
      const deg = cornerAngleDeg(scene, p.id);
      const strict =
        ans.kind === 'right' && deg !== null && Math.abs(deg - 90) <= RIGHT_ANGLE_STRICT_TOL_DEG;
      const near =
        ans.kind === 'right' || (deg !== null && Math.abs(deg - 90) <= RIGHT_ANGLE_NEAR_TOL_DEG);
      angleInfos.push({ point: p, strictRight: strict, nearRight: near });
      continue;
    }
    const deg = !hasNotToScale ? cornerAngleDeg(scene, p.id) : null;
    angleInfos.push({
      point: p,
      strictRight: false,
      nearRight: deg !== null && Math.abs(deg - 90) <= RIGHT_ANGLE_NEAR_TOL_DEG,
    });
  }

  const strictRights = angleInfos.filter((a) => a.strictRight);
  const nearRights = angleInfos.filter((a) => a.nearRight);
  const out: ReviseQuestion[] = [];
  const usedPointIds = new Set<string>();

  const allPointsValid = uniquePoints.length === rawPoints.length;
  if (
    strictRights.length === 1 &&
    nearRights.length === 1 &&
    !overlapsAnother(strictRights[0]!.point)
  ) {
    const p = strictRights[0]!.point;
    usedPointIds.add(p.id);
    const choices = allPointsValid ? buildChoices(uniquePoints, p.id) : null;
    out.push({
      id: `right-angle:${p.id}`,
      mode: choices ? 'choice' : 'touch',
      promptKey: choices ? 'revise.prompt.choice.rightAngle' : 'revise.prompt.rightAngle',
      params: {},
      target: { kind: 'point', pointId: p.id },
      ...(choices ? { choices } : {}),
    });
  }

  // 2. Corners with unique non-empty labels (excluding already-targeted right-angle corner)
  for (const p of uniquePoints) {
    if (out.length >= MAX_QUESTIONS_PER_SCENE) break;
    if (usedPointIds.has(p.id) || overlapsAnother(p)) continue;
    if (typeof p.label !== 'string') continue;
    const label = p.label.trim();
    if (label === '' || labelCounts.get(label.toLowerCase()) !== 1) continue;
    usedPointIds.add(p.id);
    out.push({
      id: `corner:${p.id}`,
      mode: 'touch',
      promptKey: 'revise.prompt.corner',
      params: { label },
      target: { kind: 'point', pointId: p.id },
    });
  }

  return out;
}

function isStrictExtremeBar(
  bars: readonly Bar[],
  winnerId: string,
  ask: 'max' | 'min',
): boolean {
  const winner = bars.find((b) => b.id === winnerId);
  if (!winner) return false;
  const winnerH = winner.y_base - winner.y_top;

  for (const other of bars) {
    if (other.id === winner.id) continue;
    const scale = Math.max(Math.abs(winner.value), Math.abs(other.value), 1);
    if (Math.abs(winner.value - other.value) <= BAR_NEAR_TIE_RATIO * scale) {
      return false;
    }
    const otherH = other.y_base - other.y_top;
    if (ask === 'max' && otherH > winnerH + BAR_HEIGHT_CONTRADICTION_EPS) return false;
    if (ask === 'min' && otherH < winnerH - BAR_HEIGHT_CONTRADICTION_EPS) return false;
  }
  return true;
}

function barQuestions(scene: DiagramScene): ReviseQuestion[] {
  const rawBars = Array.isArray(scene.bars) ? scene.bars : [];
  if (rawBars.length === 0) return [];

  const idCounts = new Map<string, number>();
  const labelCounts = new Map<string, number>();
  const validBars: Bar[] = [];

  for (const b of rawBars) {
    if (!isRecord(b) || !isSafeId(b.id)) continue;
    idCounts.set(b.id, (idCounts.get(b.id) ?? 0) + 1);
    if (typeof b.label === 'string' && b.label.trim() !== '') {
      const normLabel = b.label.trim().toLowerCase();
      labelCounts.set(normLabel, (labelCounts.get(normLabel) ?? 0) + 1);
    }
    if (
      isFiniteNum(b.value) &&
      isUnit(b.x0) &&
      isUnit(b.x1) &&
      isUnit(b.y_top) &&
      isUnit(b.y_base) &&
      b.x1 > b.x0 &&
      b.y_base > b.y_top
    ) {
      validBars.push(b);
    }
  }

  const uniqueBars = validBars.filter((b) => idCounts.get(b.id) === 1);
  if (uniqueBars.length === 0) return [];

  const allBarsValid = uniqueBars.length === rawBars.length;
  const out: ReviseQuestion[] = [];
  const usedBarIds = new Set<string>();

  if (allBarsValid && uniqueBars.length >= 2) {
    const maxAns = answerBarQuery(scene, { kind: 'extreme', ask: 'max', question: true });
    if (
      maxAns.kind === 'extreme' &&
      maxAns.missing.length === 0 &&
      maxAns.winners.length === 1 &&
      isStrictExtremeBar(uniqueBars, maxAns.winners[0]!.id, 'max')
    ) {
      const id = maxAns.winners[0]!.id;
      usedBarIds.add(id);
      const choices = buildChoices(uniqueBars, id);
      out.push({
        id: `tallest-bar:${id}`,
        mode: choices ? 'choice' : 'touch',
        promptKey: choices ? 'revise.prompt.choice.tallestBar' : 'revise.prompt.tallestBar',
        params: {},
        target: { kind: 'bar', barId: id },
        ...(choices ? { choices } : {}),
      });
    }

    const minAns = answerBarQuery(scene, { kind: 'extreme', ask: 'min', question: true });
    if (
      minAns.kind === 'extreme' &&
      minAns.missing.length === 0 &&
      minAns.winners.length === 1 &&
      !usedBarIds.has(minAns.winners[0]!.id) &&
      isStrictExtremeBar(uniqueBars, minAns.winners[0]!.id, 'min')
    ) {
      const id = minAns.winners[0]!.id;
      usedBarIds.add(id);
      const choices = buildChoices(uniqueBars, id);
      out.push({
        id: `shortest-bar:${id}`,
        mode: choices ? 'choice' : 'touch',
        promptKey: choices ? 'revise.prompt.choice.shortestBar' : 'revise.prompt.shortestBar',
        params: {},
        target: { kind: 'bar', barId: id },
        ...(choices ? { choices } : {}),
      });
    }
  }

  for (const b of uniqueBars) {
    if (out.length >= MAX_QUESTIONS_PER_SCENE) break;
    if (usedBarIds.has(b.id)) continue;
    const label = b.label.trim();
    if (label === '' || labelCounts.get(label.toLowerCase()) !== 1) continue;
    usedBarIds.add(b.id);
    out.push({
      id: `bar:${b.id}`,
      mode: 'touch',
      promptKey: 'revise.prompt.bar',
      params: { label },
      target: { kind: 'bar', barId: b.id },
    });
  }

  return out;
}

function curveOuterEndpoints(scene: DiagramScene): Array<{ x: number; y: number }> {
  const samples: Array<{ x: number; y: number }> = [];
  for (const poly of scene.polylines ?? []) {
    if (!isRecord(poly) || !Array.isArray(poly.points)) continue;
    for (const pt of poly.points) {
      if (Array.isArray(pt) && isUnit(pt[0]) && isUnit(pt[1])) {
        samples.push({ x: pt[0], y: pt[1] });
      }
    }
  }
  if (samples.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
  }
  return samples.filter((s) => s.x <= minX + 1e-6 || s.x >= maxX - 1e-6);
}

function graphQuestions(scene: DiagramScene): ReviseQuestion[] {
  const lm = findLandmarks(scene);
  if (lm === null) return [];

  const polyIdCounts = new Map<string, number>();
  for (const poly of scene.polylines ?? []) {
    if (isRecord(poly) && isSafeId(poly.id)) {
      polyIdCounts.set(poly.id, (polyIdCounts.get(poly.id) ?? 0) + 1);
    }
  }
  const hasUniquePolyId = (id: string): boolean => polyIdCounts.get(id) === 1;
  const endpoints = curveOuterEndpoints(scene);
  const out: ReviseQuestion[] = [];

  // 1. Highest point (smallest y) when peaks are confident and strictly highest
  if (
    !lm.lowConfidence.peak &&
    lm.peaks.length >= 1 &&
    lm.peaks.every((p) => p.confidence === 'high' && hasUniquePolyId(p.polylineId))
  ) {
    const best = lm.peaks.reduce((a, b) => (b.y < a.y ? b : a));
    const otherClosePeak = lm.peaks.some(
      (p) => p !== best && p.y <= best.y + CURVE_EXTREME_TIE_Y,
    );
    const endpointClose = endpoints.some((e) => e.y <= best.y + CURVE_EXTREME_TIE_Y);
    if (!otherClosePeak && !endpointClose) {
      out.push({
        id: `curve-highest:${best.polylineId}:${best.index}`,
        mode: 'touch',
        promptKey: 'revise.prompt.curveHighest',
        params: {},
        target: {
          kind: 'curve',
          polylineId: best.polylineId,
          x: best.x,
          y: best.y,
          tolerance: CURVE_TOUCH_TOLERANCE,
        },
      });
    }
  }

  // 2. Lowest point (largest y) when troughs are confident and strictly lowest
  if (
    !lm.lowConfidence.trough &&
    lm.troughs.length >= 1 &&
    lm.troughs.every((t) => t.confidence === 'high' && hasUniquePolyId(t.polylineId))
  ) {
    const best = lm.troughs.reduce((a, b) => (b.y > a.y ? b : a));
    const otherCloseTrough = lm.troughs.some(
      (t) => t !== best && t.y >= best.y - CURVE_EXTREME_TIE_Y,
    );
    const endpointClose = endpoints.some((e) => e.y >= best.y - CURVE_EXTREME_TIE_Y);
    if (!otherCloseTrough && !endpointClose) {
      out.push({
        id: `curve-lowest:${best.polylineId}:${best.index}`,
        mode: 'touch',
        promptKey: 'revise.prompt.curveLowest',
        params: {},
        target: {
          kind: 'curve',
          polylineId: best.polylineId,
          x: best.x,
          y: best.y,
          tolerance: CURVE_TOUCH_TOLERANCE,
        },
      });
    }
  }

  // 3. Single confident x-axis crossing when distinct from existing targets
  if (
    out.length < MAX_QUESTIONS_PER_SCENE &&
    lm.zeros !== null &&
    !lm.lowConfidence.zero &&
    lm.zeros.length === 1 &&
    lm.zeros[0]!.confidence === 'high' &&
    hasUniquePolyId(lm.zeros[0]!.polylineId)
  ) {
    const z = lm.zeros[0]!;
    const collides = out.some(
      (q) =>
        q.target.kind === 'curve' &&
        Math.hypot(q.target.x - z.x, q.target.y - z.y) <= CURVE_TOUCH_TOLERANCE,
    );
    if (!collides) {
      out.push({
        id: `curve-zero:${z.polylineId}:${z.index}`,
        mode: 'touch',
        promptKey: 'revise.prompt.curveZero',
        params: {},
        target: {
          kind: 'curve',
          polylineId: z.polylineId,
          x: z.x,
          y: z.y,
          tolerance: CURVE_TOUCH_TOLERANCE,
        },
      });
    }
  }

  return out.slice(0, MAX_QUESTIONS_PER_SCENE);
}

/**
 * Generate up to 3 unambiguous, deterministic recall questions for `scene`.
 * Returns `[]` for raw/unknown scenes, `ink_check: 'mismatch'`, disagreeing facts, or junk.
 */
export function makeQuestions(
  scene: DiagramScene,
  opts?: { readonly raw?: boolean },
): ReviseQuestion[] {
  try {
    if (!isRecord(scene) || opts?.raw === true) return [];
    if (scene.kind === 'unknown' || hasInkMismatch(scene) || hasRawElementId(scene)) {
      return [];
    }
    if (verifyScene(scene).status === 'disagree') return [];

    switch (scene.kind) {
      case 'geometry':
        return geometryQuestions(scene).slice(0, MAX_QUESTIONS_PER_SCENE);
      case 'bar_chart':
        return barQuestions(scene).slice(0, MAX_QUESTIONS_PER_SCENE);
      case 'function_graph':
        return graphQuestions(scene).slice(0, MAX_QUESTIONS_PER_SCENE);
      default:
        return [];
    }
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Grading: grade(question, touchedTarget)
// ---------------------------------------------------------------------------

/** Grade a touched target against a question's expected target. Total: never throws. */
export function grade(question: ReviseQuestion, touchedTarget: TouchedTarget): boolean {
  try {
    if (!isRecord(question) || !isRecord(question.target) || !isRecord(touchedTarget)) {
      return false;
    }
    const target = question.target;

    if (target.kind === 'point') {
      return (
        (touchedTarget.kind === 'point' || touchedTarget.kind === 'vertex') &&
        typeof touchedTarget.id === 'string' &&
        touchedTarget.id === target.pointId
      );
    }

    if (target.kind === 'bar') {
      if (touchedTarget.kind === 'bar') {
        return typeof touchedTarget.id === 'string' && touchedTarget.id === target.barId;
      }
      if (touchedTarget.kind === 'line') {
        return (
          touchedTarget.elementKind === 'bar-edge' &&
          typeof touchedTarget.id === 'string' &&
          touchedTarget.id === target.barId
        );
      }
      return false;
    }

    if (target.kind === 'curve') {
      if (!isUnit(target.x) || !isUnit(target.y) || !isFiniteNum(target.tolerance) || !(target.tolerance > 0)) {
        return false;
      }
      if (touchedTarget.kind === 'curve') {
        if (
          touchedTarget.polylineId !== undefined &&
          touchedTarget.polylineId !== target.polylineId
        ) {
          return false;
        }
        if (!isFiniteNum(touchedTarget.x) || !isFiniteNum(touchedTarget.y)) return false;
        return Math.hypot(touchedTarget.x - target.x, touchedTarget.y - target.y) <= target.tolerance;
      }
      if (touchedTarget.kind === 'line' && touchedTarget.elementKind === 'polyline') {
        if (touchedTarget.id !== target.polylineId) return false;
        if (!isFiniteNum(touchedTarget.x) || !isFiniteNum(touchedTarget.y)) return false;
        return Math.hypot(touchedTarget.x - target.x, touchedTarget.y - target.y) <= target.tolerance;
      }
      return false;
    }

    return false;
  } catch {
    return false;
  }
}

/** Grade a multiple-choice selection against a choice question. Total: never throws. */
export function gradeChoice(question: ReviseQuestion, choiceId: string): boolean {
  try {
    if (!isRecord(question) || question.mode !== 'choice' || !Array.isArray(question.choices)) {
      return false;
    }
    if (typeof choiceId !== 'string' || choiceId.trim() === '') return false;
    const chosen = question.choices.find((c) => isRecord(c) && c.id === choiceId);
    if (!chosen) return false;
    if (question.target.kind === 'point') return choiceId === question.target.pointId;
    if (question.target.kind === 'bar') return choiceId === question.target.barId;
    return false;
  } catch {
    return false;
  }
}
