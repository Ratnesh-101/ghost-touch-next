"""The equation route samples ONE curve, so it must never replace a richer traced graph."""

from __future__ import annotations

import asyncio
import io
import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import app, get_provider_chain, run_improve_pass
from app.scene_cache import scene_cache
from app.validate import validate_scene
from app.vision.chain import ProviderChain
from tests.test_scene_pipeline import FakeProvider, make_test_image_bytes

SPEC_JSON = json.dumps({"equation": "x", "x_min": 0, "x_max": 1, "y_min": 0, "y_max": 1})

LINE = {"id": "c1", "points": [[0.1, 0.9], [0.5, 0.5], [0.9, 0.1]], "label": "y = x"}
PARABOLA = {"id": "c2", "points": [[0.1, 0.89], [0.5, 0.7], [0.9, 0.1]], "label": "y = x^2"}
CROSSING = {"id": "p1", "x": 0.9, "y": 0.1, "label": "(1, 1)"}


def _graph(polylines: list[Any], points: list[Any] | None = None) -> dict[str, Any]:
    return {
        "version": 1,
        "kind": "function_graph",
        "polylines": polylines,
        "points": points or [],
    }


MULTI = _graph([LINE, PARABOLA], [CROSSING])
RICH = {
    "two_curves": _graph([LINE, PARABOLA]),
    "labelled_point": _graph([LINE], [CROSSING]),
    "both": MULTI,
}


@pytest.fixture(autouse=True)
def _clean_overrides() -> Iterator[None]:
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


def _run(responses: list[str]) -> tuple[dict[str, Any], FakeProvider]:
    provider = FakeProvider("gemini", list(responses))
    app.dependency_overrides[get_provider_chain] = lambda: ProviderChain([provider])
    image = make_test_image_bytes(100, 100)
    response = TestClient(app).post(
        "/api/v1/scene", files={"image": ("a.png", io.BytesIO(image), "image/png")}
    )
    return response.json(), provider


def _assert_trace(data: dict[str, Any], trace: dict[str, Any]) -> None:
    assert data["mode"] == "ai"
    assert [p["points"] for p in data["scene"]["polylines"]] == [
        p["points"] for p in trace["polylines"]
    ]
    assert [p["label"] for p in data["scene"]["points"]] == [p["label"] for p in trace["points"]]


@pytest.mark.parametrize("name", RICH)
def test_rich_trace_is_not_replaced_by_the_equation_route(name: str) -> None:
    data, provider = _run([json.dumps(RICH[name]), SPEC_JSON])

    _assert_trace(data, RICH[name])
    assert provider.call_count == 1


def test_retry_returns_the_trace() -> None:
    data, provider = _run(["not json", json.dumps(MULTI), SPEC_JSON])

    _assert_trace(data, MULTI)
    assert provider.call_count == 2


# Parses, but is rejected by the validator: an unknown kind.
@pytest.mark.parametrize("name", RICH)
@pytest.mark.parametrize("fenced", [False, True])
def test_no_rescue_when_an_invalid_trace_shows_more_than_one_curve(name: str, fenced: bool) -> None:
    bad = json.dumps(dict(RICH[name], kind="graph"))
    if fenced:
        bad = f"```json\n{bad}\n```"
    data, provider = _run([bad, bad, SPEC_JSON])

    assert data["mode"] == "raw"
    assert provider.call_count == 2


def test_no_rescue_when_only_the_first_reply_showed_the_curves() -> None:
    bad = json.dumps(dict(MULTI, kind="graph"))
    data, provider = _run([bad, "not json", SPEC_JSON])

    assert data["mode"] == "raw"
    assert provider.call_count == 2


@pytest.mark.parametrize("bad", ["not json", "[]", json.dumps(dict(_graph([]), kind="graph"))])
def test_rescue_is_kept_when_there_is_nothing_to_lose(bad: str) -> None:
    data, provider = _run([bad, bad, SPEC_JSON])

    assert data["mode"] == "ai"
    assert data["scene"]["facts"][0] == "y = x"
    assert provider.call_count == 3


@pytest.mark.parametrize("kind", ["function_graph", "geometry"])
def test_improve_pass_keeps_a_cached_multi_curve_graph(kind: str) -> None:
    cached = {"scene": MULTI, "mode": "ai"}
    scene_cache.put("multi", cached, "gemini")
    provider = FakeProvider("gemini", [json.dumps(dict(_graph([LINE]), kind=kind))])

    asyncio.run(run_improve_pass(provider, b"img", "image/png", "multi", validate_scene))

    entry = scene_cache.get("multi")
    assert entry is not None
    assert entry[0] == cached
