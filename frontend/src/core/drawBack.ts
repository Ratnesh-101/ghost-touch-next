/**
 * Draw It Back: compare a drawing from memory with the scene (pure core).
 * Position and uniform size are ignored; rotation up to DRAW_BACK.maxRotationDeg is tolerated.
 * Only big errors are reported; a poor match is 'unsure'.
 * Graphs compare peaks, troughs, start-to-end direction and overall shape.
 */
import type { DiagramScene } from './scene';
import { DEFAULT_LANDMARKS, findLandmarks, type LandmarkConfig } from './landmarks';
import { speakableName } from './speakable';

export interface Pt { x: number; y: number }
export type Stroke = readonly Pt[];
export type Direction = 'up' | 'down' | 'left' | 'right';
export type DrawBackError =
  | { type: 'cornerCount'; expected: number; got: number }
  | { type: 'misplacedCorner'; label: string | null; direction: Direction }
  | { type: 'peakCount'; expected: number; got: number }
  | { type: 'troughCount'; expected: number; got: number }
  | { type: 'direction'; direction: 'up' | 'down' } // the way the target goes, left to right
  | { type: 'mirrored'; axis: 'leftRight' | 'upDown' }
  | { type: 'turned' };
export type DrawBackVerdict =
  | { status: 'refused'; reason: 'unsupported' | 'inkMismatch' }
  | { status: 'empty' }
  | { status: 'unsure' }
  | { status: 'graded'; kind: 'polygon' | 'graph'; expected: number; got: number; errors: DrawBackError[] };
export interface DrawBackLine { key: string; params: Record<string, string> }

export const DRAW_BACK = {
  minInkPoints: 8,
  maxInkPoints: 5000,     // drawings longer than this are cut to the first 5000 points
  rdpEps: 0.06,           // fraction of the drawing's bbox diagonal
  clusterRadius: 0.12,    // fraction of the drawing's bbox diagonal
  collinearDeg: 160,      // target point with two neighbours this straight is not a corner
  maxCorners: 8,
  maxRotationDeg: 20,
  rotationStepDeg: 2.5,
  misplacedMin: 0.44,     // in units where the target's RMS radius is 1
  unsureRms: 0.3,
  leaveOneOutRms: 0.22,   // max RMS residual of the other n-1 corners (n >= 4) to accept a one-corner mistake
  leaveOneOutRatio: 1.42, // second-best corner's RMS must exceed best by this factor (n >= 4)
  leaveOneOutMinFloor: 0.035, // floor on best RMS when applying leaveOneOutRatio
  triAngleScaleDeg: 8,    // rotation scale (deg) for triangle leave-one-out scoring
  triResizeScale: 0.3,    // log-scale tolerance for triangle leave-one-out scoring
  triClearRatio: 1.75,    // second-best triangle option cost must exceed best by this factor
  triMaxCost: 3.3,        // max cost of the best triangle option to name a corner
  triMisplacedMin: 0.41,  // min displacement for a triangle corner (two-point fit amplifies hand slip)
  strongOrientGap: 0.075, // outlineGap below this is a clear mirrored/turned drawing before trying leave-one-out
  nearOutline: 0.045,     // ink this close to the whole outline (target diagonal = 1) is never criticised: 'unsure'
  errOutline: 0.048,      // misplaced-corner verdicts with outlineGap at or below this are 'unsure'
  farOutline: 0.07,       // ink this far from it is never praised: 'unsure'
  orientRatio: 0.6,       // transformed outlineGap must be below this fraction of the untransformed gap to explain it better
  orientMaxGap: 0.12,     // transformed outlineGap at or below this is named as mirrored/turned; larger is 'unsure'
  oddMaxGap: 0.07,        // a fit this close to an in-between turn (about 45 degrees, or mirrored and turned) is 'unsure'
  orientTie: 0.02,        // gaps within this of the best prefer leftRight, then upDown, then turned
  tapFrac: 0.05,         // a stroke smaller than this fraction of the largest stroke is a tap (TalkBack double-tap)
  trimMax: 0.45,          // a stroke end past a crossing by <= this fraction of its end segment is trimmed back to it
  trimAbs: 0.25,          // ... and by at most this, in bbox-diagonal units
  trimMinDeg: 25,         // only crossings at least this steep are corners
  trimSlack: 0.08,        // the crossed segment may stop this short of the crossing (bbox-diagonal units)
  bevelRadius: 0.18,     // two corners up to this far from where their outer sides meet are one, if ink reaches it:
  bevelInk: 0.8,         // ... ink within this fraction of the meeting point's distance from the cut (and coverTol)
  coverTol: 0.1,          // every target side must have ink within this of the matched corners' line (bbox-diagonal units)
  graphMinWidth: 0.25,    // drawing x-span / max(x-span, y-span)
  fitBox: 0.9,            // graphs are fitted uniformly into [0.05, 0.95]
  shapeSamples: 32,       // graph heights resampled at this many even x steps
  flatRatio: 0.25,        // a graph lower than this fraction of its width is not stretched further (noise)
  directionMin: 0.5,      // end-to-end rise over graph height; less than this has no clear direction
  shapeRms: 0.2,          // height difference (graph height = 1) above which the shape is 'unsure'
  bowMin: 0.08,           // RMS distance from the end-to-end chord (graph height = 1) at which a curve counts as bowed
  bowRatio: 0.5,          // a bowed target needs at least this share of its bow drawn, the same way; less is 'unsure'
  backtrackMax: 0.1,      // a stroke may go back this fraction of the width and still be a graph
  overlapMax: 0.15,       // two strokes may share this fraction of the width
} as const;
export const DRAW_LANDMARKS: LandmarkConfig = { ...DEFAULT_LANDMARKS, minProminence: 0.08 };

const finite = (p: Pt): boolean => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/** The single ink-witness guard. Absent field = grade. */
export function inkRefused(scene: DiagramScene): boolean {
  return (scene as { ink_check?: unknown }).ink_check === 'mismatch';
}

/** Target corners: points used by segments, minus straight-through points. */
export function polygonTarget(scene: DiagramScene): { pts: Pt[]; labels: (string | null)[]; edges: [number, number][] } | null {
  if (scene.kind !== 'geometry') return null;
  const points = (scene.points ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const segs = scene.segments ?? [];
  const nbrs = new Map<string, string[]>();
  for (const s of segs) {
    nbrs.set(s.a, [...(nbrs.get(s.a) ?? []), s.b]);
    nbrs.set(s.b, [...(nbrs.get(s.b) ?? []), s.a]);
  }
  const byId = new Map(points.map((p) => [p.id, p]));
  const corners = points.filter((p) => {
    if (segs.length > 0 && !nbrs.has(p.id)) return false;
    const n = nbrs.get(p.id) ?? [];
    if (n.length !== 2) return true;
    const a = byId.get(n[0]!), b = byId.get(n[1]!);
    if (!a || !b) return true;
    const ang = angleDeg({ x: a.x - p.x, y: a.y - p.y }, { x: b.x - p.x, y: b.y - p.y });
    return ang < DRAW_BACK.collinearDeg;
  });
  if (corners.length < 3 || corners.length > DRAW_BACK.maxCorners) return null;
  // Sides between corners, walking through straight-through points.
  const ci = new Map(corners.map((p, i) => [p.id, i]));
  const edges: [number, number][] = [];
  corners.forEach((p, i) => {
    const seen = new Set([p.id]), stack = [...(nbrs.get(p.id) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || !byId.has(id)) continue;
      seen.add(id);
      const j = ci.get(id);
      if (j === undefined) stack.push(...(nbrs.get(id) ?? []));
      else if (j > i) edges.push([i, j]);
    }
  });
  return { pts: corners.map((p) => ({ x: p.x, y: p.y })), labels: corners.map((p) => speakableName(p.label ?? undefined, p.id)), edges };
}

function angleDeg(u: Pt, v: Pt): number {
  const c = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

function bbox(pts: readonly Pt[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { minX, minY, w: maxX - minX, h: maxY - minY, diag: Math.hypot(maxX - minX, maxY - minY) };
}

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distToLine(p: Pt, a: Pt, b: Pt): number {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  return L > 0 ? Math.abs(cross({ x: b.x - a.x, y: b.y - a.y }, { x: p.x - a.x, y: p.y - a.y })) / L : Math.hypot(p.x - a.x, p.y - a.y);
}

const RDP_TIE = 1e-9; // in bbox-diagonal units

/** Ramer-Douglas-Peucker, iterative. Keeps both ends (a closed stroke keeps its start twice). */
export function rdp(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length < 3) return [...pts];
  const n = pts.length, xs = new Float64Array(n), ys = new Float64Array(n), ds = new Float64Array(n);
  for (let k = 0; k < n; k++) { xs[k] = pts[k]!.x; ys[k] = pts[k]!.y; }
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    const j = stack.pop()!, i = stack.pop()!;
    // Same arithmetic as distToSeg, inlined over typed arrays (a 5000-point zigzag is n^2/2 distance checks).
    const ax = xs[i]!, ay = ys[i]!, dx = xs[j]! - ax, dy = ys[j]! - ay, L = dx * dx + dy * dy;
    let best = -1;
    for (let k = i + 1; k < j; k++) {
      const px = xs[k]! - ax, py = ys[k]! - ay;
      const t = L === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / L));
      const ex = px - t * dx, ey = py - t * dy, d = Math.sqrt(ex * ex + ey * ey);
      ds[k] = d; if (d > best) best = d;
    }
    if (!(best > eps)) continue;
    // Near-equal distances are ties: take the first, so float noise from translate/scale cannot pick another vertex.
    let idx = i + 1;
    while (ds[idx]! < best - RDP_TIE) idx++;
    keep[idx] = 1; stack.push(i, idx, idx, j);
  }
  return pts.filter((_, k) => keep[k] === 1);
}

/** Finite points only; taps and tiny strokes (relative to the largest stroke) are dropped; first maxInkPoints kept. */
function cleanStrokes(strokes: readonly Stroke[]): Pt[][] {
  const fin = (Array.isArray(strokes) ? strokes : []).map((s) => (Array.isArray(s) ? s.filter(finite).map((p) => ({ x: p.x, y: p.y })) : []));
  const size = fin.map((s) => (s.length ? bbox(s).diag : 0));
  const ref = Math.max(0, ...size.filter(Number.isFinite));
  const out: Pt[][] = []; let budget = DRAW_BACK.maxInkPoints;
  fin.forEach((s, i) => {
    if (budget <= 0 || !(size[i]! > DRAW_BACK.tapFrac * ref)) return;
    const c = s.slice(0, budget);
    budget -= c.length;
    out.push(c);
  });
  return out;
}

const cross = (u: Pt, v: Pt): number => u.x * v.y - u.y * v.x;

/** Stroke ends that run past a steep crossing (overshot corner) are trimmed back to the crossing. */
function trimOvershoots(paths: Pt[][]): Pt[][] {
  const segs: { si: number; k: number; a: Pt; b: Pt }[] = [];
  paths.forEach((p, si) => { for (let k = 1; k < p.length; k++) segs.push({ si, k: k - 1, a: p[k - 1]!, b: p[k]! }); });
  // Uniform grid over each segment's box (the segment run on by trimSlack at both ends, as the crossing test
  // allows), so a tip only tests segments near it (2500 short strokes were 12.5M pair tests). The nearest
  // crossing (smallest t) wins, so test order cannot change the result.
  const G = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(segs.length)))), sl = DRAW_BACK.trimSlack;
  const len = new Float64Array(segs.length); // once per segment: a tip can test hundreds of them
  const box = segs.map((s, n) => {
    const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, E = (len[n] = Math.hypot(dx, dy)) || 1, ox = (sl * Math.abs(dx)) / E + 1e-9, oy = (sl * Math.abs(dy)) / E + 1e-9;
    return [Math.min(s.a.x, s.b.x) - ox, Math.min(s.a.y, s.b.y) - oy, Math.max(s.a.x, s.b.x) + ox, Math.max(s.a.y, s.b.y) + oy] as const;
  });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of box) { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); }
  const cw = (x1 - x0) / G || 1, ch = (y1 - y0) / G || 1;
  const cx = (x: number): number => Math.max(0, Math.min(G - 1, Math.floor((x - x0) / cw)));
  const cy = (y: number): number => Math.max(0, Math.min(G - 1, Math.floor((y - y0) / ch)));
  const grid: number[][] = Array.from({ length: G * G }, () => []);
  box.forEach((b, n) => {
    for (let gx = cx(b[0]); gx <= cx(b[2]); gx++) for (let gy = cy(b[1]); gy <= cy(b[3]); gy++) grid[gx * G + gy]!.push(n);
  });
  const seen = new Uint32Array(segs.length); let stamp = 0;
  const sinMin = Math.sin((DRAW_BACK.trimMinDeg * Math.PI) / 180);
  const tipFor = (si: number, k: number, adj: number, tip: Pt, next: Pt): Pt => {
    const d = { x: next.x - tip.x, y: next.y - tip.y }, L = Math.hypot(d.x, d.y);
    if (!(L > 0)) return tip;
    const tMax = Math.min(DRAW_BACK.trimMax, DRAW_BACK.trimAbs / L);
    // Any crossing lies on the ray tip + t*d, t in [0, tMax], inside some segment's grown box.
    const rx = tip.x + tMax * d.x, ry = tip.y + tMax * d.y;
    let best = Infinity; stamp++;
    for (let gx = cx(Math.min(tip.x, rx)); gx <= cx(Math.max(tip.x, rx)); gx++)
      for (let gy = cy(Math.min(tip.y, ry)); gy <= cy(Math.max(tip.y, ry)); gy++)
        for (const n of grid[gx * G + gy]!) {
          if (seen[n] === stamp) continue;
          seen[n] = stamp;
          const s = segs[n]!;
          if (s.si === si && (s.k === k || s.k === adj)) continue;
          const ex = s.b.x - s.a.x, ey = s.b.y - s.a.y, E = len[n]!, den = d.x * ey - d.y * ex;
          if (!(E > 0) || Math.abs(den) < sinMin * L * E) continue;
          const wx = s.a.x - tip.x, wy = s.a.y - tip.y;
          const t = (wx * ey - wy * ex) / den, u = (wx * d.y - wy * d.x) / den, slack = sl / E;
          if (t >= 0 && t <= tMax && u >= -slack && u <= 1 + slack && t < best) best = t;
        }
    return best === Infinity ? tip : { x: tip.x + best * d.x, y: tip.y + best * d.y };
  };
  return paths.map((p, si) => {
    if (p.length < 2) return p;
    const n = p.length, q = [...p];
    q[0] = tipFor(si, 0, 1, p[0]!, p[1]!);
    q[n - 1] = tipFor(si, n - 2, n - 3, p[n - 1]!, p[n - 2]!);
    return q;
  });
}

/** Corners of a drawing, in bbox-diagonal units (translation and scale invariant). */
export function drawnCorners(strokes: readonly Stroke[]): Pt[] {
  return drawing(strokes).corners;
}

const snap9 = (v: number): number => Math.round(v * 1e9) / 1e9;

/** Corners and ink of a drawing, both in bbox-diagonal units. */
function drawing(strokes: readonly Stroke[]): { corners: Pt[]; ink: Pt[][] } {
  const ss = cleanStrokes(strokes);
  const all = ss.flat();
  const b = bbox(all);
  if (all.length < DRAW_BACK.minInkPoints || !(b.diag > 0)) return { corners: [], ink: [] };
  const ink = ss.map((s) => s.map((p) => ({ x: snap9((p.x - b.minX) / b.diag), y: snap9((p.y - b.minY) / b.diag) })));
  const clusters: { sx: number; sy: number; n: number }[] = [];
  const paths: number[][] = []; // cluster index of each simplified vertex, per stroke
  for (const simple of trimOvershoots(ink.map((ns) => rdp(ns, DRAW_BACK.rdpEps)))) {
    const path: number[] = [];
    for (const v of simple) {
      let ci = clusters.findIndex((c) => Math.hypot(c.sx / c.n - v.x, c.sy / c.n - v.y) <= DRAW_BACK.clusterRadius);
      if (ci >= 0) { const c = clusters[ci]!; c.sx += v.x; c.sy += v.y; c.n++; } else { ci = clusters.length; clusters.push({ sx: v.x, sy: v.y, n: 1 }); }
      path.push(ci);
    }
    paths.push(path);
  }
  const pts = clusters.map((c) => ({ x: c.sx / c.n, y: c.sy / c.n }));
  const nbrs = pts.map(() => new Set<number>());
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, c = path[i]!;
    if (a !== c) { nbrs[a]!.add(c); nbrs[c]!.add(a); }
  }
  // Stroke ends are not corners when they only join a straight side (loop started mid-side, side drawn in two
  // strokes) or stop on a side already drawn (running past the start to close the loop).
  const isCorner = pts.map((p, i) => {
    const n = [...nbrs[i]!];
    // A wobble on a side is not a corner: it must turn sharply and stand off the line between its neighbours.
    if (n.length === 2) return angleDeg({ x: pts[n[0]!]!.x - p.x, y: pts[n[0]!]!.y - p.y }, { x: pts[n[1]!]!.x - p.x, y: pts[n[1]!]!.y - p.y }) < DRAW_BACK.collinearDeg
      && distToSeg(p, pts[n[0]!]!, pts[n[1]!]!) > DRAW_BACK.rdpEps;
    if (n.length === 1) return ![...nbrs[n[0]!]!].some((m) => m !== i && distToSeg(p, pts[n[0]!]!, pts[m]!) <= DRAW_BACK.clusterRadius);
    return true;
  });
  // One corner drawn as two (a shaky hand cuts it off): two corners joined by a side, both within clusterRadius
  // of where their outer sides meet (or within bevelRadius when the ink reaches that point), are one corner there.
  const pos = [...pts], gone = pts.map(() => false);
  pts.forEach((p, i) => {
    if (!isCorner[i] || gone[i] || nbrs[i]!.size !== 2) return;
    for (const j of nbrs[i]!) {
      if (j < i || !isCorner[j] || gone[j] || nbrs[j]!.size !== 2) continue;
      const a = [...nbrs[i]!].find((m) => m !== j), b = [...nbrs[j]!].find((m) => m !== i);
      if (a === undefined || b === undefined) continue;
      const q = pts[j]!, u = { x: p.x - pts[a]!.x, y: p.y - pts[a]!.y }, v = { x: q.x - pts[b]!.x, y: q.y - pts[b]!.y };
      const den = cross(u, v);
      if (Math.abs(den) < 1e-12) continue;
      const t = cross({ x: pts[b]!.x - pts[a]!.x, y: pts[b]!.y - pts[a]!.y }, v) / den;
      const x = { x: pts[a]!.x + t * u.x, y: pts[a]!.y + t * u.y };
      const far = Math.max(Math.hypot(x.x - p.x, x.y - p.y), Math.hypot(x.x - q.x, x.y - q.y));
      // A heavy wobble can cut the corner wider than clusterRadius; it is still one corner if the ink itself runs
      // well past the cut toward the meeting point. A drawn bevel's ink lies on the cut (distance ~ h from the
      // meeting point, h >= ~0.1 for sides >= 1/4 of the diagonal), so it is never closer than bevelInk * h.
      const h = distToLine(x, p, q);
      if (far <= DRAW_BACK.clusterRadius || (far <= DRAW_BACK.bevelRadius && inkNear(x, ink, Math.min(DRAW_BACK.coverTol, DRAW_BACK.bevelInk * h)))) {
        pos[i] = x; gone[j] = true; break;
      }
    }
  });
  return { corners: pos.filter((_, i) => isCorner[i] && !gone[i]), ink };
}

function inkNear(p: Pt, ink: Pt[][], tol: number): boolean {
  for (const s of ink) {
    if (s.length === 1 && Math.hypot(p.x - s[0]!.x, p.y - s[0]!.y) <= tol) return true;
    for (let i = 1; i < s.length; i++) if (distToSeg(p, s[i - 1]!, s[i]!) <= tol) return true;
  }
  return false;
}

/** True when ink runs along the whole line a-b (sampled at 10% steps). */
function covered(a: Pt, b: Pt, ink: Pt[][]): boolean {
  for (let k = 1; k < 10; k++) {
    const p = { x: a.x + (k / 10) * (b.x - a.x), y: a.y + (k / 10) * (b.y - a.y) };
    let near = false;
    for (const s of ink) {
      if (s.length === 1 && Math.hypot(p.x - s[0]!.x, p.y - s[0]!.y) <= DRAW_BACK.coverTol) near = true;
      for (let i = 1; i < s.length && !near; i++) if (distToSeg(p, s[i - 1]!, s[i]!) <= DRAW_BACK.coverTol) near = true;
      if (near) break;
    }
    if (!near) return false;
  }
  return true;
}

/** Centre on the centroid, divide by the RMS radius. */
function normSet(pts: readonly Pt[]): Pt[] | null {
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const r = Math.sqrt(pts.reduce((a, p) => a + (p.x - cx) ** 2 + (p.y - cy) ** 2, 0) / pts.length);
  return r > 0 ? pts.map((p) => ({ x: (p.x - cx) / r, y: (p.y - cy) / r })) : null;
}
const rot = (p: Pt, th: number): Pt => ({ x: p.x * Math.cos(th) - p.y * Math.sin(th), y: p.x * Math.sin(th) + p.y * Math.cos(th) });

/** Greedy nearest pairs (n <= 8). Returns match[targetIndex] = drawnIndex. */
function greedyMatch(t: Pt[], d: Pt[]): { match: number[]; cost: number } {
  const pairs: [number, number, number][] = [];
  t.forEach((a, i) => d.forEach((b, j) => pairs.push([(a.x - b.x) ** 2 + (a.y - b.y) ** 2, i, j])));
  pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const match = new Array<number>(t.length).fill(-1), used = new Set<number>(); let cost = 0;
  for (const [c, i, j] of pairs) if (match[i] === -1 && !used.has(j)) { match[i] = j; used.add(j); cost += c; }
  return { match, cost };
}

/** Similarity fit of d onto t (rotation clamped), returning mapped d, rotation, scale, and clamp flag. */
function procrustesFit(t: Pt[], d: Pt[]): { map: (p: Pt) => Pt; th: number; s: number; clamped: boolean } {
  const n = t.length;
  const ct = { x: t.reduce((a, p) => a + p.x, 0) / n, y: t.reduce((a, p) => a + p.y, 0) / n };
  const cd = { x: d.reduce((a, p) => a + p.x, 0) / n, y: d.reduce((a, p) => a + p.y, 0) / n };
  let A = 0, B = 0, S = 0;
  for (let i = 0; i < n; i++) {
    const tx = t[i]!.x - ct.x, ty = t[i]!.y - ct.y, dx = d[i]!.x - cd.x, dy = d[i]!.y - cd.y;
    A += tx * dx + ty * dy; B += dx * ty - dy * tx; S += dx * dx + dy * dy;
  }
  const max = (DRAW_BACK.maxRotationDeg * Math.PI) / 180;
  const rawTh = Math.atan2(B, A);
  const th = Math.max(-max, Math.min(max, rawTh));
  const clamped = Math.abs(rawTh) > max + 1e-9;
  const s = S > 0 ? Math.max(0, A * Math.cos(th) + B * Math.sin(th)) / S : 1;
  const cos = Math.cos(th), sin = Math.sin(th);
  return {
    map: (p) => { const x = p.x - cd.x, y = p.y - cd.y; return { x: ct.x + s * (x * cos - y * sin), y: ct.y + s * (x * sin + y * cos) }; },
    th,
    s,
    clamped,
  };
}

/** Cyclic order of polygon vertices from edges when a single cycle, else by angle around centroid. */
function polygonCycle(pts: readonly Pt[], edges: [number, number][]): number[] | null {
  const n = pts.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) { adj[a]!.push(b); adj[b]!.push(a); }
  if (adj.every((a) => a.length === 2)) {
    const order = [0];
    let prev = -1, cur = 0;
    while (order.length < n) {
      const nxt = adj[cur]!.find((x) => x !== prev);
      if (nxt === undefined || nxt === 0) break;
      order.push(nxt);
      prev = cur; cur = nxt;
    }
    if (order.length === n) return order;
  }
  return null;
}

function angleOrder(pts: readonly Pt[]): number[] {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p.x, 0) / n;
  const cy = pts.reduce((s, p) => s + p.y, 0) / n;
  return pts.map((p, i) => [Math.atan2(p.y - cy, p.x - cx), i] as const)
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
}

function directionOf(v: Pt): Direction {
  return Math.abs(v.x) >= Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
}

function prepareOutlineInk(strokes: readonly Stroke[]): { xs: Float64Array; ys: Float64Array; starts: number[]; ib: ReturnType<typeof bbox> } {
  const full = cleanStrokes(strokes), ib = bbox(full.flat());
  // About 300 points are enough to measure a gap, and keep a very long drawing quick.
  const step = Math.ceil(full.reduce((n, st) => n + st.length, 0) / 300);
  const clean = full.map((st) => st.filter((_, i) => i % step === 0 || i === st.length - 1));
  let total = 0;
  for (const st of clean) total += st.length;
  const xs = new Float64Array(total), ys = new Float64Array(total);
  const starts: number[] = [];
  let idx = 0;
  for (const st of clean) {
    starts.push(idx);
    for (const p of st) { xs[idx] = p.x; ys[idx] = p.y; idx++; }
  }
  starts.push(idx);
  return { xs, ys, starts, ib };
}

function distSqToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

function outlineGapClean(
  pts: Pt[],
  edges: [number, number][],
  prep: { xs: Float64Array; ys: Float64Array; starts: number[]; ib: ReturnType<typeof bbox> },
): number {
  const tb = bbox(pts), { xs, ys, starts, ib } = prep, m = xs.length;
  if (!(tb.diag > 0) || !(ib.diag > 0) || m === 0) return Infinity;
  const es = edges.length, M = es * 16;
  const sx = new Float64Array(M), sy = new Float64Array(M);
  const lax = new Float64Array(es), lay = new Float64Array(es), lbx = new Float64Array(es), lby = new Float64Array(es);
  let ctx = 0, cty = 0;
  for (let e = 0; e < es; e++) {
    const [i, j] = edges[e]!, a = pts[i]!, b = pts[j]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    lax[e] = a.x - 0.3 * dx; lay[e] = a.y - 0.3 * dy;
    lbx[e] = a.x + 1.3 * dx; lby[e] = a.y + 1.3 * dy;
    for (let q = 0; q < 16; q++) {
      const t = q / 16, x = a.x + t * dx, y = a.y + t * dy;
      sx[e * 16 + q] = x; sy[e * 16 + q] = y;
      ctx += x; cty += y;
    }
  }
  ctx /= M; cty /= M;

  const k = tb.diag / ib.diag;
  const tcx = tb.minX + tb.w / 2, tcy = tb.minY + tb.h / 2;
  const icx = ib.minX + ib.w / 2, icy = ib.minY + ib.h / 2;
  const ix = new Float64Array(m), iy = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    ix[i] = tcx + (xs[i]! - icx) * k;
    iy[i] = tcy + (ys[i]! - icy) * k;
  }

  const nearX = new Float64Array(M), nearY = new Float64Array(M);
  const maxRot = (DRAW_BACK.maxRotationDeg * Math.PI) / 180;
  for (let pass = 0; pass < 6; pass++) {
    let cdx = 0, cdy = 0;
    for (let q = 0; q < M; q++) {
      const qx = sx[q]!, qy = sy[q]!;
      let ax = ix[0]!, ay = iy[0]!, best = Math.hypot(ax - qx, ay - qy), lim = best * best * (1 + 1e-9);
      for (let i = 1; i < m; i++) {
        const px = ix[i]!, py = iy[i]!, dx = px - qx, dy = py - qy;
        if (dx * dx + dy * dy > lim) continue;
        const d = Math.hypot(dx, dy);
        if (d < best) { ax = px; ay = py; best = d; lim = d * d * (1 + 1e-9); }
      }
      nearX[q] = ax; nearY[q] = ay;
      cdx += ax; cdy += ay;
    }
    cdx /= M; cdy /= M;
    let A = 0, B = 0, S = 0;
    for (let q = 0; q < M; q++) {
      const tx = sx[q]! - ctx, ty = sy[q]! - cty, dx = nearX[q]! - cdx, dy = nearY[q]! - cdy;
      A += tx * dx + ty * dy; B += dx * ty - dy * tx; S += dx * dx + dy * dy;
    }
    const th = Math.max(-maxRot, Math.min(maxRot, Math.atan2(B, A)));
    const cos = Math.cos(th), sin = Math.sin(th);
    const s = S > 0 ? Math.max(0, A * cos + B * sin) / S : 1;
    for (let i = 0; i < m; i++) {
      const x = ix[i]! - cdx, y = iy[i]! - cdy;
      ix[i] = ctx + s * (x * cos - y * sin);
      iy[i] = cty + s * (x * sin + y * cos);
    }
  }

  let gapSq = 0;
  for (let q = 0; q < M; q++) {
    const qx = sx[q]!, qy = sy[q]!;
    let dSq = Infinity;
    for (let s = 0; s < starts.length - 1; s++) {
      for (let i = starts[s]! + 1; i < starts[s + 1]!; i++) {
        const d = distSqToSeg(qx, qy, ix[i - 1]!, iy[i - 1]!, ix[i]!, iy[i]!);
        if (d < dSq) dSq = d;
      }
    }
    if (dSq > gapSq) gapSq = dSq;
  }
  for (let i = 0; i < m; i++) {
    const px = ix[i]!, py = iy[i]!;
    let dSq = Infinity;
    for (let e = 0; e < es; e++) {
      const d = distSqToSeg(px, py, lax[e]!, lay[e]!, lbx[e]!, lby[e]!);
      if (d < dSq) dSq = d;
    }
    if (dSq > gapSq) gapSq = dSq;
  }
  return Math.sqrt(gapSq) / tb.diag;
}

/**
 * How far a drawing is from the whole target outline, as a fraction of the target's diagonal, after fitting the ink
 * to it (shift, size, rotation up to maxRotationDeg). Both ways: outline without ink, and ink off every side
 * (sides extended, so running past a corner costs nothing).
 */
function outlineGap(pts: Pt[], edges: [number, number][], strokes: readonly Stroke[]): number {
  return outlineGapClean(pts, edges, prepareOutlineInk(strokes));
}

/** A verdict close to the line is not given: no error for a near-perfect outline, no praise for a far one. */
function doubt(v: DrawBackVerdict, target: { pts: Pt[]; edges: [number, number][] }, strokes: readonly Stroke[], knownGap?: number): DrawBackVerdict {
  if (v.status !== 'graded') return v;
  if (v.errors.some((e) => e.type === 'mirrored' || e.type === 'turned')) return v;
  const gap = knownGap ?? outlineGap(target.pts, target.edges, strokes);
  const errLim = v.errors.some((e) => e.type === 'cornerCount') ? DRAW_BACK.farOutline : DRAW_BACK.errOutline;
  return (v.errors.length ? gap <= errLim : gap > DRAW_BACK.farOutline) ? { status: 'unsure' } : v;
}

/** Check if the drawing matches a flipped or turned version of the target much better than the untransformed one. */
function orientationVerdict(
  target: { pts: Pt[]; edges: [number, number][] },
  strokes: readonly Stroke[],
  got: number,
): { verdict: DrawBackVerdict | null; baseGap: number; bestGap: number; isOdd: boolean } {
  const prep = prepareOutlineInk(strokes);
  const baseGap = outlineGapClean(target.pts, target.edges, prep);
  if (!(baseGap > DRAW_BACK.nearOutline)) return { verdict: null, baseGap, bestGap: Infinity, isOdd: false };
  const gapOf = (fn: (p: Pt) => Pt): number => outlineGapClean(target.pts.map(fn), target.edges, prep);
  const lr = gapOf((p) => ({ x: -p.x, y: p.y }));
  const ud = gapOf((p) => ({ x: p.x, y: -p.y }));
  const turned = Math.min(
    gapOf((p) => ({ x: -p.x, y: -p.y })),
    gapOf((p) => ({ x: -p.y, y: p.x })),
    gapOf((p) => ({ x: p.y, y: -p.x })),
  );
  const best = Math.min(lr, ud, turned);
  const sameCount = got === target.pts.length;
  // Close enough to praise, but a flipped or turned outline fits much better: no praise, and no claim either.
  if (baseGap <= DRAW_BACK.farOutline) return { verdict: sameCount && best < DRAW_BACK.orientRatio * baseGap ? { status: 'unsure' } : null, baseGap, bestGap: best, isOdd: false };
  // In between (turned by about 45 degrees, or mirrored and turned as well) none of the three lines is true.
  // Only looked for when none of the three fits closely; then the answer is 'unsure', never one blamed corner.
  if (sameCount && best > DRAW_BACK.nearOutline) {
    let odd = Infinity;
    for (let k = 1; k < 8; k++) {
      const th = (k * Math.PI) / 4;
      if (k % 2) odd = Math.min(odd, gapOf((p) => rot(p, th)));
      if (k !== 4) odd = Math.min(odd, gapOf((p) => rot({ x: -p.x, y: p.y }, th)));
    }
    if (odd <= DRAW_BACK.oddMaxGap && odd < DRAW_BACK.orientRatio * Math.min(best, baseGap)) return { verdict: { status: 'unsure' }, baseGap, bestGap: best, isOdd: true };
  }
  if (!(best < DRAW_BACK.orientRatio * baseGap)) return { verdict: null, baseGap, bestGap: best, isOdd: false };
  // A different number of corners is the bigger mistake unless the flipped or turned outline really fits.
  if (!sameCount && best > DRAW_BACK.farOutline) return { verdict: null, baseGap, bestGap: best, isOdd: false };
  if (best > DRAW_BACK.orientMaxGap) return { verdict: { status: 'unsure' }, baseGap, bestGap: best, isOdd: false };
  const candidates: [number, DrawBackError][] = [
    [lr, { type: 'mirrored', axis: 'leftRight' }],
    [ud, { type: 'mirrored', axis: 'upDown' }],
    [turned, { type: 'turned' }],
  ];
  const [, error] = candidates.find(([g]) => g <= best + DRAW_BACK.orientTie) ?? candidates[0]!;
  return { verdict: { status: 'graded', kind: 'polygon', expected: target.pts.length, got, errors: [error] }, baseGap, bestGap: best, isOdd: false };
}

function gradePolygon(target: { pts: Pt[]; labels: (string | null)[]; edges: [number, number][] }, strokes: readonly Stroke[]): DrawBackVerdict {
  const { corners: drawn, ink } = drawing(strokes);
  if (drawn.length === 0) return { status: 'empty' };
  const expected = target.pts.length, got = drawn.length;
  if (got < 3 || got > 2 * expected + 2) return { status: 'unsure' };
  const { verdict: orient, baseGap, bestGap, isOdd } = orientationVerdict(target, strokes, got);
  const finish = (v: DrawBackVerdict): DrawBackVerdict => doubt(v, target, strokes, baseGap);
  if (got !== expected) {
    if (orient) return orient;
    return finish({ status: 'graded', kind: 'polygon', expected, got, errors: [{ type: 'cornerCount', expected, got }] });
  }
  const strongGap = expected === 3 ? DRAW_BACK.strongOrientGap : 0.06;
  if (orient && (isOdd || bestGap <= strongGap)) return orient;
  const t = normSet(target.pts), d0 = normSet(drawn);
  if (!t || !d0) return orient ?? { status: 'unsure' };

  // Many corner orders ask about the same side, and each answer scans all the ink: remember it.
  const seenSides = new Map<number, boolean>();
  const drawnSide = (a: number, b: number): boolean => {
    const key = a * 64 + b;
    let hit = seenSides.get(key);
    if (hit === undefined) seenSides.set(key, (hit = covered(drawn[a]!, drawn[b]!, ink)));
    return hit;
  };

  // Build candidate alignments: cyclic orders (both directions) if target edges form a cycle, else greedy rotation search.
  const tCycle = polygonCycle(target.pts, target.edges);
  const perms: number[][] = [];
  if (tCycle) {
    const dOrder = angleOrder(drawn);
    const invT = new Array<number>(expected);
    tCycle.forEach((ti, pos) => { invT[ti] = pos; });
    for (const dir of [1, -1]) {
      for (let shift = 0; shift < expected; shift++) {
        const perm = new Array<number>(expected);
        for (let i = 0; i < expected; i++) {
          const pos = invT[i]!;
          perm[i] = dOrder[(shift + dir * pos + expected * 2) % expected]!;
        }
        if (target.edges.every(([i, j]) => drawnSide(perm[i]!, perm[j]!))) perms.push(perm);
      }
    }
  } else {
    const step = (DRAW_BACK.rotationStepDeg * Math.PI) / 180, max = (DRAW_BACK.maxRotationDeg * Math.PI) / 180;
    const seen = new Set<string>();
    const addPerm = (m: number[]) => {
      const key = m.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      if (target.edges.every(([i, j]) => drawnSide(m[i]!, m[j]!))) perms.push(m);
    };
    addPerm(greedyMatch(t, d0).match);
    for (let k = 1; k * step <= max + 1e-9; k++) for (const th of [k * step, -k * step]) {
      addPerm(greedyMatch(t, d0.map((p) => rot(p, th))).match);
    }
  }
  if (perms.length === 0) return orient ?? { status: 'unsure' };

  let bestFullRms = Infinity;
  const thScale = (DRAW_BACK.triAngleScaleDeg * Math.PI) / 180;
  type Cand = { k: number; rms: number; err: number; v: Pt; cost: number; clamped: boolean };
  const cands: Cand[] = [];

  for (const perm of perms) {
    const d = perm.map((j) => d0[j]!);
    const full = procrustesFit(t, d);
    const fullRms = Math.sqrt(t.reduce((a, p, i) => { const q = full.map(d[i]!); return a + (p.x - q.x) ** 2 + (p.y - q.y) ** 2; }, 0) / expected);
    if (fullRms < bestFullRms) bestFullRms = fullRms;

    for (let k = 0; k < expected; k++) {
      const tO: Pt[] = [], dO: Pt[] = [];
      for (let i = 0; i < expected; i++) if (i !== k) { tO.push(t[i]!); dO.push(d[i]!); }
      const fit = procrustesFit(tO, dO);
      const rms = Math.sqrt(tO.reduce((a, p, i) => { const q = fit.map(dO[i]!); return a + (p.x - q.x) ** 2 + (p.y - q.y) ** 2; }, 0) / tO.length);
      const qk = fit.map(d[k]!);
      const v = { x: t[k]!.x - qk.x, y: t[k]!.y - qk.y };
      const err = Math.hypot(v.x, v.y);
      const cost = expected === 3
        ? (fit.th / thScale) ** 2 + (Math.log(Math.max(1e-6, fit.s)) / DRAW_BACK.triResizeScale) ** 2 + (fit.clamped ? 10 : 0)
        : rms;
      cands.push({ k, rms, err, v, cost, clamped: fit.clamped });
    }
  }

  cands.sort((a, b) => a.cost - b.cost);
  const best = cands[0]!;
  const second = cands.find((c) => c.k !== best.k);
  const minErr = expected === 3 ? DRAW_BACK.triMisplacedMin : DRAW_BACK.misplacedMin;
  const clearMisplaced = !best.clamped && best.err >= minErr && (
    expected === 3
      ? best.cost <= DRAW_BACK.triMaxCost && (!second || second.cost >= DRAW_BACK.triClearRatio * Math.max(best.cost, 0.15))
      : best.rms <= DRAW_BACK.leaveOneOutRms && (!second || second.rms >= DRAW_BACK.leaveOneOutRatio * Math.max(best.rms, DRAW_BACK.leaveOneOutMinFloor))
  );

  const orientBeats = orient !== null && (expected === 3 ? best.cost > 2.6 : best.rms > 0.12);
  if (clearMisplaced && !orientBeats) {
    return finish({
      status: 'graded', kind: 'polygon', expected, got,
      errors: [{ type: 'misplacedCorner', label: target.labels[best.k] ?? null, direction: directionOf(best.v) }],
    });
  }

  if (orient) return orient;
  if (bestFullRms <= DRAW_BACK.unsureRms) return finish({ status: 'graded', kind: 'polygon', expected, got, errors: [] });
  return { status: 'unsure' };
}

const FIT_GRID = 1e9; // fitted coords are snapped to 1e-9, so float noise from translate/scale cannot cross a threshold

/** Fit point lists uniformly into [0.05, 0.95] (same transform for all lists). */
function fitUnit(lists: Pt[][]): Pt[][] {
  const b = bbox(lists.flat());
  const k = DRAW_BACK.fitBox / Math.max(b.w, b.h);
  const snap = (v: number): number => Math.round(v * FIT_GRID) / FIT_GRID;
  return lists.map((l) => l.map((p) => ({ x: snap(0.05 + (p.x - b.minX) * k), y: snap(0.05 + (p.y - b.minY) * k) })));
}
function extremaOf(lists: Pt[][]): { peaks: number; troughs: number } | null {
  const scene = { kind: 'function_graph', polylines: lists.filter((l) => l.length >= 2).map((l, i) => ({ id: `d${i}`, points: l.map((p) => [p.x, p.y] as [number, number]) })) } as DiagramScene;
  const lm = findLandmarks(scene, DRAW_LANDMARKS);
  return lm ? { peaks: lm.peaks.length, troughs: lm.troughs.length } : null;
}

/** True when the lists read as one y = f(x) curve: none doubles back and no two share much of the x range. */
function isFunctionOfX(lists: Pt[][]): boolean {
  const width = bbox(lists.flat()).w;
  const spans = lists.map((l) => bbox(l)).sort((a, b) => a.minX - b.minX);
  let right = -Infinity;
  for (const s of spans) {
    if (right - s.minX > DRAW_BACK.overlapMax * width) return false;
    right = Math.max(right, s.minX + s.w);
  }
  return lists.every((l) => {
    const way = l[l.length - 1]!.x < l[0]!.x ? -1 : 1;
    let far = -Infinity;
    return l.every((p) => { far = Math.max(far, way * p.x); return far - way * p.x <= DRAW_BACK.backtrackMax * width; });
  });
}

/** One curve drawn in several strokes, as one left-to-right line (a stroke end is not a peak or trough). */
function joinStrokes(lists: Pt[][]): Pt[][] {
  const out: Pt[] = [];
  const ltr = lists.map((l) => (l[l.length - 1]!.x < l[0]!.x ? [...l].reverse() : l));
  for (const l of ltr.sort((a, b) => a[0]!.x - b[0]!.x)) {
    const end = out.length ? out[out.length - 1]!.x : -Infinity;
    out.push(...l.filter((p) => p.x > end));
  }
  return [out];
}

/** How far the curve leaves the straight line between its own ends, at each sample. */
function bowOf(z: number[]): number[] {
  const n = z.length;
  return z.map((v, i) => v - (z[0]! + ((z[n - 1]! - z[0]!) * i) / (n - 1)));
}

/** True when the drawing is straight where the target bows, bows the other way, or bows where the target is straight. */
function bowDiffers(target: number[], drawn: number[]): boolean {
  const t = bowOf(target), d = bowOf(drawn);
  const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0) / a.length;
  const tt = dot(t, t);
  return Math.sqrt(tt) < DRAW_BACK.bowMin ? Math.sqrt(dot(d, d)) >= DRAW_BACK.bowMin : dot(d, t) < DRAW_BACK.bowRatio * tt;
}

/**
 * The curve's height at even x steps, normalised to its own box (position and stretch do not matter),
 * and its end-to-end rise in the same units (positive = up on screen).
 */
function profileOf(lists: Pt[][]): { z: number[]; rise: number } {
  const pts = lists.flat().sort((a, b) => a.x - b.x);
  const x0 = pts[0]!.x, width = pts[pts.length - 1]!.x - x0, n = DRAW_BACK.shapeSamples;
  let j = 1;
  const ys = Array.from({ length: n }, (_, i) => {
    const x = x0 + (width * i) / (n - 1);
    while (j < pts.length - 1 && pts[j]!.x < x) j++;
    const a = pts[j - 1]!, b = pts[j]!;
    const t = b.x > a.x ? Math.max(0, Math.min(1, (x - a.x) / (b.x - a.x))) : 0;
    return a.y + t * (b.y - a.y);
  });
  const height = Math.max(Math.max(...ys) - Math.min(...ys), DRAW_BACK.flatRatio * width) || 1;
  const mean = ys.reduce((a, y) => a + y, 0) / n;
  return { z: ys.map((y) => (y - mean) / height), rise: (ys[0]! - ys[n - 1]!) / height };
}

function gradeGraphTarget(tl: Pt[][], su: Pt[][]): DrawBackVerdict | null {
  const tu = fitUnit(tl), target = extremaOf(tu);
  if (target === null) return null;
  const drawn = extremaOf(tu.length === 1 && su.length > 1 && isFunctionOfX(su) ? joinStrokes(su) : su);
  if (drawn === null || drawn.peaks > 2 * target.peaks + 3 || drawn.troughs > 2 * target.troughs + 3) return { status: 'unsure' };
  // Several curves or a loop cannot be compared height by height, so they are never cleared.
  if (!isFunctionOfX(tu) || !isFunctionOfX(su)) return { status: 'unsure' };
  const t = profileOf(tu), d = profileOf(su);
  const expected = target.peaks, got = drawn.peaks, errors: DrawBackError[] = [];
  if (got !== expected) errors.push({ type: 'peakCount', expected, got });
  if (drawn.troughs !== target.troughs) errors.push({ type: 'troughCount', expected: target.troughs, got: drawn.troughs });
  const directed = Math.abs(t.rise) > DRAW_BACK.directionMin;
  const clear = Math.abs(d.rise) > DRAW_BACK.directionMin;
  if (directed && clear && Math.sign(t.rise) !== Math.sign(d.rise)) errors.push({ type: 'direction', direction: t.rise > 0 ? 'up' : 'down' });
  if (errors.length === 0) {
    const rms = Math.sqrt(t.z.reduce((a, z, i) => a + (z - d.z[i]!) ** 2, 0) / t.z.length);
    if ((directed && !clear) || rms > DRAW_BACK.shapeRms || bowDiffers(t.z, d.z)) return { status: 'unsure' };
  }
  return { status: 'graded', kind: 'graph', expected, got, errors };
}

function gradeGraph(scene: DiagramScene, strokes: readonly Stroke[]): DrawBackVerdict | null {
  const tl = (scene.polylines ?? []).map((pl) => (pl.points ?? []).map(([x, y]) => ({ x, y })).filter(finite)).filter((l) => l.length >= 2);
  if (tl.length === 0) return null;
  const tb = bbox(tl.flat());
  if (!(Math.max(tb.w, tb.h) > 0)) return null;
  const tu = fitUnit(tl);
  if (extremaOf(tu) === null) return null;
  const ss = cleanStrokes(strokes), all = ss.flat(), b = bbox(all);
  if (all.length < DRAW_BACK.minInkPoints || !(b.diag > 0)) return { status: 'empty' };
  if (b.w < DRAW_BACK.graphMinWidth * Math.max(b.w, b.h)) return { status: 'unsure' };
  const su = fitUnit(ss);
  const v = gradeGraphTarget(tl, su);
  if (v === null) return null;
  const isPraise = v.status === 'graded' && v.errors.length === 0;
  const hasDir = v.status === 'graded' && v.errors.some((e) => e.type === 'direction');
  if (!isPraise && !hasDir) {
    const mirrorChecks: readonly ['leftRight' | 'upDown', (p: Pt) => Pt][] = [
      ['leftRight', (p) => ({ x: -p.x, y: p.y })],
      ['upDown', (p) => ({ x: p.x, y: -p.y })],
    ];
    for (const [axis, fn] of mirrorChecks) {
      const mv = gradeGraphTarget(tl.map((l) => l.map(fn)), su);
      if (mv?.status === 'graded' && mv.errors.length === 0) {
        return {
          status: 'graded',
          kind: 'graph',
          expected: v.status === 'graded' ? v.expected : mv.expected,
          got: v.status === 'graded' ? v.got : mv.got,
          errors: [{ type: 'mirrored', axis }],
        };
      }
    }
  }
  return v;
}

export function gradeDrawing(scene: DiagramScene, strokes: readonly Stroke[], opts: { raw?: boolean } = {}): DrawBackVerdict {
  try {
    if (!scene || typeof scene !== 'object' || opts.raw) return { status: 'refused', reason: 'unsupported' };
    if (inkRefused(scene)) return { status: 'refused', reason: 'inkMismatch' };
    if (scene.kind === 'geometry') {
      const t = polygonTarget(scene);
      return t ? gradePolygon(t, strokes) : { status: 'refused', reason: 'unsupported' };
    }
    if (scene.kind === 'function_graph') return gradeGraph(scene, strokes) ?? { status: 'refused', reason: 'unsupported' };
    return { status: 'refused', reason: 'unsupported' };
  } catch {
    return { status: 'unsure' };
  }
}

/** True when Draw It Back can start on this scene (UI checks before blanking the canvas). */
export function canDrawBack(scene: DiagramScene, opts: { raw?: boolean } = {}): DrawBackVerdict | null {
  const v = gradeDrawing(scene, [], opts);
  return v.status === 'refused' ? v : null; // null = can start
}

/** Speech as i18n keys (DB-B formats with tf). `dir` is a Direction; the UI maps it to drawBack.dir.<dir>. */
export function drawBackLines(v: DrawBackVerdict): DrawBackLine[] {
  switch (v.status) {
    case 'refused': return [{ key: v.reason === 'inkMismatch' ? 'drawBack.refuseInk' : 'drawBack.unsupported', params: {} }];
    case 'empty': return [{ key: 'drawBack.empty', params: {} }];
    case 'unsure': return [{ key: 'drawBack.unsure', params: {} }];
    case 'graded': {
      const noun = v.kind === 'polygon' ? 'corners' : 'peaks';
      const out: DrawBackLine[] = [];
      for (const e of v.errors) {
        if (e.type === 'mirrored') return [{ key: e.axis === 'leftRight' ? 'drawBack.mirrorLeftRight' : 'drawBack.mirrorUpDown', params: {} }];
        if (e.type === 'turned') return [{ key: 'drawBack.turned', params: {} }];
        if (e.type === 'misplacedCorner') out.push(e.label ? { key: 'drawBack.misplaced', params: { name: e.label, dir: e.direction } } : { key: 'drawBack.misplacedUnnamed', params: { dir: e.direction } });
        else if (e.type === 'direction') out.push({ key: 'drawBack.direction', params: { dir: e.direction } });
        else out.push({ key: `drawBack.${e.type}`, params: { got: String(e.got), expected: String(e.expected) } });
      }
      if (v.errors.length === 0 || v.errors.every((e) => e.type === 'misplacedCorner'))
        out.unshift({ key: noun === 'corners' ? 'drawBack.cornersMatch' : 'drawBack.peaksMatch', params: { n: String(v.expected) } });
      if (v.errors.length === 0) out.push({ key: 'drawBack.noBigErrors', params: {} });
      return out;
    }
  }
}
