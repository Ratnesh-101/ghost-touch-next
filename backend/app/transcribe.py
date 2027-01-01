"""Speech-to-text transcription for short voice commands (Brave fallback).

Accepts one short audio clip (<= 512 KB, content-sniffed) and a language
(en-IN, hi-IN, gu-IN only), routes to the Gemini provider, and returns plain
sanitized text without storing or logging audio or transcripts.
"""

from __future__ import annotations

import logging
import math
import os
import re
import struct
import time
import unicodedata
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
MAX_TRANSCRIBE_TIMEOUT_SECONDS = 60.0

WAV_SAMPLE_RATE = 16_000
WAV_CHANNELS = 1
WAV_BITS_PER_SAMPLE = 16
WAV_BLOCK_ALIGN = WAV_CHANNELS * (WAV_BITS_PER_SAMPLE // 8)
WAV_BYTE_RATE = WAV_SAMPLE_RATE * WAV_BLOCK_ALIGN
MAX_AUDIO_DURATION_SECONDS = 15.0
MAX_WAV_DATA_BYTES = int(WAV_BYTE_RATE * MAX_AUDIO_DURATION_SECONDS)

_KEEP_FORMAT_CHARS: frozenset[str] = frozenset({"\u200c", "\u200d"})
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
    """Parse TRANSCRIBE_TIMEOUT_SECONDS env var (default 12.0s, clamped to <= 60.0s)."""
    raw = os.environ.get("TRANSCRIBE_TIMEOUT_SECONDS")
    if raw is None or not raw.strip():
        return DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS
    try:
        val = float(raw)
        if not math.isfinite(val) or val <= 0:
            return DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS
        return min(val, MAX_TRANSCRIBE_TIMEOUT_SECONDS)
    except (ValueError, TypeError):
        return DEFAULT_TRANSCRIBE_TIMEOUT_SECONDS


def validate_wav_audio(data: bytes) -> str:
    """Validate that `data` is a 16 kHz mono 16-bit PCM WAV within 15s and consistent length.

    Returns ``"audio/wav"`` when valid; raises HTTPException(415) for other formats
    or HTTPException(422) for inconsistent length / >15s duration.
    """
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise HTTPException(
            status_code=415,
            detail="Unsupported audio format. Only 16 kHz mono 16-bit PCM WAV is supported.",
        )

    riff_size = struct.unpack_from("<I", data, 4)[0]
    fmt_seen = False
    data_seen = False
    data_size = 0
    offset = 12

    while offset < len(data):
        if offset + 8 > len(data):
            raise HTTPException(status_code=422, detail="Malformed WAV header.")
        chunk_id = data[offset : offset + 4]
        chunk_size = struct.unpack_from("<I", data, offset + 4)[0]
        chunk_end = offset + 8 + chunk_size
        if chunk_end > len(data):
            raise HTTPException(status_code=422, detail="Inconsistent WAV data length.")
        if chunk_id == b"fmt ":
            if fmt_seen or chunk_size < 16:
                raise HTTPException(status_code=422, detail="Malformed WAV format chunk.")
            (
                audio_format,
                channels,
                sample_rate,
                byte_rate,
                block_align,
                bits_per_sample,
            ) = struct.unpack_from("<HHIIHH", data, offset + 8)
            if (
                audio_format != 1
                or channels != WAV_CHANNELS
                or sample_rate != WAV_SAMPLE_RATE
                or bits_per_sample != WAV_BITS_PER_SAMPLE
            ):
                raise HTTPException(
                    status_code=415,
                    detail=(
                        "Unsupported audio format. Only 16 kHz mono 16-bit PCM WAV is supported."
                    ),
                )
            if byte_rate != WAV_BYTE_RATE or block_align != WAV_BLOCK_ALIGN:
                raise HTTPException(status_code=422, detail="Inconsistent WAV format parameters.")
            fmt_seen = True
        elif chunk_id == b"data":
            if data_seen:
                raise HTTPException(status_code=422, detail="Duplicate WAV data chunk.")
            if not fmt_seen:
                raise HTTPException(status_code=422, detail="WAV data chunk precedes fmt chunk.")
            data_size = chunk_size
            data_seen = True
        pad = 1 if (chunk_size % 2 == 1 and chunk_end < len(data)) else 0
        offset = chunk_end + pad

    if not fmt_seen or not data_seen or riff_size + 8 != len(data):
        raise HTTPException(status_code=422, detail="Inconsistent WAV data length.")
    if data_size == 0 or data_size % WAV_BLOCK_ALIGN != 0:
        raise HTTPException(status_code=422, detail="Inconsistent WAV data length.")
    if data_size > MAX_WAV_DATA_BYTES:
        raise HTTPException(
            status_code=422,
            detail="Audio clip exceeds 15 second limit.",
        )
    return "audio/wav"


def sniff_audio_format(data: bytes) -> str | None:
    """Return ``"audio/wav"`` if `data` is a valid 16 kHz mono 16-bit PCM WAV, else None."""
    try:
        return validate_wav_audio(data)
    except HTTPException:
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
    """Sanitize untrusted model output: strip controls/format chars, normalize spaces, cap len."""
    if not raw:
        return ""
    parts: list[str] = []
    for ch in raw:
        cat = unicodedata.category(ch)
        if cat == "Cc":
            parts.append(" ")
        elif cat == "Cf" and ch not in _KEEP_FORMAT_CHARS:
            continue
        else:
            parts.append(ch)
    cleaned = _MULTI_SPACE_RE.sub(" ", "".join(parts)).strip()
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
    if lang not in ALLOWED_TRANSCRIBE_LANGS:
        raise HTTPException(
            status_code=422,
            detail="Unsupported language. Allowed: en-IN, hi-IN, gu-IN.",
        )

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
    except HTTPException:
        raise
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
    except Exception as exc:
        logger.warning("Transcription failed with unexpected error: %s", redact_secrets(exc))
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
