"""Reads that once assumed one kind per entry (RFC 0059 slice S8, ADR 0563): an entry of several
kinds shows every kind it has, in `_KINDS` order, in a repository's browse and in a link preview,
and lists once in each of its kinds' lists."""

import uuid

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup, make_actor
from _repository_fixtures import seed_every_content_table
from conftest import delete_tenant, make_campaign, make_tenant
from httpx import AsyncClient
from test_placement import entry
from test_story_sessions import world

from lorenzo_api.features import manages_holder
from lorenzo_api.models import CampaignGm, EntityAudience, ItemInstance, Tenant


async def test_a_repository_browse_names_every_kind_of_an_entry(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    author = await make_actor(raw_client, fake_jwks_server, "author")
    gm = await make_actor(raw_client, fake_jwks_server, "gm")
    faerun = await author.create_tenant("Faerun", kind="repository")
    table = await gm.create_tenant("My Table")
    async with admin_session_factory() as session:
        await seed_every_content_table(session, faerun)
        await session.commit()
    try:
        assert (await author.put(f"/tenants/{faerun}/subscribers/{table}")).status_code == 201
        published = await author.put(f"/tenants/{faerun}/published")
        assert published.status_code == 200, published.text
        listed = await gm.get(f"/tenants/{table}/repositories/{faerun}/entities")
        assert listed.status_code == 200, listed.text
        by_name = {e["name"]: e for e in listed.json()["items"]}
        assert by_name["Fixture calendar"]["kinds"] == ["calendar"]
        assert by_name["Fixture place"]["kinds"] == ["location"]
        assert by_name["Fixture map"]["kinds"] == ["map"]
        assert by_name["Fixture feature"]["kinds"] == ["feature"]
        assert by_name["Book"]["kinds"] == ["book"]
        assert by_name["Elminster"]["kinds"] == ["being", "character"]
    finally:
        await cleanup([table, faerun], [author, gm])


async def test_a_preview_carries_every_kind_in_kinds_order(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm = w.tenant_id, w.owner
        tome = await entry(gm, t, "Tome")
        assert (await gm.put(f"/tenants/{t}/entities/{tome}/kinds/book")).status_code == 201
        preview = await gm.get(f"/tenants/{t}/entities/{tome}/preview")
        assert preview.status_code == 200, preview.text
        assert preview.json()["kinds"] == ["item", "book"]
        # One card shape, the most specific one it has a template for.
        assert preview.json()["template"] == "item"
        detail = await gm.get(f"/tenants/{t}/entities/{tome}")
        assert detail.json()["kinds"] == ["item", "book"]
    finally:
        await w.clean_up()


async def test_an_entry_of_several_kinds_lists_once_in_each(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm = w.tenant_id, w.owner
        both = await entry(gm, t, "Ring of the Wanderer", kinds=("item", "being"))
        listed = await gm.get(f"/tenants/{t}/entities", params={"kind": ["item", "being"]})
        assert listed.status_code == 200, listed.text
        rows = [e for e in listed.json()["items"] if e["id"] == both]
        assert len(rows) == 1
        assert rows[0]["kinds"] == ["item", "being"]
        for kind in ("item", "being"):
            one = await gm.get(f"/tenants/{t}/entities", params={"kind": kind})
            assert [e["kinds"] for e in one.json()["items"] if e["id"] == both] == [
                ["item", "being"]
            ]
    finally:
        await w.clean_up()


async def test_a_being_that_is_an_item_instance_is_managed_as_either(raw_client, fake_jwks_server):
    """An entry that is both a being and an item instance has the managers of both (RFC 0059):
    a GM in the tenant manages an item instance nobody owns, even when it is also a being that
    plays in none of their campaigns."""
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, owner = w.tenant_id, w.owner
        mimic = await entry(owner, t, "Mimic", kinds=("being",))
        async with admin_session_factory() as session:
            session.add(ItemInstance(entity_id=uuid.UUID(mimic), tenant_id=t))
            # A GM of a campaign the being plays in none of, and no member of the tenant.
            other = await make_campaign(session, tenant_id=t)
            session.add(CampaignGm(tenant_id=t, campaign_id=other.id, user_id=w.outsider.user_id))
            # Beings in no campaign are not shared with GMs here (ADR 0151).
            (await session.get(Tenant, t)).npcs_shared_with_gms = False
            await session.commit()
            for kind in ("being", "item_instance"):
                assert await manages_holder(
                    session,
                    tenant_id=t,
                    user_id=w.outsider.user_id,
                    holder_id=uuid.UUID(mimic),
                    kind=kind,
                ), kind
    finally:
        await w.clean_up()


async def test_the_detail_names_what_an_appearance_and_an_edition_rest_on(client, test_user_id):
    """`GET /entities/{id}` names the Scene a Scene appearance shows and the Book an Edition is of
    (RFC 0059 slice S8), so a client reads every kind's data, also beside another kind."""
    t = await make_tenant(test_user_id)
    gm = client
    try:
        scene = await entry(gm, t, "Ambush", ("scene",))
        visit = await entry(gm, t, "The ambush, again")
        put = await gm.put(
            f"/tenants/{t}/entities/{visit}/kinds/scene_appearance", json={"scene_id": scene}
        )
        assert put.status_code == 201, put.text
        first = await entry(gm, t, "First book", ("book",))
        tome = await entry(gm, t, "Tome", ("book",))
        put = await gm.put(f"/tenants/{t}/entities/{tome}/kinds/edition", json={"book_id": first})
        assert put.status_code == 201, put.text

        detail = (await gm.get(f"/tenants/{t}/entities/{visit}")).json()
        assert detail["appearance_scene_id"] == scene
        assert detail["edition_book_id"] is None
        detail = (await gm.get(f"/tenants/{t}/entities/{tome}")).json()
        assert detail["kinds"] == ["book", "edition"]
        assert detail["edition_book_id"] == first
        assert detail["appearance_scene_id"] is None
    finally:
        await delete_tenant(t)


async def test_the_detail_hides_a_scene_or_book_the_reader_does_not_see(
    raw_client, fake_jwks_server
):
    """A reader who sees the entry but not its Scene or its Edition's Book reads the entry with
    `appearance_scene_id` and `edition_book_id` null; the GM reads both."""
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm, player = w.tenant_id, w.owner, w.outsider
        scene = await entry(gm, t, "Secret ambush", ("scene",))
        book = await entry(gm, t, "Secret book", ("book",))
        visit = await entry(gm, t, "The ambush, again")
        put = await gm.put(
            f"/tenants/{t}/entities/{visit}/kinds/scene_appearance", json={"scene_id": scene}
        )
        assert put.status_code == 201, put.text
        tome = await entry(gm, t, "Tome", ("book",))
        put = await gm.put(f"/tenants/{t}/entities/{tome}/kinds/edition", json={"book_id": book})
        assert put.status_code == 201, put.text
        async with admin_session_factory() as session:
            for shown, public in ((visit, True), (tome, True), (scene, False), (book, False)):
                audience = await session.get(EntityAudience, uuid.UUID(shown))
                if audience is None:
                    session.add(
                        EntityAudience(entity_id=uuid.UUID(shown), tenant_id=t, is_public=public)
                    )
                else:
                    audience.is_public = public
            await session.commit()

        assert (await player.get(f"/tenants/{t}/entities/{scene}")).status_code == 404
        seen = await player.get(f"/tenants/{t}/entities/{visit}")
        assert seen.status_code == 200, seen.text
        assert "scene_appearance" in seen.json()["kinds"]
        assert seen.json()["appearance_scene_id"] is None
        seen = await player.get(f"/tenants/{t}/entities/{tome}")
        assert seen.status_code == 200, seen.text
        assert seen.json()["edition_book_id"] is None
        assert (await gm.get(f"/tenants/{t}/entities/{visit}")).json()[
            "appearance_scene_id"
        ] == scene
        assert (await gm.get(f"/tenants/{t}/entities/{tome}")).json()["edition_book_id"] == book
    finally:
        await w.clean_up()
