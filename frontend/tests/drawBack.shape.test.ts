import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { drawBackLines, gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import sineJson from '../public/samples/sine.json';

/**
 * Shape-level tests for draw-back grading of `function_graph` scenes.
 *
 * Coordinate convention: screen y points DOWN (y = 0 is the top, y = 1 the
 * bottom). A rising line therefore goes from larger y on the left to smaller y
 * on the right; a U-shaped parabola has smaller y at both ends and larger y in
 * the middle (1 trough, 0 peaks); a single hump is its mirror image
 * (1 peak, 0 troughs).
 *
 * Also covers the edge-case-hunter list: W vs M shapes, near-flat dodges,
 * vertical drawings, too-few ink points and NaN/Infinity robustness.
 */

type Verdict = ReturnType<typeof gradeDrawing>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Builds a function_graph scene whose target curve(s) are `polylines`. */
function makeScene(polylines: Pt[][]): DiagramScene {
  return {
    version: 1,
    kind: 'function_graph',
    title: 'Test graph',
    points: [],
    segments: [],
    bars: [],
    axes: null,
    facts: [],
    aspect: 1,
    // DiagramScene.polylines carries [x, y] tuples, not Pt objects.
    polylines: polylines.map((pl, i) => ({
      id: 'p' + i,
      points: pl.map((p) => [p.x, p.y] as [number, number]),
    })),
  } as DiagramScene;
}

/** `Stroke` is a readonly array of points, not a `{ points }` wrapper. */
function mkStroke(points: Pt[]): Stroke {
  return points;
}

const pt = (x: number, y: number): Pt => ({ x, y });

function lineKeys(v: Verdict): string[] {
  return drawBackLines(v).map((l) => l.key);
}

/** Samples y = f(u) for u in [0, 1] across the horizontal span [x0, x1]. */
function samplePath(f: (u: number) => number, n: number, x0 = 0.1, x1 = 0.9): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : i / (n - 1);
    pts.push(pt(x0 + (x1 - x0) * u, f(u)));
  }
  return pts;
}

/** Deterministic PRNG so wobbled drawings are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A rough-but-correct redraw: the target shape plus small per-point jitter. */
function wobble(points: Pt[], amp: number, seed: number): Pt[] {
  const rand = mulberry32(seed);
  return points.map((p, i) => {
    const jx = i === 0 || i === points.length - 1 ? 0 : (rand() * 2 - 1) * amp;
    return pt(p.x + jx, p.y + (rand() * 2 - 1) * amp);
  });
}

/** Redraw in shifted & scaled coordinates, e.g. x * 300 + 40, y * 250 + 60. */
const shiftScale = (points: Pt[]): Pt[] => points.map((p) => pt(p.x * 300 + 40, p.y * 250 + 60));

/** Redraw drawn right-to-left. */
const reversed = (points: Pt[]): Pt[] => [...points].reverse();

/** Splits a polyline in the middle into two strokes (slight overlap, or a small gap). */
function splitStrokes(points: Pt[], mode: 'overlap' | 'gap'): Stroke[] {
  const mid = Math.floor(points.length / 2);
  if (mode === 'overlap') {
    return [mkStroke(points.slice(0, mid + 2)), mkStroke(points.slice(mid))];
  }
  return [mkStroke(points.slice(0, mid)), mkStroke(points.slice(mid + 1))];
}

/** Recursively checks a JSON-like verdict tree for NaN / Infinity numbers. */
function hasNonFiniteNumbers(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (Array.isArray(value)) return value.some(hasNonFiniteNumbers);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(hasNonFiniteNumbers);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

// U-shaped parabola: smaller y at both ends, larger y in the middle -> 1 trough, 0 peaks.
const parabolaU = samplePath((u) => {
  const t = u * 2 - 1;
  return 0.2 + 0.6 * (1 - t * t);
}, 41);

// Single hump (inverted U): larger y at both ends, smaller y in the middle -> 1 peak, 0 troughs.
const hump = samplePath((u) => {
  const t = u * 2 - 1;
  return 0.8 - 0.6 * (1 - t * t);
}, 41);

// Rising line: y goes 0.8 -> 0.2 (left to right, up on screen).
const risingLine = samplePath((u) => 0.8 - 0.6 * u, 21);

// Falling line: y goes 0.2 -> 0.8 (left to right, down on screen).
const fallingLine = samplePath((u) => 0.2 + 0.6 * u, 21);

// Flat horizontal reference line at y = 0.5.
const flatLine = samplePath(() => 0.5, 21);

// W shape (y-down): starts and ends high, dips down twice with a middle vertex
// -> 2 troughs, 1 peak.
const wShape = samplePath((u) => 0.5 - 0.35 * Math.cos(4 * Math.PI * u), 81);

// M shape (y-down): starts and ends low, humps up twice with a middle dip
// -> 2 peaks, 1 trough.
const mShape = samplePath((u) => 0.5 + 0.35 * Math.cos(4 * Math.PI * u), 81);

const sineScene = sineJson as unknown as DiagramScene;

// Sample scenes store polyline vertices as [x, y] tuples; convert them to Pt.
function scenePolylines(scene: DiagramScene): Pt[][] {
  const raw = (scene as unknown as { polylines?: { points?: [number, number][] }[] }).polylines;
  if (!Array.isArray(raw)) return [];
  return raw.map((pl) => (Array.isArray(pl.points) ? pl.points.map(([x, y]) => pt(x, y)) : []));
}

// Full sine wave target from the sample scene (1 peak, 1 trough). Falls back to
// a hand-rolled sine (crest first, then trough) if the sample carries no polylines.
const fallbackSine = (u: number): number => 0.5 - 0.3 * Math.sin(2 * Math.PI * u);
const sineTarget: Pt[] = scenePolylines(sineScene)[0] ?? samplePath(fallbackSine, 121);

const CURVE_WOBBLE = 0.02;
const LINE_WOBBLE = 0.01;

const shapeCases: { name: string; scene: DiagramScene; target: Pt[]; amp: number }[] = [
  { name: 'U-shaped parabola', scene: makeScene([parabolaU]), target: parabolaU, amp: CURVE_WOBBLE },
  { name: 'rising line', scene: makeScene([risingLine]), target: risingLine, amp: LINE_WOBBLE },
  { name: 'falling line', scene: makeScene([fallingLine]), target: fallingLine, amp: LINE_WOBBLE },
  { name: 'full sine wave', scene: sineScene, target: sineTarget, amp: CURVE_WOBBLE },
  { name: 'single hump', scene: makeScene([hump]), target: hump, amp: CURVE_WOBBLE },
];

// ---------------------------------------------------------------------------
// Verdict expectations
// ---------------------------------------------------------------------------

/** A rough-but-correct drawing must grade as a clean graph and be explicitly cleared. */
function expectCleanGraded(v: Verdict, label: string): void {
  expect(v.status, label).toBe('graded');
  if (v.status === 'graded') {
    expect(v.kind, label).toBe('graph');
    expect(v.errors, label).toEqual([]);
  }
  expect(lineKeys(v), label).toContain('drawBack.noBigErrors');
}

/** A mismatch must never yield a clean bill; if graded at all, errors must be reported. */
function expectMismatchFlagged(v: Verdict, label: string): void {
  expect(lineKeys(v), label).not.toContain('drawBack.noBigErrors');
  if (v.status === 'graded') {
    expect(v.errors.length, label).toBeGreaterThan(0);
  }
}

// ---------------------------------------------------------------------------
// Wrong shapes must be flagged (these cases fail on the current implementation)
// ---------------------------------------------------------------------------

describe('drawBack shape grading: wrong shapes are flagged', () => {
  it('flags a straight horizontal or slightly sloped line drawn for a U-shaped parabola', () => {
    const scene = makeScene([parabolaU]);
    const drawings: Pt[][] = [
      samplePath(() => 0.45, 9), // horizontal
      samplePath((u) => 0.47 - 0.06 * u, 9), // slightly sloped
    ];
    for (const drawn of drawings) {
      const v = gradeDrawing(scene, [mkStroke(drawn)]);
      expectMismatchFlagged(v, 'flat/sloped line vs U-shaped parabola');
    }
  });

  it('flags a falling line drawn for a rising line target', () => {
    const scene = makeScene([risingLine]);
    const drawn = wobble(fallingLine, 0.01, 5); // y goes 0.2 -> 0.8: wrong direction
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'falling line vs rising target');
  });

  it('flags a single hump drawn for the full sine wave target', () => {
    const drawn = wobble(hump, 0.01, 7); // 1 peak, 0 troughs
    const v = gradeDrawing(sineScene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'single hump vs full sine wave');
  });

  it('flags an inverted U (hump) drawn for a U-shaped parabola target', () => {
    const scene = makeScene([parabolaU]);
    const drawn = wobble(hump, 0.01, 3); // 1 peak instead of 1 trough
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'hump vs U-shaped parabola');
  });
});

// ---------------------------------------------------------------------------
// Rough-but-correct drawings grade clean
// ---------------------------------------------------------------------------

describe('drawBack shape grading: rough-but-correct redraws grade clean', () => {
  it('accepts wobbled redraws of all five shapes across 30 deterministic seeds', () => {
    for (const { name, scene, target, amp } of shapeCases) {
      for (let seed = 0; seed < 30; seed++) {
        const v = gradeDrawing(scene, [mkStroke(wobble(target, amp, seed))]);
        expectCleanGraded(v, `${name}, seed=${seed}`);
      }
    }
  });

  it('accepts wobbled redraws of all five shapes (fast-check over wobble seeds)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...shapeCases.map((c) => c.name)),
        fc.integer({ min: 100, max: 159 }),
        (name, seed) => {
          const shape = shapeCases.find((c) => c.name === name);
          if (!shape) throw new Error(`unknown shape case: ${name}`);
          const v = gradeDrawing(shape.scene, [mkStroke(wobble(shape.target, shape.amp, seed))]);
          expectCleanGraded(v, `${name}, seed=${seed}`);
        },
      ),
      { numRuns: 250 },
    );
  });

  it('accepts redraws in shifted and scaled coordinates for all five shapes', () => {
    for (const { name, scene, target, amp } of shapeCases) {
      const drawn = shiftScale(wobble(target, amp, 11));
      const v = gradeDrawing(scene, [mkStroke(drawn)]);
      expectCleanGraded(v, `${name}, shifted/scaled coordinates`);
    }
  });

  it('accepts redraws drawn right-to-left (reversed point order) for all five shapes', () => {
    for (const { name, scene, target, amp } of shapeCases) {
      const drawn = reversed(wobble(target, amp, 12));
      const v = gradeDrawing(scene, [mkStroke(drawn)]);
      expectCleanGraded(v, `${name}, drawn right-to-left`);
    }
  });

  it('accepts redraws split into two strokes (slight overlap or small gap) for all five shapes', () => {
    for (const { name, scene, target, amp } of shapeCases) {
      for (const mode of ['overlap', 'gap'] as const) {
        const strokes = splitStrokes(wobble(target, amp, 13), mode);
        expect(strokes, `${name}, mode=${mode}`).toHaveLength(2);
        const v = gradeDrawing(scene, strokes);
        expectCleanGraded(v, `${name}, two strokes (${mode})`);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Flat line target: tolerant of noise, but no false clears
// ---------------------------------------------------------------------------

describe('drawBack shape grading: flat line target', () => {
  it('accepts a slightly wobbly horizontal drawing without amplifying the noise', () => {
    const scene = makeScene([flatLine]);
    const drawn = wobble(flatLine, LINE_WOBBLE, 21);
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectCleanGraded(v, 'wobbly horizontal drawing vs flat target');
  });

  it('does not clear a parabola drawn against a flat line target', () => {
    const scene = makeScene([flatLine]);
    const drawn = wobble(parabolaU, 0.01, 22);
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'parabola vs flat target');
  });
});

// ---------------------------------------------------------------------------
// Unusual targets: never crash, never falsely clear
// ---------------------------------------------------------------------------

describe('drawBack shape grading: unusual targets', () => {
  it('handles a target made of several separate polylines', () => {
    const leftRise = samplePath((u) => 0.8 - 0.6 * u, 15, 0.08, 0.45);
    const rightFall = samplePath((u) => 0.2 + 0.6 * u, 15, 0.55, 0.92);
    const scene = makeScene([leftRise, rightFall]);
    const drawn = samplePath(() => 0.5, 9); // single straight line
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'straight line vs two separate polylines');
  });

  it('handles a non-function target (closed circle / loop)', () => {
    const circle: Pt[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circle.push(pt(0.5 + 0.32 * Math.cos(a), 0.5 + 0.32 * Math.sin(a)));
    }
    const scene = makeScene([circle]);
    const drawn = samplePath(() => 0.5, 9); // single straight line
    const v = gradeDrawing(scene, [mkStroke(drawn)]);
    expectMismatchFlagged(v, 'straight line vs closed circle');
  });
});

// ---------------------------------------------------------------------------
// Edge cases: W vs M (1 peak / 2 troughs vs 2 peaks / 1 trough)
// ---------------------------------------------------------------------------

describe('drawBack shape grading: W vs M (multi-extrema peak/trough counts)', () => {
  it('accepts wobbled W redraws for a W target and wobbled M redraws for an M target', () => {
    for (const shape of [
      { target: wShape, name: 'W (1 peak / 2 troughs)' },
      { target: mShape, name: 'M (2 peaks / 1 trough)' },
    ]) {
      for (let seed = 0; seed < 10; seed++) {
        const scene = makeScene([shape.target]);
        const v = gradeDrawing(scene, [mkStroke(wobble(shape.target, CURVE_WOBBLE, seed + 70))]);
        expectCleanGraded(v, `${shape.name} redraw, seed=${seed}`);
      }
    }
  });

  it('flags an M drawn for a W target (2 peaks / 1 trough vs 1 peak / 2 troughs)', () => {
    const scene = makeScene([wShape]);
    const v = gradeDrawing(scene, [mkStroke(wobble(mShape, 0.01, 81))]);
    expectMismatchFlagged(v, 'M drawing vs W target');
  });

  it('flags a W drawn for an M target (1 peak / 2 troughs vs 2 peaks / 1 trough)', () => {
    const scene = makeScene([mShape]);
    const v = gradeDrawing(scene, [mkStroke(wobble(wShape, 0.01, 82))]);
    expectMismatchFlagged(v, 'W drawing vs M target');
  });
});

// ---------------------------------------------------------------------------
// Edge cases: near-flat dodge
// ---------------------------------------------------------------------------

describe('drawBack shape grading: near-flat dodge', () => {
  it('flags a drawing that rises only 8% of the height against a target rising 40%', () => {
    const target = samplePath((u) => 0.7 - 0.4 * u, 21); // rises 40% of the height
    const scene = makeScene([target]);
    const dodge = samplePath((u) => 0.7 - 0.08 * u, 21); // rises only 8%
    const v = gradeDrawing(scene, [mkStroke(wobble(dodge, 0.004, 91))]);
    expectMismatchFlagged(v, '8% rise vs 40% rise target');
  });

  it('flags a drawing that falls only 8% of the height against a target falling 40%', () => {
    const target = samplePath((u) => 0.3 + 0.4 * u, 21); // falls 40% of the height
    const scene = makeScene([target]);
    const dodge = samplePath((u) => 0.3 + 0.08 * u, 21); // falls only 8%
    const v = gradeDrawing(scene, [mkStroke(wobble(dodge, 0.004, 92))]);
    expectMismatchFlagged(v, '8% fall vs 40% fall target');
  });
});

// ---------------------------------------------------------------------------
// Edge cases: degenerate drawings
// ---------------------------------------------------------------------------

describe('drawBack shape grading: degenerate drawings', () => {
  it("grades a vertical drawing (x-range ~0) as 'unsure'", () => {
    const scene = makeScene([risingLine]);
    const ys = risingLine.map((p) => p.y);
    const drawings: Pt[][] = [
      ys.map((y) => pt(0.5, y)), // exactly vertical
      ys.map((y, i) => pt(0.5 + (i % 2) * 0.002, y)), // x-range ~0.002
    ];
    for (const drawn of drawings) {
      const v = gradeDrawing(scene, [mkStroke(drawn)]);
      expect(v.status, 'vertical drawing must grade as unsure').toBe('unsure');
    }
  });

  it("grades drawings with fewer than 8 ink points as 'empty'", () => {
    const scene = makeScene([risingLine]);
    // No strokes at all.
    expect(gradeDrawing(scene, []).status, 'no strokes must grade as empty').toBe('empty');
    // A single empty stroke.
    expect(gradeDrawing(scene, [mkStroke([])]).status, 'empty stroke must grade as empty').toBe('empty');
    // 1, 3 and 7 ink points are all below the 8-point threshold.
    for (const n of [1, 3, 7]) {
      const v = gradeDrawing(scene, [mkStroke(risingLine.slice(0, n))]);
      expect(v.status, `drawing with n=${n} ink points must grade as empty`).toBe('empty');
    }
  });
});

// ---------------------------------------------------------------------------
// Edge cases: NaN / Infinity robustness
// ---------------------------------------------------------------------------

describe('drawBack shape grading: NaN / Infinity robustness', () => {
  it('never emits non-finite numbers when the drawing mixes in NaN/Infinity points', () => {
    const scene = makeScene([risingLine]);
    const poisoned = wobble(risingLine, LINE_WOBBLE, 71).map((p, i) => {
      if (i === 3) return pt(NaN, p.y); // NaN x
      if (i === 7) return pt(p.x, Infinity); // +Infinity y
      if (i === 11) return pt(-Infinity, p.y); // -Infinity x
      return p;
    });
    const grade = (): Verdict => gradeDrawing(scene, [mkStroke(poisoned)]);
    expect(grade, 'gradeDrawing must not throw on non-finite points').not.toThrow();
    const v = grade();
    expect(hasNonFiniteNumbers(v), 'verdict must never contain NaN/Infinity').toBe(false);
    expect(['graded', 'unsure', 'refused', 'empty'], 'status must be a known verdict').toContain(v.status);
  });

  it('never emits non-finite numbers when the target mixes in NaN/Infinity points', () => {
    const poisonedTarget = risingLine.map((p, i) => {
      if (i === 5) return pt(NaN, NaN);
      if (i === 9) return pt(p.x, -Infinity);
      return p;
    });
    const scene = makeScene([poisonedTarget]);
    const grade = (): Verdict => gradeDrawing(scene, [mkStroke(wobble(risingLine, LINE_WOBBLE, 72))]);
    expect(grade, 'gradeDrawing must not throw on a non-finite target').not.toThrow();
    const v = grade();
    expect(hasNonFiniteNumbers(v), 'verdict must never contain NaN/Infinity').toBe(false);
    expect(['graded', 'unsure', 'refused', 'empty'], 'status must be a known verdict').toContain(v.status);
  });

  it('never emits non-finite numbers when both target and drawing are almost entirely non-finite', () => {
    const scene = makeScene([samplePath(() => NaN, 21)]);
    const grade = (): Verdict =>
      gradeDrawing(scene, [mkStroke([pt(NaN, NaN), pt(Infinity, 0), pt(0, -Infinity), pt(0.5, 0.5)])]);
    expect(grade, 'gradeDrawing must not throw when everything is non-finite').not.toThrow();
    const v = grade();
    expect(hasNonFiniteNumbers(v), 'verdict must never contain NaN/Infinity').toBe(false);
    expect(['graded', 'unsure', 'refused', 'empty'], 'status must be a known verdict').toContain(v.status);
  });
});

// ---------------------------------------------------------------------------
// drawBackLines must never claim success while errors are present
// ---------------------------------------------------------------------------

describe('drawBack shape grading: drawBackLines stays consistent with errors', () => {
  it('never includes peaksMatch or noBigErrors when the verdict carries errors', () => {
    const cases: [string, Verdict][] = [
      [
        'direction error (falling line drawn for rising target)',
        gradeDrawing(makeScene([risingLine]), [mkStroke(wobble(fallingLine, 0.01, 31))]),
      ],
      [
        'trough count error (hump drawn for U-shaped parabola)',
        gradeDrawing(makeScene([parabolaU]), [mkStroke(wobble(hump, 0.01, 32))]),
      ],
      [
        'shape error (parabola drawn for flat target)',
        gradeDrawing(makeScene([flatLine]), [mkStroke(wobble(parabolaU, 0.01, 33))]),
      ],
      [
        'peak/trough error (hump drawn for full sine wave)',
        gradeDrawing(sineScene, [mkStroke(wobble(hump, 0.01, 34))]),
      ],
    ];
    for (const [label, v] of cases) {
      if (v.status === 'graded') {
        expect(v.errors.length, label).toBeGreaterThan(0);
        const ks = lineKeys(v);
        expect(ks, label).not.toContain('drawBack.peaksMatch');
        expect(ks, label).not.toContain('drawBack.noBigErrors');
      } else {
        expect(['unsure', 'refused'], label).toContain(v.status);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// The right error is named, and same-count shapes are not cleared
// ---------------------------------------------------------------------------

describe('drawBack shape grading: named errors', () => {
  const errorsOf = (v: Verdict) => (v.status === 'graded' ? v.errors : []);

  it('names the direction for a line drawn the wrong way', () => {
    const v = gradeDrawing(makeScene([risingLine]), [mkStroke(wobble(fallingLine, 0.01, 41))]);
    expect(errorsOf(v)).toEqual([{ type: 'direction', direction: 'up' }]);
    expect(drawBackLines(v)).toEqual([{ key: 'drawBack.direction', params: { dir: 'up' } }]);
    const w = gradeDrawing(makeScene([fallingLine]), [mkStroke(wobble(risingLine, 0.01, 42))]);
    expect(errorsOf(w)).toEqual([{ type: 'direction', direction: 'down' }]);
  });

  it('names the missing trough for a line drawn for a U-shaped parabola', () => {
    const v = gradeDrawing(makeScene([parabolaU]), [mkStroke(flatLine)]);
    expect(errorsOf(v)).toEqual([{ type: 'troughCount', expected: 1, got: 0 }]);
    expect(lineKeys(v)).toEqual(['drawBack.troughCount']);
  });

  it('does not clear an upside-down sine wave (same peak and trough counts)', () => {
    const inverted = sineTarget.map((p) => pt(p.x, 1 - p.y));
    expectMismatchFlagged(gradeDrawing(sineScene, [mkStroke(inverted)]), 'inverted sine');
  });

  it('accepts redraws stretched unevenly (wider or taller than the original)', () => {
    for (const { name, scene, target, amp } of shapeCases) {
      for (const [kx, ky] of [[400, 200], [200, 400]] as const) {
        const drawn = wobble(target, amp, 14).map((p) => pt(p.x * kx, p.y * ky));
        expectCleanGraded(gradeDrawing(scene, [mkStroke(drawn)]), `${name} stretched ${kx}x${ky}`);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Bow: how the curve leaves its own end-to-end chord
// ---------------------------------------------------------------------------

/** y = f(u) with f rising from 0 to 1, drawn upward on screen. */
const rising = (f: (u: number) => number): Pt[] => samplePath((u) => 0.8 - 0.6 * f(u), 41);
const square = rising((u) => u * u);
const root = rising(Math.sqrt);
const steepExp = rising((u) => Math.expm1(4 * u) / Math.expm1(4));
const straight = rising((u) => u);

/** Slow hand drift (a few long waves) on top of the per-point jitter. */
function handWobble(points: Pt[], amp: number, seed: number): Pt[] {
  const rand = mulberry32(seed + 9000);
  const phase = rand() * 2 * Math.PI, waves = 1 + rand() * 2;
  return wobble(points, amp / 2, seed).map((p, i) => pt(p.x, p.y + amp * Math.sin(phase + (2 * Math.PI * waves * i) / (points.length - 1))));
}

describe('drawBack shape grading: bow against the end-to-end chord', () => {
  const wrong: [string, Pt[], Pt[]][] = [
    ['u^2 drawn as line', square, straight],
    ['steep exponential drawn as line', steepExp, straight],
    ['sqrt drawn as line', root, straight],
    ['u^2 drawn as sqrt', square, root],
    ['line drawn as u^2', straight, square],
  ];
  it.each(wrong)("is 'unsure' for %s", (name, target, drawn) => {
    const scene = makeScene([target]);
    expect(gradeDrawing(scene, [mkStroke(drawn)]).status, `${name}, exact`).toBe('unsure');
    for (let seed = 0; seed < 100; seed++) {
      for (const d of [wobble(drawn, LINE_WOBBLE, seed), handWobble(drawn, LINE_WOBBLE, seed)]) {
        expect(gradeDrawing(scene, [mkStroke(d)]).status, `${name}, seed=${seed}`).toBe('unsure');
      }
    }
  });

  const right: [string, DiagramScene, Pt[]][] = [
    ['parabola', makeScene([parabolaU]), parabolaU],
    ['half parabola', makeScene([square]), square],
    ['exponential', makeScene([steepExp]), steepExp],
    ['sqrt', makeScene([root]), root],
    ['line', makeScene([straight]), straight],
    ['sine', sineScene, sineTarget],
  ];
  it.each(right)('does not criticise, and mostly praises, a rough %s', (name, scene, target) => {
    let total = 0, praised = 0;
    for (let seed = 0; seed < 100; seed++) {
      const rough = seed % 2 ? handWobble(target, CURVE_WOBBLE, seed) : wobble(target, CURVE_WOBBLE, seed);
      const variants: Stroke[][] = [
        [rough],
        [rough.map((p) => pt(p.x * 400, p.y * 200))],
        [rough.map((p) => pt(p.x * 200, p.y * 400))],
        [reversed(rough)],
        splitStrokes(rough, 'overlap'),
        splitStrokes(rough, 'gap'),
      ];
      for (const strokes of variants) {
        const v = gradeDrawing(scene, strokes);
        if (v.status === 'graded') expect(v.errors, `${name}, seed=${seed}`).toEqual([]);
        else expect(v.status, `${name}, seed=${seed}`).toBe('unsure');
        total++;
        if (lineKeys(v).includes('drawBack.noBigErrors')) praised++;
      }
    }
    expect(praised / total, `${name} praised share`).toBeGreaterThanOrEqual(0.95);
  });
});
