"""Making a restricted passage, returning it to the text, and restructuring that carries it
(ADR 0546, R2)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup
from httpx import AsyncClient
from sqlalchemy import select
from test_manuscript_passages import add_payload, table, write

from lorenzo_api.models import (
    Information,
    Knowledge,
    ManuscriptPassage,
    ManuscriptPassageChange,
    PayloadDescription,
)


class Page:
    def __init__(self, raw: AsyncClient, world: World) -> None:
        self.raw = raw
        self.world = world
        self.author: Actor = world.author
        self.base = f"/tenants/{world.tenant_id}"

    async def read(self, id: str) -> dict:
        response = await self.author.get(self.base + f"/writing/entries/{id}")
        assert response.status_code == 200, response.text
        return response.json()

    async def ids(self, id: str) -> list[str]:
        return [el["id"] for el in (await self.read(id))["elements"]]

    async def chapter(self, name: str, *texts: str) -> tuple[str, list[str]]:
        made = await self.author.post(self.base + "/writing/chapters", json={"name": name})
        id = made.json()["id"]
        blocks = [await write(self.author, self.base, id, texts[0])]
        for text in texts[1:]:
            blocks.append(await add_payload(self.world, id, text))
        return id, blocks

    async def send(self, method: str, url: str, id: str, json: dict | None = None):
        headers = {**self.author.headers, "If-Match": (await self.read(id))["version"]}
        return await self.raw.request(method, self.base + url, headers=headers, json=json)

    async def make(self, id: str, blocks: list[str]) -> tuple[str, str]:
        operation, passage = str(uuid.uuid4()), str(uuid.uuid4())
        made = await self.send(
            "POST",
            f"/writing/entries/{id}/passages/{operation}",
            id,
            {"passage_id": passage, "payload_ids": blocks},
        )
        assert made.status_code == 200, made.text
        return operation, passage

    async def arrange(self, id: str, ids: list[str]) -> None:
        response = await self.send(
            "PUT", f"/writing/entries/{id}/composition", id, {"elements": ids}
        )
        assert response.status_code == 200, response.text


async def test_a_passage_is_made_of_blocks_in_their_place_and_undone(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    page = Page(raw_client, world)
    try:
        id, (a, b, c) = await page.chapter("Dawn", "One.", "Two.", "Three.")
        child, _ = await page.chapter("Aside", "Elsewhere.")
        await page.arrange(id, [a, child, b, c])
        player = await table(world, id, manuscript_public=True)
        assert [
            el["id"]
            for el in (await world.outsider.get(page.base + f"/writing/entries/{id}")).json()[
                "elements"
            ]
        ] == [a, b, c]
        url = f"/writing/entries/{id}/passages/"
        body = {"passage_id": str(uuid.uuid4()), "payload_ids": [a, b]}
        operation = str(uuid.uuid4())
        # Blocks with a Chapter between them, a stale outline, or no version are refused.
        assert (await page.send("POST", url + operation, id, body)).status_code == 409
        assert (await page.author.post(page.base + url + operation, json=body)).status_code == 428

        body["payload_ids"] = [b, c]
        version = (await page.read(id))["version"]
        made = await page.send("POST", url + operation, id, body)
        assert made.status_code == 200, made.text
        passage = body["passage_id"]
        assert made.json()["payload_ids"] == [b, c]
        assert made.json()["version"] == (await page.read(id))["version"]
        outline = await page.read(id)
        assert [el["id"] for el in outline["elements"]] == [a, child, passage]
        assert outline["elements"][2]["kind"] == "passage"
        assert outline["elements"][2]["payloads"] == [b, c]
        # A retry answers the same; the same id for another request is refused.
        retried = await raw_client.post(
            page.base + url + operation,
            headers={**page.author.headers, "If-Match": version},
            json=body,
        )
        assert retried.status_code == 200, retried.text
        assert retried.json()["passage_id"] == passage
        other = await raw_client.post(
            page.base + url + operation,
            headers={**page.author.headers, "If-Match": version},
            json={**body, "payload_ids": [c]},
        )
        assert other.status_code == 409, other.text
        # GMs and Authors only, to begin with: the player reads the rest.
        seen = await world.outsider.get(page.base + f"/writing/entries/{id}")
        assert [el["id"] for el in seen.json()["elements"]] == [a]
        async with admin_session_factory() as session:
            info = await session.get(Information, uuid.UUID(passage))
            assert info is not None and info.type == "manuscript_passage" and not info.is_public
            assert player  # the player reads the work, not the passage

        # An edit to its own text blocks the undo, unless the version still matches.
        async with admin_session_factory() as session:
            text = await session.get(PayloadDescription, uuid.UUID(b))
            assert text is not None
            text.content = "Two, changed."
            await session.commit()
        undo = page.base + url + operation
        stale = await raw_client.delete(
            undo, headers={**page.author.headers, "If-Match": 'W/"old"'}
        )
        assert stale.status_code == 412, stale.text
        assert "edited" in stale.json()["detail"]
        undone = await page.send("DELETE", url + operation, id)
        assert undone.status_code == 200, undone.text
        assert await page.ids(id) == [a, child, b, c]
        assert (await page.author.delete(undo)).status_code == 404
        async with admin_session_factory() as session:
            assert await session.get(Information, uuid.UUID(passage)) is None
    finally:
        await cleanup([world.tenant_id], world.actors)


async def test_a_passage_returns_to_the_text_and_the_return_is_undone_with_its_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    page = Page(raw_client, world)
    try:
        id, (a, b, c) = await page.chapter("Dawn", "One.", "Two.", "Three.")
        player = await table(world, id, manuscript_public=True)
        _, passage = await page.make(id, [b])
        async with admin_session_factory() as session:
            session.add(
                Knowledge(
                    tenant_id=world.tenant_id,
                    information_id=uuid.UUID(passage),
                    knower_player_id=player,
                )
            )
            await session.commit()
        seen = await world.outsider.get(page.base + f"/writing/entries/{id}")
        assert [el["id"] for el in seen.json()["elements"]] == [a, passage, c]

        operation = str(uuid.uuid4())
        url = f"/writing/entries/{id}/passage-returns/{operation}"
        returned = await page.send("POST", url, id, {"passage_id": passage})
        assert returned.status_code == 200, returned.text
        assert await page.ids(id) == [a, b, c]
        async with admin_session_factory() as session:
            assert await session.get(Information, uuid.UUID(passage)) is None
            assert await session.get(ManuscriptPassage, uuid.UUID(passage)) is None

        undone = await page.send("DELETE", url, id)
        assert undone.status_code == 200, undone.text
        assert await page.ids(id) == [a, passage, c]
        async with admin_session_factory() as session:
            readers = await session.scalars(
                select(Knowledge.knower_player_id).where(
                    Knowledge.information_id == uuid.UUID(passage)
                )
            )
            assert list(readers) == [player]
        assert (await page.author.delete(page.base + url)).status_code == 404
    finally:
        await cleanup([world.tenant_id], world.actors)


async def test_restructuring_carries_a_passage_with_the_writing_it_stands_in(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    page = Page(raw_client, world)
    try:
        book = (await page.author.post(page.base + "/writing/books", json={"name": "B"})).json()
        edition = book["editions"][0]["id"]
        first, (f1,) = await page.chapter("First", "First words.")
        second, (s1, s2, s3) = await page.chapter("Second", "Kept.", "Secret.", "After.")
        await page.arrange(edition, [first, second])
        _, passage = await page.make(second, [s2])

        # Moving the block a passage stands before leaves the passage before what follows.
        moved = await page.send(
            "POST",
            f"/writing/entries/{second}/payloads/{s3}/move",
            second,
            {"destination_id": first, "destination_version": (await page.read(first))["version"]},
        )
        assert moved.status_code == 200, moved.text
        assert await page.ids(second) == [s1, passage]
        assert await page.ids(first) == [f1, s3]

        # Extracting carries the passage into the new Chapter, and the undo brings it back.
        chapter, operation = str(uuid.uuid4()), str(uuid.uuid4())
        url = f"/writing/entries/{second}/extractions/{operation}"
        extracted = await page.send(
            "POST", url, second, {"chapter_id": chapter, "name": "Out", "elements": [passage]}
        )
        assert extracted.status_code == 200, extracted.text
        assert await page.ids(second) == [s1, chapter]
        assert await page.ids(chapter) == [passage]
        undone = await page.send("DELETE", url, second)
        assert undone.status_code == 200, undone.text
        assert await page.ids(second) == [s1, passage]
        async with admin_session_factory() as session:
            info = await session.get(Information, uuid.UUID(passage))
            assert info is not None and str(info.entity_id) == second

        # Joining carries it into the destination, and the undo takes it back.
        operation = str(uuid.uuid4())
        url = f"/writing/entries/{second}/joins/{operation}"
        joined = await page.send(
            "POST",
            url,
            second,
            {
                "destination_id": first,
                "parent_id": edition,
                "destination_version": (await page.read(first))["version"],
                "parent_version": (await page.read(edition))["version"],
            },
        )
        assert joined.status_code == 200, joined.text
        assert await page.ids(first) == [f1, s3, s1, passage]
        undone = await raw_client.delete(
            page.base + url,
            headers={**page.author.headers, "If-Match": (await page.read(first))["version"]},
        )
        assert undone.status_code == 200, undone.text
        assert await page.ids(second) == [s1, passage]
        assert await page.ids(first) == [f1, s3]
        async with admin_session_factory() as session:
            receipts = await session.scalars(
                select(ManuscriptPassageChange).where(
                    ManuscriptPassageChange.passage_id == uuid.UUID(passage)
                )
            )
            assert [r.kind for r in receipts] == ["made"]
    finally:
        await cleanup([world.tenant_id], world.actors)


async def test_a_carrier_holds_no_passage(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    page = Page(raw_client, world)
    try:
        carrier = (
            await page.author.post(page.base + "/writing/carriers", json={"name": "Scroll"})
        ).json()["id"]
        refused = await page.send(
            "POST",
            f"/writing/entries/{carrier}/passages/{uuid.uuid4()}",
            carrier,
            {"passage_id": str(uuid.uuid4()), "payload_ids": [str(uuid.uuid4())]},
        )
        assert refused.status_code == 409, refused.text
        assert "Carrier" in refused.json()["detail"]
    finally:
        await cleanup([world.tenant_id], world.actors)


async def test_a_scene_extraction_carries_a_passage_into_the_scene_and_its_telling(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    page = Page(raw_client, world)
    try:
        id, (a, b) = await page.chapter("Dawn", "Open.", "Hidden.")
        _, passage = await page.make(id, [b])
        scene, telling, operation = (str(uuid.uuid4()) for _ in range(3))
        url = f"/writing/entries/{id}/scene-extractions/{operation}"
        extracted = await page.send(
            "POST",
            url,
            id,
            {"scene_id": scene, "telling_id": telling, "name": "Shore", "elements": [a, passage]},
        )
        assert extracted.status_code == 200, extracted.text
        assert await page.ids(id) == [telling]
        assert await page.ids(scene) == [a, passage]
        assert await page.ids(telling) == [a, passage]
        undone = await page.send("DELETE", f"/writing/entries/{id}/extractions/{operation}", id)
        assert undone.status_code == 200, undone.text
        assert await page.ids(id) == [a, passage]
    finally:
        await cleanup([world.tenant_id], world.actors)
