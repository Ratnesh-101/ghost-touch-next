# DB-A: Draw It Back, pure core (agy)

FILES: frontend/src/core/drawBack.ts, frontend/tests/drawBack.core.test.ts, frontend/tests/drawBack.prop.test.ts

Branch `draw-it-back` in . Edit ONLY the three files above (all new). Do not commit, push or switch branch. Never open `.env*`. No `.kiro/` edits, no new dependency, no change to any existing file or test. You may only edit files and run `cd frontend && npx tsc --noEmit` and `npm test`. DB-B (UI) runs in parallel and codes against the exact exports below: do not rename them.

## What it does
After exploring, the student redraws the diagram from memory. `gradeDrawing` compares the finger strokes with the scene and returns a verdict. Rules:
- Ignores position and uniform size, tolerates rotation up to 20 degrees, never allows a mirror.
- Reports only big errors: corner count, one clearly misplaced corner (with a direction), peak count for graphs.
- Says "unsure" when the match is poor, never guesses.
- Grades only `geometry` (3 to 8 corners) and `function_graph`. Raw Mode and other kinds give `refused/unsupported`.
- **Ink-witness guard (one check, do not add others):** the ink-witness branch will add `DiagramScene.ink_check?: 'match' | 'mismatch' | null`. If `ink_check === 'mismatch'` the verdict is `refused/inkMismatch`. A missing field, `null` or `'match'` grades as normal. Read it through a cast (the generated type does not have the field yet; never edit `scene.gen.ts`).
- Pure core rule: no React, `window`, `navigator`, `document`, audio or speech.

## Step 1: write failing tests first
Run `npm test` once before you write `drawBack.ts`. Both test files must fail because the import is missing. Then write the module.

### `tests/drawBack.core.test.ts` (unit tests, Vitest)
Helpers in the test file:
- `segStrokes(scene, k=1, dx=0, dy=0)`: one stroke per segment, made of points every 0.01 along the segment, mapped `p -> k*p + d`.
- `loopStroke(corners)`: one closed stroke A to B to C to A, densified the same way.

Use an inline right triangle like `public/samples/triangle.json` (A, B, C with labels, segments AB, BC, CA) and import `public/samples/sine.json` with `fs` or JSON import, the way other tests load samples. Cases:
1. Exact triangle, both as segment strokes and as one loop, in screen px (k=300, d=(40,90)): `{status:'graded', kind:'polygon', expected:3, got:3, errors:[]}`.
2. The same triangle rotated 10 degrees about its centroid gives no errors. Rotated 90 degrees gives a non-empty verdict that is not `graded` with `errors:[]`.
3. A square drawn as a triangle gives `errors:[{type:'cornerCount', expected:4, got:3}]`.
4. Triangle with corner C moved far (by 0.35 of the triangle's size, to the right) gives exactly one error, `{type:'misplacedCorner', label:'C', direction:'left'}`. The direction is where the corner should go.
5. A random scribble (seeded LCG, 300 points) gives `status 'unsure'`.
6. Fewer than 8 ink points, or every point identical, gives `{status:'empty'}`.
7. Exact `sine.json` polyline as one stroke, scaled: `{kind:'graph', expected:1, got:1, errors:[]}` (check `findLandmarks` on the sample first and use that count). Half a period drawn gives a `peakCount` error. A vertical line stroke gives `unsure`.
8. Guard: `{...triangle, ink_check:'mismatch'}` gives `{status:'refused', reason:'inkMismatch'}`. `ink_check` set to `'match'`, `null` or missing grades as normal. `bars.json` gives `refused/unsupported`, and so does `opts.raw = true`.
9. Collinear point: a triangle with a midpoint D on AB (segments AD, DB, BC, CA) expects 3 corners.
10. `drawBackLines` gives the keys listed below for each status.

### `tests/drawBack.prop.test.ts` (fast-check, `{ numRuns: 200 }` each, names contain "prop")
Generator: a convex polygon with n from 3 to 6 points. Use angles `2πi/n` plus jitter of ±0.25·(2π/n) and a radius from 0.25 to 0.4 around (0.5, 0.5). Filter to keep: every side ≥ 0.25 of the bbox diagonal, every interior angle ≤ 140°, convex. Build a geometry scene with ids P0.. and labels A, B, C...
- **P-DB1 (exact drawing gives no errors):** with any scale k in [50, 800] and offset in [-500, 500], `segStrokes` gives `graded` with `errors: []` and `got === expected === n`. For n ≤ 5 the same holds for `loopStroke`.
- **P-DB2 (exact graph gives no errors):** take `y = 0.5 - A sin(2π f x + φ)` with A in [0.15, 0.4], f in [0.5, 3] and 60 to 120 samples over x in [0.1, 0.9]. Drawing the same points, scaled and offset, gives `graded` with `errors: []`.
- **P-DB3 (translation and scale do not change the verdict):** take any drawing: the target strokes with every point moved by up to 0.15, plus an optional extra random stroke. Moving it by an offset in [-300, 300] and scaling it by k from {0.25, 0.5, 2, 4} gives `toEqual` the verdict of the untransformed drawing. Run this for polygons and for graphs.
- **P-DB4 (never throws):** any `fc.array(fc.array({x: fc.double(), y: fc.double()}))`, NaN and Infinity included, against triangle and sine returns one of the five statuses.

## Step 2: `frontend/src/core/drawBack.ts` (near-complete; keep the behaviour and the exports)
```ts
/**
 * Draw It Back: compare a drawing from memory with the scene (pure core).
 * Position and uniform size are ignored; rotation up to DRAW_BACK.maxRotationDeg is tolerated.
 * Only big errors are reported; a poor match is 'unsure'.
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
  | { type: 'peakCount'; expected: number; got: number };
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
  misplacedMin: 0.35,     // in units where the target's RMS radius is 1
  misplacedRatio: 1.6,
  unsureRms: 0.3,
  graphMinWidth: 0.25,    // drawing x-span / max(x-span, y-span)
  fitBox: 0.9,            // graphs are fitted uniformly into [0.05, 0.95]
} as const;
export const DRAW_LANDMARKS: LandmarkConfig = { ...DEFAULT_LANDMARKS, minProminence: 0.08 };

const finite = (p: Pt): boolean => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/** The single ink-witness guard. Absent field = grade. */
export function inkRefused(scene: DiagramScene): boolean {
  return (scene as { ink_check?: unknown }).ink_check === 'mismatch';
}

/** Target corners: points used by segments, minus straight-through points. */
export function polygonTarget(scene: DiagramScene): { pts: Pt[]; labels: (string | null)[] } | null {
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
  return { pts: corners.map((p) => ({ x: p.x, y: p.y })), labels: corners.map((p) => speakableName(p.label ?? undefined, p.id)) };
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

/** Ramer-Douglas-Peucker, iterative. Keeps both ends (a closed stroke keeps its start twice). */
export function rdp(pts: readonly Pt[], eps: number): Pt[] {
  if (pts.length < 3) return [...pts];
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let best = -1, idx = -1;
    for (let k = i + 1; k < j; k++) { const d = distToSeg(pts[k]!, pts[i]!, pts[j]!); if (d > best) { best = d; idx = k; } }
    if (idx > 0 && best > eps) { keep[idx] = true; stack.push([i, idx], [idx, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

function cleanStrokes(strokes: readonly Stroke[]): Pt[][] {
  const out: Pt[][] = []; let budget = DRAW_BACK.maxInkPoints;
  for (const s of Array.isArray(strokes) ? strokes : []) {
    if (!Array.isArray(s) || budget <= 0) continue;
    const c = s.filter(finite).slice(0, budget).map((p) => ({ x: p.x, y: p.y }));
    budget -= c.length;
    if (c.length > 0) out.push(c);
  }
  return out;
}

/** Corners of a drawing, in bbox-diagonal units (translation and scale invariant). */
export function drawnCorners(strokes: readonly Stroke[]): Pt[] {
  const ss = cleanStrokes(strokes);
  const all = ss.flat();
  const b = bbox(all);
  if (all.length < DRAW_BACK.minInkPoints || !(b.diag > 0)) return [];
  const clusters: { sx: number; sy: number; n: number }[] = [];
  for (const s of ss) {
    const ns = s.map((p) => ({ x: (p.x - b.minX) / b.diag, y: (p.y - b.minY) / b.diag }));
    for (const v of rdp(ns, DRAW_BACK.rdpEps)) {
      const c = clusters.find((c) => Math.hypot(c.sx / c.n - v.x, c.sy / c.n - v.y) <= DRAW_BACK.clusterRadius);
      if (c) { c.sx += v.x; c.sy += v.y; c.n++; } else clusters.push({ sx: v.x, sy: v.y, n: 1 });
    }
  }
  return clusters.map((c) => ({ x: c.sx / c.n, y: c.sy / c.n }));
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

/** Similarity fit of d onto t (rotation clamped), returns mapped d. */
function procrustes(t: Pt[], d: Pt[]): (p: Pt) => Pt {
  const n = t.length;
  const ct = { x: t.reduce((a, p) => a + p.x, 0) / n, y: t.reduce((a, p) => a + p.y, 0) / n };
  const cd = { x: d.reduce((a, p) => a + p.x, 0) / n, y: d.reduce((a, p) => a + p.y, 0) / n };
  let A = 0, B = 0, S = 0;
  for (let i = 0; i < n; i++) {
    const tx = t[i]!.x - ct.x, ty = t[i]!.y - ct.y, dx = d[i]!.x - cd.x, dy = d[i]!.y - cd.y;
    A += tx * dx + ty * dy; B += dx * ty - dy * tx; S += dx * dx + dy * dy;
  }
  const max = (DRAW_BACK.maxRotationDeg * Math.PI) / 180;
  const th = Math.max(-max, Math.min(max, Math.atan2(B, A)));
  const s = S > 0 ? Math.max(0, A * Math.cos(th) + B * Math.sin(th)) / S : 1;
  return (p) => { const r = rot({ x: p.x - cd.x, y: p.y - cd.y }, th); return { x: ct.x + s * r.x, y: ct.y + s * r.y }; };
}

function directionOf(v: Pt): Direction {
  return Math.abs(v.x) >= Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
}

function gradePolygon(target: { pts: Pt[]; labels: (string | null)[] }, strokes: readonly Stroke[]): DrawBackVerdict {
  const drawn = drawnCorners(strokes);
  if (drawn.length === 0) return { status: 'empty' };
  const expected = target.pts.length, got = drawn.length;
  if (got < 3 || got > 2 * expected + 2) return { status: 'unsure' };
  if (got !== expected) return { status: 'graded', kind: 'polygon', expected, got, errors: [{ type: 'cornerCount', expected, got }] };
  const t = normSet(target.pts), d0 = normSet(drawn);
  if (!t || !d0) return { status: 'unsure' };
  // Rotation search: 0, +s, -s, +2s, ... ; first strictly better cost wins (deterministic).
  let best = { th: 0, ...greedyMatch(t, d0) };
  const step = (DRAW_BACK.rotationStepDeg * Math.PI) / 180, max = (DRAW_BACK.maxRotationDeg * Math.PI) / 180;
  for (let k = 1; k * step <= max + 1e-9; k++) for (const th of [k * step, -k * step]) {
    const m = greedyMatch(t, d0.map((p) => rot(p, th)));
    if (m.cost < best.cost - 1e-12) best = { th, ...m };
  }
  const d = best.match.map((j) => d0[j]!); // d[i] pairs with t[i]
  const map = procrustes(t, d);
  const res = t.map((p, i) => { const q = map(d[i]!); return Math.hypot(p.x - q.x, p.y - q.y); });
  const order = res.map((r, i) => [r, i] as const).sort((a, b) => b[0] - a[0]);
  const [w, k] = order[0]!, s2 = order[1]![0];
  if (w >= DRAW_BACK.misplacedMin && w >= DRAW_BACK.misplacedRatio * s2) {
    const others = t.map((_, i) => i).filter((i) => i !== k);
    const map2 = procrustes(others.map((i) => t[i]!), others.map((i) => d[i]!));
    const rms = Math.sqrt(others.reduce((a, i) => { const q = map2(d[i]!); return a + (t[i]!.x - q.x) ** 2 + (t[i]!.y - q.y) ** 2; }, 0) / others.length);
    const qk = map2(d[k]!), v = { x: t[k]!.x - qk.x, y: t[k]!.y - qk.y };
    if (rms > DRAW_BACK.unsureRms) return { status: 'unsure' };
    if (Math.hypot(v.x, v.y) >= DRAW_BACK.misplacedMin)
      return { status: 'graded', kind: 'polygon', expected, got, errors: [{ type: 'misplacedCorner', label: target.labels[k] ?? null, direction: directionOf(v) }] };
  }
  const rmsAll = Math.sqrt(res.reduce((a, r) => a + r * r, 0) / res.length);
  if (rmsAll > DRAW_BACK.unsureRms) return { status: 'unsure' };
  return { status: 'graded', kind: 'polygon', expected, got, errors: [] };
}

/** Fit point lists uniformly into [0.05, 0.95] (same transform for all lists). */
function fitUnit(lists: Pt[][]): Pt[][] {
  const b = bbox(lists.flat());
  const k = DRAW_BACK.fitBox / Math.max(b.w, b.h);
  return lists.map((l) => l.map((p) => ({ x: 0.05 + (p.x - b.minX) * k, y: 0.05 + (p.y - b.minY) * k })));
}
function peaksOf(lists: Pt[][]): number | null {
  const scene = { kind: 'function_graph', polylines: lists.filter((l) => l.length >= 2).map((l, i) => ({ id: `d${i}`, points: l.map((p) => [p.x, p.y] as [number, number]) })) } as DiagramScene;
  return findLandmarks(scene, DRAW_LANDMARKS)?.peaks.length ?? null;
}

function gradeGraph(scene: DiagramScene, strokes: readonly Stroke[]): DrawBackVerdict | null {
  const tl = (scene.polylines ?? []).map((pl) => (pl.points ?? []).map(([x, y]) => ({ x, y })).filter(finite)).filter((l) => l.length >= 2);
  if (tl.length === 0) return null;
  const tb = bbox(tl.flat());
  if (!(Math.max(tb.w, tb.h) > 0)) return null;
  const expected = peaksOf(fitUnit(tl));
  if (expected === null) return null;
  const ss = cleanStrokes(strokes), all = ss.flat(), b = bbox(all);
  if (all.length < DRAW_BACK.minInkPoints || !(b.diag > 0)) return { status: 'empty' };
  if (b.w < DRAW_BACK.graphMinWidth * Math.max(b.w, b.h)) return { status: 'unsure' };
  const got = peaksOf(fitUnit(ss));
  if (got === null || got > 2 * expected + 3) return { status: 'unsure' };
  return { status: 'graded', kind: 'graph', expected, got, errors: got === expected ? [] : [{ type: 'peakCount', expected, got }] };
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
        if (e.type === 'misplacedCorner') out.push(e.label ? { key: 'drawBack.misplaced', params: { name: e.label, dir: e.direction } } : { key: 'drawBack.misplacedUnnamed', params: { dir: e.direction } });
        else out.push({ key: e.type === 'cornerCount' ? 'drawBack.cornerCount' : 'drawBack.peakCount', params: { got: String(e.got), expected: String(e.expected) } });
      }
      if (v.errors.length === 0 || v.errors.every((e) => e.type === 'misplacedCorner'))
        out.unshift({ key: noun === 'corners' ? 'drawBack.cornersMatch' : 'drawBack.peaksMatch', params: { n: String(v.expected) } });
      if (v.errors.length === 0) out.push({ key: 'drawBack.noBigErrors', params: {} });
      return out;
    }
  }
}
```
Notes:
- If a test in Step 1 fails because a threshold is slightly off (for example the rotated-90 case or the 0.35 misplaced case), change only the **test geometry** or the `DRAW_BACK` constants, and write the change in your report. Never loosen P-DB1 to P-DB4.
- `p.label ?? undefined`: if tsc complains that the label is `string | undefined` already, pass `p.label`.
- Done when: tsc is clean, the new tests pass, and the full `npm test` is as green as before. Report: the pass counts, any constant you changed and why, and any `it.fails` (there should be none).

## Runner note
Edit only the files on the FILES line plus docs/handoffs/DB-A-report.md. Do not open any env file. Do not commit. Do not run builds.
