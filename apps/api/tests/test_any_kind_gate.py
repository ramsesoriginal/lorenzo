"""The publish gate after RFC 0059 slice S9 (ADR 0558): any combination of kinds publishes, and a
publish is refused only for a kind that no content table of the copy registry belongs to."""

import dataclasses
import uuid

import pytest
from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _kind_round_trip import _expected
from _release_world import release_world
from httpx import AsyncClient
from test_kind_proof import round_trip

from lorenzo_api import copyable_tables
from lorenzo_api.copyable_tables import content_kinds
from lorenzo_api.models import Character, Clock

# Combinations outside the 46 golden rows of `test_kind_matrix.py`.
_BEYOND_THE_GOLDEN_ROWS = [
    tuple(_expected(kinds))
    for kinds in (
        ("being", "item", "location", "map"),
        ("calendar", "item"),
        ("scene_appearance",),
        ("connection", "item"),
    )
]


async def test_combinations_beyond_the_golden_rows_publish_and_copy(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    await round_trip(raw_client, fake_jwks_server, _BEYOND_THE_GOLDEN_ROWS)


async def test_an_entry_of_three_kinds_publishes(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w = await release_world(raw_client, fake_jwks_server, published=False)
    try:
        made = await w.author.post(
            f"/tenants/{w.repository}/entities",
            json={"name": "Ashfang", "kinds": ["item", "being"]},
        )
        assert made.status_code == 201, made.text
        ashfang = uuid.UUID(made.json()["id"])
        async with admin_session_factory() as session:
            session.add(Character(entity_id=ashfang, tenant_id=w.repository))
            await session.commit()
        assert (await w.preview())["unproven_kinds"] == []
        assert (await w.publish(label="1.0"))["label"] == "1.0"
    finally:
        await w.done()


def test_every_kind_a_repository_holds_has_an_owner_and_a_session_has_none() -> None:
    kinds = content_kinds()
    assert {"item", "being", "character", "item_instance", "feature_instance"} <= kinds
    assert "scene_appearance" in kinds
    assert "session" not in kinds
    assert not {"entity", "tenant"} & kinds


async def test_a_kind_without_a_content_owner_is_refused(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # As if clock were a new kind no line of the registry carried yet.
    monkeypatch.setattr(
        copyable_tables,
        "REGISTRY",
        tuple(
            dataclasses.replace(t, content=False) if t.owner == "clock" else t
            for t in copyable_tables.REGISTRY
        ),
    )
    w = await release_world(raw_client, fake_jwks_server, published=False)
    try:
        made = await w.author.post(
            f"/tenants/{w.repository}/entities", json={"name": "Reckoning", "kinds": ["item"]}
        )
        assert made.status_code == 201, made.text
        reckoning = uuid.UUID(made.json()["id"])
        async with admin_session_factory() as session:
            session.add(Clock(entity_id=reckoning, tenant_id=w.repository))
            await session.commit()
        expected = [{"id": str(reckoning), "name": "Reckoning", "kinds": ["clock", "item"]}]
        assert (await w.preview())["unproven_kinds"] == expected
        refused = await w.author.put(
            f"/tenants/{w.repository}/published", json={"acknowledge_breaking": True}
        )
        assert refused.status_code == 409, refused.text
        problem = refused.json()
        assert problem["type"] == "repository-has-unproven-kinds"
        assert problem["entries"] == expected
        assert "“Reckoning” (clock and item)" in problem["detail"]
        assert await w.releases() == []

        async with admin_session_factory() as session:
            await session.delete(await session.get_one(Clock, reckoning))
            await session.commit()
        assert (await w.preview())["unproven_kinds"] == []
        assert (await w.publish(label="1.0"))["label"] == "1.0"
    finally:
        await w.done()
