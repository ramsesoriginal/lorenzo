"""A cross-reference names a part by its id (ADR 0568, X1): the parser reads `[[#id]]`, nothing
stores it as a link, and an import or a copy that gives parts new ids names the new ones."""

import uuid

from _admin_db import admin_session_factory
from _author_world import World, make_world
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup
from httpx import AsyncClient
from sqlalchemy import select
from test_manuscript_imports import bring_in, export, place, write

from lorenzo_api.description_payloads import reference_values
from lorenzo_api.lorenzoscript import references, rename_parts
from lorenzo_api.models import ContentReference, Entity, Information, Payload, PayloadDescription

A = uuid.UUID("0b5e2f3a-6c1d-4e8f-9a7b-2c4d6e8f0a1b")
B = uuid.UUID("5d7e9f1a-3b2c-4d6e-8f0a-1b3c5d7e9f2a")


def test_a_cross_reference_names_its_new_part_and_nothing_else() -> None:
    new = uuid.uuid4()
    source = (
        f"See [[#{A}]], [[ #{A} | the confession ]], [[#{B}]] and `[[#{A}]]`; "
        f"[[#{str(A).upper()}]] is a name.\n"
    )
    renamed = rename_parts(source, {A: new})
    assert renamed == (
        f"See [[#{new}]], [[ #{new} | the confession ]], [[#{B}]] and `[[#{A}]]`; "
        f"[[#{str(A).upper()}]] is a name.\n"
    )
    assert references(renamed)[:2] == [
        {"kind": "part", "id": str(new)},
        {"kind": "part", "id": str(B)},
    ]
    # Only code names it: nothing to rename.
    quoted = f"`[[#{A}]]`"
    assert rename_parts(quoted, {A: new}) is quoted
    plain = "No references here."
    assert rename_parts(plain, {A: new}) is plain
    # Not a link: nothing is recorded for it (ADR 0110 records entity links).
    assert reference_values(f"[[#{A}]] and [[Ashfang]]") == [("entity", "", "ashfang")]


async def text_of(world: World, entity: str) -> str:
    async with admin_session_factory() as session:
        content = await session.scalar(
            select(PayloadDescription.content)
            .join(Payload, Payload.id == PayloadDescription.payload_id)
            .join(Information, Information.id == Payload.information_id)
            .where(Information.entity_id == uuid.UUID(entity), Information.type == "manuscript")
        )
        assert content is not None
        return content


async def test_an_import_and_a_copy_of_an_edition_name_their_own_parts(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "The Archive"})).json()
        edition = book["editions"][0]["id"]
        first, second = [
            (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("The confession", "The trial")
        ]
        scene = (await actor.post(base + "/scenes", json={"name": "The gate"})).json()["id"]
        await write(actor, base, first, "The Archivist talked.")
        outside = uuid.uuid4()
        text = (
            f"As admitted in Chapter [[#{first}]], at [[#{scene}|the gate]]; "
            f"[[#{outside}|a cut chapter]]."
        )
        await write(actor, base, second, text)
        await place(raw_client, actor, base, edition, [first, second])
        url = base + f"/writing/entries/{edition}/numbering"
        numbering = (await actor.get(url)).json()
        saved = await raw_client.put(
            url,
            headers={**actor.headers, "If-Match": numbering["version"]},
            json={**numbering["settings"], "enabled": True},
        )
        assert saved.status_code == 200, saved.text

        # The snapshot every export draws from holds each part's id, name and number.
        snapshot, archive = await export(raw_client, actor, base, edition)
        numbers = {e["id"]: e["number"] for e in snapshot["entries"]}
        assert numbers[first] == "1" and numbers[second] == "2"
        async with admin_session_factory() as session:
            kinds = set(
                await session.scalars(
                    select(ContentReference.kind).where(
                        ContentReference.tenant_id == world.tenant_id
                    )
                )
            )
        assert "part" not in kinds

        # An import names the parts it made; one it didn't make is kept as written.
        imported = await bring_in(raw_client, actor, base, archive)
        assert imported.status_code == 201, imported.text
        after, _ = await export(raw_client, actor, base, imported.json()["open_id"])
        by_name = {e["name"]: e["id"] for e in after["entries"]}
        written = await text_of(world, by_name["The trial"])
        assert written == (
            f"As admitted in Chapter [[#{by_name['The confession']}]], at [[#{scene}|the gate]]; "
            f"[[#{outside}|a cut chapter]]."
        )

        # A copied Edition's texts name the copy's parts.
        copy = await actor.post(
            base + "/writing/editions",
            json={"id": str(uuid.uuid4()), "name": "Second", "source_edition_id": edition},
        )
        assert copy.status_code == 201, copy.text
        copied, _ = await export(raw_client, actor, base, copy.json()["id"])
        by_name = {e["name"]: e["id"] for e in copied["entries"]}
        assert by_name["The confession"] != first
        assert f"[[#{by_name['The confession']}]]" in await text_of(world, by_name["The trial"])
        # The original is as it was.
        assert await text_of(world, second) == text
    finally:
        await world.clean_up()


async def test_a_repository_copy_names_its_own_parts(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    actor = world.author
    base = f"/tenants/{world.tenant_id}"
    copied_tenant = None
    try:
        book = (await actor.post(base + "/writing/books", json={"name": "The Archive"})).json()
        edition = book["editions"][0]["id"]
        first, second = [
            (await actor.post(base + "/writing/chapters", json={"name": name})).json()["id"]
            for name in ("The confession", "The trial")
        ]
        await write(actor, base, second, f"See Chapter [[#{first}]].")
        await place(raw_client, actor, base, edition, [first, second])
        copied_tenant = await world.owner.create_tenant("Copy of the archive")
        assert (await world.owner.put(base + f"/subscribers/{copied_tenant}")).status_code in {
            200,
            201,
        }
        assert (await world.owner.put(base + "/published")).status_code == 200
        copied = await world.owner.post(
            f"/tenants/{copied_tenant}/repositories/{world.tenant_id}/copy"
        )
        assert copied.status_code == 201, copied.text
        async with admin_session_factory() as session:
            ids = {
                e.name: str(e.id)
                for e in await session.scalars(
                    select(Entity).where(Entity.tenant_id == copied_tenant)
                )
            }
        assert ids["The confession"] != first
        assert await text_of(world, ids["The trial"]) == (
            f"See Chapter [[#{ids['The confession']}]]."
        )
    finally:
        if copied_tenant is not None:
            await cleanup([copied_tenant], [])
        await world.clean_up()
