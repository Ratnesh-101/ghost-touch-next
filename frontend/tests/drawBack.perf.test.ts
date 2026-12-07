/**
 * NIGHT3 stress: gradeDrawing on realistic phone touch streams (120+ points/s per finger, 5000+ point strokes,
 * many strokes) stays fast. Budgets are loose (CI machines vary); the measured numbers are in
 * docs/handoffs/NIGHT3-drawback-stress.md.
 */
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { DRAW_BACK, gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import sineJson from '../public/samples/sine.json';

const sine = sineJson as unknown as DiagramScene;
const BUDGET_MS = 50;      // realistic finger input (measured 0.4-3.5 ms alone on an M-series Mac)
const PATHO_BUDGET_MS = 150; // inputs no finger can make (measured ~30 ms alone; was ~370-480 ms before NIGHT3)

function poly(pts: Pt[]): DiagramScene {
  return {
    version: 1, kind: 'geometry', title: 'P',
    points: pts.map((p, i) => ({ id: `P${i}`, x: p.x, y: p.y, label: String.fromCharCode(65 + i) })),
    segments: pts.map((_, i) => ({ id: `S${i}`, a: `P${i}`, b: `P${(i + 1) % pts.length}` })),
    polylines: [], bars: [], axes: null, facts: [], aspect: 1,
  };
}
const OCT: Pt[] = Array.from({ length: 8 }, (_, i) => ({ x: 0.5 + 0.4 * Math.cos((i * Math.PI) / 4), y: 0.5 + 0.4 * Math.sin((i * Math.PI) / 4) }));
const TRI: Pt[] = [{ x: 0.25, y: 0.25 }, { x: 0.7, y: 0.85 }, { x: 0.25, y: 0.85 }];

/** Deterministic noise (no Math.random: a failing run must replay). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 - 0.5; };
}
/** A loop round `pts` sampled at n points in CSS px (phone canvas ~400 px), with finger jitter. */
function denseLoop(pts: Pt[], n: number, jitter = 1.5, seed = 1): Pt[] {
  const r = rng(seed), out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * pts.length, k = Math.floor(t) % pts.length, f = t - Math.floor(t);
    const a = pts[k]!, b = pts[(k + 1) % pts.length]!;
    out.push({ x: 400 * (a.x + f * (b.x - a.x)) + jitter * r(), y: 400 * (a.y + f * (b.y - a.y)) + jitter * r() });
  }
  return out;
}
/** Scribble: a long random walk (worst case for RDP, many vertices). */
function scribble(n: number, seed = 7): Pt[] {
  const r = rng(seed); let x = 200, y = 200;
  return Array.from({ length: n }, () => ({ x: (x = Math.max(0, Math.min(400, x + 30 * r()))), y: (y = Math.max(0, Math.min(400, y + 30 * r()))) }));
}
/** A circle traced round and round (RDP worst case: every vertex is a split). */
function spiral(n: number): Pt[] {
  return Array.from({ length: n }, (_, i) => ({ x: 200 + 180 * Math.cos(i * 0.02), y: 200 + 180 * Math.sin(i * 0.02) }));
}
function zigzag(n: number): Pt[] {
  return Array.from({ length: n }, (_, i) => ({ x: (400 * i) / n, y: i % 2 ? 0 : 400 }));
}

function timeMs(f: () => unknown, reps = 3): number {
  f(); // warm up the JIT
  let best = Infinity;
  for (let k = 0; k < reps; k++) { const t0 = performance.now(); f(); best = Math.min(best, performance.now() - t0); }
  return best;
}

const cases: [string, DiagramScene, Stroke[], number][] = [
  ['octagon, one 5000-pt loop', poly(OCT), [denseLoop(OCT, 5000)], BUDGET_MS],
  ['triangle, one 20000-pt loop (cut to 5000)', poly(TRI), [denseLoop(TRI, 20000)], BUDGET_MS],
  ['octagon, 500 strokes of 10 pts', poly(OCT), Array.from({ length: 500 }, (_, i) => denseLoop(OCT, 5000, 1.5, i).slice(i * 10, i * 10 + 10)), BUDGET_MS],
  // 2500 strokes along the outline: each tip used to test every segment (trimOvershoots, n^2).
  ['octagon, 2500 two-point strokes', poly(OCT), Array.from({ length: 2500 }, (_, i) => denseLoop(OCT, 5000).slice(2 * i, 2 * i + 2)), PATHO_BUDGET_MS],
  ['triangle, 5000-pt scribble', poly(TRI), [scribble(5000)], BUDGET_MS],
  ['octagon, 50 scribbles of 100 pts', poly(OCT), Array.from({ length: 50 }, (_, i) => scribble(100, i + 1)), BUDGET_MS],
  ['triangle, 5000-pt circle traced 16 times', poly(TRI), [spiral(5000)], BUDGET_MS],
  // Every point a full-height reversal: RDP keeps them all (n^2/2 distance checks; typed arrays keep it fast).
  ['triangle, 5000-pt zigzag', poly(TRI), [zigzag(5000)], PATHO_BUDGET_MS],
  ['sine, 5000-pt scribble', sine, [scribble(5000)], BUDGET_MS],
  ['sine, 5000-pt traced curve', sine, [Array.from({ length: 5000 }, (_, i) => ({ x: (400 * i) / 4999, y: 200 + 150 * Math.sin((2 * Math.PI * i) / 4999) }))], BUDGET_MS],
];

/**
 * Busy-machine factor: a fixed float workload (~2 ms on an idle M-series core) is timed first and budgets scale by
 * how much slower it ran (never below 1), so parallel test workers or other jobs do not turn this red.
 */
function loadFactor(): number {
  const ref = (): number => { let a = 0; for (let i = 1; i < 2e6; i++) a += Math.sqrt(i) * 1e-9; return a; };
  return Math.max(1, timeMs(ref, 5) / 2);
}

describe('drawBack NIGHT3 performance', () => {
  const slow = loadFactor();
  for (const [name, scene, strokes, budget] of cases)
    it(`perf: ${name} grades in under ${budget} ms`, () => {
      const ms = timeMs(() => gradeDrawing(scene, strokes));
      console.log(`[drawBack perf] ${name}: ${ms.toFixed(1)} ms (load factor ${slow.toFixed(2)})`);
      expect(gradeDrawing(scene, strokes).status).not.toBe('refused');
      expect(ms).toBeLessThan(budget * slow);
    });

  it('the 5000-point cap still applies (a 20000-pt loop grades like its first 5000 points)', () => {
    const s = denseLoop(TRI, 20000);
    expect(gradeDrawing(poly(TRI), [s])).toEqual(gradeDrawing(poly(TRI), [s.slice(0, DRAW_BACK.maxInkPoints)]));
  });
});
