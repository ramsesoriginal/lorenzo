"""Connections and relationships combine (ADR 0559, RFC 0059 slice S5): either kind is given to an
existing entry through the kind route, or to a new one through `POST /entities`, with its two ends
in the body; an end of a relationship is never a relationship (ADR 0399); taking the kind away
leaves the rest of the entry; a combined entry widens no reach and keeps the both-ends rule; and a
source that adds or removes either kind after a copy reaches the library."""

import uuid
from typing import Any

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _release_world import release_world
from httpx import AsyncClient
from test_locations import place
from test_placement import entry
from test_relationships import everywhere, made
from test_repository_kind_updates import _apply, _local, _remove_kind
from test_story_sessions import world

from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.models import (
    Being,
    Connection,
    Entity,
    EntityAudience,
    Item,
    Membership,
    MembershipRole,
    Relationship,
    Tenant,
    User,
)


def _kinds(t: Any, identity: Any, kind: str) -> str:
    return f"/tenants/{t}/entities/{identity}/kinds/{kind}"


async def _get(model: Any, identity: Any) -> Any:
    async with admin_session_factory() as session:
        return await session.get(model, uuid.UUID(str(identity)))


async def test_an_entry_gains_a_connection_with_its_two_ends(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm = w.tenant_id, w.author
        a = await place(gm, t, "Ashford", is_public=True)
        b = await place(gm, t, "Dunmere", is_public=True)
        bridge = await place(gm, t, "Old bridge", is_public=True)
        url = _kinds(t, bridge["id"], "connection")
        # Without both ends the kind is refused.
        assert (await gm.put(url)).status_code == 422
        assert (await gm.put(url, json={"end_a": a["id"]})).status_code == 422
        assert (await gm.put(url, json={"end_a": a["id"], "end_b": a["id"]})).status_code == 422
        missing = await gm.put(url, json={"end_a": a["id"], "end_b": str(uuid.uuid4())})
        assert missing.status_code == 404
        # Ends are only for these two kinds.
        stray = await gm.put(
            _kinds(t, bridge["id"], "fact"), json={"end_a": a["id"], "end_b": b["id"]}
        )
        assert stray.status_code == 422
        gained = await gm.put(url, json={"end_a": a["id"], "end_b": b["id"], "one_way": True})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"location", "connection"}
        read = await gm.get(f"/tenants/{t}/connections/{bridge['id']}")
        assert read.status_code == 200, read.text
        assert (read.json()["end_a"]["id"], read.json()["end_b"]["id"]) == (a["id"], b["id"])
        assert read.json()["one_way"] is True
        # Again with the same ends: nothing changes.
        again = await gm.put(url, json={"end_a": a["id"], "end_b": b["id"], "one_way": True})
        assert again.status_code == 200
        # The location it also is still reads as one.
        assert (await gm.get(f"/tenants/{t}/locations/{bridge['id']}")).status_code == 200
        # An existing connection takes any other kind.
        assert (await gm.put(_kinds(t, bridge["id"], "item"))).status_code == 201
        # Taking the connection away leaves the rest, and the audience row stays.
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["kinds"]) == {"location", "item"}
        assert await _get(Connection, bridge["id"]) is None
        assert await _get(EntityAudience, bridge["id"]) is not None
    finally:
        await w.clean_up()


async def test_an_entry_gains_a_relationship_and_an_end_is_never_one(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm = w.tenant_id, w.author
        a = await place(gm, t, "Wren", is_public=True)
        b = await place(gm, t, "Rook", is_public=True)
        pact = await entry(gm, t, "Pact")
        url = _kinds(t, pact, "relationship")
        assert (await gm.put(url, json={"end_b": b["id"]})).status_code == 422
        # A relationship naming itself would rest on a relationship.
        assert (await gm.put(url, json={"end_a": str(pact), "end_b": b["id"]})).status_code == 422
        gained = await gm.put(url, json={"end_a": a["id"], "end_b": b["id"]})
        assert gained.status_code == 201, gained.text
        assert set(gained.json()["kinds"]) == {"item", "relationship"}
        tied = await gm.get(f"/tenants/{t}/relationships/{pact}")
        assert tied.status_code == 200, tied.text
        # An entry that is a relationship is no end of another.
        other = await entry(gm, t, "Grudge")
        refused = await gm.put(
            _kinds(t, other, "relationship"), json={"end_a": str(pact), "end_b": b["id"]}
        )
        assert refused.status_code == 422
        # And an entry that is an end of one does not become a relationship.
        end = await gm.put(
            _kinds(t, a["id"], "relationship"), json={"end_a": b["id"], "end_b": str(other)}
        )
        assert end.status_code == 422
        # A relationship that is also a connection.
        joined = await gm.put(
            _kinds(t, pact, "connection"), json={"end_a": a["id"], "end_b": b["id"]}
        )
        assert joined.status_code == 201, joined.text
        # Taking the relationship away leaves the item and the connection.
        gone = await gm.delete(url)
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["kinds"]) == {"item", "connection"}
        assert await _get(Relationship, pact) is None
        assert (await gm.get(f"/tenants/{t}/relationships/{pact}")).status_code == 404
    finally:
        await w.clean_up()


async def test_an_entry_is_made_a_connection_or_relationship_among_its_kinds(
    raw_client, fake_jwks_server
):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm = w.tenant_id, w.author
        a = await place(gm, t, "Ashford", is_public=True)
        b = await place(gm, t, "Dunmere", is_public=True)
        url = f"/tenants/{t}/entities"
        for kind in ("connection", "relationship"):
            bare = await gm.post(url, json={"name": "X", "kinds": ["item", kind]})
            assert bare.status_code == 422, kind
            made_ = await gm.post(
                url,
                json={
                    "name": f"Rope {kind}",
                    "kinds": ["item", kind],
                    "end_a": a["id"],
                    "end_b": b["id"],
                },
            )
            assert made_.status_code == 201, made_.text
            assert set(made_.json()["kinds"]) == {"item", kind}
            own = await gm.get(f"/tenants/{t}/{kind}s/{made_.json()['id']}")
            assert own.status_code == 200, own.text
        stray = await gm.post(
            url, json={"name": "X", "kinds": ["item"], "end_a": a["id"], "end_b": b["id"]}
        )
        assert stray.status_code == 422
    finally:
        await w.clean_up()


async def test_a_combined_relationship_is_read_only_with_both_ends(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm, player = w.tenant_id, w.author, w.outsider
        shown = await place(gm, t, "Open gate", is_public=True)
        closed = await place(gm, t, "Closed vault")
        await made(gm, t, shown["id"], closed["id"], "Plain", is_public=True)
        heirloom = await place(gm, t, "Heirloom", is_public=True)
        gained = await gm.put(
            _kinds(t, heirloom["id"], "relationship"),
            json={"end_a": shown["id"], "end_b": closed["id"]},
        )
        assert gained.status_code == 201, gained.text
        for read in (await everywhere(gm, t)).values():
            assert read == {"Plain", "Heirloom"}
        for read in (await everywhere(player, t)).values():
            assert read == set()
        assert (await player.get(f"/tenants/{t}/entities/{heirloom['id']}")).status_code == 404
        assert (await player.get(f"/tenants/{t}/locations/{heirloom['id']}")).status_code == 404
    finally:
        await w.clean_up()


async def test_a_connection_or_relationship_does_not_widen_reach_to_a_being_or_item() -> None:
    async with admin_session_factory() as session:
        tenant = Tenant()
        gm = User(authgear_subject_id=f"authgear|ends-{uuid.uuid4()}")
        session.add_all([tenant, gm])
        await session.flush()
        tenant_id, gm_id = tenant.id, gm.id
        session.add(Membership(tenant_id=tenant_id, user_id=gm_id, role=MembershipRole.AUTHOR))
        ids = []
        for name in ("A", "B", "Road", "Living road", "Bond", "Living bond", "Bond relic"):
            entity = Entity(tenant_id=tenant_id, name=name)
            session.add(entity)
            await session.flush()
            ids.append(entity.id)
        a, b, road, living_road, bond, living_bond, relic = ids
        for identity in (road, living_road):
            session.add(Connection(entity_id=identity, tenant_id=tenant_id, end_a=a, end_b=b))
        for identity in (bond, living_bond, relic):
            session.add(Relationship(entity_id=identity, tenant_id=tenant_id, end_a=a, end_b=b))
        session.add_all(
            [
                Being(entity_id=living_road, tenant_id=tenant_id),
                Being(entity_id=living_bond, tenant_id=tenant_id),
                Item(entity_id=relic, tenant_id=tenant_id),
            ]
        )
        await session.commit()

        vis = await resolve_information_visibility(session, user_id=gm_id, tenant_id=tenant_id)
        assert road in vis.gm_reachable_entity_ids
        assert bond in vis.gm_reachable_entity_ids
        assert living_road not in vis.gm_reachable_entity_ids
        assert living_bond not in vis.gm_reachable_entity_ids
        assert relic not in vis.gm_reachable_entity_ids
        assert relic in vis.author_entry_ids
        assert living_road not in vis.author_entry_ids

        await session.delete(await session.get_one(Tenant, tenant_id))
        await session.delete(await session.get_one(User, gm_id))
        await session.commit()


async def test_a_connection_and_a_relationship_added_upstream_reach_the_library(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w = await release_world(raw_client, fake_jwks_server, copied=True)
    try:
        longsword, dagger, orc = w.ids["Longsword"], w.ids["Dagger"], w.ids["Orc"]
        # Each alone, so the release may be published (the combined ones are slice S9's).
        gained = {longsword: ("connection", dagger, orc), dagger: ("relationship", orc, longsword)}
        for origin, (kind, end_a, end_b) in gained.items():
            await _remove_kind(w, origin, "item")
            added = await w.author.put(
                _kinds(w.repository, origin, kind),
                json={"end_a": str(end_a), "end_b": str(end_b)},
            )
            assert added.status_code == 201, added.text
        await w.publish(label="1.1", acknowledge_breaking=True)
        for origin, (kind, end_a, end_b) in gained.items():
            applied = await _apply(w, origin, confirm=True)
            assert applied.status_code == 200, applied.text
            assert applied.json()["not_applied"] == []
            local = await _local(w, origin)
            marker = await _get(Connection if kind == "connection" else Relationship, local)
            assert marker is not None, kind
            assert (marker.end_a, marker.end_b, marker.tenant_id) == (
                await _local(w, end_a),
                await _local(w, end_b),
                w.table,
            )
            assert await _get(Item, local) is None

        for origin, (kind, _, _) in gained.items():
            await _remove_kind(w, origin, kind)
        await w.publish(label="1.2", acknowledge_breaking=True)
        for origin in gained:
            applied = await _apply(w, origin, confirm=True)
            assert applied.status_code == 200, applied.text
            assert applied.json()["not_applied"] == []
            local = await _local(w, origin)
            assert await _get(Connection, local) is None
            assert await _get(Relationship, local) is None
            assert await _get(Entity, local) is not None
    finally:
        await w.done()
