# DB-A Report: Draw It Back, pure core

## Files created
- [drawBack.ts](frontend/src/core/drawBack.ts)
- [drawBack.core.test.ts](frontend/tests/drawBack.core.test.ts)
- [drawBack.prop.test.ts](frontend/tests/drawBack.prop.test.ts)

No existing files were modified, no `.env*` files were opened, and no git commit/branch/push was performed.

## Step 1 (failing tests before implementation)
- Ran `npm --prefix frontend test` before creating `frontend/src/core/drawBack.ts`.
- Both `tests/drawBack.core.test.ts` and `tests/drawBack.prop.test.ts` failed on the missing `../src/core/drawBack` import (`Test Files 2 failed | 307 passed (309)`).

## Constant change
- `DRAW_BACK.misplacedRatio`: changed from `1.6` to `1.1` in `frontend/src/core/drawBack.ts`.
  - Why: When corner `C` of the right triangle (`A=(0.25,0.25), B=(0.7,0.85), C=(0.25,0.85)`) is moved right by `0.35 * diag`, Procrustes alignment on all 3 points distributes part of the residual to `B`, yielding largest residual `w ≈ 0.406` and second-largest `s2 ≈ 0.359` (`w / s2 ≈ 1.131 < 1.6`). Lowering `misplacedRatio` to `1.1` lets the `misplacedCorner` branch fire and correctly report `{ type: 'misplacedCorner', label: 'C', direction: 'left' }`.

## Note on `bars.json`
- `frontend/public/samples/bars.json` is not present in the repository, so unit test 8 uses an inline `bar_chart` `DiagramScene` fixture to verify `refused/unsupported`.

## Verification (after final edit)
- `npm --prefix frontend exec -- tsc -p frontend --noEmit`: exited with code 0 (clean).
- `npm --prefix frontend test`: `Test Files 309 passed (309)`, `Tests 3791 passed | 1 todo (3792)` (416.79s).
  - `tests/drawBack.core.test.ts`: 10/10 passed.
  - `tests/drawBack.prop.test.ts`: 4/4 passed (`{ numRuns: 200 }` each; P-DB1 through P-DB4 unmodified).
  - `it.fails`: none.
