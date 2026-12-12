"""ADR 0556: an entry read says the way up to its work, so a page reads it in one round."""

import uuid

from _author_world import make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient


async def test_an_entry_says_the_way_up_to_its_work(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    try:
        author = world.author
        base = f"/tenants/{world.tenant_id}"
        writing = base + "/writing"
        made = await author.post(
            writing + "/books",
            json={"id": str(uuid.uuid4()), "first_edition_id": str(uuid.uuid4()), "name": "Tides"},
        )
        assert made.status_code == 201, made.text
        edition = made.json()["editions"][0]["id"]
        outer = (await author.post(writing + "/chapters", json={"name": "Ebb"})).json()["id"]
        inner = (await author.post(writing + "/chapters", json={"name": "Slack"})).json()["id"]
        scene = (await author.post(base + "/scenes", json={"name": "Shore"})).json()["id"]
        telling = await author.post(
            writing + "/tellings", json={"name": "Shore", "scene_id": scene}
        )
        assert telling.status_code == 201, telling.text
        told = telling.json()["id"]

        async def place(parent: str, child: str) -> None:
            current = await author.get(writing + f"/entries/{parent}")
            put = await raw_client.put(
                writing + f"/entries/{parent}/composition",
                headers={**author.headers, "If-Match": current.headers["etag"]},
                json={"elements": [child]},
            )
            assert put.status_code == 200, put.text

        await place(edition, outer)
        await place(outer, inner)
        await place(inner, told)

        read = (await author.get(writing + f"/entries/{told}")).json()
        assert [(x["id"], x["kind"]) for x in read["path"]] == [
            (edition, "edition"),
            (outer, "chapter"),
            (inner, "chapter"),
        ]
        assert [x["name"] for x in read["path"]][1:] == ["Ebb", "Slack"]
        assert read["parent_id"] == inner
        # The top of the work, and a part on its own, have none.
        assert (await author.get(writing + f"/entries/{edition}")).json()["path"] == []
        alone = (await author.post(writing + "/chapters", json={"name": "Alone"})).json()["id"]
        assert (await author.get(writing + f"/entries/{alone}")).json()["path"] == []
    finally:
        await world.clean_up()
