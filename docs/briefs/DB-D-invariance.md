# DB-D: P-DB3 translation/scale invariance fix

**For:** a Haiku agent applying it. **Author:** Claude Code (diagnosis + scratch verification). Do not commit.

## Failure
`frontend/tests/drawBack.prop.test.ts` › P-DB3, fast-check seed `906214031`. Equilateral triangle, jitter `[0.0967, 0]`, transform k=0.25, dy=0.114. Untransformed: `cornerCount got 7`. Transformed: `got 6`.

## Root cause
The bug is in `rdp()` in `frontend/src/core/drawBack.ts`. With jitter `[j, 0]` alternating, each stroke turns into an exact zigzag, so several points sit at **exactly the same** distance from the chord. `if (d > best)` keeps the first strict maximum. After translate/scale, normalising `(p - minX) / diag` adds ~1e-16 of float noise that breaks the tie a different way. RDP then splits at a different index and keeps a different set of vertices (same vertex count per stroke, different positions on the third stroke). Corner clustering then merges them into 7 vs 6 clusters. The clustering and thresholds are fine: no distance came within 1e-6 of `clusterRadius`.

## Fix
Treat distances within `1e-9` (bbox-diagonal units) of the maximum as ties, and pick the first such index. The threshold `best > eps` is unchanged. The property and `numRuns` are unchanged. The counterexample becomes a fixed `examples` entry.

## Exact diff (save as a file, then `git apply <file>` from repo root)
```diff
--- a/frontend/src/core/drawBack.ts
+++ b/frontend/src/core/drawBack.ts
@@ -86,6 +86,8 @@
   return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
 }
 
+const RDP_TIE = 1e-9; // in bbox-diagonal units
+
 /** Ramer-Douglas-Peucker, iterative. Keeps both ends (a closed stroke keeps its start twice). */
 export function rdp(pts: readonly Pt[], eps: number): Pt[] {
   if (pts.length < 3) return [...pts];
@@ -94,9 +96,14 @@
   const stack: [number, number][] = [[0, pts.length - 1]];
   while (stack.length) {
     const [i, j] = stack.pop()!;
-    let best = -1, idx = -1;
-    for (let k = i + 1; k < j; k++) { const d = distToSeg(pts[k]!, pts[i]!, pts[j]!); if (d > best) { best = d; idx = k; } }
-    if (idx > 0 && best > eps) { keep[idx] = true; stack.push([i, idx], [idx, j]); }
+    const ds: number[] = [];
+    let best = -1;
+    for (let k = i + 1; k < j; k++) { const d = distToSeg(pts[k]!, pts[i]!, pts[j]!); ds[k] = d; if (d > best) best = d; }
+    if (!(best > eps)) continue;
+    // Near-equal distances are ties: take the first, so float noise from translate/scale cannot pick another vertex.
+    let idx = i + 1;
+    while (ds[idx]! < best - RDP_TIE) idx++;
+    keep[idx] = true; stack.push([i, idx], [idx, j]);
   }
   return pts.filter((_, k) => keep[k]);
 }
--- a/frontend/tests/drawBack.prop.test.ts
+++ b/frontend/tests/drawBack.prop.test.ts
@@ -262,7 +262,13 @@
           expect(gradeDrawing(scene, transform(base, k, dx, dy))).toEqual(gradeDrawing(scene, base));
         },
       ),
-      { numRuns: 200 },
+      {
+        numRuns: 200,
+        // Regression: seed 906214031. Zigzag RDP tie on an equilateral triangle picked a different vertex after transform.
+        examples: [
+          [{"version":1,"kind":"geometry","title":"Poly3","points":[{"id":"P0","x":0.75,"y":0.5,"label":"A"},{"id":"P1","x":0.3580554383582111,"y":0.745855192621671,"label":"B"},{"id":"P2","x":0.3749999999999999,"y":0.2834936490538904,"label":"C"}],"segments":[{"id":"S0","a":"P0","b":"P1"},{"id":"S1","a":"P1","b":"P2"},{"id":"S2","a":"P2","b":"P0"}],"polylines":[],"bars":[],"axes":null,"facts":[],"aspect":1},[0.09665878083901641,0],[{"x":0,"y":0},{"x":0,"y":0}],0.25,0,0.11436695172412732] as never,
+        ],
+      },
     );
 
     fc.assert(
```

## Verify
```bash
export PATH=$HOME/.local/node22/bin:$PATH
cd frontend
npx vitest run tests/drawBack.prop.test.ts tests/drawBack.core.test.ts tests/drawBack.flow.test.ts tests/explore.drawBack.test.tsx
```
Expected: all pass (scratch result: prop 4/4; core+flow+explore 22/22).

## Already verified by Claude Code (scratch copy, not the repo)
- The new example **fails on the old `drawBack.ts`** and passes on the new one.
- The whole `drawBack.prop.test.ts` file passed under 25 seeds via `fc.configureGlobal({ seed })`: 906214031, 1, 2, 3, 5, 7, 11, 13, 17, 42, 99, 123, 456, 789, 1000, 2024, 31337, 65535, 99999, 123456, 271828, 314159, 777777, 2015557209, 8675309.
- `tsc --noEmit` reports no errors in drawBack files.
- `git apply --check` succeeds against the current working tree.
