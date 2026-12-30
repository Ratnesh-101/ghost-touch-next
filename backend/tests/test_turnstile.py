"""Tests for Cloudflare Turnstile protection on POST /api/v1/scene and POST /api/v1/ask.

Covers:
- Off-by-default when TURNSTILE_SECRET_KEY is unset (no siteverify call, routes behave unchanged)
- Valid token (verifies against siteverify with secret, response, remoteip, 4s timeout before model call)
- Missing or blank token -> 403 {"detail": "..."} before any model call
- Invalid token -> 403 {"detail": "..."} before any model call
- Siteverify unreachable or 5xx -> fail open with warning logged, budgets still apply
- Secret and token never logged
- CORS allows X-Turnstile-Token header
"""

from __future__ import annotations

import logging
from typing import Any

import cv2
import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app, get_provider_chain
from app.turnstile import TURNSTILE_VERIFY_URL, get_turnstile_client
from app.vision.base import VisionProvider
from app.vision.chain import ProviderChain


def _make_test_image(width: int = 200, height: int = 200) -> bytes:
    img = np.zeros((height, width, 3), dtype=np.uint8)
    cv2.rectangle(img, (20, 20), (180, 180), (255, 255, 255), 3)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


_SAMPLE_SCENE: dict[str, Any] = {
    "version": 1,
    "kind": "geometry",
    "title": "Triangle ABC",
    "points": [
        {"id": "A", "x": 0.2, "y": 0.2, "label": "A"},
        {"id": "B", "x": 0.8, "y": 0.8, "label": "B"},
        {"id": "C", "x": 0.2, "y": 0.8, "label": "C"},
    ],
    "segments": [
        {"id": "AB", "a": "A", "b": "B"},
        {"id": "BC", "a": "B", "b": "C"},
        {"id": "CA", "a": "C", "b": "A"},
    ],
    "polylines": [],
    "bars": [],
    "axes": None,
    "facts": ["AB = 5 cm"],
    "aspect": 1.0,
}


class _CountingProvider(VisionProvider):
    def __init__(self) -> None:
        self.extract_calls = 0
        self.complete_calls = 0

    @property
    def name(self) -> str:
        return "counting"

    async def extract(
        self,
        image: bytes,
        mime: str,
        prompt: str,
        *,
        timeout: float,
    ) -> str:
        self.extract_calls += 1
        return (
            '{"version": 1, "kind": "geometry", "title": "Triangle ABC", '
            '"points": [{"id": "A", "x": 0.2, "y": 0.2, "label": "A"}], '
            '"segments": [], "polylines": [], "bars": [], "axes": null, '
            '"facts": [], "aspect": 1.0}'
        )

    async def complete(self, prompt: str, *, timeout: float) -> str:
        self.complete_calls += 1
        return "AB is 5 cm."


@pytest.fixture(autouse=True)
def _cleanup_overrides() -> Any:
    yield
    app.dependency_overrides.clear()


def test_off_by_default_scene_and_ask_without_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    """When TURNSTILE_SECRET_KEY is unset, no siteverify call is made and routes work normally."""
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)
    siteverify_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal siteverify_calls
        siteverify_calls += 1
        return httpx.Response(500)

    provider = _CountingProvider()
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    app.dependency_overrides[get_turnstile_client] = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(handler)
    )

    client = TestClient(app)
    scene_resp = client.post(
        "/api/v1/scene",
        files={"image": ("diagram.png", _make_test_image(), "image/png")},
    )
    assert scene_resp.status_code == 200
    assert provider.extract_calls == 1

    ask_resp = client.post(
        "/api/v1/ask",
        json={"scene": _SAMPLE_SCENE, "question": "What is the title?", "lang": "en"},
    )
    assert ask_resp.status_code == 200
    assert siteverify_calls == 0


def test_valid_token_verifies_with_secret_response_ip_and_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Valid X-Turnstile-Token verifies with secret, token, derived client IP, and 4s timeout."""
    secret = "test-turnstile-secret-xyz"
    token = "valid-turnstile-token-123"
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", secret)
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")

    seen_requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body_text = request.content.decode("utf-8")
        from urllib.parse import parse_qs

        parsed = {k: v[0] for k, v in parse_qs(body_text).items()}
        seen_requests.append(
            {
                "url": str(request.url),
                "form": parsed,
                "timeout": request.extensions.get("timeout"),
            }
        )
        return httpx.Response(200, json={"success": True})

    provider = _CountingProvider()
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    app.dependency_overrides[get_turnstile_client] = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(handler)
    )

    client = TestClient(app)
    headers = {
        "X-Turnstile-Token": token,
        "X-Forwarded-For": "198.51.100.1, 203.0.113.42",
    }

    scene_resp = client.post(
        "/api/v1/scene",
        files={"image": ("diagram.png", _make_test_image(), "image/png")},
        headers=headers,
    )
    assert scene_resp.status_code == 200
    assert provider.extract_calls == 1

    ask_resp = client.post(
        "/api/v1/ask",
        json={"scene": _SAMPLE_SCENE, "question": "Explain this diagram", "lang": "en"},
        headers=headers,
    )
    assert ask_resp.status_code == 200
    assert provider.complete_calls == 1

    assert len(seen_requests) == 2
    for req in seen_requests:
        assert req["url"] == TURNSTILE_VERIFY_URL
        assert req["form"]["secret"] == secret
        assert req["form"]["response"] == token
        assert req["form"]["remoteip"] == "203.0.113.42"
        timeout_ext = req["timeout"]
        assert timeout_ext is not None
        assert timeout_ext.get("read") == 4.0


@pytest.mark.parametrize("bad_header", [None, "", "   "])
def test_missing_or_blank_token_returns_403_before_model_call(
    monkeypatch: pytest.MonkeyPatch,
    bad_header: str | None,
) -> None:
    """Missing or blank X-Turnstile-Token returns 403 {"detail": ...} without calling models."""
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "secret-key-abc")
    siteverify_calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal siteverify_calls
        siteverify_calls += 1
        return httpx.Response(200, json={"success": True})

    provider = _CountingProvider()
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    app.dependency_overrides[get_turnstile_client] = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(handler)
    )

    headers = {"X-Turnstile-Token": bad_header} if bad_header is not None else {}
    client = TestClient(app)

    scene_resp = client.post(
        "/api/v1/scene",
        files={"image": ("diagram.png", _make_test_image(), "image/png")},
        headers=headers,
    )
    assert scene_resp.status_code == 403
    assert isinstance(scene_resp.json().get("detail"), str)
    assert scene_resp.json()["detail"].strip() != ""
    assert provider.extract_calls == 0

    ask_resp = client.post(
        "/api/v1/ask",
        json={"scene": _SAMPLE_SCENE, "question": "Explain this", "lang": "en"},
        headers=headers,
    )
    assert ask_resp.status_code == 403
    assert isinstance(ask_resp.json().get("detail"), str)
    assert ask_resp.json()["detail"].strip() != ""
    assert provider.complete_calls == 0
    assert siteverify_calls == 0


def test_invalid_token_returns_403_before_model_call_and_never_logs_secrets(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Invalid token rejected by siteverify returns 403 before model calls and never logs token/secret."""
    secret = "super-secret-turnstile-999"
    token = "bad-user-token-777"
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", secret)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"success": False, "error-codes": ["invalid-input-response"]},
        )

    provider = _CountingProvider()
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    app.dependency_overrides[get_turnstile_client] = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(handler)
    )

    client = TestClient(app)
    with caplog.at_level(logging.DEBUG):
        scene_resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", _make_test_image(), "image/png")},
            headers={"X-Turnstile-Token": token},
        )
        ask_resp = client.post(
            "/api/v1/ask",
            json={"scene": _SAMPLE_SCENE, "question": "Explain", "lang": "en"},
            headers={"X-Turnstile-Token": token},
        )

    assert scene_resp.status_code == 403
    assert isinstance(scene_resp.json().get("detail"), str)
    assert ask_resp.status_code == 403
    assert isinstance(ask_resp.json().get("detail"), str)
    assert provider.extract_calls == 0
    assert provider.complete_calls == 0
    assert secret not in caplog.text
    assert token not in caplog.text


@pytest.mark.parametrize("mode", ["network_error", "timeout", "http_500", "http_503"])
def test_siteverify_down_or_5xx_fails_open_with_warning_and_never_logs_secrets(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    mode: str,
) -> None:
    """When siteverify is unreachable or returns 5xx, requests pass through and a warning is logged."""
    secret = "turnstile-secret-failopen"
    token = "tok-failopen-456"
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", secret)

    def handler(request: httpx.Request) -> httpx.Response:
        if mode == "network_error":
            raise httpx.ConnectError("DNS failure", request=request)
        if mode == "timeout":
            raise httpx.ReadTimeout("Timed out", request=request)
        if mode == "http_500":
            return httpx.Response(500, text="Internal Server Error")
        return httpx.Response(503, text="Service Unavailable")

    provider = _CountingProvider()
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    app.dependency_overrides[get_turnstile_client] = lambda: httpx.AsyncClient(
        transport=httpx.MockTransport(handler)
    )

    client = TestClient(app)
    with caplog.at_level(logging.WARNING):
        scene_resp = client.post(
            "/api/v1/scene",
            files={"image": ("diagram.png", _make_test_image(), "image/png")},
            headers={"X-Turnstile-Token": token},
        )
        ask_resp = client.post(
            "/api/v1/ask",
            json={"scene": _SAMPLE_SCENE, "question": "Explain", "lang": "en"},
            headers={"X-Turnstile-Token": token},
        )

    assert scene_resp.status_code == 200
    assert ask_resp.status_code == 200
    assert provider.extract_calls == 1
    assert provider.complete_calls == 1
    warnings = [r for r in caplog.records if r.levelno >= logging.WARNING]
    assert len(warnings) >= 2
    assert secret not in caplog.text
    assert token not in caplog.text


def test_cors_allows_x_turnstile_token_header() -> None:
    """CORS preflight permits X-Turnstile-Token on POST /api/v1/scene and /api/v1/ask."""
    client = TestClient(app)
    for path in ("/api/v1/scene", "/api/v1/ask"):
        resp = client.options(
            path,
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type, x-turnstile-token",
            },
        )
        assert resp.status_code == 200
        allowed = resp.headers.get("access-control-allow-headers", "").lower()
        assert "x-turnstile-token" in allowed
