"""Tests for POST /api/v1/transcribe using a fake provider."""

from __future__ import annotations

import logging
import struct

import pytest
from fastapi.testclient import TestClient

from app.limits import (
    get_transcribe_in_flight_limiter,
    reset_in_flight_limits,
    reset_rate_limits,
)
from app.main import (
    app,
    create_app,
    get_transcribe_provider,
    reset_transcribe_semaphore,
)
from app.paid_budget import reset_budget
from app.transcribe import MAX_AUDIO_BYTES, MAX_TRANSCRIPT_CHARS, sniff_audio_format


def _make_wav_bytes(num_samples: int = 160) -> bytes:
    """Build a minimal valid 16 kHz mono 16-bit PCM WAV header + silence."""
    data_size = num_samples * 2
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        1,
        16000,
        32000,
        2,
        16,
        b"data",
        data_size,
    )
    return header + (b"\x00" * data_size)


class FakeTranscribeProvider:
    """Fake Gemini-like transcription provider for tests."""

    name = "gemini"

    def __init__(self, reply: str = "How long is AB?") -> None:
        self.reply = reply
        self.calls: list[tuple[bytes, str, str, float]] = []

    async def transcribe(self, audio: bytes, mime: str, prompt: str, *, timeout: float) -> str:
        self.calls.append((audio, mime, prompt, timeout))
        return self.reply


@pytest.fixture(autouse=True)
def _reset_state() -> None:
    reset_rate_limits()
    reset_in_flight_limits()
    reset_transcribe_semaphore()
    reset_budget()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    reset_rate_limits()
    reset_in_flight_limits()
    reset_transcribe_semaphore()
    reset_budget()


def test_sniff_audio_format() -> None:
    assert sniff_audio_format(_make_wav_bytes()) == "audio/wav"
    assert sniff_audio_format(b"OggS\x00\x02") == "audio/ogg"
    assert sniff_audio_format(b"\x1a\x45\xdf\xa3\x9f") == "audio/webm"
    assert sniff_audio_format(b"fLaC\x00\x00") == "audio/flac"
    assert sniff_audio_format(b"ID3\x04\x00") == "audio/mpeg"
    assert sniff_audio_format(b"\x00\x00\x00\x18ftypM4A ") == "audio/mp4"
    assert sniff_audio_format(b"\x89PNG\r\n\x1a\n") is None
    assert sniff_audio_format(b"hello world") is None


@pytest.mark.parametrize("lang", ["en-IN", "hi-IN", "gu-IN"])
def test_transcribe_valid_languages(lang: str) -> None:
    fake = FakeTranscribeProvider("Point B")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    wav = _make_wav_bytes()
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", wav, "audio/wav")},
        data={"lang": lang},
    )
    assert resp.status_code == 200
    assert resp.json() == {"text": "Point B"}
    assert len(fake.calls) == 1
    assert fake.calls[0][1] == "audio/wav"
    assert lang in fake.calls[0][2]


@pytest.mark.parametrize("bad_lang", ["fr-FR", "en-US", "", "hi"])
def test_transcribe_rejects_disallowed_language(bad_lang: str) -> None:
    fake = FakeTranscribeProvider("Point B")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": bad_lang},
    )
    assert resp.status_code == 422
    assert fake.calls == []


def test_transcribe_rejects_spoofed_content_type() -> None:
    fake = FakeTranscribeProvider("Point B")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("fake.wav", b"\x89PNG\r\n\x1a\nfake-image", "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 415
    assert fake.calls == []


def test_transcribe_rejects_empty_audio() -> None:
    fake = FakeTranscribeProvider("Point B")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("empty.wav", b"", "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 422


def test_transcribe_rejects_oversized_audio() -> None:
    fake = FakeTranscribeProvider("Point B")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    oversized = _make_wav_bytes() + (b"\x00" * (MAX_AUDIO_BYTES + 100))
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("big.wav", oversized, "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 413
    assert fake.calls == []


def test_transcribe_caps_and_sanitizes_untrusted_output() -> None:
    noisy = "  hello\n\x00world\t" + ("a" * 700)
    fake = FakeTranscribeProvider(noisy)
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 200
    text = resp.json()["text"]
    assert "\n" not in text
    assert "\x00" not in text
    assert len(text) <= MAX_TRANSCRIPT_CHARS
    assert text.startswith("hello world ")


def test_transcribe_no_transcript_or_audio_in_logs(caplog: pytest.LogCaptureFixture) -> None:
    secret_phrase = "secret-student-question-xyz"
    fake = FakeTranscribeProvider(secret_phrase)
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    with caplog.at_level(logging.INFO):
        resp = client.post(
            "/api/v1/transcribe",
            files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
            data={"lang": "en-IN"},
        )
    assert resp.status_code == 200
    log_text = "\n".join(r.getMessage() for r in caplog.records)
    assert secret_phrase not in log_text
    assert "RIFF" not in log_text
    assert "text_len=" in log_text


def test_transcribe_protections_turnstile_budget_rate_inflight(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeTranscribeProvider("How long is AC?")
    app.dependency_overrides[get_transcribe_provider] = lambda: fake
    client = TestClient(app)

    # 1. Turnstile enforced when configured
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "test-secret")
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 403
    monkeypatch.delenv("TURNSTILE_SECRET_KEY", raising=False)

    # 2. Paid budget exhausted -> 503
    monkeypatch.setenv("PAID_CALLS_PER_DAY", "0")
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 503
    monkeypatch.delenv("PAID_CALLS_PER_DAY", raising=False)

    # 3. In-flight cap -> 429
    limiter = get_transcribe_in_flight_limiter()
    assert limiter.acquire("testclient")
    assert limiter.acquire("testclient")
    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 429
    limiter.release("testclient")
    limiter.release("testclient")

    # 4. Rate limit -> 429
    monkeypatch.setenv("RATE_LIMIT_TRANSCRIBE_PER_MIN", "1")
    reset_rate_limits()
    rate_app = create_app()
    rate_app.dependency_overrides[get_transcribe_provider] = lambda: fake
    rate_client = TestClient(rate_app)
    r1 = rate_client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert r1.status_code == 200
    r2 = rate_client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert r2.status_code == 429


def test_transcribe_unconfigured_provider_returns_503() -> None:
    app.dependency_overrides[get_transcribe_provider] = lambda: None
    client = TestClient(app)

    resp = client.post(
        "/api/v1/transcribe",
        files={"audio": ("clip.wav", _make_wav_bytes(), "audio/wav")},
        data={"lang": "en-IN"},
    )
    assert resp.status_code == 503
