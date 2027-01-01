import LZString from 'lz-string';
import { describe, expect, it, vi } from 'vitest';
import { DRAW_BACK, gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import type { DiagramScene } from '../src/core/scene';
import { ShareError } from '../src/share/guard';
import { LIMITS } from '../src/share/limits';
import {
  decodeResult,
  encodeResult,
  RESULT_LIMITS,
  resultUrl,
} from '../src/share/result';

function makeMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePolygonScene(pts: Pt[], title = 'Shape'): DiagramScene {
  return {
    version: 1,
    kind: 'geometry',
    title,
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
    polylines: [],
    bars: [],
    axes: null,
    facts: [],
    aspect: 1,
  } as DiagramScene;
}

function makeGraphScene(pts: Pt[], title = 'Graph'): DiagramScene {
  return {
    version: 1,
    kind: 'function_graph',
    title,
    points: [],
    segments: [],
    polylines: [
      {
        id: 'curve0',
        points: pts.map((p) => [p.x, p.y] as [number, number]),
      },
    ],
    bars: [],
    axes: null,
    facts: [],
    aspect: 1,
  } as DiagramScene;
}

function drawPolygonLoop(corners: readonly Pt[], stepsPerEdge = 20, scale = 1, dx = 0, dy = 0): Stroke[] {
  const pts: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % corners.length]!;
    for (let j = 0; j < stepsPerEdge; j++) {
      const t = j / stepsPerEdge;
      pts.push({
        x: scale * (a.x + t * (b.x - a.x)) + dx,
        y: scale * (a.y + t * (b.y - a.y)) + dy,
      });
    }
  }
  pts.push({
    x: scale * corners[0]!.x + dx,
    y: scale * corners[0]!.y + dy,
  });
  return [pts];
}

const sampleTrianglePts: Pt[] = [
  { x: 0.2, y: 0.2 },
  { x: 0.8, y: 0.8 },
  { x: 0.2, y: 0.8 },
];
const sampleTriangle = makePolygonScene(sampleTrianglePts, 'Right Triangle');

describe('share/result', () => {
  describe('resultUrl', () => {
    it('formats #r= URL and cleans origin like shareUrl', () => {
      expect(resultUrl('https://ghosttouch.app', 'abc123')).toBe('https://ghosttouch.app/#r=abc123');
      expect(resultUrl('https://ghosttouch.app///', 'abc123')).toBe('https://ghosttouch.app/#r=abc123');
      expect(resultUrl('', 'abc123')).toBe('https://ghosttouch.app/#r=abc123');
      expect(resultUrl('null', 'abc123')).toBe('https://ghosttouch.app/#r=abc123');
      expect(resultUrl('javascript:alert(1)', 'abc123')).toBe('https://ghosttouch.app/#r=abc123');
      expect(resultUrl('http://localhost:5173/', 'abc123')).toBe('http://localhost:5173/#r=abc123');
    });
  });

  describe('round trip and simplification', () => {
    it('round-trips via raw, r=, #r=, and full URL', () => {
      const strokes = drawPolygonLoop(sampleTrianglePts, 25, 300, 20, 40);
      const encoded = encodeResult(sampleTriangle, strokes);

      for (const input of [
        encoded,
        `r=${encoded}`,
        `#r=${encoded}`,
        `https://ghosttouch.app/#r=${encoded}`,
      ]) {
        const decoded = decodeResult(input);
        expect(decoded.v).toBe(1);
        expect(decoded.k).toBe('result');
        expect(decoded.scene.kind).toBe('geometry');
        expect(decoded.strokes.length).toBe(1);
        expect(gradeDrawing(decoded.scene, decoded.strokes)).toEqual(
          gradeDrawing(sampleTriangle, strokes),
        );
      }
    });

    it('keeps at least DRAW_BACK.minInkPoints when simplifying a dense triangle', () => {
      const strokes = drawPolygonLoop(sampleTrianglePts, 30);
      const encoded = encodeResult(sampleTriangle, strokes);
      const decoded = decodeResult(encoded);
      const totalPts = decoded.strokes.reduce((n, s) => n + s.length, 0);
      expect(totalPts).toBeGreaterThanOrEqual(DRAW_BACK.minInkPoints);
      expect(gradeDrawing(decoded.scene, decoded.strokes)).toEqual(
        gradeDrawing(sampleTriangle, strokes),
      );
    });

    it('preserves verdict across 90 seeded drawings (triangles, quads, graphs)', () => {
      const rnd = makeMulberry32(424242);

      // 30 triangles
      for (let i = 0; i < 30; i++) {
        const pts: Pt[] = [
          { x: 0.2 + rnd() * 0.15, y: 0.2 + rnd() * 0.15 },
          { x: 0.7 + rnd() * 0.15, y: 0.25 + rnd() * 0.2 },
          { x: 0.35 + rnd() * 0.3, y: 0.7 + rnd() * 0.15 },
        ];
        const sc = makePolygonScene(pts, `Tri${i}`);
        const drawnPts = pts.map((p, idx) =>
          idx === i % 3 && i % 2 === 1
            ? { x: p.x + (rnd() - 0.5) * 0.25, y: p.y + (rnd() - 0.5) * 0.25 }
            : { x: p.x + (rnd() - 0.5) * 0.02, y: p.y + (rnd() - 0.5) * 0.02 },
        );
        const strokes = drawPolygonLoop(drawnPts, 16, 1 + rnd() * 200, rnd() * 50, rnd() * 50);
        const before = gradeDrawing(sc, strokes);
        const decoded = decodeResult(`#r=${encodeResult(sc, strokes)}`);
        const after = gradeDrawing(decoded.scene, decoded.strokes);
        expect(after).toEqual(before);
      }

      // 30 quads
      for (let i = 0; i < 30; i++) {
        const pts: Pt[] = [
          { x: 0.2 + rnd() * 0.1, y: 0.2 + rnd() * 0.1 },
          { x: 0.7 + rnd() * 0.1, y: 0.2 + rnd() * 0.1 },
          { x: 0.7 + rnd() * 0.1, y: 0.7 + rnd() * 0.1 },
          { x: 0.2 + rnd() * 0.1, y: 0.7 + rnd() * 0.1 },
        ];
        const sc = makePolygonScene(pts, `Quad${i}`);
        const drawnPts = pts.map((p, idx) =>
          idx === i % 4 && i % 2 === 1
            ? { x: p.x + (rnd() - 0.5) * 0.3, y: p.y + (rnd() - 0.5) * 0.3 }
            : { x: p.x + (rnd() - 0.5) * 0.02, y: p.y + (rnd() - 0.5) * 0.02 },
        );
        const strokes = drawPolygonLoop(drawnPts, 14, 1 + rnd() * 100, rnd() * 30, rnd() * 30);
        const before = gradeDrawing(sc, strokes);
        const decoded = decodeResult(encodeResult(sc, strokes));
        const after = gradeDrawing(decoded.scene, decoded.strokes);
        expect(after).toEqual(before);
      }

      // 30 graphs
      for (let i = 0; i < 30; i++) {
        const freq = i % 3 === 0 ? 1 : i % 3 === 1 ? 2 : 0.5;
        const amp = 0.25 + rnd() * 0.1;
        const targetPts: Pt[] = Array.from({ length: 40 }, (_, j) => {
          const u = j / 39;
          return { x: 0.1 + 0.8 * u, y: 0.5 - amp * Math.sin(u * Math.PI * freq) };
        });
        const sc = makeGraphScene(targetPts, `Graph${i}`);
        const flip = i % 4 === 1 ? -1 : 1;
        const drawn: Stroke[] = [
          targetPts.map((p) => ({
            x: p.x * 200 + 10 + (rnd() - 0.5) * 2,
            y: (0.5 + flip * (p.y - 0.5)) * 200 + 10 + (rnd() - 0.5) * 2,
          })),
        ];
        const before = gradeDrawing(sc, drawn);
        const decoded = decodeResult(encodeResult(sc, drawn));
        const after = gradeDrawing(decoded.scene, decoded.strokes);
        expect(after).toEqual(before);
      }
    });
  });

  describe('hostile, truncated, and invalid inputs', () => {
    it('rejects empty and prefix-only inputs with ShareError(empty)', () => {
      for (const bad of ['', '   ', '#r=', 'r=']) {
        expect(() => decodeResult(bad)).toThrow(ShareError);
        try {
          decodeResult(bad);
        } catch (e) {
          expect((e as ShareError).code).toBe('empty');
        }
      }
    });

    it('rejects garbage and truncated links with ShareError(bad-format)', () => {
      const encoded = encodeResult(sampleTriangle, drawPolygonLoop(sampleTrianglePts, 15));
      const truncated = encoded.slice(0, Math.floor(encoded.length / 2));

      for (const bad of ['!!!not-lz!!!', truncated, `#r=${truncated}`]) {
        expect(() => decodeResult(bad)).toThrow(ShareError);
        try {
          decodeResult(bad);
        } catch (e) {
          expect((e as ShareError).code).toBe('bad-format');
        }
      }
    });

    it('rejects oversized hash BEFORE calling LZString decompression', () => {
      const spy = vi.spyOn(LZString, 'decompressFromEncodedURIComponent');
      const huge = 'a'.repeat(LIMITS.maxHashChars + 1);
      try {
        expect(() => decodeResult(`#r=${huge}`)).toThrow(ShareError);
        try {
          decodeResult(`#r=${huge}`);
        } catch (e) {
          expect((e as ShareError).code).toBe('too-large');
        }
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    it('rejects zip bombs exceeding maxDecompressedChars', () => {
      const hugeJson = JSON.stringify({
        v: 1,
        k: 'result',
        scene: sampleTriangle,
        strokes: [[{ x: 0, y: 0 }]],
        pad: 'x'.repeat(LIMITS.maxDecompressedChars + 100),
      });
      const compressed = LZString.compressToEncodedURIComponent(hugeJson);
      expect(compressed.length).toBeLessThanOrEqual(LIMITS.maxHashChars);
      try {
        decodeResult(compressed);
        expect.fail('Expected ShareError');
      } catch (e) {
        expect(e).toBeInstanceOf(ShareError);
        expect((e as ShareError).code).toBe('too-large');
      }
    });

    it('rejects deep nesting, wrong version, wrong kind, and missing scene', () => {
      const deep = `${'{"a":'.repeat(40)}1${'}'.repeat(40)}`;
      const deepCompressed = LZString.compressToEncodedURIComponent(deep);
      expect(() => decodeResult(deepCompressed)).toThrow(ShareError);

      const wrongVer = LZString.compressToEncodedURIComponent(
        JSON.stringify({ v: 2, k: 'result', scene: sampleTriangle, strokes: [] }),
      );
      try {
        decodeResult(wrongVer);
      } catch (e) {
        expect((e as ShareError).code).toBe('bad-version');
      }

      const wrongKind = LZString.compressToEncodedURIComponent(
        JSON.stringify({ v: 1, k: 'share', scene: sampleTriangle, strokes: [] }),
      );
      try {
        decodeResult(wrongKind);
      } catch (e) {
        expect((e as ShareError).code).toBe('bad-format');
      }

      const missingScene = LZString.compressToEncodedURIComponent(
        JSON.stringify({ v: 1, k: 'result', strokes: [] }),
      );
      try {
        decodeResult(missingScene);
      } catch (e) {
        expect((e as ShareError).code).toBe('bad-scene');
      }
    });

    it('strips prototype pollution keys without throwing', () => {
      const rawJson = `{"v":1,"k":"result","__proto__":{"polluted":true},"scene":${JSON.stringify(sampleTriangle)},"strokes":[[{"x":0.2,"y":0.2}]]}`;
      const compressed = LZString.compressToEncodedURIComponent(rawJson);
      const decoded = decodeResult(compressed);
      expect((decoded as unknown as Record<string, unknown>).polluted).toBeUndefined();
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('rejects scenes with ink_check mismatch with ShareError(bad-scene)', () => {
      const refusedScene = {
        ...sampleTriangle,
        ink_check: 'mismatch',
      } as DiagramScene;
      const strokes = drawPolygonLoop(sampleTrianglePts, 15);
      expect(gradeDrawing(refusedScene, strokes)).toEqual({
        status: 'refused',
        reason: 'inkMismatch',
      });
      try {
        encodeResult(refusedScene, strokes);
        expect.fail('Expected ShareError');
      } catch (e) {
        expect(e).toBeInstanceOf(ShareError);
        expect((e as ShareError).code).toBe('bad-scene');
      }
    });

    it('rejects non-finite numbers and excessive strokes/points in encodeResult', () => {
      for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        try {
          encodeResult(sampleTriangle, [[{ x: badVal, y: 0.5 }]]);
          expect.fail('Expected ShareError');
        } catch (e) {
          expect(e).toBeInstanceOf(ShareError);
          expect((e as ShareError).code).toBe('bad-format');
        }
      }

      const tooManyStrokes: Stroke[] = Array.from(
        { length: RESULT_LIMITS.maxStrokes + 1 },
        () => [{ x: 0.2, y: 0.2 }],
      );
      try {
        encodeResult(sampleTriangle, tooManyStrokes);
        expect.fail('Expected ShareError');
      } catch (e) {
        expect(e).toBeInstanceOf(ShareError);
        expect((e as ShareError).code).toBe('too-large');
      }

      const tooManyPoints: Stroke[] = [
        Array.from({ length: RESULT_LIMITS.maxPoints + 1 }, (_, i) => ({
          x: (i % 100) / 100,
          y: Math.floor(i / 100) / 100,
        })),
      ];
      try {
        encodeResult(sampleTriangle, tooManyPoints);
        expect.fail('Expected ShareError');
      } catch (e) {
        expect(e).toBeInstanceOf(ShareError);
        expect((e as ShareError).code).toBe('too-large');
      }
    });

    it('rejects uncompressable oversized drawings with ShareError(too-large)', () => {
      const rnd = makeMulberry32(999);
      // Random unsimplifiable points across 150 strokes (4500 points total) so neither RDP nor LZ-string can shrink below maxHashChars
      const hugeStrokes: Stroke[] = Array.from({ length: 150 }, () =>
        Array.from({ length: 30 }, () => ({
          x: Math.round(rnd() * 100000) / 100000,
          y: Math.round(rnd() * 100000) / 100000,
        })),
      );
      try {
        encodeResult(sampleTriangle, hugeStrokes);
        expect.fail('Expected ShareError');
      } catch (e) {
        expect(e).toBeInstanceOf(ShareError);
        expect((e as ShareError).code).toBe('too-large');
      }
    });
  });
});

describe('result link coordinate bound', () => {
  it('rejects a huge but finite stroke coordinate', () => {
    const raw = LZString.compressToEncodedURIComponent(
      JSON.stringify({
        v: 1,
        k: 'result',
        scene: { version: 1, kind: 'geometry', title: 't', points: [{ id: 'A', x: 0.5, y: 0.5, label: 'A' }], segments: [], polylines: [], bars: [], axes: null, facts: [], aspect: 1 },
        strokes: [[{ x: 1e308, y: 0 }]],
      }),
    );
    expect(() => decodeResult(raw)).toThrowError(ShareError);
  });
});
