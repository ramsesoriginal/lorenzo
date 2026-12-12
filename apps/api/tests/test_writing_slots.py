"""A newspaper piece takes a slot on the page: Lead, Column, Box or Full width, kept on a part
placed directly in an Edition, shown in the Newspaper look, and carried by "New issue", copies,
repository updates and exports (ADR 0544, N1)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import ManuscriptSlot, RepositoryCopyLinkEntity


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def set_slot(raw: AsyncClient, actor: Actor, base: str, id: str, slot: str):
    version = (await read(actor, base, id))["version"]
    return await raw.put(
        base + f"/writing/entries/{id}/slot",
        headers={**actor.headers, "If-Match": version},
        json={"slot": slot},
    )


async def set_look(raw: AsyncClient, actor: Actor, base: str, id: str, look: str):
    version = (await read(actor, base, id))["version"]
    return await raw.put(
        base + f"/writing/entries/{id}/look",
        headers={**actor.headers, "If-Match": version},
        json={"look": look},
    )


async def place(raw: AsyncClient, actor: Actor, base: str, parent: str, parts: list[str]) -> None:
    version = (await read(actor, base, parent))["version"]
    placed = await raw.put(
        base + f"/writing/entries/{parent}/composition",
        headers={**actor.headers, "If-Match": version},
        json={"elements": parts},
    )
    assert placed.status_code == 200, placed.text


async def stored(id: str) -> str | None:
    async with admin_session_factory() as session:
        return await session.scalar(
            select(ManuscriptSlot.slot).where(ManuscriptSlot.entity_id == uuid.UUID(id))
        )


async def test_a_piece_takes_a_slot_on_the_page(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "The Crier"})).json()
        edition = book["editions"][0]["id"]
        lead, aside, scene = [
            (await author.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("Fire at the Mill", "Weather", "The Market")
        ]

        # Not yet in an Edition, a part has no place on a page to take.
        assert (await read(author, base, lead))["slot"] is None
        refused = await set_slot(raw_client, author, base, lead, "lead")
        assert refused.status_code == 422, refused.text
        assert "place this part in an Edition first" in refused.text

        await place(raw_client, author, base, edition, [lead, aside])
        assert (await read(author, base, lead))["slot"] is None

        # The version guards it.
        stale = await raw_client.put(
            base + f"/writing/entries/{lead}/slot",
            headers={**author.headers, "If-Match": 'W/"old"'},
            json={"slot": "lead"},
        )
        assert stale.status_code == 412, stale.text
        missing = await author.put(base + f"/writing/entries/{lead}/slot", json={"slot": "lead"})
        assert missing.status_code == 428, missing.text
        unknown = await set_slot(raw_client, author, base, lead, "sidebar")
        assert unknown.status_code == 422, unknown.text

        before = (await read(author, base, lead))["version"]
        changed = await set_slot(raw_client, author, base, lead, "lead")
        assert changed.status_code == 200, changed.text
        assert changed.json()["slot"] == "lead"
        assert changed.json()["version"] != before
        assert (await set_slot(raw_client, author, base, aside, "box")).json()["slot"] == "box"
        assert await stored(lead) == "lead"

        # Setting it again changes nothing.
        again = await set_slot(raw_client, author, base, lead, "lead")
        assert again.status_code == 200 and again.json()["version"] == changed.json()["version"]

        # The texts read has each piece's slot; the Edition itself has none.
        texts = await author.get(base + f"/writing/entries/{edition}/texts")
        assert texts.status_code == 200, texts.text
        slots = {item["entry_id"]: item["slot"] for item in texts.json()["items"]}
        assert slots == {edition: None, lead: "lead", aside: "box"}

        # Column is the plain setting: it keeps no row.
        column = await set_slot(raw_client, author, base, aside, "column")
        assert column.status_code == 200 and column.json()["slot"] is None
        assert await stored(aside) is None

        # A part placed in a chapter, not directly in the Edition, has no slot of its own.
        await place(raw_client, author, base, aside, [scene])
        refused = await set_slot(raw_client, author, base, scene, "full")
        assert refused.status_code == 422, refused.text

        # Someone outside the library can't change it.
        denied = await raw_client.put(
            base + f"/writing/entries/{lead}/slot",
            headers={**world.outsider.headers, "If-Match": changed.json()["version"]},
            json={"slot": "full"},
        )
        assert denied.status_code in {403, 404}, denied.text
        assert await stored(lead) == "lead"

        # "New issue" keeps each piece's place on the page.
        second = await author.post(
            base + "/writing/editions", json={"name": "Issue 15", "source_edition_id": edition}
        )
        assert second.status_code == 201, second.text
        copies = [e["id"] for e in second.json()["elements"] if e["kind"] == "chapter"]
        assert [(await read(author, base, id))["slot"] for id in copies] == ["lead", None]

        # Moved out of the Edition, a piece's slot no longer counts.
        await place(raw_client, author, base, edition, [aside])
        assert (await read(author, base, lead))["slot"] is None
    finally:
        await world.clean_up()


async def test_the_newspaper_look_is_for_an_edition(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "The Crier"})).json()
        edition = book["editions"][0]["id"]
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Alone"})).json()[
            "id"
        ]
        refused = await set_look(raw_client, author, base, chapter, "newspaper")
        assert refused.status_code == 422, refused.text
        assert "The Newspaper look is for an Edition." in refused.text
        assert (await set_look(raw_client, author, base, chapter, "tome")).status_code == 200

        changed = await set_look(raw_client, author, base, edition, "newspaper")
        assert changed.status_code == 200, changed.text
        assert changed.json()["look"] == "newspaper"
        second = await author.post(
            base + "/writing/editions", json={"name": "Issue 15", "source_edition_id": edition}
        )
        assert second.json()["look"] == "newspaper"
    finally:
        await world.clean_up()


async def test_copies_and_updates_carry_slots(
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
        chapter = (
            await owner.post(source + "/writing/chapters", json={"name": "Fire at the Mill"})
        ).json()["id"]
        await place(raw_client, owner, source, edition, [chapter])
        assert (await set_slot(raw_client, owner, source, chapter, "full")).status_code == 200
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
                        RepositoryCopyLinkEntity.source_id == uuid.UUID(chapter),
                    )
                )
            )
        assert (await read(owner, base, here))["slot"] == "full"

        # Changed upstream, an update offers it, and taking it changes it here.
        assert (await set_slot(raw_client, owner, source, chapter, "box")).status_code == 200
        url = base + f"/writing/entries/{here}/repository-updates"
        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        row = {row["id"]: row for row in comparison.json()["rows"]}[f"{chapter}:structure"]
        assert row["local"]["slot"] == "full"
        assert row["upstream"]["slot"] == "box"
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, here))["slot"] == "box"

        # Column upstream removes it here, and the comparison leaves the field out.
        assert (await set_slot(raw_client, owner, source, chapter, "column")).status_code == 200
        comparison = await owner.get(url)
        row = {row["id"]: row for row in comparison.json()["rows"]}[f"{chapter}:structure"]
        assert "slot" not in row["upstream"]
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, here))["slot"] is None
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)


async def test_exports_carry_the_slots(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    """The export snapshot, the ordinary one and a reviewer's, says each piece's slot, so Word can
    set its columns (ADR 0544, N3)."""
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "Herald"})).json()
        edition = book["editions"][0]["id"]
        lead, column = [
            (await author.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("Fire at the Mill", "Weather")
        ]
        await place(raw_client, author, base, edition, [lead, column])
        before = (await author.get(base + f"/writing/entries/{edition}/export")).json()["version"]
        assert (await set_slot(raw_client, author, base, lead, "lead")).status_code == 200

        response = await author.get(base + f"/writing/entries/{edition}/export")
        assert response.status_code == 200, response.text
        snapshot = response.json()
        assert snapshot["version"] != before
        expected = {edition: None, lead: "lead", column: None}
        assert {entry["id"]: entry["slot"] for entry in snapshot["entries"]} == expected

        review = base + f"/writing/reviews/{edition}"
        assert (
            await author.put(review + f"/reviewers/{world.outsider.user_id}")
        ).status_code == 204
        reviewed = await world.outsider.get(review + "/export")
        assert reviewed.status_code == 200, reviewed.text
        assert {entry["id"]: entry["slot"] for entry in reviewed.json()["entries"]} == expected
    finally:
        await world.clean_up()
