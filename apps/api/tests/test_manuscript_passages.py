"""Restricted passages in the model (ADR 0546, R1): a text of an entry with readers of its own, in
its place in the outline, read only by those it names and missing without a trace for everyone
else."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup, make_actor
from conftest import make_campaign
from httpx import AsyncClient
from sqlalchemy import func, select, update

from lorenzo_api.models import (
    EntityAudience,
    Information,
    Knowledge,
    ManuscriptPassage,
    Payload,
    PayloadDescription,
    Player,
)


async def write(actor: Actor, base: str, id: str, content: str) -> str:
    made = await actor.post(
        base + f"/entities/{id}/information",
        json={"type": "manuscript", "title": "Text", "content": content},
    )
    assert made.status_code == 201, made.text
    return str(made.json()["payloads"][0]["id"])


async def add_payload(world: World, id: str, text: str) -> str:
    """Another block at the end of an entry's manuscript."""
    async with admin_session_factory() as session:
        info = await session.scalar(
            select(Information).where(
                Information.entity_id == uuid.UUID(id), Information.type == "manuscript"
            )
        )
        assert info is not None
        last = await session.scalar(
            select(func.max(Payload.order)).where(Payload.information_id == info.id)
        )
        payload = Payload(tenant_id=world.tenant_id, information_id=info.id, order=(last or 0) + 1)
        session.add(payload)
        await session.flush()
        session.add(
            PayloadDescription(
                payload_id=payload.id, tenant_id=world.tenant_id, locale="en", content=text
            )
        )
        await session.commit()
        return str(payload.id)


async def add_passage(
    world: World,
    entry: str,
    texts: list[str],
    *,
    before: str | None = None,
    position: int = 0,
    players: tuple[uuid.UUID, ...] = (),
) -> tuple[str, list[str]]:
    """A passage made as R2's route will make one; R1 has only the model and its reads."""
    async with admin_session_factory() as session:
        info = Information(
            tenant_id=world.tenant_id,
            entity_id=uuid.UUID(entry),
            title="Passage",
            type="manuscript_passage",
            is_public=False,
        )
        session.add(info)
        await session.flush()
        blocks = []
        for order, text in enumerate(texts):
            payload = Payload(tenant_id=world.tenant_id, information_id=info.id, order=order)
            session.add(payload)
            await session.flush()
            session.add(
                PayloadDescription(
                    payload_id=payload.id, tenant_id=world.tenant_id, locale="en", content=text
                )
            )
            blocks.append(str(payload.id))
        session.add(
            ManuscriptPassage(
                information_id=info.id,
                tenant_id=world.tenant_id,
                before_payload_id=uuid.UUID(before) if before else None,
                position=position,
            )
        )
        session.add_all(
            Knowledge(tenant_id=world.tenant_id, information_id=info.id, knower_player_id=player)
            for player in players
        )
        await session.commit()
        return str(info.id), blocks


async def table(world: World, entry: str, *, manuscript_public: bool) -> uuid.UUID:
    """The outsider joins a campaign as a player and may see the entry; its manuscript is public
    or not. Returns the player's id."""
    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=world.tenant_id)
        player = Player(
            tenant_id=world.tenant_id, campaign_id=campaign.id, user_id=world.outsider.user_id
        )
        session.add(player)
        audience = await session.get(EntityAudience, uuid.UUID(entry))
        assert audience is not None
        audience.is_public = True
        await session.execute(
            update(Information)
            .where(Information.entity_id == uuid.UUID(entry), Information.type == "manuscript")
            .values(is_public=manuscript_public)
        )
        await session.commit()
        return player.id


async def test_a_passage_stands_in_its_place_for_its_readers_and_nowhere_for_anyone_else(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        chapter = (await author.post(base + "/writing/chapters", json={"name": "Dawn"})).json()
        id = chapter["id"]
        first = await write(author, base, id, "The boat left.")
        second = await add_payload(world, id, "The shore was empty.")
        await table(world, id, manuscript_public=True)
        url = base + f"/writing/entries/{id}"
        before = await world.outsider.get(url)
        assert before.status_code == 200, before.text

        passage, blocks = await add_passage(
            world, id, ["Mira suspects the ferryman.", "She says nothing."], before=second
        )
        # The Author reads it in its place, with its blocks in their own order.
        read = (await author.get(url)).json()
        assert [(e["id"], e["kind"]) for e in read["elements"]] == [
            (first, "payload"),
            (passage, "passage"),
            (second, "payload"),
        ]
        assert read["elements"][1]["payloads"] == blocks

        # A player outside it gets the outline, and the version, as if it didn't exist.
        after = await world.outsider.get(url)
        assert after.json() == before.json()
        assert after.headers["etag"] == before.headers["etag"]
        for secret in (passage, *blocks, "Mira suspects"):
            assert secret not in after.text
        assert (await author.get(url)).headers["etag"] != before.headers["etag"]
        texts = (await world.outsider.get(url + "/texts")).json()["items"][0]
        assert [t["content"] for t in texts["texts"]] == ["The boat left.", "The shore was empty."]
        assert texts["version"] == before.headers["etag"]
        # Nor through the information it is: the entry's information omits it.
        entity = (await world.outsider.get(base + f"/entities/{id}")).text
        assert passage not in entity and "Mira suspects" not in entity
    finally:
        await world.clean_up()


async def test_a_passage_reaches_a_reader_the_rest_of_the_work_does_not(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        id = (await author.post(base + "/writing/chapters", json={"name": "Letters"})).json()["id"]
        own = await write(author, base, id, "The court read every letter.")
        player = await table(world, id, manuscript_public=False)
        passage, blocks = await add_passage(world, id, ["Only for Mira."], players=(player,))
        url = base + f"/writing/entries/{id}"
        read = await world.outsider.get(url)
        assert read.status_code == 200, read.text
        # Only what they read: the passage, none of the rest of the work's text.
        assert [(e["id"], e["kind"]) for e in read.json()["elements"]] == [(passage, "passage")]
        assert own not in read.text
        texts = (await world.outsider.get(url + "/texts")).json()["items"][0]
        assert texts["texts"] == [
            {"payload_id": blocks[0], "content": "Only for Mira.", "passage_id": passage}
        ]
        assert texts["version"] == read.headers["etag"]
        assert "court" not in str(texts)
        # Home lists the work for them, as for anyone who may see it.
        listed = await world.outsider.get(base + "/entities", params={"kind": "chapter"})
        assert id in {e["id"] for e in listed.json()["items"]}
        # The Author's texts name the passage, after the entry's own text.
        mine = (await author.get(url + "/texts")).json()["items"][0]["texts"]
        assert [(t["content"], t["passage_id"]) for t in mine] == [
            ("The court read every letter.", None),
            ("Only for Mira.", passage),
        ]
    finally:
        await world.clean_up()


async def test_a_composition_places_each_passage_and_refuses_to_drop_one(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "Salt"})).json()
        edition = book["editions"][0]["id"]
        chapter = (await author.post(base + "/writing/chapters", json={"name": "One"})).json()["id"]
        own = await write(author, base, edition, "Before everything.")
        passage, _ = await add_passage(world, edition, ["For the GMs."])
        url = base + f"/writing/entries/{edition}"
        view = (await author.get(url)).json()
        assert [e["kind"] for e in view["elements"]] == ["payload", "passage"]

        async def put(elements: list[str], version: str) -> tuple[int, dict]:
            answer = await raw_client.put(
                url + "/composition",
                headers={**author.headers, "If-Match": version},
                json={"elements": elements},
            )
            return answer.status_code, answer.json()

        status, body = await put([own, chapter], view["version"])
        assert status == 422, body
        assert "passage" in body["detail"]
        status, body = await put([passage, chapter, own], view["version"])
        assert status == 200, body
        assert [(e["id"], e["kind"]) for e in body["elements"]] == [
            (passage, "passage"),
            (chapter, "chapter"),
            (own, "payload"),
        ]
        async with admin_session_factory() as session:
            place = await session.get(ManuscriptPassage, uuid.UUID(passage))
            assert place is not None and str(place.before_payload_id) == own
        # Deleting the block it stands before moves it to the end, still before the chapter.
        entity = (await author.get(base + f"/entities/{edition}")).json()
        stamp = next(
            p["updated_at"]
            for i in entity["information"]
            if i["type"] == "manuscript"
            for p in i["payloads"]
        )
        deleted = await raw_client.delete(
            base + f"/payloads/{own}", headers={**author.headers, "If-Match": f'W/"{stamp}"'}
        )
        assert deleted.status_code == 204, deleted.text
        kinds = [e["kind"] for e in (await author.get(url)).json()["elements"]]
        assert kinds == ["passage", "chapter"]
    finally:
        await world.clean_up()


async def test_a_copied_edition_keeps_its_passages_in_place_without_their_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "Copies"})).json()
        edition = book["editions"][0]["id"]
        own = await write(author, base, edition, "Shared words.")
        player = await table(world, edition, manuscript_public=True)
        passage, _ = await add_passage(
            world, edition, ["For Mira only."], before=own, players=(player,)
        )
        copied = await author.post(
            base + "/writing/editions", json={"name": "Second", "source_edition_id": edition}
        )
        assert copied.status_code == 201, copied.text
        elements = copied.json()["elements"]
        assert [e["kind"] for e in elements] == ["passage", "payload"]
        copy_id = elements[0]["id"]
        assert copy_id != passage
        async with admin_session_factory() as session:
            info = await session.get(Information, uuid.UUID(copy_id))
            assert info is not None and info.type == "manuscript_passage" and not info.is_public
            knowers = list(
                await session.scalars(
                    select(Knowledge).where(Knowledge.information_id == uuid.UUID(copy_id))
                )
            )
            assert knowers == []
            place = await session.get(ManuscriptPassage, uuid.UUID(copy_id))
            assert place is not None and str(place.before_payload_id) == elements[1]["id"]
    finally:
        await world.clean_up()


async def test_a_reviewer_does_not_read_a_passage_and_export_carries_it_in_place(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    reviewer = await make_actor(raw_client, fake_jwks_server, "passage-reviewer", roles=())
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await author.post(base + "/writing/books", json={"name": "Reviewed"})).json()
        edition = book["editions"][0]["id"]
        own = await write(author, base, edition, "Open words.")
        passage, blocks = await add_passage(world, edition, ["A closed passage."], before=own)
        review_url = base + f"/writing/reviews/{edition}"
        granted = await author.put(review_url + f"/reviewers/{reviewer.user_id}")
        assert granted.status_code == 204, granted.text
        review = await reviewer.get(review_url)
        assert review.status_code == 200, review.text
        assert "Open words." in review.text
        assert "A closed passage." not in review.text and passage not in review.text
        exported = await reviewer.get(review_url + "/export")
        assert exported.status_code == 200, exported.text
        assert "A closed passage." not in exported.text

        # The Author's export holds it in its place, as ordinary text, and names its readers.
        snapshot = (await author.get(base + f"/writing/entries/{edition}/export")).json()
        entry = next(e for e in snapshot["entries"] if e["id"] == edition)
        assert [(e["kind"], e.get("payloads")) for e in entry["elements"]] == [
            ("passage", blocks),
            ("payload", []),
        ]
        assert entry["passages"] == [
            {
                "id": passage,
                "title": "Passage",
                "readers": {"everyone": False, "entries": [], "players": []},
            }
        ]
        assert "A closed passage." in {p.get("content") for p in snapshot["payloads"]}
    finally:
        await world.clean_up()
        await cleanup([], [reviewer])


async def test_a_repository_copy_carries_a_passage_and_its_place_without_its_readers() -> None:
    from datetime import UTC, datetime

    from _repository_fixtures import seed_every_content_table
    from sqlalchemy import text

    from lorenzo_api.models import Character, RepositorySubscription, Tenant, TenantKind
    from lorenzo_api.repository_copying import plan_copy

    async with admin_session_factory() as session:
        repository = Tenant(name="Passages", kind=TenantKind.REPOSITORY)
        library = Tenant(name="A table")
        session.add_all([repository, library])
        await session.flush()
        await seed_every_content_table(session, repository.id)
        passage = await session.scalar(
            select(Information).where(
                Information.tenant_id == repository.id, Information.type == "manuscript_passage"
            )
        )
        knower = await session.scalar(
            select(Character.entity_id).where(Character.tenant_id == repository.id)
        )
        assert passage is not None and knower is not None
        passage.is_public = True
        session.add(
            Knowledge(tenant_id=repository.id, information_id=passage.id, knower_entity_id=knower)
        )
        session.add(
            RepositorySubscription(
                repository_tenant_id=repository.id, subscriber_tenant_id=library.id
            )
        )
        repository.published_at = datetime.now(UTC)
        await session.commit()
        repository_id, library_id, passage_id = repository.id, library.id, passage.id
    try:
        async with admin_session_factory() as session:
            await session.execute(
                text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(library_id)}
            )
            plan = await plan_copy(
                session,
                tenant_id=library_id,
                repository_id=repository_id,
                user_id=uuid.uuid4(),
                resolutions=[],
            )
        copied = [r for r in plan.rows["information"] if r["type"] == "manuscript_passage"]
        assert len(copied) == 1
        assert copied[0]["is_public"] is False and copied[0]["shared_with_participants"] is False
        assert copied[0]["id"] != passage_id
        assert all(k["information_id"] != copied[0]["id"] for k in plan.rows["knowledge"])
        assert [
            (r["information_id"], r["before_payload_id"], r["position"])
            for r in plan.rows["manuscript_passage"]
        ] == [(copied[0]["id"], None, 1)]
    finally:
        async with admin_session_factory() as session:
            for tenant_id in (library_id, repository_id):
                await session.delete(await session.get_one(Tenant, tenant_id))
            await session.commit()


async def test_a_passage_is_made_only_in_its_place_and_a_carrier_covers_it_for_its_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        id = (await author.post(base + "/writing/chapters", json={"name": "Inside"})).json()["id"]
        await write(author, base, id, "The open text.")
        # The ordinary Information routes neither make a passage nor turn one into a note.
        made = await author.post(
            base + f"/entities/{id}/information",
            json={"type": "manuscript_passage", "title": "Sneaked", "content": "No place."},
        )
        assert made.status_code == 422, made.text
        player = await table(world, id, manuscript_public=True)
        passage, blocks = await add_passage(world, id, ["The covered secret."])
        info = (await author.get(base + f"/entities/{id}")).json()
        mine = next(i for i in info["information"] if i["id"] == passage)
        retyped = await raw_client.patch(
            base + f"/information/{passage}",
            headers={**author.headers, "If-Match": f'W/"{mine["updated_at"]}"'},
            json={"type": "note"},
        )
        assert retyped.status_code == 422, retyped.text

        # A Carrier covers the passage's block: drawn for the passage's readers only.
        carrier = (await author.post(base + "/writing/carriers", json={"name": "Scroll"})).json()
        coverage_id = str(uuid.uuid4())
        covered = await raw_client.put(
            base + f"/writing/carriers/{carrier['id']}/coverage",
            headers={**author.headers, "If-Match": carrier["version"]},
            json={"elements": [{"id": coverage_id, "target_payload_id": blocks[0]}]},
        )
        assert covered.status_code == 200, covered.text
        assert [e["payload_id"] for e in covered.json()["elements"]] == [blocks[0]]
        await table(world, carrier["id"], manuscript_public=True)
        url = base + f"/writing/entries/{carrier['id']}"
        assert (await world.outsider.get(url)).json()["elements"] == []
        async with admin_session_factory() as session:
            session.add(
                Knowledge(
                    tenant_id=world.tenant_id,
                    information_id=uuid.UUID(passage),
                    knower_player_id=player,
                )
            )
            await session.commit()
        assert [e["payload_id"] for e in (await world.outsider.get(url)).json()["elements"]] == [
            blocks[0]
        ]
    finally:
        await world.clean_up()
