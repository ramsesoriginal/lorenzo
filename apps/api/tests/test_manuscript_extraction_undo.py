"""Undoing a Chapter or Scene extraction puts the writing back, while the texts it moved are
unchanged (ADRs 0515, 0517, 0543)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import make_world
from _fake_jwks import FakeJwksServer
from _manuscript_edits import edit, read, split, texts, write
from httpx import AsyncClient

from lorenzo_api.models import ManuscriptExtraction


async def test_undo_a_chapter_extraction(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Voyage"})).json()
        source = book["editions"][0]["id"]
        info = (
            await actor.post(
                base + f"/entities/{source}/information",
                json={"type": "manuscript", "title": "Manuscript", "content": "Kept words."},
            )
        ).json()
        payload = info["payloads"][0]["id"]
        child = (await actor.post(base + "/writing/chapters", json={"name": "A child"})).json()[
            "id"
        ]
        outline = (await actor.get(base + f"/writing/entries/{source}")).json()
        placed = await raw_client.put(
            base + f"/writing/entries/{source}/composition",
            headers={**actor.headers, "If-Match": outline["version"]},
            json={"elements": [payload, child]},
        )
        assert placed.status_code == 200, placed.text
        outline = (await actor.get(base + f"/writing/entries/{source}")).json()
        chapter, operation = str(uuid.uuid4()), uuid.uuid4()
        url = base + f"/writing/entries/{source}/extractions/{operation}"
        made = await raw_client.post(
            url,
            headers={**actor.headers, "If-Match": outline["version"]},
            json={"chapter_id": chapter, "name": "Carved out", "elements": [payload, child]},
        )
        assert made.status_code == 200, made.text

        async def version() -> str:
            return (await actor.get(base + f"/writing/entries/{source}")).json()["version"]

        # An extraction recorded before its texts were (ADR 0543) keeps the version check.
        async with admin_session_factory() as session:
            receipt = await session.get(ManuscriptExtraction, operation)
            assert receipt is not None and "digests" in receipt.checkpoint
            receipt.checkpoint = {k: v for k, v in receipt.checkpoint.items() if k != "digests"}
            await session.commit()
        assert (await actor.delete(url)).status_code == 428
        assert (
            await raw_client.delete(url, headers={**actor.headers, "If-Match": 'W/"old"'})
        ).status_code == 412
        assert (await world.outsider.delete(url)).status_code in {403, 404}
        undone = await raw_client.delete(
            url, headers={**actor.headers, "If-Match": await version()}
        )
        assert undone.status_code == 200, undone.text
        back = (await actor.get(base + f"/writing/entries/{source}")).json()
        assert [el["id"] for el in back["elements"]] == [payload, child]
        assert (await actor.get(base + f"/entities/{chapter}")).status_code == 404
        fresh = (await actor.get(base + f"/entities/{source}")).json()
        manuscript = next(i for i in fresh["information"] if i["type"] == "manuscript")
        assert [p["content"] for p in manuscript["payloads"]] == ["Kept words."]
        again = await raw_client.delete(url, headers={**actor.headers, "If-Match": await version()})
        assert again.status_code == 404
    finally:
        await world.clean_up()


async def test_undo_a_scene_extraction(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Voyage"})).json()
        source = book["editions"][0]["id"]
        info = (
            await actor.post(
                base + f"/entities/{source}/information",
                json={"type": "manuscript", "title": "Manuscript", "content": "Scene words."},
            )
        ).json()
        payload = info["payloads"][0]["id"]
        child = (await actor.post(base + "/writing/chapters", json={"name": "A child"})).json()[
            "id"
        ]
        outline = (await actor.get(base + f"/writing/entries/{source}")).json()
        placed = await raw_client.put(
            base + f"/writing/entries/{source}/composition",
            headers={**actor.headers, "If-Match": outline["version"]},
            json={"elements": [payload, child]},
        )
        assert placed.status_code == 200, placed.text
        outline = (await actor.get(base + f"/writing/entries/{source}")).json()
        scene, telling, operation = str(uuid.uuid4()), str(uuid.uuid4()), uuid.uuid4()
        made = await raw_client.post(
            base + f"/writing/entries/{source}/scene-extractions/{operation}",
            headers={**actor.headers, "If-Match": outline["version"]},
            json={
                "scene_id": scene,
                "telling_id": telling,
                "name": "Carved",
                "elements": [payload],
            },
        )
        assert made.status_code == 200, made.text
        url = base + f"/writing/entries/{source}/extractions/{operation}"

        async def version() -> str:
            return (await actor.get(base + f"/writing/entries/{source}")).json()["version"]

        assert (await world.outsider.delete(url)).status_code in {403, 404}
        undone = await raw_client.delete(
            url, headers={**actor.headers, "If-Match": await version()}
        )
        assert undone.status_code == 200, undone.text
        back = (await actor.get(base + f"/writing/entries/{source}")).json()
        assert [el["id"] for el in back["elements"]] == [payload, child]
        assert (await actor.get(base + f"/entities/{scene}")).status_code == 404
        assert (await actor.get(base + f"/entities/{telling}")).status_code == 404
        fresh = (await actor.get(base + f"/entities/{source}")).json()
        manuscript = next(i for i in fresh["information"] if i["type"] == "manuscript")
        assert [p["content"] for p in manuscript["payloads"]] == ["Scene words."]
    finally:
        await world.clean_up()


async def test_an_edit_elsewhere_does_not_block_an_extraction_undo_and_an_edit_to_its_text_does(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Voyage"})).json()
        source = book["editions"][0]["id"]
        kept = await write(actor, base, source, "Kept section.\n\nMoved section.")
        moved, _ = await split(raw_client, actor, base, source, kept)

        async def extract(kind: str, elements: list[str]) -> tuple[str, str]:
            operation = uuid.uuid4()
            new = str(uuid.uuid4())
            body = (
                {"chapter_id": new, "name": "Carved out", "elements": elements}
                if kind == "extractions"
                else {"scene_id": new, "telling_id": str(uuid.uuid4()), "name": "Carved"}
                | {"elements": elements}
            )
            made = await raw_client.post(
                base + f"/writing/entries/{source}/{kind}/{operation}",
                headers={**actor.headers, "If-Match": (await read(actor, base, source))["version"]},
                json=body,
            )
            assert made.status_code == 200, made.text
            return new, base + f"/writing/entries/{source}/extractions/{operation}"

        for kind, name in (("extractions", "Chapter"), ("scene-extractions", "Scene")):
            # Typing in the text that stayed does not block the undo, with no version at all.
            _, url = await extract(kind, [moved])
            await edit(raw_client, actor, base, source, kept, f"Kept, edited before the {name}.")
            undone = await actor.delete(url)
            assert undone.status_code == 200, undone.text
            assert undone.json()["version"] == (await read(actor, base, source))["version"]
            assert await texts(actor, base, source) == {
                kept: f"Kept, edited before the {name}.",
                moved: "Moved section.",
            }

            # Typing in the moved text does: the undo is refused, and says why.
            new, url = await extract(kind, [moved])
            await edit(raw_client, actor, base, new, moved, f"Moved, edited in the {name}.")
            refused = await actor.delete(url)
            assert refused.status_code == 412, refused.text
            assert f"moved into the new {name} was edited" in refused.json()["detail"]
            # With the source's version as now read, it goes ahead, keeping the edit.
            version = (await read(actor, base, source))["version"]
            undone = await raw_client.delete(url, headers={**actor.headers, "If-Match": version})
            assert undone.status_code == 200, undone.text
            assert (await texts(actor, base, source))[moved] == f"Moved, edited in the {name}."
            await edit(raw_client, actor, base, source, moved, "Moved section.")
    finally:
        await world.clean_up()
