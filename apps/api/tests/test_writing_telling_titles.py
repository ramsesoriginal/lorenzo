"""Whether a telling prints its name above its text where it is told (ADR 0552)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select

from lorenzo_api.models import RepositoryCopyLinkEntity


async def test_a_telling_shows_its_title_or_not(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    try:
        actor = world.author
        base = f"/tenants/{world.tenant_id}"
        scene = (await actor.post(base + "/scenes", json={"name": "The crossing"})).json()["id"]
        assert (
            await actor.post(
                base + f"/entities/{scene}/information",
                json={"type": "manuscript", "title": "Manuscript", "content": "The boat left."},
            )
        ).status_code == 201

        # Left out, a telling shows its title, as every telling did before.
        titled = await actor.post(
            base + "/writing/tellings", json={"name": "Titled", "scene_id": scene}
        )
        assert titled.status_code == 201, titled.text
        assert titled.json()["shows_title"] is True
        body = {"id": str(uuid.uuid4()), "name": "Untitled", "scene_id": scene}
        untitled = await actor.post(base + "/writing/tellings", json={**body, "shows_title": False})
        assert untitled.status_code == 201, untitled.text
        assert untitled.json()["shows_title"] is False
        # A retry is the same request; the same id with another setting is not.
        retried = await actor.post(base + "/writing/tellings", json={**body, "shows_title": False})
        assert retried.status_code == 200, retried.text
        assert (await actor.post(base + "/writing/tellings", json=body)).status_code == 409
        telling = untitled.json()["id"]

        # Every other kind shows its title.
        book = (await actor.post(base + "/writing/books", json={"name": "Journeys"})).json()
        edition = book["editions"][0]["id"]
        assert (await actor.get(base + f"/writing/entries/{edition}")).json()["shows_title"]

        url = base + f"/writing/tellings/{telling}/title"
        assert (await actor.put(url, json={"shows_title": True})).status_code == 428
        stale = await raw_client.put(
            url, headers={**actor.headers, "If-Match": 'W/"old"'}, json={"shows_title": True}
        )
        assert stale.status_code == 412, stale.text
        current = (await actor.get(base + f"/writing/entries/{telling}")).json()
        assert (await world.outsider.put(url, json={"shows_title": True})).status_code in {403, 404}
        shown = await raw_client.put(
            url,
            headers={**actor.headers, "If-Match": current["version"]},
            json={"shows_title": True},
        )
        assert shown.status_code == 200, shown.text
        assert shown.json()["shows_title"] is True
        assert shown.json()["version"] != current["version"]
        # The same setting again changes nothing, not even the version.
        again = await raw_client.put(
            url,
            headers={**actor.headers, "If-Match": shown.json()["version"]},
            json={"shows_title": True},
        )
        assert again.status_code == 200, again.text
        assert again.json()["version"] == shown.json()["version"]
        hidden = await raw_client.put(
            url,
            headers={**actor.headers, "If-Match": again.json()["version"]},
            json={"shows_title": False},
        )
        assert hidden.status_code == 200, hidden.text
        assert hidden.json()["shows_title"] is False
        not_a_telling = await raw_client.put(
            base + f"/writing/tellings/{edition}/title",
            headers={**actor.headers, "If-Match": "x"},
            json={"shows_title": False},
        )
        assert not_a_telling.status_code == 404, not_a_telling.text

        outline = (await actor.get(base + f"/writing/entries/{edition}")).json()
        placed = await raw_client.put(
            base + f"/writing/entries/{edition}/composition",
            headers={**actor.headers, "If-Match": outline["version"]},
            json={"elements": [telling, titled.json()["id"]]},
        )
        assert placed.status_code == 200, placed.text

        # Export says it, for the exporter and for a reviewer.
        exported = await actor.get(base + f"/writing/entries/{edition}/export")
        assert exported.status_code == 200, exported.text
        shows = {e["id"]: e["shows_title"] for e in exported.json()["entries"]}
        assert shows == {edition: True, telling: False, titled.json()["id"]: True}
        review = base + f"/writing/reviews/{edition}"
        assert (await actor.put(review + f"/reviewers/{world.outsider.user_id}")).status_code == 204
        reviewed = await world.outsider.get(review + "/export")
        assert reviewed.status_code == 200, reviewed.text
        assert {e["id"]: e["shows_title"] for e in reviewed.json()["entries"]} == shows
        read = await world.outsider.get(review)
        assert read.status_code == 200, read.text
        assert {e["id"]: e["shows_title"] for e in read.json()["entries"]} == shows

        # A copy of the Edition keeps it.
        clone = await actor.post(
            base + "/writing/editions", json={"name": "Revision", "source_edition_id": edition}
        )
        assert clone.status_code == 201, clone.text
        copies = [
            (await actor.get(base + f"/writing/entries/{e['id']}")).json()
            for e in clone.json()["elements"]
        ]
        assert [c["shows_title"] for c in copies] == [False, True]
    finally:
        await world.clean_up()


async def test_a_scene_extracted_without_its_title(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    try:
        actor = world.author
        base = f"/tenants/{world.tenant_id}"
        chapter = (await actor.post(base + "/writing/chapters", json={"name": "One"})).json()["id"]
        made = await actor.post(
            base + f"/entities/{chapter}/information",
            json={"type": "manuscript", "title": "Manuscript", "content": "The gate creaked."},
        )
        assert made.status_code == 201, made.text
        payload = made.json()["payloads"][0]["id"]
        current = (await actor.get(base + f"/writing/entries/{chapter}")).json()
        scene, telling, operation = [str(uuid.uuid4()) for _ in range(3)]
        url = base + f"/writing/entries/{chapter}/scene-extractions/{operation}"
        body = {
            "scene_id": scene,
            "telling_id": telling,
            "name": "The gate creaked.",
            "elements": [payload],
            "shows_title": False,
        }
        headers = {**actor.headers, "If-Match": current["version"]}
        response = await raw_client.post(url, headers=headers, json=body)
        assert response.status_code == 200, response.text
        assert (await raw_client.post(url, headers=headers, json=body)).status_code == 200
        changed = await raw_client.post(url, headers=headers, json={**body, "shows_title": True})
        assert changed.status_code == 409, changed.text
        read = (await actor.get(base + f"/writing/entries/{telling}")).json()
        assert read["shows_title"] is False
        assert [
            e["id"]
            for e in (await actor.get(base + f"/writing/entries/{chapter}")).json()["elements"]
        ] == [telling]
    finally:
        await world.clean_up()


async def test_copies_and_updates_carry_whether_a_title_shows(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        scene = (await owner.post(source + "/scenes", json={"name": "Scene"})).json()["id"]
        made = await owner.post(
            source + "/writing/tellings",
            json={"name": "Telling", "scene_id": scene, "shows_title": False},
        )
        assert made.status_code == 201, made.text
        telling = made.json()["id"]
        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text
        async with admin_session_factory() as session:
            local = str(
                await session.scalar(
                    select(RepositoryCopyLinkEntity.entity_id).where(
                        RepositoryCopyLinkEntity.tenant_id == target,
                        RepositoryCopyLinkEntity.source_id == uuid.UUID(telling),
                    )
                )
            )
        assert (await owner.get(base + f"/writing/entries/{local}")).json()["shows_title"] is False

        # Shown upstream, an update offers it, and taking it shows it here.
        current = (await owner.get(source + f"/writing/entries/{telling}")).json()
        shown = await raw_client.put(
            source + f"/writing/tellings/{telling}/title",
            headers={**owner.headers, "If-Match": current["version"]},
            json={"shows_title": True},
        )
        assert shown.status_code == 200, shown.text
        url = base + f"/writing/entries/{local}/repository-updates"
        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        choices = {row["id"]: "upstream" for row in comparison.json()["rows"] if row["selectable"]}
        assert f"{telling}:structure" in choices, comparison.json()["rows"]
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": choices},
        )
        assert accepted.status_code == 200, accepted.text
        assert (await owner.get(base + f"/writing/entries/{local}")).json()["shows_title"] is True
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)
