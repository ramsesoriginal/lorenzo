"""ADR 0547: information can say what kind of claim it is, and a plain note costs nothing."""

import dataclasses
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager

import pytest
from _admin_db import admin_session_factory
from _content_fixtures import full_content
from conftest import delete_tenant, make_tenant
from httpx import AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.exc import IntegrityError

from lorenzo_api import release_document as rd
from lorenzo_api.db import engine
from lorenzo_api.models import AuditLog, Entity, Information, Item


@asynccontextmanager
async def _tenant(user_id: uuid.UUID) -> AsyncIterator[uuid.UUID]:
    tenant = await make_tenant(user_id)
    try:
        yield tenant
    finally:
        await delete_tenant(tenant)


async def _item(tenant_id: uuid.UUID) -> uuid.UUID:
    async with admin_session_factory() as session:
        entity = Entity(tenant_id=tenant_id, name="Crown")
        session.add(entity)
        await session.flush()
        session.add(Item(entity_id=entity.id, tenant_id=tenant_id))
        await session.commit()
        return entity.id


async def _post(client: AsyncClient, tenant: uuid.UUID, entity: uuid.UUID, **extra: object):  # type: ignore[no-untyped-def]
    return await client.post(
        f"/tenants/{tenant}/entities/{entity}/information",
        json={"title": "A note", "type": "note", "is_public": False, "content": "Text.", **extra},
    )


@contextmanager
def _statements() -> Iterator[list[str]]:
    seen: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):  # type: ignore[no-untyped-def]
        seen.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


async def test_loot_bots_note_body_is_unchanged(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """The body loot-bot's `/note` sends today is accepted as it is, and the row is unclassified."""
    async with _tenant(test_user_id) as tenant:
        entity = await _item(tenant)
        response = await client.post(
            f"/tenants/{tenant}/entities/{entity}/information",
            json={
                "title": "Note",
                "type": "note",
                "is_public": False,
                "content": "Found in the cellar.",
                "locale": "en-US",
            },
        )
        assert response.status_code == 201, response.text
        body = response.json()
        assert body["epistemic_kind"] is None
        async with admin_session_factory() as session:
            stored = await session.get(Information, uuid.UUID(body["id"]))
            assert stored is not None
            assert stored.epistemic_kind is None


async def test_a_kind_is_kept_trimmed_with_its_casing(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        entity = await _item(tenant)
        response = await _post(client, tenant, entity, epistemic_kind="  Tavern Talk ")
        assert response.status_code == 201, response.text
        assert response.json()["epistemic_kind"] == "Tavern Talk"
        blank = await _post(client, tenant, entity, epistemic_kind="   ")
        assert blank.status_code == 201, blank.text
        assert blank.json()["epistemic_kind"] is None
        too_long = await _post(client, tenant, entity, epistemic_kind="x" * 65)
        assert too_long.status_code == 422
        longest = await _post(client, tenant, entity, epistemic_kind="x" * 64)
        assert longest.status_code == 201, longest.text


async def test_patch_sets_leaves_and_clears_it_without_logging(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _tenant(test_user_id) as tenant:
        entity = await _item(tenant)
        created = (await _post(client, tenant, entity)).json()
        url = f"/tenants/{tenant}/information/{created['id']}"

        async def patch(body: dict) -> dict:
            current = await client.get(url)
            response = await client.patch(
                url, json=body, headers={"If-Match": current.headers["ETag"]}
            )
            assert response.status_code == 200, response.text
            return response.json()

        assert (await patch({"epistemic_kind": "rumour"}))["epistemic_kind"] == "rumour"
        assert (await patch({"title": "Renamed"}))["epistemic_kind"] == "rumour"
        assert (await patch({"epistemic_kind": None}))["epistemic_kind"] is None
        await patch({"epistemic_kind": "guess"})
        assert (await patch({"epistemic_kind": ""}))["epistemic_kind"] is None

        async with admin_session_factory() as session:
            logged = (
                await session.scalars(
                    select(AuditLog.action).where(
                        AuditLog.tenant_id == tenant, AuditLog.target_id == uuid.UUID(created["id"])
                    )
                )
            ).all()
        assert logged == ["information.created"]  # creating is logged; editing the kind is not


@pytest.mark.parametrize("value", ["", " padded", "padded ", "x" * 65])
async def test_the_database_refuses_an_untrimmed_or_long_kind(
    test_user_id: uuid.UUID, value: str
) -> None:
    async with _tenant(test_user_id) as tenant:
        entity = await _item(tenant)
        async with admin_session_factory() as session:
            session.add(
                Information(
                    tenant_id=tenant, entity_id=entity, title="t", type="note", epistemic_kind=value
                )
            )
            with pytest.raises(IntegrityError, match="information_epistemic_kind_trimmed"):
                await session.commit()


async def test_a_kind_costs_an_entry_read_nothing(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """An entry holding plain notes is read with the same statements as one whose notes have
    kinds: nothing new is loaded for a plain note (BL8)."""
    async with _tenant(test_user_id) as tenant:
        plain = await _item(tenant)
        kinded = await _item(tenant)
        for number in range(3):
            assert (await _post(client, tenant, plain, title=f"n{number}")).status_code == 201
            assert (
                await _post(client, tenant, kinded, title=f"n{number}", epistemic_kind="rumour")
            ).status_code == 201

        async def count(entity: uuid.UUID) -> int:
            url = f"/tenants/{tenant}/entities/{entity}"
            assert (await client.get(url)).status_code == 200
            with _statements() as seen:
                assert (await client.get(url)).status_code == 200
            return len(seen)

        assert await count(plain) == await count(kinded)


def test_a_format_49_document_reads_as_unclassified() -> None:
    content = full_content()
    for info_id, info in list(content.information.items()):
        content.information[info_id] = dataclasses.replace(info, epistemic_kind="omen")
    document, files = rd.encode(content)
    assert all(r["epistemic_kind"] == "omen" for r in document["information"].values())
    assert all(i.epistemic_kind == "omen" for i in rd.decode(document, files).information.values())

    older = {
        **document,
        "information": {
            key: {k: v for k, v in record.items() if k != "epistemic_kind"}
            for key, record in document["information"].items()
        },
    }
    read = rd.decode(older, files, format=52)
    assert all(i.epistemic_kind is None for i in read.information.values())


async def test_a_copy_of_a_repository_keeps_the_kind(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    """ADR 0550: the kind travels with the information it is on."""
    from datetime import UTC, datetime

    from lorenzo_api.models import (
        Membership,
        MembershipRole,
        RepositorySubscription,
        Tenant,
        TenantKind,
    )
    from lorenzo_api.repository_content import load_content
    from lorenzo_api.repository_copying import apply_plan, plan_copy

    async with admin_session_factory() as s:
        repo = Tenant(name="Omens", kind=TenantKind.REPOSITORY)
        s.add(repo)
        await s.flush()
        s.add(Membership(tenant_id=repo.id, user_id=test_user_id, role=MembershipRole.OWNER))
        await s.commit()
        source = repo.id
    target = await make_tenant(test_user_id)
    try:
        entity = await _item(source)
        made = await _post(client, source, entity, is_public=True, epistemic_kind="omen")
        assert made.status_code == 201, made.text
        async with admin_session_factory() as s:
            (await s.get_one(Tenant, source)).published_at = datetime.now(UTC)
            s.add(RepositorySubscription(repository_tenant_id=source, subscriber_tenant_id=target))
            await s.commit()
            assert [
                i.epistemic_kind for i in (await load_content(s, source)).information.values()
            ] == ["omen"]
            await s.execute(text("SELECT set_config('app.tenant_id',:t,true)"), {"t": str(target)})
            plan = await plan_copy(
                s, tenant_id=target, repository_id=source, user_id=test_user_id, resolutions=[]
            )
            await apply_plan(s, plan, user_id=test_user_id)
            await s.commit()
            copied = (
                await s.scalars(
                    select(Information.epistemic_kind).where(Information.tenant_id == target)
                )
            ).all()
        assert copied == ["omen"]
    finally:
        await delete_tenant(target)
        await delete_tenant(source)
