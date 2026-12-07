import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { gradeDrawing, type Pt, type Stroke } from '../src/core/drawBack';
import sineJson from '../public/samples/sine.json';

const sine = sineJson as unknown as DiagramScene;

const triangle: DiagramScene = {
  version: 1,
  kind: 'geometry',
  title: 'Triangle',
  points: [
    { id: 'A', x: 0.25, y: 0.25, label: 'A' },
    { id: 'B', x: 0.7, y: 0.85, label: 'B' },
    { id: 'C', x: 0.25, y: 0.85, label: 'C' },
  ],
  segments: [
    { id: 'AB', a: 'A', b: 'B' },
    { id: 'BC', a: 'B', b: 'C' },
    { id: 'CA', a: 'C', b: 'A' },
  ],
  polylines: [],
  bars: [],
  axes: null,
  facts: [],
  aspect: 1,
};

function densify(a: Pt, b: Pt, k = 1, dx = 0, dy = 0): Pt[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(len / 0.01));
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: k * (a.x + t * (b.x - a.x)) + dx,
      y: k * (a.y + t * (b.y - a.y)) + dy,
    });
  }
  return pts;
}

function segStrokes(scene: DiagramScene, k = 1, dx = 0, dy = 0): Stroke[] {
  const byId = new Map((scene.points ?? []).map((p) => [p.id, p]));
  return (scene.segments ?? []).map((s) => densify(byId.get(s.a)!, byId.get(s.b)!, k, dx, dy));
}

function loopStroke(corners: readonly Pt[], k = 1, dx = 0, dy = 0): Stroke {
  const pts: Pt[] = [];
  for (let i = 0; i < corners.length; i++) {
    const seg = densify(corners[i]!, corners[(i + 1) % corners.length]!, k, dx, dy);
    if (i > 0) seg.shift();
    pts.push(...seg);
  }
  return pts;
}

function isValidConvexPolygon(pts: readonly Pt[]): boolean {
  const n = pts.length;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (!(diag > 0)) return false;

  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const c = pts[(i + 2) % n]!;
    const abx = b.x - a.x,
      aby = b.y - a.y;
    const bcx = c.x - b.x,
      bcy = c.y - b.y;
    const lenAB = Math.hypot(abx, aby);
    if (lenAB < 0.25 * diag) return false;
    const cross = abx * bcy - aby * bcx;
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;

    const u = { x: a.x - b.x, y: a.y - b.y };
    const v = { x: c.x - b.x, y: c.y - b.y };
    const cos = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y));
    const ang = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
    if (ang > 140) return false;
  }
  return true;
}

const polygonArb = fc
  .integer({ min: 3, max: 6 })
  .chain((n) =>
    fc.tuple(
      fc.constant(n),
      fc.array(
        fc.record({
          jitter: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
          r: fc.double({ min: 0.25, max: 0.4, noNaN: true }),
        }),
        { minLength: n, maxLength: n },
      ),
    ),
  )
  .map(([n, specs]) => {
    const step = (2 * Math.PI) / n;
    const pts: Pt[] = specs.map((s, i) => {
      const th = i * step + s.jitter * step;
      return { x: 0.5 + s.r * Math.cos(th), y: 0.5 + s.r * Math.sin(th) };
    });
    return pts;
  })
  .filter(isValidConvexPolygon)
  .map((pts): DiagramScene => {
    const n = pts.length;
    return {
      version: 1,
      kind: 'geometry',
      title: `Poly${n}`,
      points: pts.map((p, i) => ({
        id: `P${i}`,
        x: p.x,
        y: p.y,
        label: String.fromCharCode(65 + i),
      })),
      segments: pts.map((_, i) => ({
        id: `S${i}`,
        a: `P${i}`,
        b: `P${(i + 1) % n}`,
      })),
      polylines: [],
      bars: [],
      axes: null,
      facts: [],
      aspect: 1,
    };
  });

const graphArb = fc
  .record({
    A: fc.double({ min: 0.15, max: 0.4, noNaN: true }),
    f: fc.double({ min: 0.5, max: 3, noNaN: true }),
    phi: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
    samples: fc.integer({ min: 60, max: 120 }),
  })
  .map(({ A, f, phi, samples }): DiagramScene => {
    const points: [number, number][] = [];
    for (let i = 0; i < samples; i++) {
      const x = 0.1 + (0.8 * i) / (samples - 1);
      const y = 0.5 - A * Math.sin(2 * Math.PI * f * x + phi);
      points.push([x, y]);
    }
    return {
      version: 1,
      kind: 'function_graph',
      title: 'SineProp',
      points: [],
      segments: [],
      polylines: [{ id: 'c0', points }],
      bars: [],
      axes: { x_axis_y: 0.5, y_axis_x: 0.1 },
      facts: [],
      aspect: 1,
    };
  });

describe('drawBack properties', () => {
  it('P-DB1 prop: exact polygon drawing gives no errors', () => {
    fc.assert(
      fc.property(
        polygonArb,
        fc.double({ min: 50, max: 800, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        (scene, k, dx, dy) => {
          const n = scene.points!.length;
          const vSeg = gradeDrawing(scene, segStrokes(scene, k, dx, dy));
          expect(vSeg).toEqual({
            status: 'graded',
            kind: 'polygon',
            expected: n,
            got: n,
            errors: [],
          });
          if (n <= 5) {
            const vLoop = gradeDrawing(scene, [loopStroke(scene.points!, k, dx, dy)]);
            expect(vLoop).toEqual({
              status: 'graded',
              kind: 'polygon',
              expected: n,
              got: n,
              errors: [],
            });
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('P-DB2 prop: exact graph drawing gives no errors', () => {
    fc.assert(
      fc.property(
        graphArb,
        fc.double({ min: 50, max: 800, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        (scene, k, dx, dy) => {
          const stroke = scene.polylines![0]!.points.map(([x, y]) => ({
            x: k * x + dx,
            y: k * y + dy,
          }));
          const v = gradeDrawing(scene, [stroke]);
          expect(v.status).toBe('graded');
          if (v.status === 'graded') {
            expect(v.kind).toBe('graph');
            expect(v.errors).toEqual([]);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('P-DB3 prop: translation and scale do not change the verdict (polygons and graphs)', () => {
    const transform = (strokes: Stroke[], k: number, dx: number, dy: number): Stroke[] =>
      strokes.map((s) => s.map((p) => ({ x: k * p.x + dx, y: k * p.y + dy })));

    fc.assert(
      fc.property(
        polygonArb,
        fc.array(fc.double({ min: -0.15, max: 0.15, noNaN: true }), { minLength: 2, maxLength: 20 }),
        fc.option(
          fc.array(
            fc.record({
              x: fc.double({ min: 0, max: 1, noNaN: true }),
              y: fc.double({ min: 0, max: 1, noNaN: true }),
            }),
            { minLength: 2, maxLength: 15 },
          ),
        ),
        fc.constantFrom(0.25, 0.5, 2, 4),
        fc.double({ min: -300, max: 300, noNaN: true }),
        fc.double({ min: -300, max: 300, noNaN: true }),
        (scene, jitter, extra, k, dx, dy) => {
          const base = segStrokes(scene).map((s, si) =>
            s.map((p, pi) => ({
              x: p.x + jitter[(si * 3 + pi) % jitter.length]!,
              y: p.y + jitter[(si * 5 + pi + 1) % jitter.length]!,
            })),
          );
          if (extra) base.push(extra);
          expect(gradeDrawing(scene, transform(base, k, dx, dy))).toEqual(gradeDrawing(scene, base));
        },
      ),
      {
        numRuns: 200,
        // Regression: seed 906214031. Zigzag RDP tie on an equilateral triangle picked a different vertex after transform.
        examples: [
          [{"version":1,"kind":"geometry","title":"Poly3","points":[{"id":"P0","x":0.75,"y":0.5,"label":"A"},{"id":"P1","x":0.3580554383582111,"y":0.745855192621671,"label":"B"},{"id":"P2","x":0.3749999999999999,"y":0.2834936490538904,"label":"C"}],"segments":[{"id":"S0","a":"P0","b":"P1"},{"id":"S1","a":"P1","b":"P2"},{"id":"S2","a":"P2","b":"P0"}],"polylines":[],"bars":[],"axes":null,"facts":[],"aspect":1},[0.09665878083901641,0],[{"x":0,"y":0},{"x":0,"y":0}],0.25,0,0.11436695172412732] as never,
        ],
      },
    );

    fc.assert(
      fc.property(
        graphArb,
        fc.array(fc.double({ min: -0.15, max: 0.15, noNaN: true }), { minLength: 2, maxLength: 20 }),
        fc.option(
          fc.array(
            fc.record({
              x: fc.double({ min: 0, max: 1, noNaN: true }),
              y: fc.double({ min: 0, max: 1, noNaN: true }),
            }),
            { minLength: 2, maxLength: 15 },
          ),
        ),
        fc.constantFrom(0.25, 0.5, 2, 4),
        fc.double({ min: -300, max: 300, noNaN: true }),
        fc.double({ min: -300, max: 300, noNaN: true }),
        (scene, jitter, extra, k, dx, dy) => {
          const base: Stroke[] = [
            scene.polylines![0]!.points.map(([x, y], i) => ({
              x: x + jitter[i % jitter.length]!,
              y: y + jitter[(i + 1) % jitter.length]!,
            })),
          ];
          if (extra) base.push(extra);
          expect(gradeDrawing(scene, transform(base, k, dx, dy))).toEqual(gradeDrawing(scene, base));
        },
      ),
      {
        numRuns: 200,
        // Regression (NIGHT-bughunt): seed -1047209023. A 0.0889-high wiggle fitted to exactly the 0.08 prominence
        // threshold counted as a peak or not depending on float noise from translate/scale.
        examples: [
          [{"version":1,"kind":"function_graph","title":"SineProp","points":[],"segments":[],"polylines":[{"id":"c0","points":[[0.1,0.4536474508437579],[0.11355932203389832,0.44761439055480207],[0.1271186440677966,0.4416763736790019],[0.14067796610169492,0.43584417358326544],[0.15423728813559323,0.4301283716507088],[0.16779661016949154,0.42453933808281163],[0.18135593220338986,0.4190872130847213],[0.19491525423728814,0.413781888467839],[0.20847457627118646,0.40863298970306833],[0.22203389830508474,0.4036498584572866],[0.23559322033898306,0.39884153564472236],[0.24915254237288137,0.39421674502398973],[0.2627118644067797,0.3897838773705399],[0.27627118644067794,0.38555097525324467],[0.28983050847457625,0.38152571844273264],[0.30338983050847457,0.3777154099779519],[0.3169491525423729,0.37412696291623837],[0.3305084745762712,0.3707668877909291],[0.3440677966101695,0.3676412807992765],[0.3576271186440678,0.36475581274209434],[0.37118644067796613,0.3621157187352019],[0.38474576271186445,0.359725788711333],[0.39830508474576276,0.3575903587297428],[0.4118644067796611,0.35571330310927873],[0.4254237288135594,0.35409802739918883],[0.4389830508474576,0.3527474622004204],[0.4525423728813559,0.35166405784862004],[0.4661016949152542,0.35084977996847944],[0.47966101694915253,0.35030610590749556],[0.49322033898305095,0.3500340220556129],[0.5067796610169492,0.3500340220556129],[0.5203389830508475,0.35030610590749556],[0.5338983050847458,0.35084977996847944],[0.5474576271186441,0.35166405784862004],[0.5610169491525424,0.3527474622004204],[0.5745762711864407,0.35409802739918883],[0.588135593220339,0.35571330310927873],[0.6016949152542372,0.35759035872974276],[0.6152542372881356,0.359725788711333],[0.628813559322034,0.3621157187352019],[0.6423728813559322,0.36475581274209434],[0.6559322033898306,0.3676412807992765],[0.6694915254237288,0.37076688779092903],[0.6830508474576271,0.37412696291623837],[0.6966101694915254,0.3777154099779519],[0.7101694915254237,0.3815257184427326],[0.7237288135593221,0.38555097525324467],[0.7372881355932204,0.38978387737053993],[0.7508474576271187,0.39421674502398973],[0.764406779661017,0.39884153564472236],[0.7779661016949152,0.4036498584572866],[0.7915254237288136,0.4086329897030684],[0.8050847457627118,0.413781888467839],[0.8186440677966103,0.41908721308472136],[0.8322033898305085,0.42453933808281163],[0.8457627118644068,0.4301283716507087],[0.8593220338983051,0.4358441735832655],[0.8728813559322034,0.44167637367900187],[0.8864406779661018,0.44761439055480207],[0.9,0.4536474508437579]]}],"bars":[],"axes":{"x_axis_y":0.5,"y_axis_x":0.1},"facts":[],"aspect":1},[0,0],[{"x":0,"y":0.08888888888883884},{"x":0,"y":0},{"x":0,"y":0.9999999999994372},{"x":0,"y":0},{"x":0,"y":0}],0.25,0,-16.022222222232507] as never,
        ],
      },
    );
  });

  it('P-DB4 prop: never throws on arbitrary double strokes', () => {
    const statuses = new Set(['refused', 'empty', 'unsure', 'graded']);
    fc.assert(
      fc.property(
        fc.array(fc.array(fc.record({ x: fc.double(), y: fc.double() }))),
        (strokes) => {
          const v1 = gradeDrawing(triangle, strokes);
          const v2 = gradeDrawing(sine, strokes);
          expect(statuses.has(v1.status)).toBe(true);
          expect(statuses.has(v2.status)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});
