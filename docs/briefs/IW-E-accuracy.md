# IW-E — Ink Witness: ship switched OFF by default (agy)

FILES: backend/app/verify_ink.py, backend/.env.example, backend/tests/test_iw_verify_ink.py, backend/tests/test_iw_verify_ink_props.py, backend/tests/test_iw_pipeline.py, docs/handoffs/IW-E-report.md

Branch ink-witness. Do not commit, push or switch. Never open .env. No new dependencies, no .kiro/ edits, do not weaken or delete existing tests. Edit only the FILES above. The reviewer runs pytest and ruff.

## Why (evidence, not opinion)
On photo-like graph images (8 pages, 20 live-captured scenes) the witness said "mismatch" on 13 of 17 scenes whose peak/trough counts were right. Overlays of the scene polylines drawn under the fitted box show three causes:

1. **The fitted box is the paper sheet, not the plot.** The 1%-99% Canny ink rect locks onto the sheet's edge against the table, so the scene box is far too big.
2. **Scene coordinates are normalised to the axis ranges (equation route, `graphs/route.py`), not to the drawn curve or a uniform aspect.** A sine on y in [-1.5, 1.5] sits in v 0.17..0.83, and `aspect` is often 1.0 for a 1.5:1 plot. The search allows only uniform scale ±15% and shifts ±6%, so a correct curve can never land on its ink.
3. **Photos are rotated 2-5° with mild perspective.** At TOL_PX=4 that alone drops the score below MISMATCH_MAX.

A rebuilt fitter (independent x/y scale, translation, rotation ±4°, chamfer distance, coarse-to-fine) was tried in a scratch copy. Correct curves rose (sine 0.95, parabola 0.99), but scores still overlapped: correct scenes 0.46-1.00, wrong scenes 0.45-0.83. A wrong 22-point partial sine scored 0.83, above the correct full sine at 0.46. The reason: once the fit is free enough to absorb axis-range normalisation and rotation, a partial or wrong curve also finds some grid line or curve stretch to sit on, and 5-parameter searches sometimes stop at a local optimum on correct curves. No threshold gives zero false warnings while still catching the wrong curves, and with 8 pages any threshold would be tuned to these images. So the check ships OFF.

## Changes
1. `verify_ink.py`, `ink_enabled()`: default `"0"`. Only `"1"`, `"true"`, `"on"` (case-insensitive, stripped) turn it on:
```python
def ink_enabled() -> bool:
    """Return True only when INK_CHECK_ENABLED is explicitly turned on (default off).

    Off by default: on real photos the fit locks onto the paper edge, scene
    coordinates are normalised to axis ranges, and photos are rotated, so the
    check warned on correct curves (13 of 17 in the IW-E evaluation).
    """
    raw = os.environ.get("INK_CHECK_ENABLED", "0").strip().lower()
    return raw in ("1", "true", "on")
```
Add the same three causes as a short "Known limitation" paragraph at the end of the module docstring. Change nothing else in the algorithm.

2. `.env.example`: replace the comment and value with
```
# Experimental graph-vs-photo ink check (T-IW). Off by default: it warns on correct
# curves in rotated photos and axis-range-normalised scenes. Set to 1 only for testing.
INK_CHECK_ENABLED=0
```

3. Tests. Existing tests that expect "match"/"mismatch" must now turn the check on explicitly. In `test_iw_verify_ink.py`, `test_iw_verify_ink_props.py` and `test_iw_pipeline.py` add near the top:
```python
@pytest.fixture(autouse=True)
def _ink_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", "1")
```
(add `import pytest` to the props file). In `test_iw_verify_ink.py` the existing "disabled env" test still sets "0" and must still pass. Add:
```python
@pytest.mark.parametrize("value", [None, "", "0", "false", "off", "no", "yes"])
def test_ink_disabled_unless_explicitly_on(monkeypatch: pytest.MonkeyPatch, value: str | None) -> None:
    if value is None:
        monkeypatch.delenv("INK_CHECK_ENABLED", raising=False)
    else:
        monkeypatch.setenv("INK_CHECK_ENABLED", value)
    assert not ink_enabled()


@pytest.mark.parametrize("value", ["1", "true", "ON", " on "])
def test_ink_enabled_values(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", value)
    assert ink_enabled()


def test_default_off_returns_none_on_matching_sine(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("INK_CHECK_ENABLED", raising=False)
    # Reuse this file's matching-sine image + scene helpers from test_matching_sine_returns_match.
    ...  # build png_bytes and scene exactly as that test does
    assert check_ink(png_bytes, scene) is None
```
Fill in the `...` with the same helper calls `test_matching_sine_returns_match` uses (do not add new helpers if they already exist). Note: the autouse fixture runs first, and `delenv` inside the test overrides it.

In `test_iw_pipeline.py` add one test: with `INK_CHECK_ENABLED` deleted (monkeypatch.delenv), POST the matching sine scene the way `test_scene_pipeline_sets_ink_check_match_and_mismatch` does and assert `scene["ink_check"] is None`.

4. `docs/handoffs/IW-E-report.md`: short report listing changed files and test names.

## Not in scope (record only)
To turn it back on later the check needs: plot-box detection from the scene's own axes (find the drawn x/y axis lines, map axis-range coordinates through them), rotation/perspective correction from those axes, and an evaluation set of 30+ real photos with deliberately wrong curves, half held out. The frontend phrase "This curve may not match the page." stays wired but will not fire while the flag is off.

## Runner note
Edit only the FILES line plus docs/handoffs/IW-E-report.md. Do not open any env file (the reviewer edits backend/.env.example). Do not commit or run builds.
