"""An entry that is both an item and a feature keeps each marker's `starts_inactive` (ADR 0447,
0454) through a copy and an update, and an entry with one of them snapshots as it did."""

import uuid
from typing import Any

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _release_world import ReleaseWorld, release_world
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import Feature, Item, RepositoryCopyLinkEntity
from lorenzo_api.repository_content import (
    entity_snapshot,
    index_entities,
    load_content,
    origin_namer,
)


async def _set(tenant_id: uuid.UUID, entity_id: uuid.UUID, *, item: bool, feature: bool) -> None:
    async with admin_session_factory() as session:
        (await session.get_one(Item, entity_id)).starts_inactive = item
        found = await session.get(Feature, entity_id)
        if found is None:
            session.add(
                Feature(
                    entity_id=entity_id,
                    tenant_id=tenant_id,
                    repeatable=False,
                    starts_inactive=feature,
                )
            )
        else:
            found.starts_inactive = feature
        await session.commit()


async def _flags(entity_id: uuid.UUID) -> tuple[bool, bool]:
    async with admin_session_factory() as session:
        item = await session.get_one(Item, entity_id)
        feature = await session.get_one(Feature, entity_id)
        return item.starts_inactive, feature.starts_inactive


async def _local(w: ReleaseWorld, origin: uuid.UUID) -> uuid.UUID:
    async with admin_session_factory() as session:
        return await session.scalar(  # type: ignore[return-value]
            select(RepositoryCopyLinkEntity.entity_id).where(
                RepositoryCopyLinkEntity.tenant_id == w.table,
                RepositoryCopyLinkEntity.source_id == origin,
            )
        )


async def _snapshot(tenant_id: uuid.UUID, entity_id: uuid.UUID) -> dict[str, Any]:
    async with admin_session_factory() as session:
        content = await load_content(session, tenant_id)
    return entity_snapshot(content, index_entities(content), entity_id, origin_namer(content))


async def test_an_item_that_is_a_feature_keeps_both_values_through_copy_and_update(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w = await release_world(raw_client, fake_jwks_server)
    try:
        longsword = w.ids["Longsword"]
        await _set(w.repository, longsword, item=False, feature=True)

        await w.copy()
        local = await _local(w, longsword)
        assert await _flags(local) == (False, True)

        await _set(w.repository, longsword, item=True, feature=False)
        applied = await w.gm.post(
            f"/tenants/{w.table}/repositories/{w.repository}/updates",
            json={
                "actions": [
                    {
                        "kind": "entity",
                        "source_id": str(longsword),
                        "action": "apply",
                        "confirm": True,
                    }
                ]
            },
        )
        assert applied.status_code == 200, applied.text
        assert applied.json()["not_applied"] == []
        assert await _flags(local) == (True, False)
    finally:
        await w.done()


async def test_an_entry_with_one_of_the_markers_snapshots_as_before(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    """The release digest hashes the snapshot, so an item or a feature alone says only
    `starts_inactive`, as it did before the two were kept apart."""
    w = await release_world(raw_client, fake_jwks_server, published=False)
    try:
        longsword = w.ids["Longsword"]
        async with admin_session_factory() as session:
            (await session.get_one(Item, longsword)).starts_inactive = True
            await session.commit()
        snapshot = await _snapshot(w.repository, longsword)
        assert snapshot["starts_inactive"] is True
        assert "feature_starts_inactive" not in snapshot

        await _set(w.repository, longsword, item=False, feature=True)
        snapshot = await _snapshot(w.repository, longsword)
        assert snapshot["starts_inactive"] is None
        assert snapshot["feature_starts_inactive"] is True
    finally:
        await w.done()
