# DB-C: the drawing area must not change size in draw mode

Bug (measured, Pixel 7): the canvas is 376x513 normally and 376x565 while drawing, because `Explore.tsx` replaces the two rows of footer buttons with one row (Done, Cancel). Requirement 25: the canvas never changes size or position.

Fix so the footer is exactly as tall in draw mode as before it, at every viewport, language and button set (Walk, Hunt, Guide me, Correct present or not). Robust way: while drawing, keep the normal buttons in the layout but make that group `visibility: hidden` (so it is not focusable or read), and place Done and Cancel in an absolutely positioned overlay filling the same footer area (each at least 48px). Do not use a fixed pixel height. Existing assertions must stay true; in `frontend/tests/explore.drawBack.test.tsx` (written today) you may adjust only assertions that expect the hidden buttons to be absent from the DOM, keeping the intent (not visible, not reachable).
Add `frontend/e2e/drawback.canvas-stable.spec.ts` in the style of the other e2e specs: open the triangle sample, record the canvas box, type "draw it back" in the Ask box (see e2e/landmarks.spec.ts), assert the box is identical (within 0.5px) while drawing and after Done, at 412x915 and 360x640.
FILES: frontend/src/screens/Explore.tsx, frontend/src/styles/explore.css, frontend/tests/explore.drawBack.test.tsx, frontend/e2e/drawback.canvas-stable.spec.ts
Report to docs/handoffs/DB-C-report.md. Run only tsc. Do not commit.
