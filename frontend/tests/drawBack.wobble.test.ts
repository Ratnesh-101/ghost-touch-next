/** Regression: one corner of a wobbly but faithful pentagon was counted as two. */
import { expect, it } from 'vitest';
import type { DiagramScene } from '../src/core/scene';
import { gradeDrawing, type DrawBackVerdict, type Pt, type Stroke } from '../src/core/drawBack';

function poly(title: string, pts: Pt[]): DiagramScene {
  return {
    version: 1, kind: 'geometry', title,
    points: pts.map((p, i) => ({ id: `P${i}`, x: p.x, y: p.y, label: String.fromCharCode(65 + i) })),
    segments: pts.map((_, i) => ({ id: `S${i}`, a: `P${i}`, b: `P${(i + 1) % pts.length}` })),
    polylines: [], bars: [], axes: null, facts: [], aspect: 1,
  };
}
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
function line(a: Pt, b: Pt): Pt[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.01));
  return Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
}
const path = (pts: Pt[]): Pt[] => pts.slice(1).flatMap((p, i) => line(pts[i]!, p).slice(i > 0 ? 1 : 0));
const loop = (pts: Pt[]): Pt[] => path([...pts, pts[0]!]);
const criticised = (v: DrawBackVerdict): boolean => v.status === 'graded' && v.errors.length > 0;

function shake(strokes: Stroke[], s: { amp: number; freq: number; phase: number; noise: number[] }): Stroke[] {
  let k = 0;
  return strokes.map((st) => st.map((p) => {
    k++;
    return {
      x: p.x + s.amp * Math.sin(s.freq * k * 0.05 + s.phase) + s.noise[k % s.noise.length]!,
      y: p.y + s.amp * Math.cos(s.freq * k * 0.043 + s.phase) + s.noise[(k * 7 + 3) % s.noise.length]!,
    };
  }));
}

it('N3-1c pinned: a wobbly pentagon corner (seed 1537043322) is still one corner', () => {
  const p: Pt[] = [{x:0.75,y:0.5},{x:0.5772542485937369,y:0.7377641290737884},{x:0.29774575140626314,y:0.6469463130731183},{x:0.29774575140626314,y:0.35305368692688177},{x:0.5772542485937369,y:0.2622358709262116}];
  const r = 211325892 % 5, rp = [...p.slice(r), ...p.slice(0, r)];
  const st = shake([loop(rp)], {amp:0.009979453318155163,freq:8.999999999583215,phase:0,noise:[0,0,0,0,0,0,0]});
  expect(criticised(gradeDrawing(poly('P', p), st))).toBe(false);
});
