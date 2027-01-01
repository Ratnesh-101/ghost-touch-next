// @ts-nocheck: uses Node file access, which the app build does not include
/**
 * Reteach pipeline evaluation: draw -> encodeResult -> decodeResult -> gradeDrawing.
 * Skipped unless RETEACH_EVAL is set.
 * Run from frontend/: $env:RETEACH_EVAL="1"; npx.cmd vitest run --maxWorkers=2 tests/reteach.eval.test.ts
 * Seeds: 904311, 551207, 238890 (fixed, never tuned on).
 */
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { drawnCorners, gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { mistakeTarget } from '../src/flow/findMistake';
import { decodeResult, encodeResult } from '../src/share/result';

const SEEDS = [904311, 551207, 238890] as const;
const HANDS = {
  neat: { slip: 0, shake: 0.004 },
  ordinary: { slip: 0.02, shake: 0.008 },
  rough: { slip: 0.04, shake: 0.015 },
} as const;
const MOVES = [0.2, 0.3, 0.4, 0.5];
const OUT = process.env.RETEACH_EVAL_OUT ?? 'reteach-eval.json';

function makePrng(seed: number) {
  let s = seed | 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = (): number =>
    Math.sqrt(-2 * Math.log(1 - Math.min(0.999999, rnd()))) * Math.cos(2 * Math.PI * rnd());
  return { rnd, gauss };
}

const diag = (p: Pt[]): number =>
  Math.hypot(
    Math.max(...p.map((q) => q.x)) - Math.min(...p.map((q) => q.x)),
    Math.max(...p.map((q) => q.y)) - Math.min(...p.map((q) => q.y)),
  );
const at = <T,>(a: T[], i: number): T => a[(i + a.length) % a.length]!;
const angle = (p: Pt[], i: number): number => {
  const a = at(p, i - 1);
  const b = at(p, i);
  const c = at(p, i + 1);
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  return (
    (Math.acos(
      Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)))),
    ) *
      180) /
    Math.PI
  );
};
const side = (p: Pt[], i: number): number =>
  Math.hypot(at(p, i + 1).x - at(p, i).x, at(p, i + 1).y - at(p, i).y);
const turn = (a: Pt, b: Pt, c: Pt): number =>
  (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
const convex = (p: Pt[]): boolean => {
  const g = p.map((_, i) => Math.sign(turn(at(p, i - 1), at(p, i), at(p, i + 1))));
  return g.every((x) => x === g[0]);
};
const simple = (p: Pt[]): boolean => {
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      const a = p[i]!;
      const b = at(p, i + 1);
      const c = p[j]!;
      const d = at(p, j + 1);
      if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return false;
    }
  }
  return true;
};
const clear = (p: Pt[], lo: number, hi: number, minSide: number): boolean =>
  p.every((_, i) => {
    const g = angle(p, i);
    return g >= lo && g <= hi && side(p, i) >= minSide;
  });

function shape(n: number, rnd: () => number): Pt[] {
  for (;;) {
    const th = Array.from({ length: n }, () => rnd() * 2 * Math.PI).sort((a, b) => a - b);
    const p = th.map((t) => {
      const r = 0.25 + 0.2 * rnd();
      return { x: 0.5 + r * Math.cos(t), y: 0.5 + r * Math.sin(t) };
    });
    if (simple(p) && convex(p) && clear(p, 30, 150, 0.25 * diag(p))) return p;
  }
}

const polyScene = (pts: Pt[]): DiagramScene =>
  ({
    version: 1,
    kind: 'geometry',
    title: 'shape',
    polylines: [],
    bars: [],
    axes: null,
    facts: [],
    aspect: 1,
    points: pts.map((p, i) => ({
      id: `P${i}`,
      x: p.x,
      y: p.y,
      label: String.fromCharCode(65 + i),
    })),
    segments: pts.map((_, i) => ({
      id: `S${i}`,
      a: `P${i}`,
      b: `P${(i + 1) % pts.length}`,
      label: null,
    })),
  }) as unknown as DiagramScene;

function moved(
  p: Pt[],
  k: number,
  dist: number,
  rnd: () => number,
): { pts: Pt[] } | null {
  for (let tries = 0; tries < 200; tries++) {
    const t = rnd() * 2 * Math.PI;
    const L = dist * diag(p);
    const v = { x: L * Math.cos(t), y: L * Math.sin(t) };
    const pts = p.map((q, i) => (i === k ? { x: q.x + v.x, y: q.y + v.y } : q));
    if (simple(pts) && clear(pts, 25, 155, 0.15 * diag(pts))) return { pts };
  }
  return null;
}

function drawPoly(
  target: Pt[],
  hand: { slip: number; shake: number },
  rnd: () => number,
  gauss: () => number,
): Stroke[] {
  const D = diag(target);
  let p = target.map((q) => ({
    x: q.x + gauss() * hand.slip * D,
    y: q.y + gauss() * hand.slip * D,
  }));
  const start = Math.floor(rnd() * p.length);
  p = [...p.slice(start), ...p.slice(0, start)];
  if (rnd() < 0.5) p.reverse();
  const f = [1, 2, 3].map(() => ({
    w: 3 + 9 * rnd(),
    a: rnd() * 2 * Math.PI,
    b: rnd() * 2 * Math.PI,
  }));
  const amp = (hand.shake * D) / Math.sqrt(3);
  const out: Pt[] = [];
  let run = 0;
  p.forEach((a, i) => {
    const b = at(p, i + 1);
    const L = side(p, i);
    const n = Math.max(4, Math.round(L / 0.012));
    for (let j = 0; j < n + (i === p.length - 1 ? 1 : 0); j++) {
      const t = j / n;
      const u = (run + t * L) / D;
      out.push({
        x:
          a.x +
          t * (b.x - a.x) +
          amp * f.reduce((m, g) => m + Math.SQRT2 * Math.sin(g.w * u + g.a), 0),
        y:
          a.y +
          t * (b.y - a.y) +
          amp * f.reduce((m, g) => m + Math.SQRT2 * Math.sin(g.w * u + g.b), 0),
      });
    }
    run += L;
  });
  const th = ((rnd() * 20 - 10) * Math.PI) / 180;
  const k = 0.5 + 0.5 * rnd();
  const ox = 0.3 * rnd();
  const oy = 0.3 * rnd();
  return [
    out.map((q) => ({
      x: ox + k * (q.x * Math.cos(th) - q.y * Math.sin(th)),
      y: oy + k * (q.x * Math.sin(th) + q.y * Math.cos(th)),
    })),
  ];
}

/** Baseline: align both drawings by centre and size, pair nearest corners, name farthest. */
function baselineRule(target: Pt[], strokes: readonly Stroke[]): { k: number; gap: number } {
  const d = drawnCorners(strokes);
  if (d.length !== target.length) return { k: -1, gap: 0 };
  const norm = (p: Pt[]): Pt[] => {
    const cx = p.reduce((a, q) => a + q.x, 0) / p.length;
    const cy = p.reduce((a, q) => a + q.y, 0) / p.length;
    const r = Math.sqrt(p.reduce((a, q) => a + (q.x - cx) ** 2 + (q.y - cy) ** 2, 0) / p.length) || 1;
    return p.map((q) => ({ x: (q.x - cx) / r, y: (q.y - cy) / r }));
  };
  const t = norm(target);
  const e = norm(d);
  const pairs: [number, number, number][] = [];
  t.forEach((a, i) =>
    e.forEach((b, j) => pairs.push([Math.hypot(a.x - b.x, a.y - b.y), i, j])),
  );
  pairs.sort((a, b) => a[0] - b[0]);
  const ti = new Set<number>();
  const dj = new Set<number>();
  let k = -1;
  let gap = 0;
  for (const [g, i, j] of pairs) {
    if (!ti.has(i) && !dj.has(j)) {
      ti.add(i);
      dj.add(j);
      k = i;
      gap = g;
    }
  }
  return { k, gap };
}

function makeGraphTarget(kind: number, rnd: () => number): Pt[] {
  const n = 48;
  const amp = 0.22 + 0.1 * rnd();
  const sign = rnd() < 0.5 ? 1 : -1;
  return Array.from({ length: n }, (_, i) => {
    const u = i / (n - 1);
    const x = 0.1 + 0.8 * u;
    let y = 0.5;
    if (kind === 0) {
      // Rising or falling line with slight bow
      y = 0.5 + sign * (0.3 * (0.5 - u)) + 0.08 * Math.sin(Math.PI * u);
    } else if (kind === 1) {
      // Single peak or trough (parabola)
      const t = 2 * u - 1;
      y = 0.5 + sign * amp * (1 - t * t) - sign * amp * 0.4;
    } else if (kind === 2) {
      // 1 peak + 1 trough (sine-like)
      y = 0.5 + sign * amp * Math.sin(2 * Math.PI * u);
    } else {
      // 2 peaks + 1 trough or vice versa (3-half-wave)
      y = 0.5 + sign * amp * Math.sin(3 * Math.PI * u);
    }
    return { x, y: Math.max(0.08, Math.min(0.92, y)) };
  });
}

function graphScene(pts: Pt[]): DiagramScene {
  return {
    version: 1,
    kind: 'function_graph',
    title: 'graph',
    points: [],
    segments: [],
    polylines: [{ id: 'g0', points: pts.map((p) => [p.x, p.y] as [number, number]) }],
    bars: [],
    axes: null,
    facts: [],
    aspect: 1,
  } as unknown as DiagramScene;
}

function drawGraph(
  pts: Pt[],
  hand: { slip: number; shake: number },
  rnd: () => number,
  gauss: () => number,
): Stroke[] {
  const f = [1, 2, 3].map(() => ({
    w: 3 + 9 * rnd(),
    a: rnd() * 2 * Math.PI,
    b: rnd() * 2 * Math.PI,
  }));
  const sx = 0.6 + 0.4 * rnd();
  const sy = 0.6 + 0.4 * rnd();
  const ox = 0.2 * rnd();
  const oy = 0.2 * rnd();
  const out = pts.map((p, i) => {
    const u = i / (pts.length - 1);
    const jx = gauss() * hand.slip * 0.25 + (hand.shake / Math.sqrt(3)) * f.reduce((m, g) => m + Math.SQRT2 * Math.sin(g.w * u + g.a), 0);
    const jy = gauss() * hand.slip * 0.25 + (hand.shake / Math.sqrt(3)) * f.reduce((m, g) => m + Math.SQRT2 * Math.sin(g.w * u + g.b), 0);
    return { x: ox + sx * (p.x + jx), y: oy + sy * (p.y + jy) };
  });
  return [rnd() < 0.3 ? [...out].reverse() : out];
}

type SystemCounts = {
  correctTotal: number;
  correctPassed: number;
  correctWronglyCriticised: number;
  correctWronglyCriticisedNamedCorner: number;
  correctUnsure: number;
  wrongTotal: number;
  wrongCaughtRightCorner: number;
  wrongCaughtWrongCorner: number;
  wrongCaughtNoCorner: number;
  wrongUnsure: number;
  wrongMissed: number;
};

type CategoryCounts = {
  total: number;
  grader: SystemCounts;
  baselineAlways: SystemCounts;
  baselineThreshold035: SystemCounts;
};

function emptySystemCounts(): SystemCounts {
  return {
    correctTotal: 0,
    correctPassed: 0,
    correctWronglyCriticised: 0,
    correctWronglyCriticisedNamedCorner: 0,
    correctUnsure: 0,
    wrongTotal: 0,
    wrongCaughtRightCorner: 0,
    wrongCaughtWrongCorner: 0,
    wrongCaughtNoCorner: 0,
    wrongUnsure: 0,
    wrongMissed: 0,
  };
}

function emptyCounts(): CategoryCounts {
  return {
    total: 0,
    grader: emptySystemCounts(),
    baselineAlways: emptySystemCounts(),
    baselineThreshold035: emptySystemCounts(),
  };
}

function recordGraderCorrect(
  sys: SystemCounts,
  v: ReturnType<typeof gradeDrawing>,
  namedCorner: boolean,
): void {
  sys.correctTotal++;
  if (v.status === 'unsure') {
    sys.correctUnsure++;
  } else if (v.status === 'graded' && v.errors.length > 0) {
    sys.correctWronglyCriticised++;
    if (namedCorner) sys.correctWronglyCriticisedNamedCorner++;
  } else if (v.status === 'graded' && v.errors.length === 0) {
    sys.correctPassed++;
  } else {
    throw new Error(`Unexpected correct-drawing verdict: ${JSON.stringify(v)}`);
  }
}

function recordGraderWrong(
  sys: SystemCounts,
  v: ReturnType<typeof gradeDrawing>,
  tgt: { elementId: string } | null,
  expectedId: string | null,
): void {
  sys.wrongTotal++;
  if (v.status === 'unsure') {
    sys.wrongUnsure++;
  } else if (v.status === 'graded' && v.errors.length > 0) {
    if (tgt && expectedId !== null) {
      if (tgt.elementId === expectedId) sys.wrongCaughtRightCorner++;
      else sys.wrongCaughtWrongCorner++;
    } else {
      sys.wrongCaughtNoCorner++;
    }
  } else if (v.status === 'empty' || (v.status === 'graded' && v.errors.length === 0)) {
    sys.wrongMissed++;
  } else {
    throw new Error(`Unexpected wrong-drawing verdict: ${JSON.stringify(v)}`);
  }
}

function recordBaselineCorrect(sys: SystemCounts, b: { k: number; gap: number }, minGap: number): void {
  sys.correctTotal++;
  if (b.k !== -1 && b.gap >= minGap) {
    sys.correctWronglyCriticised++;
    sys.correctWronglyCriticisedNamedCorner++;
  } else {
    sys.correctPassed++;
  }
}

function recordBaselineWrong(
  sys: SystemCounts,
  b: { k: number; gap: number },
  expectedIdx: number,
  minGap: number,
): void {
  sys.wrongTotal++;
  if (b.k !== -1 && b.gap >= minGap) {
    if (b.k === expectedIdx) sys.wrongCaughtRightCorner++;
    else sys.wrongCaughtWrongCorner++;
  } else {
    sys.wrongMissed++;
  }
}

function assertCountsReconcile(label: string, sys: SystemCounts): void {
  const cSum = sys.correctPassed + sys.correctWronglyCriticised + sys.correctUnsure;
  if (cSum !== sys.correctTotal) {
    throw new Error(`${label}: correct sum ${cSum} !== ${sys.correctTotal}`);
  }
  const wSum =
    sys.wrongCaughtRightCorner +
    sys.wrongCaughtWrongCorner +
    sys.wrongCaughtNoCorner +
    sys.wrongUnsure +
    sys.wrongMissed;
  if (wSum !== sys.wrongTotal) {
    throw new Error(`${label}: wrong sum ${wSum} !== ${sys.wrongTotal}`);
  }
}

const GRAPH_SHAPES = ['slopedLine', 'parabola', 'twoExtrema', 'threeExtrema'] as const;

it.skipIf(!process.env.RETEACH_EVAL)('measures reteach pipeline across 3 seeds', () => {
  const perSeed: Record<number, Record<'triangles' | 'quads' | 'graphs', CategoryCounts>> = {};
  const byHand: Record<
    'triangles' | 'quads' | 'graphs',
    Record<keyof typeof HANDS, CategoryCounts>
  > = {
    triangles: { neat: emptyCounts(), ordinary: emptyCounts(), rough: emptyCounts() },
    quads: { neat: emptyCounts(), ordinary: emptyCounts(), rough: emptyCounts() },
    graphs: { neat: emptyCounts(), ordinary: emptyCounts(), rough: emptyCounts() },
  };
  const byGraphShape: Record<(typeof GRAPH_SHAPES)[number], SystemCounts> = {
    slopedLine: emptySystemCounts(),
    parabola: emptySystemCounts(),
    twoExtrema: emptySystemCounts(),
    threeExtrema: emptySystemCounts(),
  };
  const linkLengths: number[] = [];

  for (const seed of SEEDS) {
    const { rnd, gauss } = makePrng(seed);
    const counts = {
      triangles: emptyCounts(),
      quads: emptyCounts(),
      graphs: emptyCounts(),
    };

    const runPoly = (cat: 'triangles' | 'quads', corners: number) => {
      const c = counts[cat];
      for (let i = 0; i < 40; i++) {
        const pts = shape(corners, rnd);
        const sc = polyScene(pts);
        const ids = pts.map((_, idx) => `P${idx}`);

        for (const hand of Object.keys(HANDS) as (keyof typeof HANDS)[]) {
          const hc = byHand[cat][hand];
          // 2 correct drawings per hand
          for (let rep = 0; rep < 2; rep++) {
            const rawStrokes = drawPoly(pts, HANDS[hand], rnd, gauss);
            const encoded = encodeResult(sc, rawStrokes);
            linkLengths.push(encoded.length);
            const decoded = decodeResult(encoded);
            const v = gradeDrawing(decoded.scene, decoded.strokes);
            const tgt = mistakeTarget(decoded.scene, v);
            const b = baselineRule(pts, decoded.strokes);

            for (const bucket of [c, hc]) {
              bucket.total++;
              recordGraderCorrect(bucket.grader, v, tgt !== null);
              recordBaselineCorrect(bucket.baselineAlways, b, 0);
              recordBaselineCorrect(bucket.baselineThreshold035, b, 0.35);
            }
          }

          // 4 wrong drawings (1 per move distance)
          for (const mv of MOVES) {
            const k = Math.floor(rnd() * corners);
            const m = moved(pts, k, mv, rnd);
            if (!m) {
              throw new Error(`moved() returned null for ${cat} seed=${seed} i=${i} hand=${hand} mv=${mv}`);
            }
            const rawStrokes = drawPoly(m.pts, HANDS[hand], rnd, gauss);
            const encoded = encodeResult(sc, rawStrokes);
            linkLengths.push(encoded.length);
            const decoded = decodeResult(encoded);
            const v = gradeDrawing(decoded.scene, decoded.strokes);
            const tgt = mistakeTarget(decoded.scene, v) as { elementId: string } | null;
            const b = baselineRule(pts, decoded.strokes);

            for (const bucket of [c, hc]) {
              bucket.total++;
              recordGraderWrong(bucket.grader, v, tgt, ids[k]!);
              recordBaselineWrong(bucket.baselineAlways, b, k, 0);
              recordBaselineWrong(bucket.baselineThreshold035, b, k, 0.35);
            }
          }
        }
      }
    };

    runPoly('triangles', 3);
    runPoly('quads', 4);

    // Graphs: 40 targets across 4 shapes
    const gc = counts.graphs;
    for (let i = 0; i < 40; i++) {
      const kind = i % 4;
      const shapeName = GRAPH_SHAPES[kind]!;
      const targetPts = makeGraphTarget(kind, rnd);
      const sc = graphScene(targetPts);

      for (const hand of Object.keys(HANDS) as (keyof typeof HANDS)[]) {
        const hc = byHand.graphs[hand];
        // 2 correct drawings
        for (let rep = 0; rep < 2; rep++) {
          const rawStrokes = drawGraph(targetPts, HANDS[hand], rnd, gauss);
          const encoded = encodeResult(sc, rawStrokes);
          linkLengths.push(encoded.length);
          const decoded = decodeResult(encoded);
          const v = gradeDrawing(decoded.scene, decoded.strokes);

          for (const bucket of [gc, hc]) {
            bucket.total++;
            recordGraderCorrect(bucket.grader, v, false);
          }
          recordGraderCorrect(byGraphShape[shapeName], v, false);
        }

        // 2 wrong drawings: (a) flipped up/down, (b) altered extremum / extra wave
        const flippedPts = targetPts.map((p) => ({ x: p.x, y: 1 - p.y }));
        const wrongWavePts = targetPts.map((p, idx) => {
          const u = idx / (targetPts.length - 1);
          return {
            x: p.x,
            y: Math.max(0.08, Math.min(0.92, p.y + 0.28 * Math.sin(4 * Math.PI * u))),
          };
        });

        for (const wrongTarget of [flippedPts, wrongWavePts]) {
          const rawStrokes = drawGraph(wrongTarget, HANDS[hand], rnd, gauss);
          const encoded = encodeResult(sc, rawStrokes);
          linkLengths.push(encoded.length);
          const decoded = decodeResult(encoded);
          const v = gradeDrawing(decoded.scene, decoded.strokes);

          for (const bucket of [gc, hc]) {
            bucket.total++;
            recordGraderWrong(bucket.grader, v, null, null);
          }
          recordGraderWrong(byGraphShape[shapeName], v, null, null);
        }
      }
    }

    for (const cat of ['triangles', 'quads', 'graphs'] as const) {
      assertCountsReconcile(`${seed}/${cat}/grader`, counts[cat].grader);
      if (cat !== 'graphs') {
        assertCountsReconcile(`${seed}/${cat}/baselineAlways`, counts[cat].baselineAlways);
        assertCountsReconcile(`${seed}/${cat}/baselineThreshold035`, counts[cat].baselineThreshold035);
      }
    }

    perSeed[seed] = counts;
  }

  for (const cat of ['triangles', 'quads', 'graphs'] as const) {
    for (const hand of Object.keys(HANDS) as (keyof typeof HANDS)[]) {
      assertCountsReconcile(`hand/${cat}/${hand}/grader`, byHand[cat][hand].grader);
    }
  }
  for (const s of GRAPH_SHAPES) {
    assertCountsReconcile(`graphShape/${s}`, byGraphShape[s]);
  }

  linkLengths.sort((a, b) => a - b);
  const medianLinkLength = linkLengths[Math.floor(linkLengths.length / 2)] ?? 0;
  const maxLinkLength = linkLengths[linkLengths.length - 1] ?? 0;

  writeFileSync(
    OUT,
    JSON.stringify(
      {
        seeds: SEEDS,
        totalLinks: linkLengths.length,
        medianLinkLength,
        maxLinkLength,
        perSeed,
        byHand,
        byGraphShape,
      },
      null,
      2,
    ),
  );
}, 600000);
