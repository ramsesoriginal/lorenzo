"""A slot holds alternative tellings of a Scene and one of them is used: only those who may write
the work read the others (ADR 0566, A1)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup, make_actor
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import EntityAudience, Information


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


async def choose(raw: AsyncClient, actor: Actor, base: str, slot: str, telling: str, version: str):
    return await raw.put(
        base + f"/writing/alternatives/{slot}/chosen",
        headers={**actor.headers, "If-Match": version},
        json={"telling_id": telling},
    )


async def publish(*ids: str) -> None:
    """Every entry named, and its texts, for anyone in the library to read."""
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


async def make_player(world: World) -> None:
    from conftest import make_campaign

    from lorenzo_api.models import Player

    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=world.tenant_id)
        session.add(
            Player(
                tenant_id=world.tenant_id, campaign_id=campaign.id, user_id=world.outsider.user_id
            )
        )
        await session.commit()


async def book_with_a_scene(actor: Actor, base: str, raw: AsyncClient) -> tuple[str, str, str, str]:
    """A Book whose Edition tells one Scene, with text; its ids: Book, Edition, Scene, telling."""
    book = (await actor.post(base + "/writing/books", json={"name": "The Ferry"})).json()
    edition = book["editions"][0]["id"]
    scene = (await actor.post(base + "/scenes", json={"name": "The crossing"})).json()["id"]
    text = await actor.post(
        base + f"/entities/{scene}/information",
        json={"type": "manuscript", "title": "Manuscript", "content": "By night they crossed."},
    )
    assert text.status_code == 201, text.text
    telling = (
        await actor.post(base + "/writing/tellings", json={"name": "Crossing", "scene_id": scene})
    ).json()["id"]
    assert (await place(raw, actor, base, edition, [telling])).status_code == 200
    return book["id"], edition, scene, telling


async def test_a_slot_is_made_chosen_and_kept(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        _, edition, scene, telling = await book_with_a_scene(author, base, raw_client)
        slot, other_scene, other = (str(uuid.uuid4()) for _ in range(3))
        body = {
            "id": slot,
            "telling_id": telling,
            "scene_id": other_scene,
            "alternative_id": other,
            "name": "The crossing, by day",
        }
        made = await author.post(base + "/writing/alternatives", json=body)
        assert made.status_code == 201, made.text
        assert made.json()["kind"] == "alternatives"
        assert made.json()["chosen_id"] == telling
        assert [e["id"] for e in made.json()["elements"]] == [telling, other]
        # Making it again with the same ids is the same slot.
        again = await author.post(base + "/writing/alternatives", json=body)
        assert again.status_code == 200, again.text
        assert again.json()["version"] == made.json()["version"]
        taken = await author.post(
            base + "/writing/alternatives", json={**body, "telling_id": other}
        )
        assert taken.status_code == 409, taken.text

        # The slot takes the telling's place in the Edition, and lists its alternatives.
        outline = await read(author, base, edition)
        (element,) = outline["elements"]
        assert element["kind"] == "alternatives" and element["id"] == slot
        assert element["alternatives"] == [telling, other]
        assert element["chosen_id"] == telling
        assert (await read(author, base, other))["scene_id"] == other_scene

        # A telling already in a slot can't be made one again.
        nested = await author.post(
            base + "/writing/alternatives", json={"telling_id": other, "name": "Third"}
        )
        assert nested.status_code == 422, nested.text

        # Choosing needs the version it was read at.
        version = made.json()["version"]
        missing = await author.put(
            base + f"/writing/alternatives/{slot}/chosen", json={"telling_id": other}
        )
        assert missing.status_code == 428, missing.text
        stale = await choose(raw_client, author, base, slot, other, 'W/"old"')
        assert stale.status_code == 412, stale.text
        foreign = await choose(raw_client, author, base, slot, edition, version)
        assert foreign.status_code == 422, foreign.text
        chosen = await choose(raw_client, author, base, slot, other, version)
        assert chosen.status_code == 200, chosen.text
        assert chosen.json()["chosen_id"] == other
        assert chosen.json()["version"] != version
        assert (await read(author, base, edition))["elements"][0]["chosen_id"] == other
        # Choosing the one already used changes nothing.
        same = await choose(raw_client, author, base, slot, other, chosen.json()["version"])
        assert same.status_code == 200 and same.json()["version"] == chosen.json()["version"]

        # A slot holds Scenes alone, and the one used stays in it.
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Aside"})).json()
        refused = await place(raw_client, author, base, slot, [telling, other, chapter["id"]])
        assert refused.status_code == 422, refused.text
        assert "Scenes only" in refused.text
        refused = await place(raw_client, author, base, slot, [telling])
        assert refused.status_code == 422, refused.text
        assert "Choose another alternative" in refused.text
        reordered = await place(raw_client, author, base, slot, [other, telling])
        assert reordered.status_code == 200, reordered.text
        assert reordered.json()["elements"][0]["id"] == other

        # The one used can't be deleted.
        deleted = await author.delete(base + f"/entities/{other}")
        assert deleted.status_code == 409, deleted.text
        assert "Choose another alternative" in deleted.text

        # Numbering and Contents pass over a slot: it is drawn as the Scene it uses.
        url = base + f"/writing/entries/{edition}/numbering"
        settings = (await author.get(url)).json()
        numbered = await raw_client.put(
            url,
            headers={**author.headers, "If-Match": settings["version"]},
            json={**settings["settings"], "enabled": True},
        )
        assert numbered.status_code == 200, numbered.text
        assert slot not in numbered.json()["labels"]
        contents = (await author.get(base + f"/writing/entries/{edition}/contents")).json()
        assert slot not in [row["id"] for row in contents["rows"]]

        # Someone outside the library can't choose.
        denied = await choose(
            raw_client, world.outsider, base, slot, telling, same.json()["version"]
        )
        assert denied.status_code in {403, 404}, denied.text

        # A copied Edition keeps its slot and the alternative it uses.
        copy = await author.post(
            base + "/writing/editions", json={"name": "Second", "source_edition_id": edition}
        )
        assert copy.status_code == 201, copy.text
        (copied,) = copy.json()["elements"]
        assert copied["kind"] == "alternatives" and copied["id"] != slot
        assert len(copied["alternatives"]) == 2
        assert copied["chosen_id"] == copied["alternatives"][0]
        assert copied["chosen_id"] not in {telling, other}
        assert (await read(author, base, copied["chosen_id"]))["scene_id"] == other_scene
    finally:
        await world.clean_up()


async def test_a_player_reads_only_the_alternative_used(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author, player = world.author, world.outsider
    base = f"/tenants/{world.tenant_id}"
    reviewer = None
    try:
        await make_player(world)
        book, edition, scene, telling = await book_with_a_scene(author, base, raw_client)
        await publish(book, edition, scene, telling)
        made = await author.post(
            base + "/writing/alternatives", json={"telling_id": telling, "name": "By day"}
        )
        assert made.status_code == 201, made.text
        slot = made.json()["id"]
        other = made.json()["elements"][1]["id"]
        other_scene = (await read(author, base, other))["scene_id"]
        # What is made beside a public telling is public too.
        text = await author.post(
            base + f"/entities/{other_scene}/information",
            json={"type": "manuscript", "title": "Manuscript", "content": "By day they waited."},
        )
        assert text.status_code == 201, text.text
        await publish(other_scene)

        # The player reads the slot as the one used, and nothing of the other.
        (element,) = (await read(player, base, edition))["elements"]
        assert element["kind"] == "alternatives"
        assert element["alternatives"] == [telling] and element["chosen_id"] == telling
        assert (await read(player, base, slot))["elements"] == [
            e for e in made.json()["elements"] if e["id"] == telling
        ]
        assert (await player.get(base + f"/writing/entries/{other}")).status_code == 404
        assert (await player.get(base + f"/writing/entries/{other_scene}")).status_code == 404
        assert (await player.get(base + f"/entities/{other}")).status_code == 404
        assert (await player.get(base + f"/entities/{other_scene}")).status_code == 404
        listed = await player.get(base + "/entities", params={"limit": 200})
        assert listed.status_code == 200, listed.text
        assert other not in listed.text and other_scene not in listed.text
        assert telling in listed.text
        searched = await player.get(base + "/entities", params={"q": "By day"})
        assert searched.status_code == 200 and searched.json()["items"] == []
        texts = await player.get(base + f"/writing/entries/{edition}/texts")
        assert texts.status_code == 200, texts.text
        # Each part's version there is the one its own read gives.
        for item in texts.json()["items"]:
            own = await read(player, base, item["entry_id"])
            assert item["version"] == own["version"], own["kind"]
        assert "By night they crossed." in texts.text
        assert other not in texts.text and "By day they waited." not in texts.text
        exported = await player.get(base + f"/writing/entries/{edition}/export")
        assert exported.status_code == 200, exported.text
        assert "By night they crossed." in exported.text
        assert other not in exported.text and "By day they waited." not in exported.text
        assert (await player.get(base + f"/information/{text.json()['id']}")).status_code == 404
        told = await player.get(base + f"/writing/scenes/{other_scene}/tellings")
        assert told.status_code == 404, told.text

        # A reviewer reads the alternative used, in the review and its export, and not the other.
        reviewer = await make_actor(raw_client, fake_jwks_server, "reviewer", roles=())
        review = base + f"/writing/reviews/{edition}"
        granted = await author.put(review + f"/reviewers/{reviewer.user_id}")
        assert granted.status_code == 204, granted.text
        for url in (review, review + "/export"):
            read_back = await reviewer.get(url)
            assert read_back.status_code == 200, read_back.text
            assert "By night they crossed." in read_back.text
            assert other not in read_back.text and "By day they waited." not in read_back.text
        # The author's review is the work as Read shows it, with the one used and no title for
        # the slot; the author's export, the work's source, still has both.
        reviewed = await author.get(review)
        assert reviewed.status_code == 200, reviewed.text
        assert "By day they waited." not in reviewed.text
        (slot_entry,) = [e for e in reviewed.json()["entries"] if e["id"] == slot]
        assert slot_entry["shows_title"] is False
        assert [e["id"] for e in slot_entry["elements"]] == [telling]
        exported = await author.get(base + f"/writing/entries/{edition}/export")
        assert "By day they waited." in exported.text

        # The author still reads both.
        assert (await read(author, base, edition))["elements"][0]["alternatives"] == [
            telling,
            other,
        ]
        # A player who can't write the work doesn't choose.
        version = (await read(author, base, slot))["version"]
        denied = await choose(raw_client, player, base, slot, other, version)
        assert denied.status_code == 403, denied.text

        # Once the other is used, the player reads it and not the first.
        chosen = await choose(raw_client, author, base, slot, other, version)
        assert chosen.status_code == 200, chosen.text
        (element,) = (await read(player, base, edition))["elements"]
        assert element["alternatives"] == [other] and element["chosen_id"] == other
        assert (await player.get(base + f"/writing/entries/{other}")).status_code == 200
        assert (await player.get(base + f"/writing/entries/{telling}")).status_code == 404
        # The first Scene is still read where else it is: here, nowhere, so it is hidden.
        assert (await player.get(base + f"/entities/{scene}")).status_code == 404
    finally:
        await world.clean_up()
        if reviewer:
            await cleanup([], [reviewer])
