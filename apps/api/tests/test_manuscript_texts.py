"""One read for the texts of an outline (ADR 0542): GET .../writing/entries/{id}/texts."""

import uuid

from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient


async def write(actor: Actor, base: str, id: str, content: str) -> str:
    made = await actor.post(
        base + f"/entities/{id}/information",
        json={"type": "manuscript", "title": "Text", "content": content},
    )
    assert made.status_code == 201, made.text
    return str(made.json()["payloads"][0]["id"])


async def compose(
    raw_client: AsyncClient, actor: Actor, base: str, id: str, elements: list[str]
) -> None:
    view = (await actor.get(base + f"/writing/entries/{id}")).json()
    placed = await raw_client.put(
        base + f"/writing/entries/{id}/composition",
        headers={**actor.headers, "If-Match": view["version"]},
        json={"elements": elements},
    )
    assert placed.status_code == 200, placed.text


async def test_outline_order_texts_and_versions_match_each_read(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Salt Road"})).json()
        edition = book["editions"][0]["id"]
        first, nested, last = [
            (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("The ferry", "The crossing", "Salt")
        ]
        between = await write(actor, base, edition, "Between the chapters.")
        texts = {
            first: "Taren had his **father's** hands.^[He had told no one.]",
            nested: "The crossing took an hour.",
            last: "Salt, and more salt.",
        }
        for id, content in texts.items():
            await write(actor, base, id, content)
        # The first chapter comes before the Edition's own text, the last one after it.
        await compose(raw_client, actor, base, edition, [first, between, last])
        own = (await actor.get(base + f"/writing/entries/{first}")).json()
        payload = next(e["id"] for e in own["elements"] if e["kind"] == "payload")
        await compose(raw_client, actor, base, first, [payload, nested])

        response = await actor.get(base + f"/writing/entries/{edition}/texts")
        assert response.status_code == 200, response.text
        assert response.headers["cache-control"] == "private, no-cache"
        page = response.json()
        assert page["next_cursor"] is None
        items = page["items"]
        assert [i["entry_id"] for i in items] == [edition, first, nested, last]
        assert [i["parent_id"] for i in items] == [None, edition, first, edition]
        assert items[0]["texts"] == [
            {"payload_id": between, "content": "Between the chapters.", "passage_id": None}
        ]
        for item in items[1:]:
            assert [t["content"] for t in item["texts"]] == [texts[item["entry_id"]]]
        # Each version is the ETag of that entry's own read, so a page can use either.
        for item in items:
            read = await actor.get(base + f"/writing/entries/{item['entry_id']}")
            assert item["version"] == read.headers["etag"] == read.json()["version"]

        # A part read from the middle of its outline starts there.
        below = (await actor.get(base + f"/writing/entries/{first}/texts")).json()["items"]
        assert [(i["entry_id"], i["parent_id"]) for i in below] == [
            (first, edition),
            (nested, first),
        ]
    finally:
        await world.clean_up()


async def test_a_reader_sees_no_trace_of_a_part_they_may_not_read(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from _admin_db import admin_session_factory
    from conftest import make_campaign
    from sqlalchemy import update

    from lorenzo_api.models import EntityAudience, Information, ManuscriptPlacement, Player

    world = await make_world(raw_client, fake_jwks_server)
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Crier"})).json()
        edition = book["editions"][0]["id"]
        hidden, shown, below_hidden, quiet = [
            (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("Smugglers at Gull's Rest", "Notices", "Under the smugglers", "Ledger")
        ]
        for id, content in (
            (hidden, "The tide hides it."),
            (shown, "LOST: one grey cat."),
            (below_hidden, "Under it."),
            (quiet, "The second ledger."),
        ):
            await write(actor, base, id, content)
        async with admin_session_factory() as session:
            campaign = await make_campaign(session, tenant_id=world.tenant_id)
            session.add(
                Player(
                    tenant_id=world.tenant_id,
                    campaign_id=campaign.id,
                    user_id=world.outsider.user_id,
                )
            )
            for id in (edition, shown, below_hidden, quiet):
                audience = await session.get(EntityAudience, uuid.UUID(id))
                assert audience is not None
                audience.is_public = True
            # The ledger can be read about, but its text is not for the table.
            for id, public in ((shown, True), (quiet, False)):
                await session.execute(
                    update(Information)
                    .where(Information.entity_id == uuid.UUID(id))
                    .values(is_public=public)
                )
            session.add_all(
                [
                    ManuscriptPlacement(
                        tenant_id=world.tenant_id,
                        child_entity_id=uuid.UUID(child),
                        parent_entity_id=uuid.UUID(parent),
                        before_payload_id=None,
                        position=position,
                    )
                    for child, parent, position in (
                        (hidden, edition, 0),
                        (shown, edition, 1),
                        (quiet, edition, 2),
                        (below_hidden, hidden, 0),
                    )
                ]
            )
            await session.commit()
        url = base + f"/writing/entries/{edition}/texts"
        everything = (await actor.get(url)).json()["items"]
        assert [i["entry_id"] for i in everything] == [edition, hidden, below_hidden, shown, quiet]
        assert everything[-1]["texts"][0]["content"] == "The second ledger."

        reader = await world.outsider.get(url)
        assert reader.status_code == 200, reader.text
        items = reader.json()["items"]
        assert [i["entry_id"] for i in items] == [edition, shown, quiet]
        assert [t["content"] for t in items[1]["texts"]] == ["LOST: one grey cat."]
        assert items[2]["texts"] == []
        for secret in (hidden, below_hidden, "The tide hides it.", "Under it.", "second ledger"):
            assert secret not in reader.text
        # The reader's versions are the ones their own reads give.
        for item in reader.json()["items"]:
            read = await world.outsider.get(base + f"/writing/entries/{item['entry_id']}")
            assert item["version"] == read.headers["etag"]
        assert (
            await world.outsider.get(base + f"/writing/entries/{hidden}/texts")
        ).status_code in {
            403,
            404,
        }
    finally:
        await world.clean_up()


async def test_pages_etag_and_a_changed_outline(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "Treatise"})).json()
        edition = book["editions"][0]["id"]
        chapters = [
            (await actor.post(base + "/writing/chapters", json={"name": f"Part {n}"})).json()["id"]
            for n in range(1, 5)
        ]
        payloads = [
            await write(actor, base, id, f"Words of part {n}.") for n, id in enumerate(chapters)
        ]
        await compose(raw_client, actor, base, edition, chapters)
        url = base + f"/writing/entries/{edition}/texts"
        whole = await actor.get(url)
        etag = whole.headers["etag"]

        seen: list[str] = []
        cursor = None
        while True:
            response = await actor.get(
                url, params={"limit": 2, **({"cursor": cursor} if cursor else {})}
            )
            assert response.status_code == 200, response.text
            assert response.headers["etag"] == etag
            assert len(response.json()["items"]) <= 2
            seen += [i["entry_id"] for i in response.json()["items"]]
            cursor = response.json()["next_cursor"]
            if cursor is None:
                break
        assert seen == [edition, *chapters]

        same = await raw_client.get(url, headers={**actor.headers, "If-None-Match": etag})
        assert same.status_code == 304
        assert same.headers["etag"] == etag
        first = (await actor.get(url, params={"limit": 2})).json()

        # Editing one text changes the read: its ETag moves, and an old cursor is refused.
        text = (await actor.get(base + f"/entities/{chapters[0]}")).json()
        payload = next(
            p for i in text["information"] if i["type"] == "manuscript" for p in i["payloads"]
        )
        assert payload["id"] == payloads[0]
        edited = await raw_client.patch(
            base + f"/payloads/{payload['id']}",
            headers={**actor.headers, "If-Match": f'W/"{payload["updated_at"]}"'},
            json={"content": "Other words."},
        )
        assert edited.status_code == 200, edited.text
        changed = await raw_client.get(url, headers={**actor.headers, "If-None-Match": etag})
        assert changed.status_code == 200
        assert changed.headers["etag"] != etag
        assert changed.json()["items"][1]["texts"][0]["content"] == "Other words."
        stale = await actor.get(url, params={"limit": 2, "cursor": first["next_cursor"]})
        assert stale.status_code == 409, stale.text
        assert (await actor.get(url, params={"cursor": "not-a-cursor"})).status_code == 422
        assert (await actor.get(url, params={"limit": 501})).status_code == 422
        assert (await world.outsider.get(url)).status_code in {403, 404}
    finally:
        await world.clean_up()
