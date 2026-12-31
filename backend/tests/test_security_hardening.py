"""Security hardening regression tests for backend fixes."""

from __future__ import annotations

import asyncio
import json
import logging
import struct
import threading
import urllib.parse
from collections.abc import Generator
from typing import Any

import cv2
import httpx
import numpy as np
import pytest

from app.image_utils import get_exif_orientation, sniff_image_dimensions
from app.limits import _HITS, RequestGuardMiddleware, reset_in_flight_limits, reset_rate_limits
from app.main import app, get_provider_chain, get_validator, reset_scene_semaphore
from app.raw_mode import RawModeError, build_raw_scene
from app.validate import ValidationResult
from app.vision._openai_compat import redact_secrets
from fixtures.triangle import triangle_scene


@pytest.fixture(autouse=True)
def _reset_state() -> Generator[None, None, None]:
    app.dependency_overrides.clear()
    reset_rate_limits()
    reset_in_flight_limits()
    reset_scene_semaphore()
    yield
    app.dependency_overrides.clear()
    reset_rate_limits()
    reset_in_flight_limits()
    reset_scene_semaphore()


# ---------------------------------------------------------------------------
# 1. image_utils.py: JPEG segment length validation
# ---------------------------------------------------------------------------


def test_jpeg_sniff_rejects_segment_length_below_two() -> None:
    """JPEG sniffing must reject segments declaring length < 2."""
    # SOF0 segment with seg_len=1 despite trailing width/height bytes
    bad_sof_len_1 = b"\xff\xd8\xff\xc0\x00\x01\x08\x00\x10\x00\x20\x03\x01\x11\x00"
    assert sniff_image_dimensions(bad_sof_len_1) is None

    # SOF0 segment with seg_len=0
    bad_sof_len_0 = b"\xff\xd8\xff\xc0\x00\x00\x08\x00\x10\x00\x20\x03\x01\x11\x00"
    assert sniff_image_dimensions(bad_sof_len_0) is None

    # APP1 segment with seg_len=1
    bad_app1_len_1 = b"\xff\xd8\xff\xe1\x00\x01\xff\xc0\x00\x0b\x08\x00\x10\x00\x20\x01\x01\x11\x00"
    assert sniff_image_dimensions(bad_app1_len_1) is None
    assert get_exif_orientation(bad_app1_len_1) is None


def test_jpeg_sniff_rejects_segment_running_past_buffer() -> None:
    """JPEG sniffing must reject any segment whose declared length exceeds the buffer."""
    # SOF0 segment declares length=200 but buffer stops after width/height
    truncated_sof = b"\xff\xd8\xff\xc0\x00\xc8\x08\x00\x10\x00\x20\x01\x01\x11\x00"
    assert sniff_image_dimensions(truncated_sof) is None

    # APP1 EXIF orientation=6 segment declares length=500 on a short buffer
    app1_payload = (
        b"Exif\x00\x00"
        b"II*\x00\x08\x00\x00\x00"
        b"\x01\x00"
        b"\x12\x01\x03\x00\x01\x00\x00\x00\x06\x00\x00\x00"
    )
    truncated_app1 = b"\xff\xd8\xff\xe1" + struct.pack(">H", 500) + app1_payload
    assert sniff_image_dimensions(truncated_app1) is None
    assert get_exif_orientation(truncated_app1) is None


# ---------------------------------------------------------------------------
# 2. raw_mode.py: reject >12 MP and unsniffable images before cv2.imdecode
# ---------------------------------------------------------------------------


def test_raw_mode_refuses_oversized_sniffed_image_before_cv2_imdecode(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Oversized image (>12 MP) must be rejected before cv2.imdecode allocates."""
    huge_png_header = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        + struct.pack(">II", 4001, 3000)
        + b"\x08\x02\x00\x00\x00\x00\x00\x00\x00"
    )

    def _forbid_decode(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("cv2.imdecode must not be called for oversized image")

    monkeypatch.setattr(cv2, "imdecode", _forbid_decode)

    with pytest.raises(RawModeError, match="exceeds"):
        build_raw_scene(huge_png_header)


def test_raw_mode_refuses_unsniffable_image_before_cv2_imdecode(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Image whose dimensions cannot be sniffed must be rejected before cv2.imdecode."""
    img = np.zeros((20, 20, 3), dtype=np.uint8)
    ok, bmp_buf = cv2.imencode(".bmp", img)
    assert ok

    def _forbid_decode(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("cv2.imdecode must not be called when dimensions cannot be sniffed")

    monkeypatch.setattr(cv2, "imdecode", _forbid_decode)

    with pytest.raises(RawModeError):
        build_raw_scene(bmp_buf.tobytes())


# ---------------------------------------------------------------------------
# 3. main.py validate route: run validator off event loop via asyncio.to_thread
# ---------------------------------------------------------------------------


def test_validate_route_does_not_block_event_loop() -> None:
    """POST /api/v1/validate must offload synchronous validate_scene to a worker thread."""
    entered = threading.Event()
    release = threading.Event()
    state = {"timed_out": False}

    def blocking_validator(raw: str | dict[str, Any]) -> ValidationResult:
        entered.set()
        if not release.wait(timeout=1.5):
            state["timed_out"] = True
        return ValidationResult(scene=triangle_scene(), errors=[])

    app.dependency_overrides[get_validator] = lambda: blocking_validator

    async def _run() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            validate_task = asyncio.create_task(
                client.post("/api/v1/validate", json={"scene": triangle_scene().model_dump()})
            )
            for _ in range(100):
                if entered.is_set():
                    break
                await asyncio.sleep(0.01)

            assert entered.is_set()
            health_resp = await client.get("/api/v1/health")
            assert health_resp.status_code == 200
            release.set()

            val_resp = await validate_task
            assert val_resp.status_code == 200
            assert val_resp.json()["ok"] is True

    asyncio.run(_run())
    assert state["timed_out"] is False


# ---------------------------------------------------------------------------
# 4. _openai_compat.py & main.py: case-insensitive and URL-encoded redaction
# ---------------------------------------------------------------------------


def test_openai_compat_redact_secrets_case_insensitive_and_url_encoded() -> None:
    """redact_secrets must scrub case variants, URL-encoded keys, and token shapes."""
    secret = "Secret+Key/With=Special123"
    encoded_lower = urllib.parse.quote(secret, safe="").lower()
    encoded_upper = urllib.parse.quote(secret, safe="").upper()
    encoded_plus = urllib.parse.quote_plus(secret, safe="")

    raw = (
        f"Err: raw={secret} upper={secret.upper()} "
        f"q_low={encoded_lower} q_up={encoded_upper} qp={encoded_plus} "
        f"bearer my-token-abc SK-UPPERCASEKEY1234 "
        f"https://example.test?api_key=InlineParamSecret"
    )
    scrubbed = redact_secrets(raw, secret)

    assert secret not in scrubbed
    assert secret.upper() not in scrubbed
    assert encoded_lower not in scrubbed
    assert encoded_upper not in scrubbed
    assert encoded_plus not in scrubbed
    assert "my-token-abc" not in scrubbed
    assert "SK-UPPERCASEKEY1234" not in scrubbed
    assert "InlineParamSecret" not in scrubbed


def test_main_unexpected_exception_log_redacts_secrets(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Unexpected exception logs in main.py must redact configured secrets and URL-encoded keys."""
    secret = "TestOpenAI+Secret/Key=9876"
    encoded_secret = urllib.parse.quote(secret, safe="")
    monkeypatch.setenv("OPENAI_API_KEY", secret)

    class _ExplodingChain:
        providers = [object()]

        async def extract(self, *args: Any, **kwargs: Any) -> tuple[str, str]:
            raise RuntimeError(
                f"boom upper={secret.upper()} url=https://api.example?key={encoded_secret} "
                f"bearer secret-bearer-999"
            )

    app.dependency_overrides[get_provider_chain] = lambda: _ExplodingChain()

    img = np.zeros((40, 40, 3), dtype=np.uint8)
    cv2.rectangle(img, (5, 5), (35, 35), (255, 255, 255), 2)
    ok, buf = cv2.imencode(".png", img)
    assert ok

    caplog.set_level(logging.ERROR, logger="app.main")

    async def _run() -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.post(
                "/api/v1/scene",
                files={"image": ("diagram.png", buf.tobytes(), "image/png")},
            )

    resp = asyncio.run(_run())
    assert resp.status_code == 200  # falls back to raw mode

    err_logs = [
        r.getMessage()
        for r in caplog.records
        if "Unexpected error in scene pipeline" in r.getMessage()
    ]
    assert err_logs
    combined = "\n".join(err_logs)
    assert secret not in combined
    assert secret.upper() not in combined
    assert encoded_secret not in combined
    assert "secret-bearer-999" not in combined


# ---------------------------------------------------------------------------
# 5. limits.py: invalid Content-Length and oversized bodies do not refund slot
# ---------------------------------------------------------------------------


def _run_guard_request(
    guard: RequestGuardMiddleware,
    *,
    client_ip: str = "192.0.2.10",
    path: str = "/api/v1/ask",
    headers: list[tuple[bytes, bytes]] | None = None,
    body_chunks: list[bytes] | None = None,
) -> int:
    sent: list[dict[str, Any]] = []
    chunks = list(body_chunks) if body_chunks is not None else [b"{}"]
    idx = 0

    async def fake_receive() -> dict[str, Any]:
        nonlocal idx
        if idx < len(chunks):
            chunk = chunks[idx]
            idx += 1
            return {"type": "http.request", "body": chunk, "more_body": idx < len(chunks)}
        return {"type": "http.request", "body": b"", "more_body": False}

    async def fake_send(msg: dict[str, Any]) -> None:
        sent.append(msg)

    scope = {
        "type": "http",
        "method": "POST",
        "path": path,
        "client": (client_ip, 12345),
        "headers": headers or [],
    }
    asyncio.run(guard(scope, fake_receive, fake_send))
    start = next(m for m in sent if m["type"] == "http.response.start")
    return int(start["status"])


def test_invalid_content_length_does_not_refund_rate_slot() -> None:
    """Requests rejected for invalid Content-Length must still consume a rate slot."""
    reset_rate_limits()

    async def ok_app(scope: Any, receive: Any, send: Any) -> None:
        body = json.dumps({"ok": True}).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})

    path = "/api/v1/ask"
    client_ip = "192.0.2.11"
    guard = RequestGuardMiddleware(ok_app, body_limits={path: 100}, rate_limits={path: 2})

    assert (
        _run_guard_request(
            guard, client_ip=client_ip, path=path, headers=[(b"content-length", b"abc")]
        )
        == 400
    )
    assert (
        _run_guard_request(
            guard, client_ip=client_ip, path=path, headers=[(b"content-length", b"9" * 20)]
        )
        == 400
    )
    assert len(_HITS[(client_ip, path)]) == 2

    # Third request must now be rate-limited (429)
    assert _run_guard_request(guard, client_ip=client_ip, path=path) == 429


def test_oversized_body_does_not_refund_rate_slot() -> None:
    """Requests rejected for declared or streamed oversized bodies must consume rate slots."""
    reset_rate_limits()

    async def reading_app(scope: Any, receive: Any, send: Any) -> None:
        while True:
            msg = await receive()
            if not msg.get("more_body", False):
                break
        body = b"{}"
        await send(
            {
                "type": "http.response.start",
                "status": 200,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})

    path = "/api/v1/ask"
    client_ip = "192.0.2.12"
    guard = RequestGuardMiddleware(reading_app, body_limits={path: 100}, rate_limits={path: 2})

    # 1. Declared Content-Length > 100 -> 413
    assert (
        _run_guard_request(
            guard, client_ip=client_ip, path=path, headers=[(b"content-length", b"500")]
        )
        == 413
    )

    # 2. Streamed body > 100 without Content-Length -> 413
    assert (
        _run_guard_request(
            guard, client_ip=client_ip, path=path, body_chunks=[b"x" * 60, b"y" * 60]
        )
        == 413
    )

    assert len(_HITS[(client_ip, path)]) == 2

    # Third request must now be rate-limited (429)
    assert _run_guard_request(guard, client_ip=client_ip, path=path) == 429
