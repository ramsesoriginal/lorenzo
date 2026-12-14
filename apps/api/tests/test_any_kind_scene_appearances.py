"""A scene appearance's session is optional (ADR 0563, RFC 0059 slice S7): a Scene may appear
without a Session. The kind route and `POST /entities` give an entry the kind with its `scene_id`,
and the appearance has no session; one made in a Session's outline keeps its session and stays
play. A repository holds a scene appearance without a session, and a copy carries it with its Scene
and still without a session."""

import uuid
from typing import Any

import pytest
from _admin_db import admin_session_factory
from _author_world import _NO_PLATFORM_ROLES, add_member
from _fake_jwks import FakeJwksServer
from _kind_round_trip import _scene
from _repository_actors import cleanup, make_actor
from conftest import delete_tenant, make_tenant
from httpx import AsyncClient
from sqlalchemy import select
from test_placement import entry
from test_story_sessions import make_session, world

from lorenzo_api import entity_kinds
from lorenzo_api.models import Entity, EntityAudience, Scene, SceneAppearance
from lorenzo_api.routers.entities import _KINDS
from lorenzo_api.schemas.entities import KIND_ORDER
from lorenzo_api.session_access import planning_entry, session_scope


def _kinds(t: Any, identity: Any, kind: str) -> str:
    return f"/tenants/{t}/entities/{identity}/kinds/{kind}"


async def _get(model: Any, identity: Any) -> Any:
    async with admin_session_factory() as session:
        return await session.get(model, uuid.UUID(str(identity)))


async def test_an_entry_gains_a_scene_appearance_without_a_session(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        scene = await entry(gm, t, "Ambush", ("scene",))
        other = await entry(gm, t, "Not a scene")
        visit = await entry(gm, t, "The ambush, again")
        url = _kinds(t, visit, "scene_appearance")
        # The Scene is needed, and must be a Scene the writer sees.
        assert (await gm.put(url)).status_code == 422
        assert (await gm.put(url, json={"scene_id": str(uuid.uuid4())})).status_code == 404
        assert (await gm.put(url, json={"scene_id": other})).status_code == 404
        # A scene_id is stray on a kind that takes none.
        assert (await gm.put(_kinds(t, visit, "fact"), json={"scene_id": scene})).status_code == 422
        gained = await gm.put(url, json={"scene_id": scene})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "scene_appearance"}
        row = await _get(SceneAppearance, visit)
        assert row.session_entity_id is None
        assert str(row.scene_entity_id) == scene
        assert (row.position, row.play_status, row.played_position) == (0, "planned", None)
        # It had no audience row, and keeps being open (ADR 0561).
        audience = await _get(EntityAudience, visit)
        assert audience is not None and audience.is_public
        # One it has stays as it is.
        assert (await gm.put(url, json={"scene_id": scene})).status_code == 200
        # Its Scene stays while it appears.
        assert (await gm.delete(_kinds(t, scene, "scene"))).status_code == 409
        # Without a session it is no play: it takes another kind, and gives the kind back.
        fact = await gm.put(_kinds(t, visit, "fact"))
        assert fact.status_code == 201, fact.text
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["kinds"]) == {"item", "fact"}
        assert await _get(SceneAppearance, visit) is None
    finally:
        await delete_tenant(t)


async def test_a_new_entry_is_a_scene_appearance_without_a_session(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        url = f"/tenants/{t}/entities"
        scene = await entry(gm, t, "Ambush", ("scene",))
        bare = await gm.post(url, json={"name": "X", "kinds": ["scene_appearance"]})
        assert bare.status_code == 422
        made = await gm.post(
            url, json={"name": "Ambush, told", "kinds": ["scene_appearance"], "scene_id": scene}
        )
        assert made.status_code == 201, made.text
        assert made.json()["kinds"] == ["scene_appearance"]
        appearance = made.json()["id"]
        row = await _get(SceneAppearance, appearance)
        assert row.session_entity_id is None and str(row.scene_entity_id) == scene
        # Alone it starts restricted, as one made in a Session's outline does.
        assert (await _get(EntityAudience, appearance)).is_public is False
        both = await gm.post(
            url, json={"name": "Both", "kinds": ["fact", "scene_appearance"], "scene_id": scene}
        )
        assert both.status_code == 201, both.text
        assert set(both.json()["kinds"]) == {"fact", "scene_appearance"}
        # It is no planning entry, and no session hides it.
        async with admin_session_factory() as session:
            assert not await planning_entry(session, uuid.UUID(str(t)), uuid.UUID(appearance))
            scope = await session_scope(session, uuid.UUID(str(t)), uuid.UUID(str(test_user_id)))
            assert uuid.UUID(appearance) not in scope.entries
        # It is deleted as any entry is.
        assert (await gm.delete(f"{url}/{appearance}")).status_code == 204
        assert await _get(SceneAppearance, appearance) is None
    finally:
        await delete_tenant(t)


async def test_an_appearance_in_a_session_keeps_its_session(raw_client, fake_jwks_server):
    w, campaign, _ = await world(raw_client, fake_jwks_server)
    try:
        t = w.tenant_id
        sid = await make_session(w, campaign)
        scene = await w.author.post(f"/tenants/{t}/scenes", json={"name": "Wreck"})
        assert scene.status_code == 201, scene.text
        scene_id = scene.json()["id"]
        base = f"/tenants/{t}/sessions/{sid}"
        current = await w.author.get(base)
        made = await w.author.client.post(
            base + "/scenes",
            headers={**w.author.headers, "If-Match": current.headers["etag"]},
            json={"id": str(uuid.uuid4()), "scene_entity_id": scene_id},
        )
        assert made.status_code == 201, made.text
        played = made.json()["scenes"][-1]["id"]
        assert str((await _get(SceneAppearance, played)).session_entity_id) == sid
        # One without a session is not in the Session's outline.
        # An Author does not reach a scene appearance (ADR 0562); the Owner makes one.
        loose = await w.owner.post(
            f"/tenants/{t}/entities",
            json={"name": "Loose", "kinds": ["scene_appearance"], "scene_id": scene_id},
        )
        assert loose.status_code == 201, loose.text
        outline = await w.author.get(base)
        assert [s["id"] for s in outline.json()["scenes"]] == [played]
        # One in a Session is play: it takes no other kind, and keeps its own.
        assert (await w.owner.put(_kinds(t, played, "fact"))).status_code == 422
        assert (await w.owner.delete(_kinds(t, played, "scene_appearance"))).status_code == 409
        assert (await w.owner.delete(f"/tenants/{t}/entities/{played}")).status_code == 409
    finally:
        await w.clean_up()


async def test_a_repository_scene_appearance_is_copied_without_a_session(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Publishing it waits for the gate of slice S9; the copy itself is what is proved here.
    monkeypatch.setattr(
        entity_kinds,
        "PUBLISHABLE_KIND_COMBINATIONS",
        entity_kinds.PUBLISHABLE_KIND_COMBINATIONS | {("scene_appearance",)},
    )
    scene = await _scene(raw_client, fake_jwks_server, ("scene_appearance",), bridge=False)
    try:
        async with admin_session_factory() as session:
            local = (
                await session.scalars(
                    select(Entity.id).where(Entity.tenant_id == scene.table, Entity.name == "Alpha")
                )
            ).one()
            row = await session.get_one(SceneAppearance, local)
            assert row.tenant_id == scene.table and row.session_entity_id is None
            local_scene = await session.get_one(Scene, row.scene_entity_id)
            assert local_scene.tenant_id == scene.table
    finally:
        await cleanup(scene.tenants, [scene.author, scene.gm])


def test_kinds_have_one_order_the_order_of_the_kind_list() -> None:
    assert tuple(kind for kind, _ in _KINDS) == KIND_ORDER


async def test_an_entry_reads_its_kinds_in_that_order(client, test_user_id):
    t = await make_tenant(test_user_id)
    gm = client
    try:
        scene = await entry(gm, t, "Ambush", ("scene",))
        made = await gm.post(
            f"/tenants/{t}/entities",
            json={
                "name": "Many",
                "kinds": ["location", "scene_appearance", "fact", "item"],
                "scene_id": scene,
            },
        )
        assert made.status_code == 201, made.text
        expected = ["item", "fact", "scene_appearance", "location"]
        assert made.json()["kinds"] == expected
        read = await gm.get(f"/tenants/{t}/entities/{made.json()['id']}")
        assert read.json()["kinds"] == expected
        listed = await gm.get(f"/tenants/{t}/entities", params={"q": "Many"})
        assert listed.json()["items"][0]["kinds"] == expected
    finally:
        await delete_tenant(t)


async def test_an_author_reaches_an_appearance_without_a_session(raw_client, fake_jwks_server):
    w, campaign, _ = await world(raw_client, fake_jwks_server)
    try:
        t = w.tenant_id
        # An Author who is no GM: a session's managers write its appearances by that standing.
        author = await make_actor(raw_client, fake_jwks_server, "writer", roles=_NO_PLATFORM_ROLES)
        await add_member(w.owner, t, author, "author")
        scene = await w.owner.post(
            f"/tenants/{t}/scenes", json={"name": "Wreck", "is_public": True}
        )
        assert scene.status_code == 201, scene.text
        scene_id = scene.json()["id"]
        # An Author makes one with the kind route and with POST /entities, and changes it.
        made = await author.post(
            f"/tenants/{t}/entities",
            json={"name": "Loose", "kinds": ["scene_appearance"], "scene_id": scene_id},
        )
        assert made.status_code == 201, made.text
        loose = made.json()["id"]
        renamed = await author.patch(f"/tenants/{t}/entities/{loose}", json={"name": "Looser"})
        assert renamed.status_code == 200, renamed.text
        bare = await author.post(f"/tenants/{t}/entities", json={"name": "Bare", "kinds": ["fact"]})
        assert bare.status_code == 201, bare.text
        gained = await author.put(
            _kinds(t, bare.json()["id"], "scene_appearance"), json={"scene_id": scene_id}
        )
        assert gained.status_code == 201, gained.text
        # One in a Session stays out of an Author's reach.
        sid = await make_session(w, campaign)
        base = f"/tenants/{t}/sessions/{sid}"
        current = await w.author.get(base)
        played = await w.author.client.post(
            base + "/scenes",
            headers={**w.author.headers, "If-Match": current.headers["etag"]},
            json={"id": str(uuid.uuid4()), "scene_entity_id": scene_id},
        )
        assert played.status_code == 201, played.text
        appearance = played.json()["scenes"][-1]["id"]
        touched = await author.patch(f"/tenants/{t}/entities/{appearance}", json={"name": "Mine"})
        assert touched.status_code in (403, 404), touched.text
    finally:
        await w.clean_up()


async def test_an_author_gives_an_entry_a_scene(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t = w.tenant_id
        author = await make_actor(raw_client, fake_jwks_server, "writer", roles=_NO_PLATFORM_ROLES)
        await add_member(w.owner, t, author, "author")
        made = await author.post(
            f"/tenants/{t}/entities", json={"name": "Ambush", "kinds": ["scene"]}
        )
        assert made.status_code == 201, made.text
        bare = await author.post(f"/tenants/{t}/entities", json={"name": "Lore", "kinds": ["fact"]})
        assert bare.status_code == 201, bare.text
        gained = await author.put(_kinds(t, bare.json()["id"], "scene"))
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"fact", "scene"}
    finally:
        await w.clean_up()
