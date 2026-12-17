"""EXIF orientations 5 and 7 must be a transpose and a transverse (not swapped)."""

import numpy as np

from app.raw_mode import apply_exif_orientation


def _asymmetric() -> np.ndarray:
    # 2 rows x 3 columns, every pixel distinct, so any wrong flip or rotation shows.
    return np.arange(6, dtype=np.uint8).reshape(2, 3)


def test_orientation_5_is_transpose() -> None:
    img = _asymmetric()
    assert np.array_equal(apply_exif_orientation(img, 5), img.T)


def test_orientation_7_is_transverse() -> None:
    img = _asymmetric()
    # Transverse = transpose, then rotate 180 degrees (mirror across the anti-diagonal).
    assert np.array_equal(apply_exif_orientation(img, 7), np.rot90(img.T, 2))


def test_other_orientations_unchanged_by_this_fix() -> None:
    img = _asymmetric()
    assert np.array_equal(apply_exif_orientation(img, 1), img)
    assert np.array_equal(apply_exif_orientation(img, 3), np.rot90(img, 2))
    assert np.array_equal(apply_exif_orientation(img, 6), np.rot90(img, -1))
    assert np.array_equal(apply_exif_orientation(img, 8), np.rot90(img, 1))
