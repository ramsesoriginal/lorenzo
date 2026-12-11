"""A work's look: Plain, Book, Tome or Scroll, kept on each Edition or on a Chapter or Scene that
stands alone, and carried by copies and repository updates (ADR 0553, L1)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import ManuscriptLook, RepositoryCopyLinkEntity


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def set_look(raw: AsyncClient, actor: Actor, base: str, id: str, look: str):
    version = (await read(actor, base, id))["version"]
    return await raw.put(
        base + f"/writing/entries/{id}/look",
        headers={**actor.headers, "If-Match": version},
        json={"look": look},
    )


async def test_an_edition_has_a_look_of_its_own(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "Salt"})).json()
        edition = book["editions"][0]["id"]
        before = await read(author, base, edition)
        assert before["look"] == "plain"

        # The version guards it, and a new look changes the version.
        stale = await raw_client.put(
            base + f"/writing/entries/{edition}/look",
            headers={**author.headers, "If-Match": 'W/"old"'},
            json={"look": "tome"},
        )
        assert stale.status_code == 412, stale.text
        missing = await author.put(base + f"/writing/entries/{edition}/look", json={"look": "tome"})
        assert missing.status_code == 428, missing.text
        changed = await set_look(raw_client, author, base, edition, "tome")
        assert changed.status_code == 200, changed.text
        assert changed.json()["look"] == "tome"
        assert changed.json()["version"] != before["version"]
        unknown = await set_look(raw_client, author, base, edition, "blackletter")
        assert unknown.status_code == 422, unknown.text

        # A second Edition made from it keeps the look, and can change on its own.
        second = await author.post(
            base + "/writing/editions", json={"name": "Second", "source_edition_id": edition}
        )
        assert second.status_code == 201, second.text
        assert second.json()["look"] == "tome"
        other = second.json()["id"]
        assert (await set_look(raw_client, author, base, other, "book")).status_code == 200
        assert (await read(author, base, edition))["look"] == "tome"

        # Plain is no row at all.
        assert (await set_look(raw_client, author, base, edition, "plain")).status_code == 200
        async with admin_session_factory() as session:
            assert await session.get(ManuscriptLook, uuid.UUID(edition)) is None
            assert (await session.get(ManuscriptLook, uuid.UUID(other))) is not None

        # A Book has none of its own, and a Chapter inside a work takes its work's.
        assert (await set_look(raw_client, author, base, book["id"], "tome")).status_code == 422
        chapter = (await author.post(base + "/writing/chapters", json={"name": "One"})).json()["id"]
        assert (await set_look(raw_client, author, base, chapter, "scroll")).status_code == 200
        version = (await read(author, base, edition))["version"]
        placed = await raw_client.put(
            base + f"/writing/entries/{edition}/composition",
            headers={**author.headers, "If-Match": version},
            json={"elements": [chapter]},
        )
        assert placed.status_code == 200, placed.text
        assert (await set_look(raw_client, author, base, chapter, "book")).status_code == 422

        # Only an Author chooses it.
        version = (await read(world.owner, base, other))["version"]
        refused = await raw_client.put(
            base + f"/writing/entries/{other}/look",
            headers={**world.outsider.headers, "If-Match": version},
            json={"look": "plain"},
        )
        assert refused.status_code in (403, 404), refused.text
    finally:
        await world.clean_up()


async def test_copies_and_updates_carry_a_look(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        book = (await owner.post(source + "/writing/books", json={"name": "Salt"})).json()
        edition = book["editions"][0]["id"]
        assert (await set_look(raw_client, owner, source, edition, "scroll")).status_code == 200
        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text
        async with admin_session_factory() as session:
            local = str(
                await session.scalar(
                    select(RepositoryCopyLinkEntity.entity_id).where(
                        RepositoryCopyLinkEntity.tenant_id == target,
                        RepositoryCopyLinkEntity.source_id == uuid.UUID(edition),
                    )
                )
            )
        assert (await read(owner, base, local))["look"] == "scroll"

        # Changed upstream, an update offers it, and taking it changes it here.
        assert (await set_look(raw_client, owner, source, edition, "book")).status_code == 200
        url = base + f"/writing/entries/{local}/repository-updates"
        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        rows = {row["id"]: row for row in comparison.json()["rows"]}
        row = rows[f"{edition}:structure"]
        assert (row["local"]["look"], row["upstream"]["look"]) == ("scroll", "book")
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{edition}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, local))["look"] == "book"

        # Plain upstream removes it here.
        assert (await set_look(raw_client, owner, source, edition, "plain")).status_code == 200
        comparison = await owner.get(url)
        assert (
            "look"
            not in {row["id"]: row for row in comparison.json()["rows"]}[f"{edition}:structure"][
                "upstream"
            ]
        )
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{edition}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, local))["look"] == "plain"
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)
