"""Regression tests for POST /api/v1/scene upload size limit with multipart overhead.

All tests use a fake vision provider via dependency overrides: zero network calls, zero secrets.
"""

from __future__ import annotations

import json
import struct

import pytest
from fastapi.testclient import TestClient

from app.limits import MULTIPART_OVERHEAD
from app.main import MAX_UPLOAD_SIZE, app, get_improve_provider, get_provider_chain
from app.vision.chain import ProviderChain
from fixtures.triangle import triangle_scene


class FakeSceneProvider:
    """Fake vision provider that returns a valid geometry scene."""

    def __init__(self, name: str = "fake") -> None:
        self.name = name
        self.call_count = 0
        self._response = json.dumps(triangle_scene().model_dump())

    async def extract(self, image: bytes, mime: str, prompt: str, *, timeout: float) -> str:
        self.call_count += 1
        return self._response

    async def complete(self, prompt: str, *, timeout: float) -> str:
        raise NotImplementedError("complete not used in scene upload tests")


def _make_png_bytes(total_size: int) -> bytes:
    """Build PNG bytes of exact length ``total_size`` with a valid 1x1 IHDR header."""
    header = (
        b"\x89PNG\r\n\x1a\n"
        + struct.pack(">I", 13)
        + b"IHDR"
        + struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
        + b"\x00\x00\x00\x00"
    )
    assert len(header) <= total_size
    return header + (b"\x00" * (total_size - len(header)))


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


def test_image_just_under_max_upload_size_is_accepted(client: TestClient) -> None:
    """An image slightly under 10 MB whose multipart Content-Length exceeds 10 MB succeeds."""
    fake = FakeSceneProvider()
    image_bytes = _make_png_bytes(MAX_UPLOAD_SIZE - 10)
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([fake])
    app.dependency_overrides[get_improve_provider] = lambda: None

    try:
        resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", image_bytes, "image/png")},
        )
        content_length = resp.request.headers.get("content-length")
        if content_length is not None:
            assert int(content_length) > MAX_UPLOAD_SIZE
            assert int(content_length) <= MAX_UPLOAD_SIZE + MULTIPART_OVERHEAD
        assert resp.status_code == 200
        assert resp.json()["mode"] == "ai"
        assert fake.call_count == 1
    finally:
        app.dependency_overrides.clear()


def test_image_exactly_max_upload_size_is_accepted(client: TestClient) -> None:
    """An image of exactly MAX_UPLOAD_SIZE bytes succeeds despite multipart overhead."""
    fake = FakeSceneProvider()
    image_bytes = _make_png_bytes(MAX_UPLOAD_SIZE)
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([fake])
    app.dependency_overrides[get_improve_provider] = lambda: None

    try:
        resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", image_bytes, "image/png")},
        )
        assert resp.status_code == 200
        assert resp.json()["mode"] == "ai"
        assert fake.call_count == 1
    finally:
        app.dependency_overrides.clear()


def test_image_one_byte_over_max_upload_size_returns_413(client: TestClient) -> None:
    """The real image file size is still capped at MAX_UPLOAD_SIZE by the streaming check."""
    fake = FakeSceneProvider()
    image_bytes = _make_png_bytes(MAX_UPLOAD_SIZE + 1)
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([fake])
    app.dependency_overrides[get_improve_provider] = lambda: None

    try:
        resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", image_bytes, "image/png")},
        )
        content_length = resp.request.headers.get("content-length")
        if content_length is not None:
            assert int(content_length) <= MAX_UPLOAD_SIZE + MULTIPART_OVERHEAD
        assert resp.status_code == 413
        assert "10 MB" in resp.json()["detail"]
        assert fake.call_count == 0
    finally:
        app.dependency_overrides.clear()


def test_body_over_max_upload_plus_multipart_overhead_returns_413(client: TestClient) -> None:
    """A body exceeding MAX_UPLOAD_SIZE + MULTIPART_OVERHEAD is still rejected with 413."""
    fake = FakeSceneProvider()
    image_bytes = _make_png_bytes(MAX_UPLOAD_SIZE + MULTIPART_OVERHEAD + 1)
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([fake])
    app.dependency_overrides[get_improve_provider] = lambda: None

    try:
        resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", image_bytes, "image/png")},
        )
        assert resp.status_code == 413
        assert fake.call_count == 0
    finally:
        app.dependency_overrides.clear()
