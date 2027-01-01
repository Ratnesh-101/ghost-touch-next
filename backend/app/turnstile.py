"""Cloudflare Turnstile verification for costly backend routes.

Feature is OFF unless TURNSTILE_SECRET_KEY is configured. When enabled, verifies
X-Turnstile-Token against Cloudflare's siteverify endpoint with a 4s timeout before
any vision/language model call. Fails open with a warning log if siteverify itself
is unreachable or returns 5xx so blind students are never locked out by an upstream
outage (existing rate limits and daily budgets still apply). Never logs tokens or
secrets.
"""

from __future__ import annotations

import logging
import os
import re
from typing import Annotated, Any

import httpx
from fastapi import Depends, HTTPException, Request

from app.limits import request_client_key

logger = logging.getLogger(__name__)

TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TURNSTILE_HEADER = "X-Turnstile-Token"
TURNSTILE_TIMEOUT_SECONDS = 4.0
TURNSTILE_REJECT_DETAIL = "Security check failed. Please try again."


def get_turnstile_secret() -> str:
    """Return configured TURNSTILE_SECRET_KEY, or empty string when disabled."""
    return os.environ.get("TURNSTILE_SECRET_KEY", "").strip()


def get_turnstile_client() -> httpx.AsyncClient | None:
    """FastAPI dependency returning an optional HTTP client (tests override this)."""
    return None


async def _post_siteverify(
    active_client: httpx.AsyncClient,
    payload: dict[str, str],
) -> httpx.Response:
    return await active_client.post(
        TURNSTILE_VERIFY_URL,
        data=payload,
        timeout=TURNSTILE_TIMEOUT_SECONDS,
    )


async def verify_turnstile(
    request: Request,
    client: httpx.AsyncClient | None = None,
) -> None:
    """Verify the request's Turnstile token when TURNSTILE_SECRET_KEY is configured."""
    secret = get_turnstile_secret()
    if not secret:
        return

    token = (request.headers.get(TURNSTILE_HEADER) or "").strip()
    if not token:
        reason = re.sub(r"[^A-Za-z0-9_-]", "", request.headers.get("X-Turnstile-Error", ""))[:24]
        logger.info("Turnstile token missing (client reason: %s)", reason or "none")
        raise HTTPException(status_code=403, detail=TURNSTILE_REJECT_DETAIL)

    client_ip = request_client_key(request)
    payload: dict[str, str] = {
        "secret": secret,
        "response": token,
    }
    # IPv6 clients are keyed by their /64 block, which is not an address Cloudflare accepts.
    if client_ip and client_ip != "unknown" and "/" not in client_ip:
        payload["remoteip"] = client_ip

    try:
        if client is not None:
            response = await _post_siteverify(client, payload)
        else:
            async with httpx.AsyncClient(timeout=TURNSTILE_TIMEOUT_SECONDS) as owned_client:
                response = await _post_siteverify(owned_client, payload)
    except (httpx.HTTPError, OSError) as exc:
        logger.warning(
            "Turnstile siteverify unreachable (%s); allowing request",
            type(exc).__name__,
        )
        return

    if response.status_code >= 500:
        logger.warning(
            "Turnstile siteverify returned %d; allowing request",
            response.status_code,
        )
        return

    if response.status_code != 200:
        logger.warning(
            "Turnstile siteverify returned HTTP %d; allowing request",
            response.status_code,
        )
        return

    try:
        data: Any = response.json()
    except Exception:
        logger.warning("Turnstile siteverify returned invalid JSON; allowing request")
        return

    if not isinstance(data, dict):
        logger.warning("Turnstile siteverify returned non-object JSON; allowing request")
        return

    if data.get("success") is True:
        return

    logger.info("Turnstile verification failed")
    raise HTTPException(status_code=403, detail=TURNSTILE_REJECT_DETAIL)


async def require_turnstile(
    request: Request,
    client: Annotated[httpx.AsyncClient | None, Depends(get_turnstile_client)] = None,
) -> None:
    """FastAPI route dependency enforcing Turnstile verification."""
    await verify_turnstile(request, client=client)
