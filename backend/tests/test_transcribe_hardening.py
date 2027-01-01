"""Hardening tests for POST /api/v1/transcribe."""

from __future__ import annotations

import logging
import struct
from typing import Any

import pytest
from fastapi.testclient import TestClient

import app.limits as limits_mod
from app.limits import default_rate_limits, reset_in_flight_limits, reset_rate_limits
from app.main import (
    app,
    create_app,
    get_transcribe_provider,
    reset_provider_chain,
    reset_transcribe_semaphore,
)
from app.paid_budget import reset_budget
from app.transcribe import (
    MAX_AUDIO_BYTES,
    MAX_TRANSCRIBE_BODY_SIZE,
    parse_transcribe_timeout_seconds,
    sanitize_transcript,
)


def _make_pcm_wav(
    num_samples: int = 160,
    *,
    audio_format: int = 1,
    channels: int = 1,
    sample_rate: int = 16000,
    bits_per_sample: int = 16,
    byte_rate: int | None = None,
    block_align: int | None = None,
    declared_data_size: int | None = None,
    declared_riff_size: int | None = None,
    extra_tail: bytes = b"",
    extra_chunk: tuple[bytes, bytes] | None = None,
) -> bytes:
    """Build a WAV byte buffer with configurable header fields for hardening tests."""
    calc_block_align = channels * (bits_per_sample // 8)
    calc_byte_rate = sample_rate * calc_block_align
    actual_data_size = num_samples * calc_block_align
    data_size_field = actual_data_size if declared_data_size is None else declared_data_size

    fmt_chunk = struct.pack(
        "<4sIHHIIHH",
        b"fmt ",
        16,
        audio_format,
        channels,
        sample_rate,
        calc_byte_rate if byte_rate is None else byte_rate,
        calc_block_align if block_align is None else block_align,
        bits_per_sample,
    )

    mid_chunk = b""
    if extra_chunk is not None:
        cid, cpayload = extra_chunk
        pad = b"\x00" if len(cpayload) % 2 == 1 else b""
        mid_chunk = cid + struct.pack("<I", len(cpayload)) + cpayload + pad

    payload = b"\x00" * actual_data_size
    data_chunk = struct.pack("<4sI", b"data", data_size_field) + payload
    body = b"WAVE" + fmt_chunk + mid_chunk + data_chunk + extra_tail
    riff_size = len(body) if declared_riff_size is None else declared_riff_size
    return struct.pack("<4sI", b"RIFF", riff_size) + body


class FakeTranscribeProvider:
    """Fake transcription provider capturing calls."""

    name = "gemini"

    def __init__(self, reply: str = "Hello", exc: Exception | None = None) -> None:
        self.reply = reply
        self.exc = exc
        self.calls: list[tuple[bytes, str, str, float]] = []

    async def transcribe(self, audio: bytes, mime: str, prompt: str, *, timeout: float) -> str:
        self.calls.append((audio, mime, prompt, timeout))
        if self.exc is not None:
            raise self.exc
        return self.reply


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch: pytest.MonkeyPatch) -> Any:
    reset_rate_limits()
    reset_in_flight_limits()
    reset_transcribe_semaphore()
    reset_provider_chain()
    reset_budget()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    reset_rate_limits()
    reset_in_flight_limits()
    reset_transcribe_semaphore()
    reset_provider_chain()
    reset_budget()


# ---------------------------------------------------------------------------
# 1. Strict 16 kHz mono 16-bit PCM WAV validation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [
        b"OggS\x00\x02\x00\x00\x00\x00\x00\x00",
        b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81",
        b"fLaC\x00\x00\x00\x22",
        b"ID3\x04\x00\x00\x00\x00\x00\x00",
        b"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00",
        b"\x89PNG\r\n\x1a\n",
    ],
)
def test_rejects_non_wav_formats_with_415(payload: bytes) -> None:
    fake = FakeTranscribeProvider()
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", payload, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 415
    assert fake.calls == []


@pytest.mark.parametrize(
    "kwargs",
    [
        {"audio_format": 3},  # IEEE float instead of PCM
        {"channels": 2},  # stereo instead of mono
        {"sample_rate": 44100},  # 44.1 kHz instead of 16 kHz
        {"sample_rate": 8000},  # 8 kHz instead of 16 kHz
        {"bits_per_sample": 8},  # 8-bit instead of 16-bit
        {"bits_per_sample": 24},  # 24-bit instead of 16-bit
    ],
)
def test_rejects_non_16khz_mono_16bit_pcm_wav_with_415(kwargs: dict[str, int]) -> None:
    fake = FakeTranscribeProvider()
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    wav = _make_pcm_wav(**kwargs)
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", wav, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 415
    assert fake.calls == []


def test_accepts_exact_15_second_wav_and_extra_metadata_chunk() -> None:
    fake = FakeTranscribeProvider("Exact fifteen")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    # 15 seconds at 16 kHz mono 16-bit = 240,000 samples (480,000 data bytes < 512 KB)
    wav_15s = _make_pcm_wav(num_samples=16000 * 15)
    assert len(wav_15s) <= MAX_AUDIO_BYTES
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", wav_15s, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 200

    # Benign metadata chunk before data chunk
    wav_with_list = _make_pcm_wav(num_samples=160, extra_chunk=(b"LIST", b"abc"))
    resp2 = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", wav_with_list, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp2.status_code == 200


def test_rejects_wav_longer_than_15_seconds() -> None:
    fake = FakeTranscribeProvider()
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    # 15.1 seconds = 241,600 samples = 483,200 data bytes (fits under 512 KB cap!)
    wav_over_15s = _make_pcm_wav(num_samples=16000 * 15 + 1600)
    assert len(wav_over_15s) <= MAX_AUDIO_BYTES

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("long.wav", wav_over_15s, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 422
    assert fake.calls == []


def test_rejects_inconsistent_wav_data_length() -> None:
    fake = FakeTranscribeProvider()
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    cases = [
        # Declared data size exceeds actual payload (truncated)
        _make_pcm_wav(num_samples=100, declared_data_size=5000),
        # Declared data size smaller than payload (trailing unchunked bytes)
        _make_pcm_wav(num_samples=100, declared_data_size=100),
        # RIFF size mismatch
        _make_pcm_wav(num_samples=100, declared_riff_size=9999),
        # Trailing garbage bytes outside RIFF chunks
        _make_pcm_wav(num_samples=100, extra_tail=b"\x01\x02\x03\x04"),
        # Odd data byte length (not aligned to 16-bit mono block_align=2)
        _make_pcm_wav(num_samples=100, declared_data_size=199)[:-1],
        # Zero samples
        _make_pcm_wav(num_samples=0),
        # Inconsistent byte_rate in fmt chunk
        _make_pcm_wav(num_samples=100, byte_rate=16000),
        # Inconsistent block_align in fmt chunk
        _make_pcm_wav(num_samples=100, block_align=4),
        # Header truncated before data chunk
        _make_pcm_wav(num_samples=100)[:36],
    ]
    for bad_wav in cases:
        resp = client.post(
            "/api/v1/transcribe",
            files={"audio": ("bad.wav", bad_wav, "audio/wav")},
            data={"lang": "en-IN"},
        )
        assert resp.status_code == 422, f"Expected 422, got {resp.status_code}: {resp.text}"
        assert fake.calls == []


# ---------------------------------------------------------------------------
# 2. Language allowlist, size limit, and sniffed MIME passed to provider
# ---------------------------------------------------------------------------


def test_passes_sniffed_mime_not_client_content_type() -> None:
    fake = FakeTranscribeProvider("Triangle ABC")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.webm", _make_pcm_wav(), "audio/webm")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 200
    assert len(fake.calls) == 1
    assert fake.calls[0][1] == "audio/wav"


def test_enforces_body_size_limit_in_middleware_and_route() -> None:
    fake = FakeTranscribeProvider()
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    # Exceeds MAX_TRANSCRIBE_BODY_SIZE -> middleware returns 413
    huge = _make_pcm_wav() + (b"\x00" * (MAX_TRANSCRIBE_BODY_SIZE + 1024))
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("huge.wav", huge, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 413
    assert fake.calls == []

    # Between MAX_AUDIO_BYTES and MAX_TRANSCRIBE_BODY_SIZE -> route returns 413
    over_audio_cap = _make_pcm_wav() + (b"\x00" * (MAX_AUDIO_BYTES + 100))
    assert len(over_audio_cap) < MAX_TRANSCRIBE_BODY_SIZE
    resp2 = client.post(
        "/api/v1/transcribe",
        files={"audio": ("big.wav", over_audio_cap, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp2.status_code == 413
    assert fake.calls == []


# ---------------------------------------------------------------------------
# 3. Default rate limit for transcribe is 12 per minute (own constant)
# ---------------------------------------------------------------------------


def test_default_transcribe_rate_limit_is_12_per_minute(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("RATE_LIMIT_TRANSCRIBE_PER_MIN", raising=False)
    assert limits_mod.DEFAULT_TRANSCRIBE_PER_MINUTE == 12
    assert default_rate_limits()["/api/v1/transcribe"] == 12

    fake = FakeTranscribeProvider("ok")
    rate_app = create_app()
    rate_app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(rate_app)
    wav = _make_pcm_wav()

    for idx in range(12):
        resp = client.post(
            "/api/v1/transcribe",
            files={"audio": ("clip.wav", wav, "audio/wav")},
            data={"lang": "en-IN"},
        )
        assert resp.status_code == 200, f"request {idx + 1} failed: {resp.status_code}"

    r13 = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", wav, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert r13.status_code == 429


# ---------------------------------------------------------------------------
# 4. Cached Gemini client, VISION_PROVIDERS check, and shutdown closing
# ---------------------------------------------------------------------------


def test_transcribe_provider_reuses_cached_client_and_respects_vision_providers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created: list[Any] = []

    class FakeGenAIClient:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key
            self.closed = False
            self.aclosed = False
            created.append(self)

            class _Aio:
                def __init__(self, outer: FakeGenAIClient) -> None:
                    self._outer = outer

                async def aclose(self) -> None:
                    self._outer.aclosed = True

            self.aio = _Aio(self)

        def close(self) -> None:
            self.closed = True

    monkeypatch.setattr("app.vision.gemini.genai.Client", FakeGenAIClient)
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyTestKeyForCaching1234567890")

    # 4a. When gemini is NOT in VISION_PROVIDERS, transcribe must be unavailable (503)
    monkeypatch.setenv("VISION_PROVIDERS", "openai")
    reset_provider_chain()
    assert get_transcribe_provider() is None
    assert created == []

    client = TestClient(app)
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_pcm_wav(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 503
    assert created == []

    # 4b. When gemini IS in VISION_PROVIDERS, client is created once and cached across calls
    monkeypatch.setenv("VISION_PROVIDERS", "gemini")
    reset_provider_chain()
    p1 = get_transcribe_provider()
    p2 = get_transcribe_provider()
    assert p1 is not None
    assert p1 is p2
    assert len(created) == 1
    assert p1._client is created[0]


@pytest.mark.anyio
async def test_app_lifespan_closes_cached_gemini_client_at_shutdown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created: list[Any] = []

    class FakeGenAIClient:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key
            self.closed = False
            self.aclosed = False
            created.append(self)

            class _Aio:
                def __init__(self, outer: FakeGenAIClient) -> None:
                    self._outer = outer

                async def aclose(self) -> None:
                    self._outer.aclosed = True

            self.aio = _Aio(self)

        def close(self) -> None:
            self.closed = True

    monkeypatch.setattr("app.vision.gemini.genai.Client", FakeGenAIClient)
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaSyTestKeyForShutdown123456789")
    monkeypatch.setenv("VISION_PROVIDERS", "gemini")
    reset_provider_chain()

    async with app.router.lifespan_context(app):
        provider = get_transcribe_provider()
        assert provider is not None
        assert len(created) == 1
        assert not created[0].closed
        assert not created[0].aclosed

    assert created[0].closed
    assert created[0].aclosed

    # After shutdown, next get_transcribe_provider creates a fresh unclosed client
    fresh_provider = get_transcribe_provider()
    assert fresh_provider is not None
    assert len(created) == 2
    assert not created[1].closed


# ---------------------------------------------------------------------------
# 5. Unexpected provider exception -> safe 502 with redacted logs; timeout <= 60s
# ---------------------------------------------------------------------------


def test_unexpected_provider_exception_returns_safe_502_and_redacts_logs(
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    secret = "AIzaSySuperSecretLeakValue1234567890"
    monkeypatch.setenv("GEMINI_API_KEY", secret)
    fake = FakeTranscribeProvider(exc=RuntimeError(f"upstream exploded with key={secret}"))
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    with caplog.at_level(logging.WARNING):
        resp = client.post(
            "/api/v1/transcribe",
            files={"audio": ("clip.wav", _make_pcm_wav(), "audio/wav")},
            data={"lang": "en-IN"},
        )

    assert resp.status_code == 502
    body = resp.json()
    assert secret not in body["detail"]
    assert "RuntimeError" not in body["detail"]
    assert "upstream exploded" not in body["detail"]

    log_text = "\n".join(r.getMessage() for r in caplog.records)
    assert secret not in log_text
    assert "[REDACTED]" in log_text


def test_transcribe_timeout_env_clamped_to_60s(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TRANSCRIBE_TIMEOUT_SECONDS", raising=False)
    assert parse_transcribe_timeout_seconds() == 12.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "25")
    assert parse_transcribe_timeout_seconds() == 25.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "60")
    assert parse_transcribe_timeout_seconds() == 60.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "120")
    assert parse_transcribe_timeout_seconds() == 60.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "inf")
    assert parse_transcribe_timeout_seconds() == 12.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "nan")
    assert parse_transcribe_timeout_seconds() == 12.0

    monkeypatch.setenv("TRANSCRIBE_TIMEOUT_SECONDS", "-3")
    assert parse_transcribe_timeout_seconds() == 12.0


# ---------------------------------------------------------------------------
# 6. Transcript sanitization: C1 controls, bidi, zero-width (keep ZWNJ & ZWJ)
# ---------------------------------------------------------------------------


def test_sanitize_transcript_strips_c1_bidi_zero_width_and_keeps_zwnj_zwj() -> None:
    # C1 controls (\x80-\x9f) including NEL (\x85)
    assert sanitize_transcript("hello\x80\x85\x9fworld") == "hello world"

    # Bidi embeddings/overrides/isolates/marks and zero-width format chars stripped
    spoofed = (
        "\ufeff"
        "A\u200bB"
        "\u200eC\u200fD"
        "\u202aE\u202bF\u202cG\u202dH\u202eI"
        "\u2060J\u2066K\u2067L\u2068M\u2069N"
        "\u061cO\u00adP"
    )
    assert sanitize_transcript(spoofed) == "ABCDEFGHIJKLMNOP"

    # Hindi and Gujarati with ZWNJ (U+200C) and ZWJ (U+200D) preserved
    hindi = "क्\u200cष और क्\u200dष"
    gujarati = "મા\u200cરા અને ક\u0acd\u200dષ"
    assert sanitize_transcript(hindi) == hindi
    assert sanitize_transcript(gujarati) == gujarati
