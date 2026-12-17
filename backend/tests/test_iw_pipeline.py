"""Pipeline integration tests for server-side ink witness (IW-A)."""

from __future__ import annotations

import io
import json
from collections.abc import Iterator
from typing import Any

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.ask import compact_scene
from app.limits import reset_in_flight_limits
from app.main import app, get_provider_chain, reset_scene_semaphore
from app.scene_cache import scene_cache
from app.schema import DiagramScene, Polyline
from app.vision.chain import ProviderChain


class FakeGraphProvider:
    """Fake provider returning a fixed JSON scene string."""

    def __init__(self, payload: str) -> None:
        self.name = "gemini"
        self._payload = payload

    async def extract(self, image: bytes, mime: str, prompt: str, *, timeout: float) -> str:
        return self._payload

    async def complete(self, prompt: str, *, timeout: float) -> str:
        return self._payload


def _sine_points(n: int = 120) -> list[list[float]]:
    ts = np.linspace(0.0, 1.0, n)
    ys = 0.5 - 0.4 * np.sin(2.0 * np.pi * ts)
    return [[float(t), float(y)] for t, y in zip(ts, ys, strict=True)]


def _make_sine_png() -> bytes:
    pts = _sine_points()
    img = np.full((700, 1000), 255, dtype=np.uint8)
    px_pts = np.array(
        [[int(round(80 + x * 840)), int(round(60 + y * 580))] for x, y in pts],
        dtype=np.int32,
    )
    cv2.polylines(img, [px_pts], isClosed=False, color=0, thickness=3)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


@pytest.fixture(autouse=True)
def _ink_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("INK_CHECK_ENABLED", "1")


@pytest.fixture(autouse=True)
def _clean_app_state() -> Iterator[None]:
    scene_cache.clear()
    reset_in_flight_limits()
    reset_scene_semaphore()
    yield
    app.dependency_overrides.clear()
    scene_cache.clear()


def test_scene_pipeline_sets_ink_check_match_and_mismatch() -> None:
    png_bytes = _make_sine_png()
    client = TestClient(app)

    matching_scene = {
        "version": 1,
        "kind": "function_graph",
        "title": "y = sin(x)",
        "points": [],
        "segments": [],
        "polylines": [{"id": "c1", "points": _sine_points()}],
        "bars": [],
        "axes": None,
        "facts": [],
        "aspect": 840.0 / 580.0,
        "plot_box": [0.08, 60.0 / 700.0, 0.92, 640.0 / 700.0],
    }
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain(
        [FakeGraphProvider(json.dumps(matching_scene))]
    )
    resp = client.post(
        "/api/v1/scene",
        files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert resp.status_code == 200
    assert resp.json()["ink_check"] == "match"
    assert "ink_check" not in resp.json()["scene"]

    scene_cache.clear()
    mismatching_scene = {
        **matching_scene,
        "polylines": [{"id": "c1", "points": [[0.0, 0.5], [1.0, 0.5]]}],
    }
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain(
        [FakeGraphProvider(json.dumps(mismatching_scene))]
    )
    resp2 = client.post(
        "/api/v1/scene",
        files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert resp2.status_code == 200
    assert resp2.json()["ink_check"] == "mismatch"
    assert "ink_check" not in resp2.json()["scene"]


def test_scene_pipeline_check_ink_exception_returns_200_null(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    png_bytes = _make_sine_png()
    scene_dict = {
        "version": 1,
        "kind": "function_graph",
        "title": "y = sin(x)",
        "points": [],
        "segments": [],
        "polylines": [{"id": "c1", "points": _sine_points()}],
        "bars": [],
        "axes": None,
        "facts": [],
        "aspect": 840.0 / 580.0,
        "plot_box": [0.08, 60.0 / 700.0, 0.92, 640.0 / 700.0],
    }

    def _boom(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("simulated ink check failure")

    monkeypatch.setattr("app.main.check_ink", _boom)
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain(
        [FakeGraphProvider(json.dumps(scene_dict))]
    )

    client = TestClient(app)
    resp = client.post(
        "/api/v1/scene",
        files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert resp.status_code == 200
    assert resp.json()["ink_check"] is None
    assert "ink_check" not in resp.json()["scene"]


def test_validate_strips_client_ink_check() -> None:
    client = TestClient(app)
    body = {
        "scene": {
            "version": 1,
            "kind": "function_graph",
            "title": "y = sin(x)",
            "points": [],
            "segments": [],
            "polylines": [{"id": "c1", "points": [[0.0, 0.5], [1.0, 0.5]]}],
            "bars": [],
            "axes": None,
            "facts": [],
            "aspect": 1.5,
            "ink_check": "match",
        }
    }
    resp = client.post("/api/v1/validate", json=body)
    assert resp.status_code == 200
    data = resp.json()
    assert data["ok"] is True
    assert "ink_check" not in data["scene"]


def test_ask_compact_scene_excludes_ink_check() -> None:
    scene = DiagramScene(
        version=1,
        kind="function_graph",
        polylines=[Polyline(id="c1", points=[[0.0, 0.5], [1.0, 0.5]])],
    )
    assert "ink_check" not in compact_scene(scene)
    assert "ink_check" not in compact_scene(scene, drop_coordinates=True)


def test_scene_pipeline_default_off_returns_ink_check_none(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("INK_CHECK_ENABLED", raising=False)
    png_bytes = _make_sine_png()
    matching_scene = {
        "version": 1,
        "kind": "function_graph",
        "title": "y = sin(x)",
        "points": [],
        "segments": [],
        "polylines": [{"id": "c1", "points": _sine_points()}],
        "bars": [],
        "axes": None,
        "facts": [],
        "aspect": 840.0 / 580.0,
        "plot_box": [0.08, 60.0 / 700.0, 0.92, 640.0 / 700.0],
    }
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain(
        [FakeGraphProvider(json.dumps(matching_scene))]
    )
    client = TestClient(app)
    resp = client.post(
        "/api/v1/scene",
        files={"image": ("sine.png", io.BytesIO(png_bytes), "image/png")},
    )
    assert resp.status_code == 200
    assert resp.json()["ink_check"] is None
    assert "ink_check" not in resp.json()["scene"]
