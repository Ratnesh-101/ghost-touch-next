# IW-D — fix the Ink Witness build (plan by Claude Code, for agy to apply)

FILES: backend/app/verify_ink.py, backend/app/schema.py, backend/app/ask.py, backend/app/main.py, backend/tests/test_iw_pipeline.py, backend/tests/test_iw_verify_ink.py, backend/tests/test_iw_verify_ink_props.py, frontend/src/api/scene.ts, frontend/src/types/scene.gen.ts (regenerate only, never hand-edit)

Do NOT edit test_export_schema.py, test_fixtures.py or test_hx4_schema_contract.py.

## Why the tests fail (proved with experiments)
1. **Old contract tests (4 fails):** `ink_check` was added to `DiagramScene`, so the schema and `model_dump()` changed. Fix: take `ink_check` off `DiagramScene` and put it on the `/api/v1/scene` response (`{"scene", "mode", "ink_check"}`; the key is only there for function_graph scenes). The frontend copies it onto the scene object.
2. **Ink checker always returned None (5 fails):** opencv-python-headless 5.0 (`requirements.lock`) returns `cv2.findNonZero` as shape (N, 2), not (N, 1, 2). `nz[:, 0, 0]` threw IndexError, the blanket `except` swallowed it, and every call returned None. Fix: use `np.nonzero(edges)`.
3. **Hidden false warning:** once (2) was fixed, the honesty property `test_p_iw2` found a **false "mismatch"** on the same curve (a parabola, amp 0.25). Cause: the fit always put the scene box's centre on the ink bbox centre. When the photo shows only the curve, the ink bbox is the curve's own extent, not the scene box. Fix: also try a second anchor that fits the samples' own bbox to the ink bbox, and keep the best score. Extra hypotheses can only raise the best score, so a warning gets rarer, never more common. Thresholds are unchanged.
4. **Timeout path could warn:** when the search ran out of time it returned a verdict from a partial search, which could be "mismatch". Fix: a partial search may only say "match", otherwise None. The search also stops early once the score reaches MATCH_MIN.
5. **ruff (3 errors):** add `strict=True` to `zip(ts, ys)` in the three IW test files. Run `ruff format` on verify_ink.py.

Grid check (324 same-curve cases: sine, parabola and cubic, with and without axes): 0 mismatch, all "match". On mismatched curves: 210 mismatch, 96 None, 18 match (silence is the safe side).

## Exact changes
A verified copy of every file is at
`<scratchpad>/iwfix/{backend,frontend}/...`.
You can copy those 8 files over the repo exactly, or apply the diff below. validate.py keeps its `data.pop("ink_check", None)`, which is harmless. App.tsx, navigation.ts and the frontend IW tests need no change: navigation.ts already reads `ink_check` through a cast, and the backend ignores the extra key on /ask and /validate (pydantic `extra="ignore"`).

After applying: `cd backend && python -m app.export_schema && cd ../frontend && npm run gen:types`. `scene.gen.ts` should then be byte-identical to HEAD (verified).

```diff
--- a/backend/app/verify_ink.py
+++ b/backend/app/verify_ink.py
@@ -199,11 +199,12 @@
         if density > _DENSITY_MAX:
             return None
 
-        nz = cv2.findNonZero(edges)
-        if nz is None or len(nz) == 0:
+        # np.nonzero, not cv2.findNonZero: OpenCV 5 returns (N, 2), OpenCV 4 (N, 1, 2).
+        ys_idx, xs_idx = np.nonzero(edges)
+        if xs_idx.size == 0:
             return None
-        xs = nz[:, 0, 0].astype(np.float64)
-        ys = nz[:, 0, 1].astype(np.float64)
+        xs = xs_idx.astype(np.float64)
+        ys = ys_idx.astype(np.float64)
         x0, x1 = np.percentile(xs, [1.0, 99.0])
         y0, y1 = np.percentile(ys, [1.0, 99.0])
         rect_w = float(x1 - x0)
@@ -214,27 +215,47 @@
         cx = float(x0 + rect_w / 2.0)
         cy = float(y0 + rect_h / 2.0)
         aspect = float(scene.aspect)
+
+        # Two hypotheses for where the scene box sits on the ink:
+        #   A. the ink rect IS the scene box (photo shows axes/frame around the curve);
+        #   B. the ink rect is the CURVE's own extent (photo shows little but the curve).
+        # Each anchor is (box_w, box_h, u, v): normalized point (u, v) lands on (cx, cy).
+        anchors: list[tuple[float, float, float, float]] = []
         if rect_w >= rect_h:
-            base_w = rect_w
-            base_h = rect_w / aspect
+            anchors.append((rect_w, rect_w / aspect, 0.5, 0.5))
         else:
-            base_h = rect_h
-            base_w = rect_h * aspect
+            anchors.append((rect_h * aspect, rect_h, 0.5, 0.5))
+        sx0, sy0 = samples.min(axis=0)
+        sx1, sy1 = samples.max(axis=0)
+        dx = float(sx1 - sx0)
+        dy = float(sy1 - sy0)
+        fits = []
+        if dx > 0.05:
+            fits.append(rect_w / dx)
+        if dy > 0.05:
+            fits.append(rect_h * aspect / dy)
+        if fits:
+            bw_b = min(fits)
+            anchors.append((bw_b, bw_b / aspect, float(sx0 + dx / 2.0), float(sy0 + dy / 2.0)))
 
         deadline = time.monotonic() + max(0.0, budget_s)
         best = 0.0
-        for s in _SCALES:
-            bw = base_w * s
-            bh = base_h * s
-            for ox in _OFFSETS:
-                bx = cx - bw / 2.0 + ox * base_w
-                for oy in _OFFSETS:
-                    if time.monotonic() > deadline:
-                        return _verdict_from_score(best)
-                    by = cy - bh / 2.0 + oy * base_h
-                    score = score_fit(near, samples, (bx, by, bw, bh), tol_px=TOL_PX)
-                    if score > best:
-                        best = score
+        for base_w, base_h, au, av in anchors:
+            for s in _SCALES:
+                bw = base_w * s
+                bh = base_h * s
+                for ox in _OFFSETS:
+                    bx = cx - au * bw + ox * base_w
+                    for oy in _OFFSETS:
+                        if time.monotonic() > deadline:
+                            # Out of time: a partial search may only ever say "match".
+                            return "match" if best >= MATCH_MIN else None
+                        by = cy - av * bh + oy * base_h
+                        score = score_fit(near, samples, (bx, by, bw, bh), tol_px=TOL_PX)
+                        if score > best:
+                            best = score
+                        if best >= MATCH_MIN:
+                            return "match"
 
         return _verdict_from_score(best)
     except Exception as exc:
--- a/backend/app/schema.py
+++ b/backend/app/schema.py
@@ -99,12 +99,6 @@
         allow_inf_nan=False,
         description="Aspect ratio (width / height) of the diagram's bounding box",
     )
-    ink_check: Literal["match", "mismatch"] | None = Field(
-        default=None,
-        description="Server-only ink check of function_graph curves against the photo. "
-        "'mismatch' = the drawn curve does not follow the ink; null = not checked or unsure. "
-        "Never a claim that the diagram is correct.",
-    )
 
     @model_validator(mode="after")
     def _check_invariants(self) -> DiagramScene:
--- a/backend/app/ask.py
+++ b/backend/app/ask.py
@@ -301,7 +301,6 @@
                 compact_polylines.append(poly.model_dump(exclude_none=True))
         compact["polylines"] = compact_polylines
 
-    compact.pop("ink_check", None)
     return compact
 
 
--- a/backend/app/main.py
+++ b/backend/app/main.py
@@ -800,16 +800,18 @@
         ai_deadline = start_time + ai_budget
 
         async def ai_payload(scene: Any, provider: str, note: str = "") -> dict[str, Any]:
+            ink: dict[str, Any] = {}
             if getattr(scene, "kind", None) == "function_graph":
                 ink_start = time.monotonic()
                 verdict = None
                 try:
                     verdict = await asyncio.to_thread(check_ink, image_bytes, scene)
-                    scene = scene.model_copy(update={"ink_check": verdict})
                 except Exception as exc:
                     logger.info("ink_check skipped on error: %s", exc)
                 ink_ms = int((time.monotonic() - ink_start) * 1000)
                 logger.info("ink_check verdict=%s elapsed_ms=%d", verdict, ink_ms)
+                # On the response, never on DiagramScene: the scene contract stays unchanged.
+                ink = {"ink_check": verdict}
 
             # A8: Return 'ai' to client; provider name kept in server logs only
             response.headers["X-Vision-Provider"] = "ai"
@@ -820,7 +822,7 @@
                 note,
                 elapsed_ms,
             )
-            return {"scene": scene.model_dump(), "mode": "ai"}
+            return {"scene": scene.model_dump(), "mode": "ai", **ink}
 
         async def attempt_ai() -> tuple[dict[str, Any] | None, str]:
             """One AI extraction plus at most one validation retry.
--- a/backend/tests/test_iw_pipeline.py
+++ b/backend/tests/test_iw_pipeline.py
@@ -37,7 +37,7 @@
 def _sine_points(n: int = 120) -> list[list[float]]:
     ts = np.linspace(0.0, 1.0, n)
     ys = 0.5 - 0.4 * np.sin(2.0 * np.pi * ts)
-    return [[float(t), float(y)] for t, y in zip(ts, ys)]
+    return [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]
 
 
 def _make_sine_png() -> bytes:
@@ -87,7 +87,8 @@
         files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
     )
     assert resp.status_code == 200
-    assert resp.json()["scene"]["ink_check"] == "match"
+    assert resp.json()["ink_check"] == "match"
+    assert "ink_check" not in resp.json()["scene"]
 
     scene_cache.clear()
     mismatching_scene = {
@@ -102,7 +103,8 @@
         files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
     )
     assert resp2.status_code == 200
-    assert resp2.json()["scene"]["ink_check"] == "mismatch"
+    assert resp2.json()["ink_check"] == "mismatch"
+    assert "ink_check" not in resp2.json()["scene"]
 
 
 def test_scene_pipeline_check_ink_exception_returns_200_null(
@@ -136,7 +138,8 @@
         files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
     )
     assert resp.status_code == 200
-    assert resp.json()["scene"]["ink_check"] is None
+    assert resp.json()["ink_check"] is None
+    assert "ink_check" not in resp.json()["scene"]
 
 
 def test_validate_strips_client_ink_check() -> None:
@@ -160,7 +163,7 @@
     assert resp.status_code == 200
     data = resp.json()
     assert data["ok"] is True
-    assert data["scene"]["ink_check"] is None
+    assert "ink_check" not in data["scene"]
 
 
 def test_ask_compact_scene_excludes_ink_check() -> None:
@@ -168,7 +171,6 @@
         version=1,
         kind="function_graph",
         polylines=[Polyline(id="c1", points=[[0.0, 0.5], [1.0, 0.5]])],
-        ink_check="mismatch",
     )
     assert "ink_check" not in compact_scene(scene)
     assert "ink_check" not in compact_scene(scene, drop_coordinates=True)
--- a/backend/tests/test_iw_verify_ink.py
+++ b/backend/tests/test_iw_verify_ink.py
@@ -21,7 +21,7 @@
 def _sine_points(n: int = 200) -> list[list[float]]:
     ts = np.linspace(0.0, 1.0, n)
     ys = 0.5 - 0.4 * np.sin(2.0 * np.pi * ts)
-    return [[float(t), float(y)] for t, y in zip(ts, ys)]
+    return [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]
 
 
 def _draw_curve_png(
@@ -174,4 +174,4 @@
         "aspect": 1.5,
     }
     scene = DiagramScene.model_validate(old_scene_dict)
-    assert scene.ink_check is None
+    assert "ink_check" not in scene.model_dump()
--- a/backend/tests/test_iw_verify_ink_props.py
+++ b/backend/tests/test_iw_verify_ink_props.py
@@ -51,7 +51,7 @@
     else:
         ys = 0.1 + 4.0 * amp * (ts - 0.5) ** 2
     ys = np.clip(ys, 0.05, 0.95)
-    pts = [[float(t), float(y)] for t, y in zip(ts, ys)]
+    pts = [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]
 
     width, height = 600, 400
     x0, y0, bw, bh = 60, 40, 480, 320
--- a/frontend/src/api/scene.ts
+++ b/frontend/src/api/scene.ts
@@ -268,8 +268,16 @@
   if (scene === undefined || (mode !== 'ai' && mode !== 'raw')) {
     throw new SceneRequestError('bad-response');
   }
+  // Ink witness rides on the response, not in DiagramScene; keep it on the scene object
+  // (extra key, ignored by the backend) so Explore can warn. Only a real "mismatch" is kept.
+  const withInk: DiagramScene =
+    data['ink_check'] === 'mismatch'
+      ? ({ ...scene, ink_check: 'mismatch' } as DiagramScene)
+      : scene;
   const reason = data['reason'];
-  return typeof reason === 'string' ? { scene, mode, reason } : { scene, mode };
+  return typeof reason === 'string'
+    ? { scene: withInk, mode, reason }
+    : { scene: withInk, mode };
 }
 
 export function defaultBaseUrl(): string {
```

## Verify (results from the scratch copy)
- Backend, Python 3.11: `945 passed, 1 skipped` (was 9 failed).
- `ruff check .`: all checks passed. `ruff format --check .`: 95 files already formatted.
- Frontend: `npx tsc --noEmit` is clean. Run `npx vitest run tests/iw.inkWarning.test.ts tests/iw.inkWarning.explore.test.tsx tests/hx6.sceneIngress.test.ts`, then the full `npm test`.
- Phone: photograph a printed sine. You should hear no warning. Then force a wrong curve (or check the logs for `ink_check verdict=`): the warning should be spoken once, and there should be no extra vibration.

Log in docs/BUILD_LOG.md: diagnosis by Claude Code, applied by agy.

## Runner note
Edit only the files on the FILES line plus docs/handoffs/IW-D-report.md. You may copy the verified versions from <scratchpad>/iwfix/ where the brief says they match. Do not open any env file, do not regenerate scene.gen.ts (the reviewer does), do not commit, do not run builds.
