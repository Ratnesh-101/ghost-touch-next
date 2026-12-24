/**
 * Felt It All: pure coverage tracker for explored diagram parts.
 *
 * Pure core (tech.md rule 1): no DOM, React, or browser API access.
 * - Eligible scenes:
 *   - geometry: vertices (`points`) and `segments`
 *   - function_graph: `polylines` and their vertices (`points`)
 *   - bar_chart: `bars`
 * - Axes are excluded. Raw Mode, `unknown` scenes, or scenes with 0 eligible parts are unavailable.
 * - Felt rules:
 *   - vertex: 1 hit
 *   - bar: 1 hit on interior (`kind: 'bar'`) or bar edge (`kind: 'line', elementKind: 'bar-edge'`)
 *   - segment: 4 equal parts by projection along the segment, felt after 3 distinct parts
 *     (zero-length segment: any hit)
 *   - polyline: x-range in 8 equal bins, felt after 6 distinct bins
 *     (< 2 points or zero x-span: any hit)
 */

import { distToSegmentXY, type NormPoint } from './geometry';
import type { Target } from './hitTest';
import type { DiagramScene } from './scene';
import { speakableName } from './speakable';

/** Short machine-style ids (seg1, e2, bar_3) are never spoken as names, even without underscores. */
const MACHINE_SHORT_ID = /^[a-z]{1,5}[_-]?\d+$/i;

function coverageName(label: string | undefined, id: string): string | null {
  if (typeof label === 'string' && label.trim() !== '') return label.trim();
  if (MACHINE_SHORT_ID.test(id)) return null;
  return speakableName(label, id);
}

export const SEGMENT_PARTS = 4;
export const SEGMENT_FELT_THRESHOLD = 3;
export const POLYLINE_BINS = 8;
export const POLYLINE_FELT_THRESHOLD = 6;

const ALL_SEGMENT_MASK = (1 << SEGMENT_PARTS) - 1;
const ALL_POLYLINE_MASK = (1 << POLYLINE_BINS) - 1;
const EPS = 1e-12;
const DEFAULT_POS: NormPoint = { x: 0.5, y: 0.5 };

export type CoveragePartKind = 'vertex' | 'segment' | 'polyline' | 'bar';
export type EligibleSceneKind = 'geometry' | 'function_graph' | 'bar_chart';

interface VertexMeta {
  readonly id: string;
  readonly label?: string;
  readonly index: number;
  readonly pos: NormPoint;
}

interface SegmentMeta {
  readonly id: string;
  readonly aId: string;
  readonly bId: string;
  readonly label?: string;
  readonly index: number;
  readonly a: NormPoint;
  readonly b: NormPoint;
  readonly zeroLength: boolean;
}

interface PolylineMeta {
  readonly id: string;
  readonly label?: string;
  readonly index: number;
  readonly points: readonly NormPoint[];
  readonly minX: number;
  readonly maxX: number;
  readonly degenerate: boolean;
}

interface BarMeta {
  readonly id: string;
  readonly label: string;
  readonly index: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly center: NormPoint;
}

export type CoverageState =
  | { readonly available: false }
  | {
      readonly available: true;
      readonly kind: EligibleSceneKind;
      readonly vertices: readonly VertexMeta[];
      readonly verticesById: ReadonlyMap<string, VertexMeta>;
      readonly segments: readonly SegmentMeta[];
      readonly segmentsById: ReadonlyMap<string, SegmentMeta>;
      readonly polylines: readonly PolylineMeta[];
      readonly polylinesById: ReadonlyMap<string, PolylineMeta>;
      readonly bars: readonly BarMeta[];
      readonly barsById: ReadonlyMap<string, BarMeta>;
      readonly feltVertices: ReadonlySet<string>;
      readonly segmentMasks: ReadonlyMap<string, number>;
      readonly polylineMasks: ReadonlyMap<string, number>;
      readonly feltBars: ReadonlySet<string>;
    };

export interface CategoryCount {
  readonly felt: number;
  readonly total: number;
}

export interface MissingItem {
  readonly kind: CoveragePartKind;
  readonly id: string;
  readonly name: string | null;
  readonly index: number;
  readonly position: NormPoint;
}

export type CoverageSummary =
  | { readonly available: false }
  | {
      readonly available: true;
      readonly kind: EligibleSceneKind;
      readonly corners: CategoryCount;
      readonly sides: CategoryCount;
      readonly curves: CategoryCount;
      readonly bars: CategoryCount;
      readonly feltCount: number;
      readonly totalCount: number;
      readonly allFelt: boolean;
      readonly missing: readonly MissingItem[];
    };

export interface UnfeltPart extends MissingItem {
  readonly distance: number;
}

const UNAVAILABLE: CoverageState = { available: false };

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function popcount(mask: number): number {
  let m = mask >>> 0;
  let count = 0;
  while (m !== 0) {
    count += m & 1;
    m >>>= 1;
  }
  return count;
}

function collectVertices(scene: DiagramScene): {
  list: VertexMeta[];
  byId: Map<string, VertexMeta>;
} {
  const list: VertexMeta[] = [];
  const byId = new Map<string, VertexMeta>();
  if (!Array.isArray(scene.points)) return { list, byId };
  for (const p of scene.points) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string') continue;
    if (!isFiniteNum(p.x) || !isFiniteNum(p.y)) continue;
    if (byId.has(p.id)) continue;
    const meta: VertexMeta = {
      id: p.id,
      label: typeof p.label === 'string' ? p.label : undefined,
      index: list.length + 1,
      pos: { x: p.x, y: p.y },
    };
    list.push(meta);
    byId.set(p.id, meta);
  }
  return { list, byId };
}

function collectSegments(
  scene: DiagramScene,
  verticesById: ReadonlyMap<string, VertexMeta>,
): { list: SegmentMeta[]; byId: Map<string, SegmentMeta> } {
  const list: SegmentMeta[] = [];
  const byId = new Map<string, SegmentMeta>();
  if (!Array.isArray(scene.segments)) return { list, byId };
  for (const s of scene.segments) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string') continue;
    if (typeof s.a !== 'string' || typeof s.b !== 'string') continue;
    if (byId.has(s.id)) continue;
    const a = verticesById.get(s.a);
    const b = verticesById.get(s.b);
    if (!a || !b) continue;
    const dx = b.pos.x - a.pos.x;
    const dy = b.pos.y - a.pos.y;
    const zeroLength = dx * dx + dy * dy <= EPS;
    const meta: SegmentMeta = {
      id: s.id,
      aId: s.a,
      bId: s.b,
      label: typeof s.label === 'string' ? s.label : undefined,
      index: list.length + 1,
      a: a.pos,
      b: b.pos,
      zeroLength,
    };
    list.push(meta);
    byId.set(s.id, meta);
  }
  return { list, byId };
}

function collectPolylines(scene: DiagramScene): {
  list: PolylineMeta[];
  byId: Map<string, PolylineMeta>;
} {
  const list: PolylineMeta[] = [];
  const byId = new Map<string, PolylineMeta>();
  if (!Array.isArray(scene.polylines)) return { list, byId };
  for (const pl of scene.polylines) {
    if (!pl || typeof pl !== 'object' || typeof pl.id !== 'string') continue;
    if (byId.has(pl.id)) continue;
    const pts: NormPoint[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    if (Array.isArray(pl.points)) {
      for (const raw of pl.points) {
        if (!Array.isArray(raw) || raw.length < 2) continue;
        const x = raw[0];
        const y = raw[1];
        if (!isFiniteNum(x) || !isFiniteNum(y)) continue;
        pts.push({ x, y });
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    const degenerate = pts.length < 2 || maxX - minX <= EPS;
    const meta: PolylineMeta = {
      id: pl.id,
      label: typeof pl.label === 'string' ? pl.label : undefined,
      index: list.length + 1,
      points: pts,
      minX: Number.isFinite(minX) ? minX : 0.5,
      maxX: Number.isFinite(maxX) ? maxX : 0.5,
      degenerate,
    };
    list.push(meta);
    byId.set(pl.id, meta);
  }
  return { list, byId };
}

function collectBars(scene: DiagramScene): {
  list: BarMeta[];
  byId: Map<string, BarMeta>;
} {
  const list: BarMeta[] = [];
  const byId = new Map<string, BarMeta>();
  if (!Array.isArray(scene.bars)) return { list, byId };
  for (const b of scene.bars) {
    if (!b || typeof b !== 'object' || typeof b.id !== 'string') continue;
    if (
      !isFiniteNum(b.x0) ||
      !isFiniteNum(b.x1) ||
      !isFiniteNum(b.y_top) ||
      !isFiniteNum(b.y_base)
    ) {
      continue;
    }
    if (byId.has(b.id)) continue;
    const minX = Math.min(b.x0, b.x1);
    const maxX = Math.max(b.x0, b.x1);
    const minY = Math.min(b.y_top, b.y_base);
    const maxY = Math.max(b.y_top, b.y_base);
    const meta: BarMeta = {
      id: b.id,
      label: typeof b.label === 'string' ? b.label : '',
      index: list.length + 1,
      minX,
      maxX,
      minY,
      maxY,
      center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    };
    list.push(meta);
    byId.set(b.id, meta);
  }
  return { list, byId };
}

/** Initialize coverage tracking for a scene. Returns unavailable for Raw Mode or unknown/empty scenes. */
export function init(scene: DiagramScene, opts: { raw?: boolean } = {}): CoverageState {
  if (!scene || typeof scene !== 'object' || opts?.raw === true) {
    return UNAVAILABLE;
  }

  const emptyMap = <K, V>(): ReadonlyMap<K, V> => new Map<K, V>();
  const emptySet = (): ReadonlySet<string> => new Set<string>();

  switch (scene.kind) {
    case 'geometry': {
      const verts = collectVertices(scene);
      const segs = collectSegments(scene, verts.byId);
      if (verts.list.length + segs.list.length === 0) return UNAVAILABLE;
      return {
        available: true,
        kind: 'geometry',
        vertices: verts.list,
        verticesById: verts.byId,
        segments: segs.list,
        segmentsById: segs.byId,
        polylines: [],
        polylinesById: emptyMap(),
        bars: [],
        barsById: emptyMap(),
        feltVertices: emptySet(),
        segmentMasks: emptyMap(),
        polylineMasks: emptyMap(),
        feltBars: emptySet(),
      };
    }
    case 'function_graph': {
      const verts = collectVertices(scene);
      const polys = collectPolylines(scene);
      if (verts.list.length + polys.list.length === 0) return UNAVAILABLE;
      return {
        available: true,
        kind: 'function_graph',
        vertices: verts.list,
        verticesById: verts.byId,
        segments: [],
        segmentsById: emptyMap(),
        polylines: polys.list,
        polylinesById: polys.byId,
        bars: [],
        barsById: emptyMap(),
        feltVertices: emptySet(),
        segmentMasks: emptyMap(),
        polylineMasks: emptyMap(),
        feltBars: emptySet(),
      };
    }
    case 'bar_chart': {
      const bars = collectBars(scene);
      if (bars.list.length === 0) return UNAVAILABLE;
      return {
        available: true,
        kind: 'bar_chart',
        vertices: [],
        verticesById: emptyMap(),
        segments: [],
        segmentsById: emptyMap(),
        polylines: [],
        polylinesById: emptyMap(),
        bars: bars.list,
        barsById: bars.byId,
        feltVertices: emptySet(),
        segmentMasks: emptyMap(),
        polylineMasks: emptyMap(),
        feltBars: emptySet(),
      };
    }
    default:
      return UNAVAILABLE;
  }
}

function resolveBarId(
  barsById: ReadonlyMap<string, BarMeta>,
  rawId: string,
): string | null {
  if (barsById.has(rawId)) return rawId;
  for (const sep of [':', '#', '-', '_']) {
    const idx = rawId.lastIndexOf(sep);
    if (idx > 0) {
      const candidate = rawId.slice(0, idx);
      if (barsById.has(candidate)) return candidate;
    }
  }
  return null;
}

/** Immutably record a hit-test target at normalized coordinates `pos`. */
export function recordHit(
  state: CoverageState,
  target: Target | null | undefined,
  pos?: NormPoint | null,
): CoverageState {
  if (!state.available || !target || typeof target !== 'object') {
    return state;
  }

  if (target.kind === 'vertex') {
    const hit = state.verticesById.get(target.id);
    if (!hit) return state;
    // Coincident points share one spot: touching one felt them all, so none can be unreachable.
    const nextFelt = new Set(state.feltVertices);
    let changed = false;
    for (const v of state.vertices) {
      if (v.pos.x === hit.pos.x && v.pos.y === hit.pos.y && !nextFelt.has(v.id)) {
        nextFelt.add(v.id);
        changed = true;
      }
    }
    return changed ? { ...state, feltVertices: nextFelt } : state;
  }

  if (target.kind === 'bar') {
    const barId = resolveBarId(state.barsById, target.id);
    if (barId === null || state.feltBars.has(barId)) {
      return state;
    }
    const nextBars = new Set(state.feltBars);
    nextBars.add(barId);
    return { ...state, feltBars: nextBars };
  }

  if (target.kind === 'line') {
    if (target.elementKind === 'axis') {
      return state;
    }
    if (target.elementKind === 'bar-edge') {
      const barId = resolveBarId(state.barsById, target.id);
      if (barId === null || state.feltBars.has(barId)) {
        return state;
      }
      const nextBars = new Set(state.feltBars);
      nextBars.add(barId);
      return { ...state, feltBars: nextBars };
    }
    if (target.elementKind === 'segment') {
      const seg = state.segmentsById.get(target.id);
      if (!seg) return state;
      const prevMask = state.segmentMasks.get(seg.id) ?? 0;
      let nextMask: number;
      if (seg.zeroLength) {
        nextMask = ALL_SEGMENT_MASK;
      } else {
        if (!pos || !isFiniteNum(pos.x) || !isFiniteNum(pos.y)) return state;
        const dx = seg.b.x - seg.a.x;
        const dy = seg.b.y - seg.a.y;
        const lenSq = dx * dx + dy * dy;
        const rawT = ((pos.x - seg.a.x) * dx + (pos.y - seg.a.y) * dy) / lenSq;
        if (!Number.isFinite(rawT)) return state;
        const t = clamp01(rawT);
        const bin = Math.min(SEGMENT_PARTS - 1, Math.floor(t * SEGMENT_PARTS));
        nextMask = prevMask | (1 << bin);
      }
      if (nextMask === prevMask) return state;
      const nextMasks = new Map(state.segmentMasks);
      nextMasks.set(seg.id, nextMask);
      return { ...state, segmentMasks: nextMasks };
    }
    if (target.elementKind === 'polyline') {
      const poly = state.polylinesById.get(target.id);
      if (!poly) return state;
      const prevMask = state.polylineMasks.get(poly.id) ?? 0;
      let nextMask: number;
      if (poly.degenerate) {
        nextMask = ALL_POLYLINE_MASK;
      } else {
        if (!pos || !isFiniteNum(pos.x)) return state;
        const u = clamp01((pos.x - poly.minX) / (poly.maxX - poly.minX));
        const bin = Math.min(POLYLINE_BINS - 1, Math.floor(u * POLYLINE_BINS));
        nextMask = prevMask | (1 << bin);
      }
      if (nextMask === prevMask) return state;
      const nextMasks = new Map(state.polylineMasks);
      nextMasks.set(poly.id, nextMask);
      return { ...state, polylineMasks: nextMasks };
    }
  }

  return state;
}

/**
 * Parts credited to a side: a side end's part is credited when its end corner is felt AND the
 * adjacent middle part was felt (a corner touch alone credits nothing). A zero-length side is
 * felt once both of its ends are felt.
 */
function creditedMask(state: CoverageState & { available: true }, seg: SegmentMeta, mask: number): number {
  if (seg.zeroLength) {
    return state.feltVertices.has(seg.aId) && state.feltVertices.has(seg.bId) ? ALL_SEGMENT_MASK : mask;
  }
  let m = mask;
  if (state.feltVertices.has(seg.aId) && (mask & 0b0010) !== 0) m |= 0b0001;
  if (state.feltVertices.has(seg.bId) && (mask & 0b0100) !== 0) m |= 0b1000;
  return m;
}

function isSegmentFelt(seg: SegmentMeta, mask: number): boolean {
  if (seg.zeroLength) return mask !== 0;
  return popcount(mask) >= SEGMENT_FELT_THRESHOLD;
}

function isPolylineFelt(poly: PolylineMeta, mask: number): boolean {
  if (poly.degenerate) return mask !== 0;
  return popcount(mask) >= POLYLINE_FELT_THRESHOLD;
}

function segmentMidpoint(seg: SegmentMeta): NormPoint {
  return { x: (seg.a.x + seg.b.x) / 2, y: (seg.a.y + seg.b.y) / 2 };
}

function polylineMidpoint(poly: PolylineMeta): NormPoint {
  const pts = poly.points;
  if (pts.length === 0) return DEFAULT_POS;
  return pts[Math.floor(pts.length / 2)] ?? DEFAULT_POS;
}

/** Summarize current coverage counts and list unfelt parts in deterministic scene order. */
export function summarize(state: CoverageState): CoverageSummary {
  if (!state.available) return { available: false };

  const missing: MissingItem[] = [];
  let feltVerticesCount = 0;
  for (const v of state.vertices) {
    if (state.feltVertices.has(v.id)) {
      feltVerticesCount += 1;
    } else {
      missing.push({
        kind: 'vertex',
        id: v.id,
        name: coverageName(v.label, v.id),
        index: v.index,
        position: v.pos,
      });
    }
  }

  let feltSegmentsCount = 0;
  for (const seg of state.segments) {
    const mask = creditedMask(state, seg, state.segmentMasks.get(seg.id) ?? 0);
    if (isSegmentFelt(seg, mask)) {
      feltSegmentsCount += 1;
    } else {
      missing.push({
        kind: 'segment',
        id: seg.id,
        name: coverageName(seg.label, seg.id),
        index: seg.index,
        position: segmentMidpoint(seg),
      });
    }
  }

  let feltPolylinesCount = 0;
  for (const poly of state.polylines) {
    const mask = state.polylineMasks.get(poly.id) ?? 0;
    if (isPolylineFelt(poly, mask)) {
      feltPolylinesCount += 1;
    } else {
      missing.push({
        kind: 'polyline',
        id: poly.id,
        name: coverageName(poly.label, poly.id),
        index: poly.index,
        position: polylineMidpoint(poly),
      });
    }
  }

  let feltBarsCount = 0;
  for (const bar of state.bars) {
    if (state.feltBars.has(bar.id)) {
      feltBarsCount += 1;
    } else {
      missing.push({
        kind: 'bar',
        id: bar.id,
        name: coverageName(bar.label, bar.id),
        index: bar.index,
        position: bar.center,
      });
    }
  }

  const totalCount =
    state.vertices.length +
    state.segments.length +
    state.polylines.length +
    state.bars.length;
  const feltCount =
    feltVerticesCount + feltSegmentsCount + feltPolylinesCount + feltBarsCount;

  return {
    available: true,
    kind: state.kind,
    corners: { felt: feltVerticesCount, total: state.vertices.length },
    sides: { felt: feltSegmentsCount, total: state.segments.length },
    curves: { felt: feltPolylinesCount, total: state.polylines.length },
    bars: { felt: feltBarsCount, total: state.bars.length },
    feltCount,
    totalCount,
    allFelt: totalCount > 0 && feltCount === totalCount,
    missing,
  };
}

function closestPointOnSegment(
  ref: NormPoint,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { pos: NormPoint; dist: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS) {
    return { pos: { x: ax, y: ay }, dist: Math.hypot(ref.x - ax, ref.y - ay) };
  }
  const t = clamp01(((ref.x - ax) * dx + (ref.y - ay) * dy) / lenSq);
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { pos: { x: cx, y: cy }, dist: Math.hypot(ref.x - cx, ref.y - cy) };
}

function nearestSegmentPoint(
  seg: SegmentMeta,
  mask: number,
  ref: NormPoint,
): { pos: NormPoint; dist: number } {
  if (seg.zeroLength) {
    return { pos: seg.a, dist: Math.hypot(ref.x - seg.a.x, ref.y - seg.a.y) };
  }
  let best: { pos: NormPoint; dist: number } | null = null;
  for (let k = 0; k < SEGMENT_PARTS; k += 1) {
    if ((mask & (1 << k)) !== 0) continue;
    const t0 = k / SEGMENT_PARTS;
    const t1 = (k + 1) / SEGMENT_PARTS;
    const ax = seg.a.x + t0 * (seg.b.x - seg.a.x);
    const ay = seg.a.y + t0 * (seg.b.y - seg.a.y);
    const bx = seg.a.x + t1 * (seg.b.x - seg.a.x);
    const by = seg.a.y + t1 * (seg.b.y - seg.a.y);
    const cand = closestPointOnSegment(ref, ax, ay, bx, by);
    if (!best || cand.dist < best.dist) {
      best = cand;
    }
  }
  return best ?? closestPointOnSegment(ref, seg.a.x, seg.a.y, seg.b.x, seg.b.y);
}

function nearestPolylinePoint(
  poly: PolylineMeta,
  mask: number,
  ref: NormPoint,
): { pos: NormPoint; dist: number } {
  const pts = poly.points;
  if (pts.length === 0) {
    return { pos: DEFAULT_POS, dist: Math.hypot(ref.x - DEFAULT_POS.x, ref.y - DEFAULT_POS.y) };
  }
  if (pts.length === 1 || poly.degenerate) {
    let best: { pos: NormPoint; dist: number } | null = null;
    for (const p of pts) {
      const dist = Math.hypot(ref.x - p.x, ref.y - p.y);
      if (!best || dist < best.dist) best = { pos: p, dist };
    }
    return best!;
  }

  let bestUnfelt: { pos: NormPoint; dist: number } | null = null;
  let bestAny: { pos: NormPoint; dist: number } | null = null;
  const span = poly.maxX - poly.minX;

  const binWidth = span / POLYLINE_BINS;
  // Keeps a clipped piece strictly inside its bin, away from the felt neighbour's boundary.
  const binInset = binWidth * 1e-3;

  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const cand = closestPointOnSegment(ref, a.x, a.y, b.x, b.y);
    if (!bestAny || cand.dist < bestAny.dist) {
      bestAny = cand;
    }
    const dx = b.x - a.x;
    if (Math.abs(dx) <= EPS) {
      // Vertical piece: one x, so it lies in one bin (midpoint bin, as before).
      const u = clamp01((a.x - poly.minX) / span);
      const bin = Math.min(POLYLINE_BINS - 1, Math.floor(u * POLYLINE_BINS));
      if ((mask & (1 << bin)) === 0) {
        if (!bestUnfelt || cand.dist < bestUnfelt.dist) {
          bestUnfelt = cand;
        }
      }
      continue;
    }
    // Clip this segment to the x-range of each unfelt bin; take the closest point on each piece.
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const minSegX = Math.min(a.x, b.x);
    const maxSegX = Math.max(a.x, b.x);
    for (let k = 0; k < POLYLINE_BINS; k += 1) {
      if ((mask & (1 << k)) !== 0) continue;
      const lo = poly.minX + k * binWidth + binInset;
      const hi = poly.minX + (k + 1) * binWidth - binInset;
      const xl = Math.max(lo, minSegX);
      const xh = Math.min(hi, maxSegX);
      if (xl > xh) continue;
      const t1 = (xl - a.x) / dx;
      const t2 = (xh - a.x) / dx;
      const tLo = clamp01(Math.min(t1, t2));
      const tHi = clamp01(Math.max(t1, t2));
      const proj = ((ref.x - a.x) * dx + (ref.y - a.y) * dy) / lenSq;
      const t = Math.min(tHi, Math.max(tLo, proj));
      const px = a.x + t * dx;
      const py = a.y + t * dy;
      const dist = Math.hypot(ref.x - px, ref.y - py);
      if (!bestUnfelt || dist < bestUnfelt.dist) {
        bestUnfelt = { pos: { x: px, y: py }, dist };
      }
    }
  }

  return bestUnfelt ?? bestAny!;
}

function distanceToBarRect(ref: NormPoint, bar: BarMeta): number {
  const cx = Math.max(bar.minX, Math.min(bar.maxX, ref.x));
  const cy = Math.max(bar.minY, Math.min(bar.maxY, ref.y));
  return distToSegmentXY(ref.x, ref.y, cx, cy, cx, cy);
}

/** Find the unfelt part closest to `pos` (defaults to canvas centre if `pos` is absent). */
export function nearestUnfelt(
  state: CoverageState,
  pos?: NormPoint | null,
): UnfeltPart | null {
  if (!state.available) return null;
  const ref: NormPoint =
    pos && isFiniteNum(pos.x) && isFiniteNum(pos.y) ? pos : DEFAULT_POS;

  let best: UnfeltPart | null = null;
  const consider = (cand: UnfeltPart): void => {
    if (!best || cand.distance < best.distance) {
      best = cand;
    }
  };

  for (const v of state.vertices) {
    if (state.feltVertices.has(v.id)) continue;
    consider({
      kind: 'vertex',
      id: v.id,
      name: coverageName(v.label, v.id),
      index: v.index,
      position: v.pos,
      distance: Math.hypot(ref.x - v.pos.x, ref.y - v.pos.y),
    });
  }

  for (const seg of state.segments) {
    const mask = creditedMask(state, seg, state.segmentMasks.get(seg.id) ?? 0);
    if (isSegmentFelt(seg, mask)) continue;
    const near = nearestSegmentPoint(seg, mask, ref);
    consider({
      kind: 'segment',
      id: seg.id,
      name: coverageName(seg.label, seg.id),
      index: seg.index,
      position: near.pos,
      distance: near.dist,
    });
  }

  for (const poly of state.polylines) {
    const mask = state.polylineMasks.get(poly.id) ?? 0;
    if (isPolylineFelt(poly, mask)) continue;
    const near = nearestPolylinePoint(poly, mask, ref);
    consider({
      kind: 'polyline',
      id: poly.id,
      name: coverageName(poly.label, poly.id),
      index: poly.index,
      position: near.pos,
      distance: near.dist,
    });
  }

  for (const bar of state.bars) {
    if (state.feltBars.has(bar.id)) continue;
    consider({
      kind: 'bar',
      id: bar.id,
      name: coverageName(bar.label, bar.id),
      index: bar.index,
      position: bar.center,
      distance: distanceToBarRect(ref, bar),
    });
  }

  return best;
}
