"""An Edition's own number and in-world date: the number is kept on the Edition, "New issue" counts
on from it, and the date is the first of the Edition's dates the reader can see, read with the
entry and in the export snapshot (ADR 0545, D1)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select
from test_calendars import DEFINITION

from lorenzo_api.models import Edition, RepositoryCopyLinkEntity


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def set_number(raw: AsyncClient, actor: Actor, base: str, id: str, number: int | None):
    version = (await read(actor, base, id))["version"]
    return await raw.put(
        base + f"/writing/entries/{id}/issue-number",
        headers={**actor.headers, "If-Match": version},
        json={"issue_number": number},
    )


async def date(raw: AsyncClient, actor: Actor, base: str, id: str, periods: list[str]) -> None:
    entity = await actor.get(base + f"/entities/{id}")
    assert entity.status_code == 200, entity.text
    dated = await raw.put(
        base + f"/entities/{id}/dates",
        headers={**actor.headers, "If-Match": entity.headers["etag"]},
        json={"period_ids": periods},
    )
    assert dated.status_code == 200, dated.text


async def period(actor: Actor, base: str, calendar: str, **day) -> dict:
    made = await actor.post(base + f"/calendars/{calendar}/periods", json=day)
    assert made.status_code == 200, made.text
    return made.json()


async def stored(id: str) -> int | None:
    async with admin_session_factory() as session:
        return await session.scalar(
            select(Edition.issue_number).where(Edition.entity_id == uuid.UUID(id))
        )


async def test_an_edition_keeps_its_number_and_new_issue_counts_on(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "The Crier"})).json()
        edition = book["editions"][0]["id"]
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Fire"})).json()[
            "id"
        ]
        first = await read(author, base, edition)
        assert first["issue_number"] is None
        assert first["issue_date"] is None

        # Only an Edition has a number.
        refused = await set_number(raw_client, author, base, chapter, 3)
        assert refused.status_code == 422, refused.text
        assert "Only an Edition has an issue number." in refused.text

        # The version guards it, and a number counts from one.
        stale = await raw_client.put(
            base + f"/writing/entries/{edition}/issue-number",
            headers={**author.headers, "If-Match": 'W/"old"'},
            json={"issue_number": 14},
        )
        assert stale.status_code == 412, stale.text
        missing = await author.put(
            base + f"/writing/entries/{edition}/issue-number", json={"issue_number": 14}
        )
        assert missing.status_code == 428, missing.text
        assert (await set_number(raw_client, author, base, edition, 0)).status_code == 422

        changed = await set_number(raw_client, author, base, edition, 14)
        assert changed.status_code == 200, changed.text
        assert changed.json()["issue_number"] == 14
        assert changed.json()["version"] != first["version"]
        assert await stored(edition) == 14

        # Someone outside the library can't change it.
        denied = await raw_client.put(
            base + f"/writing/entries/{edition}/issue-number",
            headers={**world.outsider.headers, "If-Match": changed.json()["version"]},
            json={"issue_number": 2},
        )
        assert denied.status_code in {403, 404}, denied.text
        assert await stored(edition) == 14

        # "New issue" counts on from the one it starts from, unless it is given a number.
        second = await author.post(
            base + "/writing/editions", json={"name": "Issue 15", "source_edition_id": edition}
        )
        assert second.status_code == 201, second.text
        assert second.json()["issue_number"] == 15
        named = await author.post(
            base + "/writing/editions",
            json={"name": "Special", "source_edition_id": edition, "issue_number": 100},
        )
        assert named.json()["issue_number"] == 100

        # Cleared, the next issue has none either.
        cleared = await set_number(raw_client, author, base, edition, None)
        assert cleared.status_code == 200 and cleared.json()["issue_number"] is None
        assert await stored(edition) is None
        third = await author.post(
            base + "/writing/editions", json={"name": "Again", "source_edition_id": edition}
        )
        assert third.json()["issue_number"] is None
    finally:
        await world.clean_up()


async def test_the_issue_date_is_the_first_date_the_reader_can_see(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    owner = world.owner
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await owner.post(base + "/writing/books", json={"name": "Herald"})).json()
        edition = book["editions"][0]["id"]
        made = await owner.post(
            base + "/calendars", json={"name": "Reckoning", "definition": DEFINITION}
        )
        assert made.status_code == 201, made.text
        calendar = made.json()["entity_id"]
        later = await period(owner, base, calendar, year=1347, segment="first", day=20)
        earlier = await period(owner, base, calendar, year=1347, segment="first", day=14)
        before = (await read(owner, base, edition))["version"]

        await date(raw_client, owner, base, edition, [later["entity_id"], earlier["entity_id"]])
        entry = await read(owner, base, edition)
        assert entry["issue_date"] == {"entity_id": earlier["entity_id"], "name": earlier["name"]}
        assert entry["version"] != before

        snapshot = (await owner.get(base + f"/writing/entries/{edition}/export")).json()
        root = {e["id"]: e for e in snapshot["entries"]}[edition]
        assert root["issue_date"] == entry["issue_date"]
        assert root["issue_number"] is None

        # A reviewer from outside the library sees the number but no date.
        assert (await set_number(raw_client, owner, base, edition, 14)).status_code == 200
        review = base + f"/writing/reviews/{edition}"
        assert (await owner.put(review + f"/reviewers/{world.outsider.user_id}")).status_code == 204
        reviewed = await world.outsider.get(review + "/export")
        assert reviewed.status_code == 200, reviewed.text
        root = {e["id"]: e for e in reviewed.json()["entries"]}[edition]
        assert root["issue_number"] == 14
        assert root["issue_date"] is None

        # Undated, it has none.
        await date(raw_client, owner, base, edition, [])
        assert (await read(owner, base, edition))["issue_date"] is None
    finally:
        await world.clean_up()


async def test_copies_and_updates_carry_the_number(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        book = (await owner.post(source + "/writing/books", json={"name": "The Crier"})).json()
        edition = book["editions"][0]["id"]
        assert (await set_number(raw_client, owner, source, edition, 14)).status_code == 200
        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text

        async with admin_session_factory() as session:
            here = str(
                await session.scalar(
                    select(RepositoryCopyLinkEntity.entity_id).where(
                        RepositoryCopyLinkEntity.tenant_id == target,
                        RepositoryCopyLinkEntity.source_id == uuid.UUID(edition),
                    )
                )
            )
        assert (await read(owner, base, here))["issue_number"] == 14

        # Changed upstream, an update offers it, and taking it changes it here.
        assert (await set_number(raw_client, owner, source, edition, 15)).status_code == 200
        url = base + f"/writing/entries/{here}/repository-updates"
        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        row = {row["id"]: row for row in comparison.json()["rows"]}[f"{edition}:structure"]
        assert row["local"]["issue_number"] == 14
        assert row["upstream"]["issue_number"] == 15
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{edition}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, here))["issue_number"] == 15
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)
