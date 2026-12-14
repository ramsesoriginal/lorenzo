"""Who wrote a part, in the world: bylines in order, each an entry or a typed name, left out where
the reader can't read the entry, and carried by copies, repository updates and exports (ADR 0564,
B1 and B3)."""

import io
import json
import uuid
import zipfile

from _admin_db import admin_session_factory
from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import ManuscriptByline, RepositoryCopyLinkEntity


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def set_bylines(raw: AsyncClient, actor: Actor, base: str, id: str, bylines: list[dict]):
    version = (await read(actor, base, id))["version"]
    return await raw.put(
        base + f"/writing/entries/{id}/bylines",
        headers={**actor.headers, "If-Match": version},
        json={"bylines": bylines},
    )


async def being(actor: Actor, base: str, name: str) -> str:
    made = await actor.post(base + "/entities", json={"name": name, "kinds": ["being"]})
    assert made.status_code == 201, made.text
    return made.json()["id"]


async def test_a_part_says_who_wrote_it(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        orlea = await being(world.owner, base, "Orlea Vint")
        tam = await being(world.owner, base, "Tam Reed")
        book = (await author.post(base + "/writing/books", json={"name": "The Crier"})).json()
        edition = book["editions"][0]["id"]
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Whispers"})).json()[
            "id"
        ]
        before = await read(author, base, chapter)
        assert before["bylines"] == []

        # The version guards it.
        stale = await raw_client.put(
            base + f"/writing/entries/{chapter}/bylines",
            headers={**author.headers, "If-Match": 'W/"old"'},
            json={"bylines": [{"entity_id": orlea}]},
        )
        assert stale.status_code == 412, stale.text
        missing = await author.put(
            base + f"/writing/entries/{chapter}/bylines", json={"bylines": [{"entity_id": orlea}]}
        )
        assert missing.status_code == 428, missing.text

        # Several, in order: an entry, a typed name (trimmed), another entry.
        changed = await set_bylines(
            raw_client,
            author,
            base,
            chapter,
            [{"entity_id": orlea}, {"name": "  A friend of the paper "}, {"entity_id": tam}],
        )
        assert changed.status_code == 200, changed.text
        assert changed.json()["bylines"] == [
            {"entity_id": orlea, "name": "Orlea Vint"},
            {"entity_id": None, "name": "A friend of the paper"},
            {"entity_id": tam, "name": "Tam Reed"},
        ]
        assert changed.json()["version"] != before["version"]
        # The entry's current name, not the one it had.
        renamed = await world.owner.patch(base + f"/entities/{tam}", json={"name": "Tamsin Reed"})
        assert renamed.status_code == 200, renamed.text
        assert (await read(author, base, chapter))["bylines"][2]["name"] == "Tamsin Reed"

        # Neither an entry nor a name, an entry that isn't there, and parts that carry none.
        empty = await set_bylines(raw_client, author, base, chapter, [{"name": "   "}])
        assert empty.status_code == 422, empty.text
        unknown = await set_bylines(
            raw_client, author, base, chapter, [{"entity_id": str(uuid.uuid4())}]
        )
        assert unknown.status_code == 404, unknown.text
        for work in (edition, book["id"]):
            refused = await set_bylines(raw_client, author, base, work, [{"name": "The Editor"}])
            assert refused.status_code == 422, refused.text

        # Placed in an Edition, Read has them in its one read.
        version = (await read(author, base, edition))["version"]
        placed = await raw_client.put(
            base + f"/writing/entries/{edition}/composition",
            headers={**author.headers, "If-Match": version},
            json={"elements": [chapter]},
        )
        assert placed.status_code == 200, placed.text
        texts = await author.get(base + f"/writing/entries/{edition}/texts")
        assert texts.status_code == 200, texts.text
        by_entry = {item["entry_id"]: item for item in texts.json()["items"]}
        assert [b["name"] for b in by_entry[chapter]["bylines"]] == [
            "Orlea Vint",
            "A friend of the paper",
            "Tamsin Reed",
        ]
        assert by_entry[edition]["bylines"] == []

        # A second Edition made from it keeps them on its copy of the part.
        second = await author.post(
            base + "/writing/editions", json={"name": "Issue 15", "source_edition_id": edition}
        )
        assert second.status_code == 201, second.text
        copy = next(e["id"] for e in second.json()["elements"] if e["kind"] == "chapter")
        assert copy != chapter
        assert [b["name"] for b in (await read(author, base, copy))["bylines"]] == [
            "Orlea Vint",
            "A friend of the paper",
            "Tamsin Reed",
        ]

        # The entry's card lists what it wrote, with where it stands.
        wrote = await author.get(base + f"/writing/bylines/{orlea}")
        assert wrote.status_code == 200, wrote.text
        assert {row["id"] for row in wrote.json()} == {chapter, copy}
        row = next(row for row in wrote.json() if row["id"] == chapter)
        assert row["kind"] == "chapter"
        assert [step["id"] for step in row["path"]] == [edition]

        # An entry a byline names can't be deleted.
        refused = await world.owner.delete(base + f"/entities/{orlea}")
        assert refused.status_code == 409, refused.text

        # Reordered and shortened; no byline removes them all.
        reordered = await set_bylines(
            raw_client, author, base, chapter, [{"entity_id": tam}, {"entity_id": orlea}]
        )
        assert [b["entity_id"] for b in reordered.json()["bylines"]] == [tam, orlea]
        cleared = await set_bylines(raw_client, author, base, chapter, [])
        assert cleared.json()["bylines"] == []
        async with admin_session_factory() as session:
            assert not list(
                await session.scalars(
                    select(ManuscriptByline).where(ManuscriptByline.entity_id == uuid.UUID(chapter))
                )
            )

        # Only an Author chooses them.
        version = (await read(world.owner, base, chapter))["version"]
        denied = await raw_client.put(
            base + f"/writing/entries/{chapter}/bylines",
            headers={**world.outsider.headers, "If-Match": version},
            json={"bylines": []},
        )
        assert denied.status_code in (403, 404), denied.text
    finally:
        await world.clean_up()


async def test_a_byline_naming_an_entry_the_reader_cannot_read_is_left_out(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import make_campaign

    from lorenzo_api.models import EntityAudience, Player

    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        async with admin_session_factory() as session:
            campaign = await make_campaign(session, tenant_id=world.tenant_id)
            session.add(
                Player(
                    tenant_id=world.tenant_id,
                    campaign_id=campaign.id,
                    user_id=world.outsider.user_id,
                )
            )
            await session.commit()
        orlea = await being(world.owner, base, "Councillor Brask")
        tam = await being(world.owner, base, "Tam Reed")
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Whispers"})).json()[
            "id"
        ]
        assert (
            await set_bylines(
                raw_client,
                author,
                base,
                chapter,
                [{"entity_id": orlea}, {"entity_id": tam}, {"name": "A friend of the paper"}],
            )
        ).status_code == 200
        async with admin_session_factory() as session:
            for id, public in ((chapter, True), (tam, True), (orlea, False)):
                audience = await session.get(EntityAudience, uuid.UUID(id))
                if audience is None:
                    session.add(
                        EntityAudience(
                            entity_id=uuid.UUID(id), tenant_id=world.tenant_id, is_public=public
                        )
                    )
                else:
                    audience.is_public = public
            await session.commit()

        # The player reads the part, and Tam's entry, but not the councillor's.
        seen = await read(world.outsider, base, chapter)
        assert seen["bylines"] == [
            {"entity_id": tam, "name": "Tam Reed"},
            {"entity_id": None, "name": "A friend of the paper"},
        ]
        texts = await world.outsider.get(base + f"/writing/entries/{chapter}/texts")
        assert texts.status_code == 200, texts.text
        assert "Councillor" not in texts.text and orlea not in texts.text
        assert "Councillor" not in (await world.outsider.get(base + f"/writing/bylines/{tam}")).text
        # Nor can they ask what the councillor wrote.
        hidden = await world.outsider.get(base + f"/writing/bylines/{orlea}")
        assert hidden.status_code == 404, hidden.text
        # The Owner sees all three. An Author who can't read the councillor's entry doesn't, and
        # what they save keeps it where it was.
        assert len((await read(world.owner, base, chapter))["bylines"]) == 3
        assert [b["name"] for b in (await read(author, base, chapter))["bylines"]] == [
            "Tam Reed",
            "A friend of the paper",
        ]
        saved = await set_bylines(
            raw_client, author, base, chapter, [{"name": "The Editor"}, {"entity_id": tam}]
        )
        assert saved.status_code == 200, saved.text
        assert [b["name"] for b in (await read(world.owner, base, chapter))["bylines"]] == [
            "Councillor Brask",
            "The Editor",
            "Tam Reed",
        ]
        # Nor can they name it.
        refused = await set_bylines(raw_client, author, base, chapter, [{"entity_id": orlea}])
        assert refused.status_code == 404, refused.text
    finally:
        await world.clean_up()


async def test_copies_and_updates_carry_bylines(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        orlea = await being(owner, source, "Orlea Vint")
        chapter = (
            await owner.post(source + "/writing/chapters", json={"name": "Whispers"})
        ).json()["id"]
        assert (
            await set_bylines(
                raw_client, owner, source, chapter, [{"entity_id": orlea}, {"name": "The Editor"}]
            )
        ).status_code == 200
        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text

        async def local(source_id: str) -> str:
            async with admin_session_factory() as session:
                return str(
                    await session.scalar(
                        select(RepositoryCopyLinkEntity.entity_id).where(
                            RepositoryCopyLinkEntity.tenant_id == target,
                            RepositoryCopyLinkEntity.source_id == uuid.UUID(source_id),
                        )
                    )
                )

        here, here_orlea = await local(chapter), await local(orlea)
        assert (await read(owner, base, here))["bylines"] == [
            {"entity_id": here_orlea, "name": "Orlea Vint"},
            {"entity_id": None, "name": "The Editor"},
        ]

        # Changed upstream, an update offers it, and taking it changes it here.
        assert (
            await set_bylines(raw_client, owner, source, chapter, [{"name": "The Editor"}])
        ).status_code == 200
        url = base + f"/writing/entries/{here}/repository-updates"
        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        row = {row["id"]: row for row in comparison.json()["rows"]}[f"{chapter}:structure"]
        assert len(row["local"]["bylines"]) == 2
        assert row["upstream"]["bylines"] == [{"entity": None, "name": "The Editor"}]
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, here))["bylines"] == [
            {"entity_id": None, "name": "The Editor"}
        ]

        # None upstream removes them here, and the comparison leaves the field out.
        assert (await set_bylines(raw_client, owner, source, chapter, [])).status_code == 200
        comparison = await owner.get(url)
        row = {row["id"]: row for row in comparison.json()["rows"]}[f"{chapter}:structure"]
        assert "bylines" not in row["upstream"]
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:structure": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await read(owner, base, here))["bylines"] == []
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)


async def test_exports_carry_the_bylines_their_reader_can_see(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    """The export snapshot, and the manifest of its ZIP, list each part's bylines as the exporter
    sees them, so a round trip can bring them back (ADR 0564, B3); a reviewer who can't read the
    entry a byline names gets the typed names only."""
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        orlea = await being(world.owner, base, "Orlea Vint")
        book = (await author.post(base + "/writing/books", json={"name": "Herald"})).json()
        edition = book["editions"][0]["id"]
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Whispers"})).json()[
            "id"
        ]
        view = await read(author, base, edition)
        placed = await raw_client.put(
            base + f"/writing/entries/{edition}/composition",
            headers={**author.headers, "If-Match": view["version"]},
            json={"elements": [chapter]},
        )
        assert placed.status_code == 200, placed.text
        before = (await author.get(base + f"/writing/entries/{edition}/export")).json()["version"]
        signed = await set_bylines(
            raw_client, author, base, chapter, [{"entity_id": orlea}, {"name": "The Editor"}]
        )
        assert signed.status_code == 200, signed.text

        response = await author.get(base + f"/writing/entries/{edition}/export")
        assert response.status_code == 200, response.text
        snapshot = response.json()
        # Who wrote a part is part of what is exported: the version moves with it.
        assert snapshot["version"] != before
        bylines = {entry["id"]: entry["bylines"] for entry in snapshot["entries"]}
        assert bylines == {
            edition: [],
            chapter: [
                {"entity_id": orlea, "name": "Orlea Vint"},
                {"entity_id": None, "name": "The Editor"},
            ],
        }
        downloaded = await raw_client.get(
            base + f"/writing/entries/{edition}/export/source",
            headers={**author.headers, "If-Match": snapshot["version"]},
        )
        assert downloaded.status_code == 200, downloaded.text
        with zipfile.ZipFile(io.BytesIO(downloaded.content)) as archive:
            manifest = json.loads(archive.read("manifest.json"))
        assert {entry["id"]: entry["bylines"] for entry in manifest["entries"]} == bylines

        # A reviewer outside the library reads the typed name, and nothing of Orlea.
        review = base + f"/writing/reviews/{edition}"
        assert (
            await author.put(review + f"/reviewers/{world.outsider.user_id}")
        ).status_code == 204
        reviewed = await world.outsider.get(review + "/export")
        assert reviewed.status_code == 200, reviewed.text
        assert orlea not in reviewed.text and "Orlea Vint" not in reviewed.text
        assert {entry["id"]: entry["bylines"] for entry in reviewed.json()["entries"]} == {
            edition: [],
            chapter: [{"entity_id": None, "name": "The Editor"}],
        }
    finally:
        await world.clean_up()
