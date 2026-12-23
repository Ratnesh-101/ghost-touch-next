"""A cancelled call (client disconnect) must release the half-open probe."""

import asyncio

import pytest

from app.vision.base import VisionError
from app.vision.chain import ProviderChain


class _Provider:
    """Blocks until cancelled, or raises a transient error when ``fail`` is set."""

    name = "p1"

    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.blocked = asyncio.Event()

    async def _call(self) -> str:
        if self.fail:
            raise VisionError(self.name, "timeout", transient=True)
        await self.block()
        return "ok"

    async def block(self, *_: object) -> None:
        self.blocked.set()
        await asyncio.Event().wait()

    async def extract(self, image, mime, prompt, *, timeout=None) -> str:
        return await self._call()

    async def complete(self, prompt, *, timeout=None) -> str:
        return await self._call()


def _invoke(chain: ProviderChain, method: str):
    if method == "extract":
        return chain.extract(b"img", "image/png", "prompt")
    return chain.complete("prompt")


def _half_open(chain: ProviderChain):
    breaker = chain.get_breaker("p1")
    breaker.state = "half-open"
    breaker.consecutive_failures = 2
    return breaker


async def _cancel_when_blocked(chain: ProviderChain, method: str, provider: _Provider) -> None:
    task = asyncio.create_task(_invoke(chain, method))
    await asyncio.wait_for(provider.blocked.wait(), 1)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


def _assert_released(breaker) -> None:
    assert breaker.state == "half-open"
    assert breaker.consecutive_failures == 2
    assert breaker.allow_call()


@pytest.mark.parametrize("method", ["extract", "complete"])
def test_cancel_during_call_releases_probe(method: str) -> None:
    async def run() -> None:
        provider = _Provider()
        chain = ProviderChain([provider])
        breaker = _half_open(chain)
        await _cancel_when_blocked(chain, method, provider)
        _assert_released(breaker)

    asyncio.run(run())


@pytest.mark.parametrize("method", ["extract", "complete"])
def test_cancel_during_backoff_releases_probe(method: str) -> None:
    async def run() -> None:
        provider = _Provider(fail=True)
        chain = ProviderChain([provider], retries=1, retry_backoff=1.0, sleep_fn=provider.block)
        breaker = chain.get_breaker("p1")

        # A half-open probe gets a single attempt, so it never reaches the backoff.
        # Start closed, then let the breaker go half-open while this call sleeps:
        # another call takes the probe, which this cancellation must not release.
        task = asyncio.create_task(_invoke(chain, method))
        await asyncio.wait_for(provider.blocked.wait(), 1)
        breaker.state = "half-open"
        breaker.start_call()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert not breaker.allow_call()
        assert breaker.consecutive_failures == 0

    asyncio.run(run())
