"""Speech-to-text transcription for short voice commands (Brave fallback).

Accepts one short audio clip (<= 512 KB, content-sniffed) and a language
(en-IN, hi-IN, gu-IN only), routes to the Gemini provider, and returns plain
sanitized text without storing or logging audio or transcripts.
"""

from __future__ import annotations

import logging
import os
import re
import time
from typing import Protocol

from fastapi import HTTPException
from pydantic import BaseModel

from app.paid_budget import is_budget_exhausted
from app.vision.base import VisionError
from app.vision.gemini import redact_secrets

logger = logging.getLogger(__name__)

ALLOWED_TRANSCRIBE_LANGS: frozenset[str] = frozenset({"en-IN", "hi-IN", "gu-IN"})
MAX_AUDIO_BYTES = 512 * 1024  # ~500 KB cap for a short voice clip
MAX_TRANSCRIBE_BODY_SIZE = MAX_AUDIO_BYTES + 64 * 1024
MAX_TRANSCRIPT_CHARS = 500
DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS = 12.0

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")
_MULTI_SPACE_RE = re.compile(r"\s+")

_LANG_NAMES: dict[str, str] = {
    "en-IN": "Indian English",
    "hi-IN": "Hindi",
    "gu-IN": "Gujarati",
}


class TranscribeProvider(Protocol):
    """Minimal protocol for a speech transcription provider."""

    name: str

    async def transcribe(self, audio: bytes, mime: str, prompt: str, *, timeout: float) -> str:
        """Transcribe `audio` bytes and return raw text."""


class TranscribeResponse(BaseModel):
    """Response model for POST /api/v1/transcribe."""

    text: str


def parse_transcribe_timeout_seconds() -> float:
    """Parse TRANSCRIBE_TIMEOUT_SECONDS env var (default 12.0s)."""
    raw = os.environ.get("TRANSCRIBE_TIMEOUT_SECONDS")
    if raw is None or not raw.strip():
        return DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS
    try:
        val = float(raw)
        return val if val > 0 else DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS
    except (ValueError, TypeError):
        return DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS


def sniff_audio_format(data: bytes) -> str | None:
    """Sniff audio format from file magic bytes.

    Returns a canonical MIME type for supported formats (WAV, OGG, WebM, FLAC, MP3, MP4/M4A),
    or None if the content is unrecognized.
    """
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "audio/wav"
    if len(data) >= 4 and data[:4] == b"OggS":
        return "audio/ogg"
    if len(data) >= 4 and data[:4] == b"\x1a\x45\xdf\xa3":
        return "audio/webm"
    if len(data) >= 4 and data[:4] == b"fLaC":
        return "audio/flac"
    if len(data) >= 3 and data[:3] == b"ID3":
        return "audio/mpeg"
    if len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        return "audio/mpeg"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "audio/mp4"
    return None


def build_transcribe_prompt(lang: str) -> str:
    """Build a short transcription prompt for Gemini."""
    lang_label = _LANG_NAMES.get(lang, lang)
    return (
        f"Transcribe the spoken {lang_label} ({lang}) audio clip verbatim. "
        "Return ONLY the plain transcribed words with no quotes, markdown, or explanation. "
        "If there is no intelligible speech, return an empty string."
    )


def sanitize_transcript(raw: str) -> str:
    """Sanitize untrusted model output: strip control chars, normalize whitespace, cap length."""
    if not raw:
        return ""
    cleaned = _CONTROL_CHARS_RE.sub(" ", raw)
    cleaned = _MULTI_SPACE_RE.sub(" ", cleaned).strip()
    if len(cleaned) > MAX_TRANSCRIPT_CHARS:
        cleaned = cleaned[:MAX_TRANSCRIPT_CHARS].rstrip()
    return cleaned


async def transcribe_audio(
    audio_bytes: bytes,
    mime_type: str,
    lang: str,
    provider: TranscribeProvider,
    *,
    timeout: float | None = None,
) -> TranscribeResponse:
    """Transcribe an audio clip via `provider` and return sanitized text."""
    if is_budget_exhausted():
        raise HTTPException(
            status_code=503,
            detail="Daily AI budget exhausted. Please try again later.",
        )

    effective_timeout = timeout if timeout is not None else parse_transcribe_timeout_seconds()
    prompt = build_transcribe_prompt(lang)
    start = time.monotonic()

    try:
        raw_text = await provider.transcribe(
            audio_bytes,
            mime_type,
            prompt,
            timeout=effective_timeout,
        )
    except VisionError as exc:
        reason_lower = exc.reason.lower()
        logger.warning("Transcription failed: %s", redact_secrets(exc.reason))
        if "budget exhausted" in reason_lower:
            raise HTTPException(
                status_code=503,
                detail="Daily AI budget exhausted. Please try again later.",
            ) from exc
        if "timed out" in reason_lower:
            raise HTTPException(
                status_code=504,
                detail="Transcription timed out. Please try again.",
            ) from exc
        raise HTTPException(
            status_code=502,
            detail="Speech transcription service failed. Please try again.",
        ) from exc

    text = sanitize_transcript(raw_text)
    elapsed_ms = int((time.monotonic() - start) * 1000)
    logger.info(
        "transcribe processed: lang=%s mime=%s audio_bytes=%d text_len=%d elapsed_ms=%d",
        lang,
        mime_type,
        len(audio_bytes),
        len(text),
        elapsed_ms,
    )
    return TranscribeResponse(text=text)
