"""A slot of alternatives in the work's other steps (ADR 0566, A2): Keep only this one and its undo,
the restructuring that may not reach into a slot, and the archive that keeps slots for whoever may
write the work and makes them again on import."""

import io
import json
import uuid
import zipfile

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import EntityAudience, Information, ManuscriptAlternatives


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def place(raw: AsyncClient, actor: Actor, base: str, parent: str, parts: list[str]):
    version = (await read(actor, base, parent))["version"]
    return await raw.put(
        base + f"/writing/entries/{parent}/composition",
        headers={**actor.headers, "If-Match": version},
        json={"elements": parts},
    )


async def told(actor: Actor, base: str, name: str, content: str) -> tuple[str, str]:
    """A Scene with text, and a telling of it: their ids."""
    scene = (await actor.post(base + "/scenes", json={"name": name})).json()["id"]
    text = await actor.post(
        base + f"/entities/{scene}/information",
        json={"type": "manuscript", "title": "Manuscript", "content": content},
    )
    assert text.status_code == 201, text.text
    telling = await actor.post(base + "/writing/tellings", json={"name": name, "scene_id": scene})
    assert telling.status_code == 201, telling.text
    return scene, telling.json()["id"]


async def work(raw: AsyncClient, world: World) -> dict[str, str]:
    """A Book whose Edition holds an opening Chapter and a slot of two alternatives after it, the
    second used."""
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    book = (await author.post(base + "/writing/books", json={"name": "The Ferry"})).json()
    edition = book["editions"][0]["id"]
    opening = (await author.post(base + "/writing/chapters", json={"name": "Opening"})).json()
    _, night = await told(author, base, "By night", "In the dark.")
    assert (await place(raw, author, base, edition, [opening["id"], night])).status_code == 200
    made = await author.post(
        base + "/writing/alternatives", json={"telling_id": night, "name": "By day"}
    )
    assert made.status_code == 201, made.text
    slot = made.json()["id"]
    day = made.json()["elements"][1]["id"]
    day_scene = (await read(author, base, day))["scene_id"]
    written = await author.post(
        base + f"/entities/{day_scene}/information",
        json={"type": "manuscript", "title": "Manuscript", "content": "In the sun."},
    )
    assert written.status_code == 201, written.text
    chosen = await raw.put(
        base + f"/writing/alternatives/{slot}/chosen",
        headers={**author.headers, "If-Match": made.json()["version"]},
        json={"telling_id": day},
    )
    assert chosen.status_code == 200, chosen.text
    return {
        "book": book["id"],
        "edition": edition,
        "opening": opening["id"],
        "slot": slot,
        "night": night,
        "day": day,
        "day_scene": day_scene,
    }


async def test_keep_only_this_one_and_undo_it(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        ids = await work(raw_client, world)
        slot, edition = ids["slot"], ids["edition"]
        url = base + f"/writing/alternatives/{slot}/keeps/{uuid.uuid4()}"
        version = (await read(author, base, slot))["version"]
        assert (await author.post(url)).status_code == 428
        stale = await raw_client.post(url, headers={**author.headers, "If-Match": 'W/"old"'})
        assert stale.status_code == 412, stale.text
        denied = await raw_client.post(url, headers={**world.outsider.headers, "If-Match": version})
        assert denied.status_code in {403, 404}, denied.text

        kept = await raw_client.post(url, headers={**author.headers, "If-Match": version})
        assert kept.status_code == 200, kept.text
        answer = kept.json()
        assert answer["kept_id"] == ids["day"] and answer["parent_id"] == edition
        outline = await read(author, base, edition)
        assert outline["version"] == answer["parent_version"]
        assert [(e["id"], e["kind"]) for e in outline["elements"]] == [
            (ids["opening"], "chapter"),
            (ids["day"], "scene_telling"),
        ]
        # The slot is gone; the other alternative left the work, and its Scene and text stay.
        assert (await author.get(base + f"/writing/entries/{slot}")).status_code == 404
        night = await read(author, base, ids["night"])
        assert night["parent_id"] is None
        # The same step again is the same answer.
        again = await raw_client.post(url, headers={**author.headers, "If-Match": version})
        assert again.status_code == 200 and again.json()["kept_id"] == ids["day"]

        # Undo puts the slot back, as it was, in the kept one's place.
        undone = await author.delete(url)
        assert undone.status_code == 200, undone.text
        outline = await read(author, base, edition)
        (_, element) = outline["elements"]
        assert element["id"] == slot and element["kind"] == "alternatives"
        assert element["alternatives"] == [ids["night"], ids["day"]]
        assert element["chosen_id"] == ids["day"]
        assert (await author.delete(url)).status_code == 404

        # Undo refuses, in words, when what the step left has changed since.
        second = base + f"/writing/alternatives/{slot}/keeps/{uuid.uuid4()}"
        version = (await read(author, base, slot))["version"]
        assert (
            await raw_client.post(second, headers={**author.headers, "If-Match": version})
        ).status_code == 200
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Aside"})).json()
        assert (
            await place(raw_client, author, base, chapter["id"], [ids["night"]])
        ).status_code == 200
        refused = await author.delete(second)
        assert refused.status_code == 412, refused.text
        assert "By night" in refused.text
    finally:
        await world.clean_up()


async def test_restructuring_does_not_reach_into_a_slot(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        ids = await work(raw_client, world)
        slot, edition, opening = ids["slot"], ids["edition"], ids["opening"]
        _, loose = await told(author, base, "Elsewhere", "Far off.")
        other = (await author.post(base + "/writing/chapters", json={"name": "Later"})).json()

        async def move(id: str, source: str | None, target: str | None):
            return await raw_client.post(
                base + f"/writing/entries/{id}/moves/{uuid.uuid4()}",
                headers={**author.headers, "If-Match": (await read(author, base, id))["version"]},
                json={
                    "source_parent_id": source,
                    "destination_parent_id": target,
                    "source_version": (await read(author, base, source))["version"]
                    if source
                    else None,
                    "destination_version": (await read(author, base, target))["version"]
                    if target
                    else None,
                },
            )

        # Nothing moves into or out of a slot; the slot moves as one part.
        assert (await move(loose, None, slot)).status_code == 409
        assert (await move(ids["night"], slot, other["id"])).status_code == 409
        moved = await move(slot, edition, other["id"])
        assert moved.status_code == 200, moved.text
        assert (await read(author, base, other["id"]))["elements"][0]["id"] == slot
        moved = await move(slot, other["id"], edition)
        assert moved.status_code == 200, moved.text

        # A slot isn't joined, or joined into.
        edition_version = (await read(author, base, edition))["version"]
        joined = await raw_client.post(
            base + f"/writing/entries/{slot}/joins/{uuid.uuid4()}",
            headers={**author.headers, "If-Match": (await read(author, base, slot))["version"]},
            json={
                "destination_id": opening,
                "parent_id": edition,
                "destination_version": (await read(author, base, opening))["version"],
                "parent_version": edition_version,
            },
        )
        assert joined.status_code == 409, joined.text
        assert "alternatives" in joined.text

        # An alternative's text is split on its Scene's own page, not inside the slot.
        independent = await raw_client.post(
            base + f"/writing/tellings/{ids['night']}/independent",
            headers={
                **author.headers,
                "If-Match": (await read(author, base, ids["night"]))["version"],
            },
        )
        assert independent.status_code == 200, independent.text
        night = await read(author, base, ids["night"])
        payload = next(e["id"] for e in night["elements"] if e["kind"] == "payload")
        split = await raw_client.post(
            base + f"/writing/entries/{ids['night']}/splits/{uuid.uuid4()}",
            headers={**author.headers, "If-Match": night["version"]},
            json={"payload_id": payload, "offset": 3, "second_payload_id": str(uuid.uuid4())},
        )
        assert split.status_code == 409, split.text
        assert "Scene" in split.text

        # A slot has no text to take blocks from, or to move blocks into.
        written = await author.post(
            base + f"/entities/{opening}/information",
            json={"type": "manuscript", "title": "Manuscript", "content": "First.\n\nSecond."},
        )
        assert written.status_code == 201, written.text
        block = written.json()["payloads"][0]["id"]
        moved_block = await raw_client.post(
            base + f"/writing/entries/{opening}/payloads/{block}/move",
            headers={**author.headers, "If-Match": (await read(author, base, opening))["version"]},
            json={
                "destination_id": slot,
                "destination_version": (await read(author, base, slot))["version"],
            },
        )
        assert moved_block.status_code == 409, moved_block.text
        extracted = await raw_client.post(
            base + f"/writing/entries/{slot}/extractions/{uuid.uuid4()}",
            headers={**author.headers, "If-Match": (await read(author, base, slot))["version"]},
            json={"chapter_id": str(uuid.uuid4()), "name": "Taken", "payload_ids": [block]},
        )
        assert extracted.status_code in {409, 422}, extracted.text
    finally:
        await world.clean_up()


async def publish(*ids: str) -> None:
    async with admin_session_factory() as session:
        for id in ids:
            audience = await session.get(EntityAudience, uuid.UUID(id))
            assert audience is not None
            audience.is_public = True
            for info in await session.scalars(
                select(Information).where(Information.entity_id == uuid.UUID(id))
            ):
                info.is_public = True
        await session.commit()


async def test_the_archive_keeps_a_slot_for_its_writers_and_makes_it_again(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import make_campaign

    from lorenzo_api.models import Player

    world = await make_world(raw_client, fake_jwks_server)
    author, player = world.author, world.outsider
    base = f"/tenants/{world.tenant_id}"
    try:
        ids = await work(raw_client, world)
        edition, slot = ids["edition"], ids["slot"]
        snapshot = (await author.get(base + f"/writing/entries/{edition}/export")).json()
        assert snapshot["format"] == "lorenzo-writing/1.1"
        entries = {e["id"]: e for e in snapshot["entries"]}
        element = entries[edition]["elements"][-1]
        assert element["kind"] == "alternatives" and element["id"] == slot
        assert element["alternatives"] == [ids["night"], ids["day"]]
        assert element["chosen_id"] == ids["day"]
        assert entries[slot]["kind"] == "alternatives"
        source = await raw_client.get(
            base + f"/writing/entries/{edition}/export/source",
            headers={**author.headers, "If-Match": snapshot["version"]},
        )
        assert source.status_code == 200, source.text

        # Imported, the work has its slot again: new ids, the same order and choice.
        brought = await raw_client.post(
            base + "/writing/imports",
            headers=author.headers,
            files={"file": ("work.zip", source.content, "application/zip")},
        )
        assert brought.status_code == 201, brought.text
        new_edition = brought.json()["open_id"]
        (_, element) = (await read(author, base, new_edition))["elements"]
        assert element["kind"] == "alternatives" and element["id"] != slot
        assert len(element["alternatives"]) == 2
        assert element["chosen_id"] == element["alternatives"][1]
        assert (await read(author, base, element["chosen_id"]))["name"] == "By day"
        async with admin_session_factory() as session:
            assert await session.get(ManuscriptAlternatives, uuid.UUID(element["id"]))

        # For a reader who can't write the work, the used one is an ordinary telling, and the
        # archive says nothing of a slot.
        async with admin_session_factory() as session:
            campaign = await make_campaign(session, tenant_id=world.tenant_id)
            session.add(
                Player(
                    tenant_id=world.tenant_id,
                    campaign_id=campaign.id,
                    user_id=player.user_id,
                )
            )
            await session.commit()
        await publish(ids["book"], edition, ids["opening"], slot, ids["day"], ids["day_scene"])
        theirs = await player.get(base + f"/writing/entries/{edition}/export")
        assert theirs.status_code == 200, theirs.text
        assert slot not in theirs.text and ids["night"] not in theirs.text
        assert "alternatives" not in json.dumps(
            [e["kind"] for entry in theirs.json()["entries"] for e in entry["elements"]]
        )
        last = next(e for e in theirs.json()["entries"] if e["id"] == edition)["elements"][-1]
        assert last == {**last, "id": ids["day"], "kind": "scene_telling"}
        their_source = await raw_client.get(
            base + f"/writing/entries/{edition}/export/source",
            headers={**player.headers, "If-Match": theirs.json()["version"]},
        )
        assert their_source.status_code == 200, their_source.text
        with zipfile.ZipFile(io.BytesIO(their_source.content)) as archive:
            manifest = archive.read("manifest.json").decode()
        assert (
            slot not in manifest and ids["night"] not in manifest and "In the dark" not in manifest
        )
    finally:
        await world.clean_up()
