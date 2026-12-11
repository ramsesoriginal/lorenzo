"""ADR 0548: a knower's confidence, its own and never combined, set by whoever may act as it."""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from _admin_db import admin_session_factory
from _content_fixtures import full_content
from conftest import delete_tenant, make_character, make_plain_participant, make_tenant
from httpx import AsyncClient
from sqlalchemy import func, select

from lorenzo_api import release_document as rd
from lorenzo_api.models import AuditLog, CharacterPlayer, Entity, Item, Player


@asynccontextmanager
async def _tenant(user_id: uuid.UUID) -> AsyncIterator[uuid.UUID]:
    tenant = await make_tenant(user_id)
    try:
        yield tenant
    finally:
        await delete_tenant(tenant)


async def _setup(client: AsyncClient, tenant: uuid.UUID) -> tuple[str, uuid.UUID, uuid.UUID]:
    """The Duke (an item), a GM's restricted rumour about him, and two characters."""
    async with admin_session_factory() as session:
        duke = Entity(tenant_id=tenant, name="The Duke's cellar")
        session.add(duke)
        await session.flush()
        session.add(Item(entity_id=duke.id, tenant_id=tenant))
        mira = await make_character(session, tenant_id=tenant, name="Mira")
        tobin = await make_character(session, tenant_id=tenant, name="Tobin")
        await session.commit()
        duke_id, mira_id, tobin_id = duke.id, mira.entity_id, tobin.entity_id
    response = await client.post(
        f"/tenants/{tenant}/entities/{duke_id}/information",
        json={
            "title": "Gold flows from the cellar",
            "type": "note",
            "is_public": False,
            "content": "So they say.",
            "epistemic_kind": "Tavern Talk",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()["id"], mira_id, tobin_id


async def _audit_count(tenant: uuid.UUID) -> int:
    async with admin_session_factory() as session:
        return (
            await session.scalar(
                select(func.count()).select_from(AuditLog).where(AuditLog.tenant_id == tenant)
            )
            or 0
        )


async def test_the_bodiless_put_is_unchanged_and_confidence_is_per_knower(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        info, mira, tobin = await _setup(client, tenant)
        base = f"/tenants/{tenant}/information/{info}"

        plain = await client.put(f"{base}/knowers/{mira}")
        assert plain.status_code == 200, plain.text
        assert "confidence" not in plain.json()
        assert (await client.get(f"{base}/knowers/{mira}")).json()["confidence"] is None

        assert (
            await client.put(f"{base}/knowers/{tobin}", json={"confidence": 30})
        ).status_code == 200
        assert (
            await client.put(f"{base}/knowers/{mira}", json={"confidence": 101})
        ).status_code == 422
        assert (
            await client.put(f"{base}/knowers/{mira}", json={"confidence": -1})
        ).status_code == 422

        before = await _audit_count(tenant)
        etag = (await client.get(base)).headers["ETag"]
        assert (
            await client.put(f"{base}/knowers/{mira}", json={"confidence": 90})
        ).status_code == 200
        assert (await client.get(base)).headers["ETag"] == etag
        assert await _audit_count(tenant) == before

        listed = {
            k["knower_entity_id"]: k["confidence"]
            for k in (await client.get(f"{base}/knowers")).json()
        }
        assert listed == {str(mira): 90, str(tobin): 30}

        assert (await client.put(f"{base}/knowers/{mira}", json={})).status_code == 200
        assert (await client.get(f"{base}/knowers/{mira}")).json()["confidence"] == 90
        assert (
            await client.put(f"{base}/knowers/{mira}", json={"confidence": None})
        ).status_code == 200
        assert (await client.get(f"{base}/knowers/{mira}")).json()["confidence"] is None


async def test_a_player_states_their_own_characters_confidence_only(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """O1: a player with no standing over the Duke may say how sure their own character is about
    the GM's rumour, but not another character's, and may not grant the rumour to anyone."""
    async with _tenant(test_user_id) as tenant:
        info, mira, tobin = await _setup(client, tenant)
        base = f"/tenants/{tenant}/information/{info}"
        for knower, confidence in ((mira, 90), (tobin, 30)):
            response = await client.put(f"{base}/knowers/{knower}", json={"confidence": confidence})
            assert response.status_code == 200, response.text

        await make_plain_participant(tenant, test_user_id)
        async with admin_session_factory() as session:
            player = await session.scalar(
                select(Player).where(Player.tenant_id == tenant, Player.user_id == test_user_id)
            )
            assert player is not None
            session.add(
                CharacterPlayer(character_entity_id=mira, player_id=player.id, tenant_id=tenant)
            )
            await session.commit()

        own = await client.get(f"{base}/knowers/{mira}")
        assert own.status_code == 200, own.text
        assert own.json() == {
            "knower_entity_id": str(mira),
            "information_id": info,
            "confidence": 90,
        }
        assert (await client.get(f"{base}/knowers/{tobin}")).status_code == 404

        etag = (await client.get(base)).headers["ETag"]
        changed = await client.put(f"{base}/knowers/{mira}", json={"confidence": 20})
        assert changed.status_code == 200, changed.text
        assert (await client.get(f"{base}/knowers/{mira}")).json()["confidence"] == 20
        assert (await client.get(base)).headers["ETag"] == etag

        assert (
            await client.put(f"{base}/knowers/{tobin}", json={"confidence": 99})
        ).status_code in (403, 404)
        assert (await client.put(f"{base}/knowers/{mira}")).status_code in (403, 404)
        async with admin_session_factory() as session:
            stranger = await make_character(session, tenant_id=tenant, name="Stranger")
            await session.commit()
            stranger_id = stranger.entity_id
        assert (
            await client.put(f"{base}/knowers/{stranger_id}", json={"confidence": 50})
        ).status_code in (403, 404)


def test_confidence_travels_in_release_documents() -> None:
    content = full_content()
    info, knower = content.knowledge[0]
    content.knowledge_confidence = {(info, knower): 75}
    document, files = rd.encode(content)
    assert document["knowledge_confidence"] == [[str(info), str(knower), 75]]
    assert rd.decode(document, files).knowledge_confidence == {(info, knower): 75}

    older = {k: v for k, v in document.items() if k != "knowledge_confidence"}
    assert rd.decode(older, files, format=53).knowledge_confidence == {}


async def test_a_copy_of_a_repository_keeps_each_knowers_confidence(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """ADR 0550: confidence travels with the knowledge row it is on."""
    from datetime import UTC, datetime

    from sqlalchemy import text

    from lorenzo_api.models import (
        Knowledge,
        Membership,
        MembershipRole,
        RepositorySubscription,
        Tenant,
        TenantKind,
    )
    from lorenzo_api.repository_copying import apply_plan, plan_copy

    async with admin_session_factory() as s:
        repo = Tenant(name="Rumours", kind=TenantKind.REPOSITORY)
        s.add(repo)
        await s.flush()
        s.add(Membership(tenant_id=repo.id, user_id=test_user_id, role=MembershipRole.OWNER))
        await s.commit()
        source = repo.id
    target = await make_tenant(test_user_id)
    try:
        info, mira, tobin = await _setup(client, source)
        base = f"/tenants/{source}/information/{info}"
        assert (
            await client.put(f"{base}/knowers/{mira}", json={"confidence": 90})
        ).status_code == 200
        assert (await client.put(f"{base}/knowers/{tobin}")).status_code == 200
        async with admin_session_factory() as s:
            (await s.get_one(Tenant, source)).published_at = datetime.now(UTC)
            s.add(RepositorySubscription(repository_tenant_id=source, subscriber_tenant_id=target))
            await s.commit()
            await s.execute(text("SELECT set_config('app.tenant_id',:t,true)"), {"t": str(target)})
            plan = await plan_copy(
                s, tenant_id=target, repository_id=source, user_id=test_user_id, resolutions=[]
            )
            await apply_plan(s, plan, user_id=test_user_id)
            await s.commit()
            copied = sorted(
                (
                    await s.scalars(
                        select(Knowledge.confidence).where(Knowledge.tenant_id == target)
                    )
                ).all(),
                key=lambda value: -1 if value is None else value,
            )
        assert copied == [None, 90]
    finally:
        await delete_tenant(target)
        await delete_tenant(source)
