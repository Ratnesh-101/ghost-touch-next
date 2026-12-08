/**
 * Sound Sketch ("Hear the shape"): a pure timeline builder for a short audio overview of a whole
 * diagram. Scene in, plain-data events out; the screen plays them through the audio driver
 * (`setGuideTone`, `playClick`) and speaks the summary. Pure: no DOM, React, drivers or i18n.
 *
 * What is heard:
 * - A tone sweeps left to right. Stereo pan follows x (`2x - 1`), pitch follows y (`pitchForY`,
 *   higher on screen = higher pitch). Time is linear in x, so equal widths take equal time.
 * - geometry: a single tone cannot sound two heights at once, so the outline is traced in two
 *   passes. Pass 1 goes left to right along the TOP of the drawing (the highest line at each x).
 *   If the shape is closed (somewhere inside its width the lowest line is clearly below the
 *   highest), pass 2 comes back right to left along the BOTTOM. Together that is one trip around
 *   the outline, starting at its leftmost point. Lines strictly inside the outline are not heard.
 *   Each corner clicks once, at its own pan, on the pass whose line it lies nearest. A vertical
 *   side at the left or right end of a closed outline is heard as a short glide (`glideMs`) at that
 *   pan, down after pass 1 and up after pass 2, so it is not skipped in 0 ms. A vertical line
 *   inside the width is still a jump. Geometry drawn only as polylines (no points) gives a count
 *   of curves, not "0 corners".
 * - function_graph: each curve is swept left to right in turn, leftmost curve first, with a short
 *   silence between curves. A curve with no width (a vertical line) is skipped when another curve
 *   has width. No clicks.
 * - bar_chart: one sweep left to right; over a bar the tone is the pitch of its top, silence in the
 *   gaps; each bar top clicks once at the bar's centre. Each bar's edges and centre are sampled as
 *   well as the time grid, so a bar narrower than one grid step is still heard (briefly).
 * - unknown kind or Raw Mode: unavailable (a sweep of rough edges would suggest a shape that may
 *   not be there).
 *
 * The summary is data (`corners`, `bars`, `peaks`, `curves`); the caller words it. Peaks are given
 * only when `findLandmarks` is confident about them; otherwise the number of curves is given.
 *
 * Every number in SKETCH is a proposal, not phone-tested. None is a haptic value: Sound Sketch
 * never vibrates.
 */

import { findLandmarks } from './landmarks';
import { pitchForY } from './pitch';
import { DEFAULT_PROXIMITY, PROXIMITY_GAIN_FAR } from './proximity';
import type { DiagramScene } from './scene';

export interface SketchConfig {
  /** Quiet lead-in before the first tone, ms (lets a resumed audio context settle). */
  leadMs: number;
  /** Length of the whole sweep, ms. */
  sweepMs: number;
  /** Tone update step, ms. */
  stepMs: number;
  /** Silence between the end of the tone and the summary, ms. */
  summaryGapMs: number;
  /** Silence between two curves of a graph, ms (shrunk when there are many curves). */
  curveGapMs: number;
  /** A vertical side at either end of a closed outline is a glide of this length, ms. */
  glideMs: number;
  /** A geometry outline is closed when its bottom is this far (normalised) below its top somewhere inside. */
  closedEps: number;
  /** Narrower drawings (normalised width) cannot be swept left to right: unavailable. */
  minSpan: number;
  /** Corner / bar-top click: the near-line click cue's closest pitch and its far loudness. */
  clickHz: number;
  clickGain: number;
}

/** Proposed values, not phone-tested. */
export const SKETCH: SketchConfig = {
  leadMs: 200,
  sweepMs: 3600,
  stepMs: 40,
  summaryGapMs: 250,
  curveGapMs: 150,
  glideMs: 200,
  closedEps: 0.02,
  minSpan: 0.02,
  clickHz: DEFAULT_PROXIMITY.hiHz,
  clickGain: PROXIMITY_GAIN_FAR,
};

/** Upper bound on the time of any event, ms. */
export const SKETCH_MAX_MS = SKETCH.leadMs + SKETCH.sweepMs + SKETCH.summaryGapMs;

export type SketchEvent =
  | { t: number; kind: 'tone'; hz: number; pan: number }
  | { t: number; kind: 'silence' }
  | { t: number; kind: 'click'; pan: number }
  | { t: number; kind: 'summary' };

export type SketchSummary =
  | { kind: 'corners'; n: number }
  | { kind: 'bars'; n: number }
  | { kind: 'peaks'; n: number }
  | { kind: 'curves'; n: number };

export type Sketch =
  | { status: 'ok'; events: SketchEvent[]; durationMs: number; summary: SketchSummary }
  | { status: 'unavailable' };

interface XY {
  x: number;
  y: number;
}
type Edge = readonly [XY, XY];

/** One left-to-right (or right-to-left) stretch of the sweep, or a fixed-time vertical glide. */
interface Pass {
  from: number;
  to: number;
  yAt: (x: number) => number | null;
  /** x positions that click during this pass. */
  clicks: number[];
  /** x positions sampled as well as the time grid (bar edges, corners). */
  extra: number[];
  /** A vertical glide at x = from (= to), from y0 to y1, lasting SKETCH.glideMs. */
  glide?: { y0: number; y1: number };
}

const UNAVAILABLE: Sketch = { status: 'unavailable' };
const VERTICAL_EPS = 1e-9;

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
function xy(x: unknown, y: unknown): XY | null {
  return isNum(x) && isNum(y) ? { x: clamp01(x), y: clamp01(y) } : null;
}
function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}
function panOf(x: number): number {
  return Math.max(-1, Math.min(1, 2 * x - 1));
}

/** The y values of every edge at x: interpolated, plus both ends of a vertical edge standing at x. */
function ysAt(edges: readonly Edge[], x: number): number[] {
  const out: number[] = [];
  for (const [a, b] of edges) {
    const dx = b.x - a.x;
    if (Math.abs(dx) <= VERTICAL_EPS) {
      if (Math.abs(a.x - x) <= VERTICAL_EPS) out.push(a.y, b.y);
      continue;
    }
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    if (x < lo || x > hi) continue;
    out.push(a.y + ((x - a.x) / dx) * (b.y - a.y));
  }
  return out;
}

function topAt(edges: readonly Edge[], x: number): number | null {
  const ys = ysAt(edges, x);
  return ys.length === 0 ? null : Math.min(...ys);
}
function bottomAt(edges: readonly Edge[], x: number): number | null {
  const ys = ysAt(edges, x);
  return ys.length === 0 ? null : Math.max(...ys);
}

function geometryPasses(scene: DiagramScene): { passes: Pass[]; corners: number; curves: number } | null {
  const byId = new Map<string, XY>();
  const corners: XY[] = [];
  for (const p of arr<{ id?: unknown; x?: unknown; y?: unknown }>(scene.points)) {
    const q = p && typeof p === 'object' ? xy(p.x, p.y) : null;
    if (!q) continue;
    corners.push(q);
    if (typeof p.id === 'string') byId.set(p.id, q);
  }
  const edges: Edge[] = [];
  for (const s of arr<{ a?: unknown; b?: unknown }>(scene.segments)) {
    if (!s || typeof s !== 'object') continue;
    const a = typeof s.a === 'string' ? byId.get(s.a) : undefined;
    const b = typeof s.b === 'string' ? byId.get(s.b) : undefined;
    if (a && b) edges.push([a, b]);
  }
  let curves = 0;
  for (const pl of arr<{ points?: unknown }>(scene.polylines)) {
    const pts = arr<unknown>(pl && typeof pl === 'object' ? pl.points : undefined)
      .map((p) => (Array.isArray(p) ? xy(p[0], p[1]) : null))
      .filter((p): p is XY => p !== null);
    if (pts.length >= 2) curves += 1;
    for (let i = 1; i < pts.length; i++) edges.push([pts[i - 1]!, pts[i]!]);
  }
  if (edges.length === 0) return null;

  const xs = [...edges.flatMap(([a, b]) => [a.x, b.x]), ...corners.map((c) => c.x)];
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);

  // Closed when, strictly inside the width, the bottom line is clearly below the top line somewhere.
  const N = 64;
  let closed = false;
  for (let k = 0; k < N && !closed; k++) {
    const x = minX + ((maxX - minX) * (k + 0.5)) / N;
    const top = topAt(edges, x);
    const bottom = bottomAt(edges, x);
    if (top !== null && bottom !== null && bottom - top > SKETCH.closedEps) closed = true;
  }

  const topClicks: number[] = [];
  const bottomClicks: number[] = [];
  for (const c of corners) {
    const top = topAt(edges, c.x);
    const bottom = bottomAt(edges, c.x);
    const onBottom =
      closed && top !== null && bottom !== null && Math.abs(c.y - bottom) < Math.abs(c.y - top);
    (onBottom ? bottomClicks : topClicks).push(c.x);
  }

  const cornerXs = corners.map((c) => c.x);
  const glideAt = (x: number, down: boolean): Pass | null => {
    const top = topAt(edges, x);
    const bottom = bottomAt(edges, x);
    if (top === null || bottom === null || bottom - top <= SKETCH.closedEps) return null;
    const y0 = down ? top : bottom;
    const y1 = down ? bottom : top;
    return { from: x, to: x, yAt: () => null, clicks: [], extra: [], glide: { y0, y1 } };
  };
  const passes: Pass[] = [
    { from: minX, to: maxX, yAt: (x) => topAt(edges, x), clicks: topClicks, extra: cornerXs },
  ];
  if (closed) {
    const down = glideAt(maxX, true);
    if (down) passes.push(down);
    passes.push({ from: maxX, to: minX, yAt: (x) => bottomAt(edges, x), clicks: bottomClicks, extra: cornerXs });
    const up = glideAt(minX, false);
    if (up) passes.push(up);
  }
  return { passes, corners: corners.length, curves };
}

function graphPasses(scene: DiagramScene): Pass[] {
  const passes: Pass[] = [];
  for (const pl of arr<{ points?: unknown }>(scene.polylines)) {
    const pts = arr<unknown>(pl && typeof pl === 'object' ? pl.points : undefined)
      .map((p) => (Array.isArray(p) ? xy(p[0], p[1]) : null))
      .filter((p): p is XY => p !== null);
    if (pts.length < 2) continue;
    const edges: Edge[] = [];
    for (let i = 1; i < pts.length; i++) edges.push([pts[i - 1]!, pts[i]!]);
    const xs = pts.map((p) => p.x);
    // The curve's own height at x: the first edge (in drawing order) that covers x.
    const yAt = (x: number): number | null => {
      for (const e of edges) {
        const ys = ysAt([e], x);
        if (ys.length > 0) return ys[0]!;
      }
      return null;
    };
    passes.push({ from: Math.min(...xs), to: Math.max(...xs), yAt, clicks: [], extra: [] });
  }
  // Leftmost curve first; a curve with no width is dropped when another curve has width.
  passes.sort((a, b) => a.from - b.from);
  const wide = passes.filter((p) => p.to - p.from > VERTICAL_EPS);
  return wide.length > 0 ? wide : passes;
}

function barPass(scene: DiagramScene): { pass: Pass; bars: number } | null {
  const bars: Array<{ lo: number; hi: number; top: number }> = [];
  for (const b of arr<{ x0?: unknown; x1?: unknown; y_top?: unknown }>(scene.bars)) {
    if (!b || typeof b !== 'object' || !isNum(b.x0) || !isNum(b.x1) || !isNum(b.y_top)) continue;
    const a = clamp01(b.x0);
    const c = clamp01(b.x1);
    bars.push({ lo: Math.min(a, c), hi: Math.max(a, c), top: clamp01(b.y_top) });
  }
  if (bars.length === 0) return null;
  bars.sort((p, q) => p.lo - q.lo);
  const yAt = (x: number): number | null => {
    const hit = bars.find((b) => x >= b.lo && x <= b.hi);
    return hit ? hit.top : null;
  };
  const pass: Pass = {
    from: Math.min(...bars.map((b) => b.lo)),
    to: Math.max(...bars.map((b) => b.hi)),
    yAt,
    clicks: bars.map((b) => (b.lo + b.hi) / 2),
    extra: bars.flatMap((b) => [b.lo, (b.lo + b.hi) / 2, b.hi]),
  };
  return { pass, bars: bars.length };
}

/** Lay the passes out in time and sample the tone. */
function schedule(passes: readonly Pass[], gapMs: number): SketchEvent[] | null {
  const widths = passes.map((p) => (p.glide ? 0 : Math.abs(p.to - p.from)));
  const total = widths.reduce((sum, w) => sum + w, 0);
  if (passes.length === 0 || !(total >= SKETCH.minSpan)) return null;
  const gaps = passes.length > 1 ? Math.min(gapMs, (0.25 * SKETCH.sweepMs) / (passes.length - 1)) : 0;
  const glideTotal = passes.filter((p) => p.glide).length * SKETCH.glideMs;
  const avail = SKETCH.sweepMs - gaps * (passes.length - 1) - glideTotal;
  const sweepEnd = SKETCH.leadMs + SKETCH.sweepMs;
  const at = (t: number): number => Math.min(t, sweepEnd);

  const events: SketchEvent[] = [];
  let t0 = SKETCH.leadMs;
  let silent = true;
  passes.forEach((p, i) => {
    const w = widths[i]!;
    const dur = p.glide ? SKETCH.glideMs : (avail * w) / total;
    const steps = Math.max(1, Math.ceil(dur / SKETCH.stepMs));
    // Sample fractions: the time grid plus the pass's extra x positions, in order.
    const fracs = new Set<number>();
    for (let k = 0; k <= steps; k++) fracs.add(k / steps);
    if (!p.glide && w > 0) {
      for (const x of p.extra) {
        const f = Math.abs(x - p.from) / w;
        if (f >= 0 && f <= 1) fracs.add(f);
      }
    }
    for (const f of [...fracs].sort((a, b) => a - b)) {
      const x = p.from + (p.to - p.from) * f;
      const y = p.glide ? p.glide.y0 + (p.glide.y1 - p.glide.y0) * f : p.yAt(x);
      const t = at(t0 + dur * f);
      if (y === null) {
        if (!silent) events.push({ t, kind: 'silence' });
        silent = true;
      } else {
        events.push({ t, kind: 'tone', hz: pitchForY(y), pan: panOf(x) });
        silent = false;
      }
    }
    for (const cx of p.clicks) {
      const f = w > 0 ? Math.min(1, Math.max(0, Math.abs(cx - p.from) / w)) : 0;
      events.push({ t: at(t0 + dur * f), kind: 'click', pan: panOf(cx) });
    }
    t0 += dur;
    if (i < passes.length - 1 && gaps > 0) {
      events.push({ t: at(t0), kind: 'silence' });
      silent = true;
      t0 += gaps;
    }
  });
  events.push({ t: sweepEnd, kind: 'silence' });
  events.push({ t: sweepEnd + SKETCH.summaryGapMs, kind: 'summary' });
  // Stable sort keeps the order of events that share a time.
  return events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.t - b.e.t || a.i - b.i)
    .map(({ e }) => e);
}

function ok(events: SketchEvent[] | null, summary: SketchSummary): Sketch {
  if (events === null) return UNAVAILABLE;
  return { status: 'ok', events, durationMs: events[events.length - 1]!.t, summary };
}

/** The Sound Sketch timeline for a scene, or `unavailable`. Never throws. */
export function buildSketch(scene: DiagramScene, opts: { raw?: boolean } = {}): Sketch {
  try {
    if (scene === null || typeof scene !== 'object' || opts?.raw === true) return UNAVAILABLE;
    switch (scene.kind) {
      case 'geometry': {
        const g = geometryPasses(scene);
        if (!g) return UNAVAILABLE;
        // Drawn only as polylines (no points): say how many curves, never "0 corners".
        const summary: SketchSummary =
          g.corners > 0 ? { kind: 'corners', n: g.corners } : { kind: 'curves', n: g.curves };
        return ok(schedule(g.passes, 0), summary);
      }
      case 'function_graph': {
        const passes = graphPasses(scene);
        const lm = findLandmarks(scene);
        const summary: SketchSummary =
          lm && !lm.lowConfidence.peak
            ? { kind: 'peaks', n: lm.peaks.length }
            : { kind: 'curves', n: passes.length };
        return ok(schedule(passes, SKETCH.curveGapMs), summary);
      }
      case 'bar_chart': {
        const b = barPass(scene);
        if (!b) return UNAVAILABLE;
        return ok(schedule([b.pass], 0), { kind: 'bars', n: b.bars });
      }
      default:
        return UNAVAILABLE;
    }
  } catch {
    return UNAVAILABLE;
  }
}
