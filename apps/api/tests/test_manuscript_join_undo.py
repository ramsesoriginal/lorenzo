"""Undoing a join splits the Chapter back out and restores both outlines, while the joined texts
are unchanged (ADRs 0518, 0543)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import make_world
from _fake_jwks import FakeJwksServer
from _manuscript_edits import edit, read, texts, write
from httpx import AsyncClient

from lorenzo_api.models import ManuscriptJoin


async def test_undo_a_join(raw_client: AsyncClient, fake_jwks_server: FakeJwksServer) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:

        async def read(id: str) -> dict:
            response = await actor.get(base + f"/writing/entries/{id}")
            assert response.status_code == 200, response.text
            return response.json()

        async def chapter(name: str) -> str:
            return (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]

        async def manuscript(id: str, prose: str) -> str:
            response = await actor.post(
                base + f"/entities/{id}/information",
                json={"type": "manuscript", "title": "Manuscript", "content": prose},
            )
            assert response.status_code == 201, response.text
            return response.json()["payloads"][0]["id"]

        async def arrange(id: str, ids: list[str]) -> None:
            response = await raw_client.put(
                base + f"/writing/entries/{id}/composition",
                headers={**actor.headers, "If-Match": (await read(id))["version"]},
                json={"elements": ids},
            )
            assert response.status_code == 200, response.text

        book = (await actor.post(base + "/writing/books", json={"name": "Joined book"})).json()
        parent = book["editions"][0]["id"]
        first, second = await chapter("First"), await chapter("Second")
        first_text = await manuscript(first, "First words.")
        second_text = await manuscript(second, "Second words.")
        await arrange(parent, [first, second])

        operation = uuid.uuid4()
        url = base + f"/writing/entries/{second}/joins/{operation}"
        joined = await raw_client.post(
            url,
            headers={**actor.headers, "If-Match": (await read(second))["version"]},
            json={
                "destination_id": first,
                "parent_id": parent,
                "destination_version": (await read(first))["version"],
                "parent_version": (await read(parent))["version"],
            },
        )
        assert joined.status_code == 200, joined.text
        assert [el["id"] for el in (await read(first))["elements"]] == [first_text, second_text]

        # A join recorded before its texts were (ADR 0543) keeps the version check.
        async with admin_session_factory() as session:
            receipt = await session.get(ManuscriptJoin, operation)
            assert receipt is not None and "digests" in receipt.checkpoint
            receipt.checkpoint = {k: v for k, v in receipt.checkpoint.items() if k != "digests"}
            await session.commit()
        r = await actor.delete(url)
        assert r.status_code == 428, r.text
        assert (await world.outsider.delete(url)).status_code in {403, 404}
        undone = await raw_client.delete(
            url, headers={**actor.headers, "If-Match": (await read(first))["version"]}
        )
        assert undone.status_code == 200, undone.text
        assert [el["id"] for el in (await read(first))["elements"]] == [first_text]
        assert [el["id"] for el in (await read(second))["elements"]] == [second_text]
        assert [el["id"] for el in (await read(parent))["elements"]] == [first, second]
        again = await raw_client.delete(
            url, headers={**actor.headers, "If-Match": (await read(first))["version"]}
        )
        assert again.status_code == 404
    finally:
        await world.clean_up()


async def test_an_edit_elsewhere_does_not_block_a_join_undo_and_an_edit_to_its_text_does(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Joined book"})).json()
        parent = book["editions"][0]["id"]
        first, second = [
            (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("First", "Second")
        ]
        first_text = await write(actor, base, first, "First words.")
        second_text = await write(actor, base, second, "Second words.")
        arranged = await raw_client.put(
            base + f"/writing/entries/{parent}/composition",
            headers={**actor.headers, "If-Match": (await read(actor, base, parent))["version"]},
            json={"elements": [first, second]},
        )
        assert arranged.status_code == 200, arranged.text

        async def join() -> str:
            url = base + f"/writing/entries/{second}/joins/{uuid.uuid4()}"
            joined = await raw_client.post(
                url,
                headers={**actor.headers, "If-Match": (await read(actor, base, second))["version"]},
                json={
                    "destination_id": first,
                    "parent_id": parent,
                    "destination_version": (await read(actor, base, first))["version"],
                    "parent_version": (await read(actor, base, parent))["version"],
                },
            )
            assert joined.status_code == 200, joined.text
            return url

        # Typing in the destination's own text does not block the undo, with no version at all.
        url = await join()
        await edit(raw_client, actor, base, first, first_text, "First words, edited.")
        undone = await actor.delete(url)
        assert undone.status_code == 200, undone.text
        assert undone.json()["version"] == (await read(actor, base, second))["version"]
        assert undone.json()["destination_version"] == (await read(actor, base, first))["version"]
        assert await texts(actor, base, first) == {first_text: "First words, edited."}
        assert await texts(actor, base, second) == {second_text: "Second words."}

        # Typing in the joined text does: the undo is refused, and says why.
        url = await join()
        await edit(raw_client, actor, base, first, second_text, "Second words, edited.")
        refused = await actor.delete(url)
        assert refused.status_code == 412, refused.text
        assert "joined text was edited" in refused.json()["detail"]
        # With the destination's version as now read, it goes ahead, keeping the edit.
        version = (await read(actor, base, first))["version"]
        undone = await raw_client.delete(url, headers={**actor.headers, "If-Match": version})
        assert undone.status_code == 200, undone.text
        assert await texts(actor, base, second) == {second_text: "Second words, edited."}
    finally:
        await world.clean_up()
