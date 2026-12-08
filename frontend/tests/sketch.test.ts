/**
 * Sound Sketch on the three bundled samples (oracles worked out by hand, before the module).
 *
 * triangle.json: A (0.25, 0.25), B (0.7, 0.85), C (0.25, 0.85); sides CA (vertical), AB, BC (flat
 * bottom). Heard: start high at A on the left, fall along AB to B on the right, then return flat and
 * low along BC to C on the left. Clicks: A and B on the way out, C on the way back.
 * barchart.json: 4 bars, left to right Q1..Q4, one click per bar top.
 * sine.json: one curve with one clear peak, so the summary is "1 peak".
 */
import { describe, expect, it } from 'vitest';
import triangleJson from '../public/samples/triangle.json';
import sineJson from '../public/samples/sine.json';
import barchartJson from '../public/samples/barchart.json';
import type { DiagramScene } from '../src/core/scene';
import { pitchForY } from '../src/core/pitch';
import { buildSketch, SKETCH, SKETCH_MAX_MS, type SketchEvent } from '../src/core/sketch';

const triangle = triangleJson as unknown as DiagramScene;
const sine = sineJson as unknown as DiagramScene;
const barchart = barchartJson as unknown as DiagramScene;

type Tone = Extract<SketchEvent, { kind: 'tone' }>;
type Click = Extract<SketchEvent, { kind: 'click' }>;
const tonesOf = (ev: readonly SketchEvent[]): Tone[] => ev.filter((e): e is Tone => e.kind === 'tone');
const clicksOf = (ev: readonly SketchEvent[]): Click[] => ev.filter((e): e is Click => e.kind === 'click');

describe('buildSketch on the triangle', () => {
  const s = buildSketch(triangle);
  if (s.status !== 'ok') throw new Error('triangle should be playable');
  const tones = tonesOf(s.events);
  const clicks = clicksOf(s.events);

  it('starts at A: left (pan -0.5) and high (pitch of y 0.25)', () => {
    expect(tones[0]?.pan).toBeCloseTo(-0.5, 6);
    expect(tones[0]?.hz).toBeCloseTo(pitchForY(0.25), 6);
    expect(tones[0]!.t).toBeGreaterThanOrEqual(SKETCH.leadMs);
  });

  it('reaches B on the right (pan 0.4) low, comes back flat and low, then glides up side CA', () => {
    const iRight = tones.findIndex((e) => Math.abs(e.pan - 0.4) < 1e-6);
    expect(iRight).toBeGreaterThan(0);
    expect(tones[iRight]?.hz).toBeCloseTo(pitchForY(0.85), 6);
    const back = tones.slice(iRight + 1);
    expect(back.length).toBeGreaterThan(5);
    // Along BC (right of the left edge) the return is flat and low.
    for (const e of back.filter((t) => t.pan > -0.5 + 1e-6)) expect(e.hz).toBeCloseTo(pitchForY(0.85), 6);
    // At the left edge (pan -0.5) the vertical side CA is a rising glide ending at A's height.
    const glide = back.filter((t) => Math.abs(t.pan + 0.5) < 1e-6);
    for (let i = 1; i < glide.length; i++) expect(glide[i]!.hz).toBeGreaterThanOrEqual(glide[i - 1]!.hz - 1e-9);
    expect(glide[glide.length - 1]?.hz).toBeCloseTo(pitchForY(0.25), 6);
  });

  it('the way out falls in pitch (A is above B)', () => {
    const iRight = tones.findIndex((e) => Math.abs(e.pan - 0.4) < 1e-6);
    const out = tones.slice(0, iRight + 1);
    for (let i = 1; i < out.length; i++) expect(out[i]!.hz).toBeLessThanOrEqual(out[i - 1]!.hz + 1e-9);
  });

  it('clicks A, then B, then C (on the way back)', () => {
    expect(clicks.map((c) => Number(c.pan.toFixed(6)))).toEqual([-0.5, 0.4, -0.5]);
    const iRight = s.events.findIndex((e) => e.kind === 'tone' && Math.abs(e.pan - 0.4) < 1e-6);
    const cClick = s.events.lastIndexOf(clicks[2]!);
    expect(cClick).toBeGreaterThan(iRight);
  });

  it('says 3 corners, after the tone stops, within the bound', () => {
    expect(s.summary).toEqual({ kind: 'corners', n: 3 });
    expect(s.durationMs).toBeLessThanOrEqual(SKETCH_MAX_MS);
    expect(s.durationMs).toBeGreaterThanOrEqual(3500);
  });
});

describe('buildSketch on the bar chart', () => {
  const s = buildSketch(barchart);
  if (s.status !== 'ok') throw new Error('bar chart should be playable');

  it('one click per bar, left to right, at each centre', () => {
    const bars = [...(barchart.bars ?? [])].sort((a, b) => a.x0 - b.x0);
    expect(clicksOf(s.events).map((c) => c.pan)).toEqual(bars.map((b) => b.x0 + b.x1 - 1).map((p) => expect.closeTo(p, 6)));
  });

  it('plays each bar top at its own pitch, silence in the gaps', () => {
    const hz = new Set(tonesOf(s.events).map((e) => e.hz.toFixed(6)));
    for (const b of barchart.bars ?? []) expect(hz.has(pitchForY(b.y_top).toFixed(6))).toBe(true);
    const tones = s.events.filter((e) => e.kind === 'tone' || e.kind === 'silence');
    // At least one silence between the first and the last tone (the gaps between bars).
    const first = tones.findIndex((e) => e.kind === 'tone');
    const lastTone = tones.map((e) => e.kind).lastIndexOf('tone');
    expect(tones.slice(first, lastTone).some((e) => e.kind === 'silence')).toBe(true);
  });

  it('says 4 bars', () => {
    expect(s.summary).toEqual({ kind: 'bars', n: 4 });
  });
});

describe('buildSketch on the sine graph', () => {
  it('sweeps the curve left to right and counts its one peak', () => {
    const s = buildSketch(sine);
    if (s.status !== 'ok') throw new Error('sine should be playable');
    expect(clicksOf(s.events)).toHaveLength(0);
    const tones = tonesOf(s.events);
    expect(tones.length).toBeGreaterThan(40);
    expect(s.summary).toEqual({ kind: 'peaks', n: 1 });
  });

  it('a graph whose peaks are uncertain says how many curves instead', () => {
    const wobbly: DiagramScene = {
      ...sine,
      polylines: [
        { id: 'a', points: [[0.1, 0.5], [0.3, 0.2], [0.5, 0.5]] },
        { id: 'b', points: [[0.55, 0.5], [0.7, 0.8], [0.9, 0.5]] },
      ],
    };
    const s = buildSketch(wobbly);
    if (s.status !== 'ok') throw new Error('should be playable');
    expect(s.summary).toEqual({ kind: 'curves', n: 2 });
  });
});

describe('unavailable scenes', () => {
  it('Raw Mode and unknown kinds are unavailable', () => {
    expect(buildSketch(triangle, { raw: true }).status).toBe('unavailable');
    expect(buildSketch({ ...triangle, kind: 'unknown' }).status).toBe('unavailable');
  });
  it('a geometry scene with no lines, or a single vertical line, is unavailable', () => {
    expect(buildSketch({ ...triangle, segments: [] }).status).toBe('unavailable');
    expect(
      buildSketch({
        kind: 'geometry',
        points: [
          { id: 'a', x: 0.5, y: 0.1 },
          { id: 'b', x: 0.5, y: 0.9 },
        ],
        segments: [{ id: 's', a: 'a', b: 'b' }],
      }).status,
    ).toBe('unavailable');
  });
});

describe('review findings (SKETCH_REVIEW_agy): core', () => {
  it('finding 1: a narrow bar between grid samples (0.4911 and 0.5000) is still heard at its own pitch', () => {
    const scene: DiagramScene = {
      kind: 'bar_chart',
      bars: [
        { id: 'a', label: 'A', value: 1, x0: 0.1, x1: 0.2, y_top: 0.6, y_base: 0.9 },
        { id: 'n', label: 'N', value: 9, x0: 0.492, x1: 0.498, y_top: 0.2, y_base: 0.9 },
        { id: 'b', label: 'B', value: 1, x0: 0.8, x1: 0.9, y_top: 0.6, y_base: 0.9 },
      ],
    };
    const s = buildSketch(scene);
    if (s.status !== 'ok') throw new Error('should be playable');
    const narrow = tonesOf(s.events).filter((e) => Math.abs(e.hz - pitchForY(0.2)) < 1e-6);
    expect(narrow.length).toBeGreaterThan(0);
    // ...and it is followed by a silence before the next bar (not held over the gap).
    const i = s.events.indexOf(narrow[narrow.length - 1]!);
    expect(s.events.slice(i + 1).find((e) => e.kind === 'tone' || e.kind === 'silence')?.kind).toBe('silence');
  });

  it('finding 2: a rectangle glides down its right side and back up its left side', () => {
    const rect: DiagramScene = {
      kind: 'geometry',
      points: [
        { id: 'A', x: 0.2, y: 0.2 },
        { id: 'B', x: 0.8, y: 0.2 },
        { id: 'C', x: 0.8, y: 0.8 },
        { id: 'D', x: 0.2, y: 0.8 },
      ],
      segments: [
        { id: 'AB', a: 'A', b: 'B' },
        { id: 'BC', a: 'B', b: 'C' },
        { id: 'CD', a: 'C', b: 'D' },
        { id: 'DA', a: 'D', b: 'A' },
      ],
    };
    const s = buildSketch(rect);
    if (s.status !== 'ok') throw new Error('should be playable');
    const tones = tonesOf(s.events);
    const mid = pitchForY(0.5);
    // Some tone at the right edge sounds a height between top and bottom (the glide down)...
    const right = tones.filter((e) => Math.abs(e.pan - 0.6) < 1e-6);
    expect(right.some((e) => Math.abs(e.hz - mid) < 120)).toBe(true);
    // ...and the glide at the right takes real time, not 0 ms.
    expect(right[right.length - 1]!.t - right[0]!.t).toBeGreaterThanOrEqual(150);
    // The last tones glide up the left side and end at the top.
    const left = tones.filter((e) => Math.abs(e.pan + 0.6) < 1e-6);
    expect(left[left.length - 1]!.hz).toBeCloseTo(pitchForY(0.2), 6);
    expect(left.some((e) => Math.abs(e.hz - mid) < 120)).toBe(true);
  });

  it('finding 2: the triangle ends with a glide up its vertical side CA to A', () => {
    const s = buildSketch(triangle);
    if (s.status !== 'ok') throw new Error('should be playable');
    const tones = tonesOf(s.events);
    expect(tones[tones.length - 1]!.hz).toBeCloseTo(pitchForY(0.25), 6);
    expect(tones[tones.length - 1]!.pan).toBeCloseTo(-0.5, 6);
  });

  it('finding 3: geometry drawn only as polylines does not claim 0 corners', () => {
    const s = buildSketch({
      kind: 'geometry',
      points: [],
      polylines: [{ id: 'p', points: [[0.2, 0.8], [0.5, 0.2], [0.8, 0.8], [0.2, 0.8]] }],
    });
    if (s.status !== 'ok') throw new Error('should be playable');
    expect(s.summary).toEqual({ kind: 'curves', n: 1 });
  });

  it('finding 6: graph curves listed right to left are still heard left to right', () => {
    const s = buildSketch({
      ...sine,
      polylines: [
        { id: 'r', points: [[0.6, 0.5], [0.9, 0.3]] },
        { id: 'l', points: [[0.1, 0.5], [0.4, 0.3]] },
      ],
    });
    if (s.status !== 'ok') throw new Error('should be playable');
    const pans = tonesOf(s.events).map((e) => e.pan);
    for (let i = 1; i < pans.length; i++) expect(pans[i]!).toBeGreaterThanOrEqual(pans[i - 1]! - 1e-9);
  });

  it('finding 6: a zero-width curve beside a real one adds no zero-length blip', () => {
    const s = buildSketch({
      ...sine,
      polylines: [
        { id: 'v', points: [[0.5, 0.2], [0.5, 0.8]] },
        { id: 'c', points: [[0.1, 0.5], [0.9, 0.3]] },
      ],
    });
    if (s.status !== 'ok') throw new Error('should be playable');
    const pans = tonesOf(s.events).map((e) => e.pan);
    for (let i = 1; i < pans.length; i++) expect(pans[i]!).toBeGreaterThanOrEqual(pans[i - 1]! - 1e-9);
  });
});
