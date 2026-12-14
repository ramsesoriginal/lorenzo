"""Reads that once assumed one kind per entry (RFC 0059 slice S8, ADR 0563): an entry of several
kinds shows every kind it has, in `_KINDS` order, in a repository's browse and in a link preview,
and lists once in each of its kinds' lists."""

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup, make_actor
from _repository_fixtures import seed_every_content_table
from httpx import AsyncClient
from test_placement import entry
from test_story_sessions import world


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
