"""Reach follows the kinds (ADR 0562), and a restricted physical entry is hidden whole (ADR 0561):
an event-managing GM and an Author reach a mixed entry only as far as its strictest kind allows,
and a reader outside a physical entry's audience sees neither it, nor what it holds, nor its
share of what its container weighs."""

import uuid

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _repository_actors import Actor, cleanup, make_actor
from conftest import delete_tenant, make_being, make_campaign, make_tenant
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from test_api_computed_stats import _sheet

from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.models import (
    Being,
    Containment,
    Entity,
    EntityAudience,
    EntityKnowledge,
    EntityPrototype,
    EntityStat,
    Fact,
    GroupMember,
    Item,
    ItemInstance,
    Location,
    Membership,
    MembershipRole,
    Player,
    StatValueType,
    StoryEvent,
    Tenant,
    User,
)


async def _entry(session: AsyncSession, tenant_id: uuid.UUID, name: str, *kinds: type) -> uuid.UUID:
    entity = Entity(tenant_id=tenant_id, name=name)
    session.add(entity)
    await session.flush()
    for kind in kinds:
        session.add(kind(entity_id=entity.id, tenant_id=tenant_id))
    await session.flush()
    return entity.id


# --- ADR 0562 ---------------------------------------------------------------------------------


async def test_a_location_marker_does_not_widen_an_event_managers_reach_to_a_being() -> None:
    """An Author manages events (ADR 0316) and holds no campaign, so nothing else widens their
    reach: a plain Location is reached through its marker, a being or an item that is also a
    Location is not (an item stays in the Author's own catalog reach)."""
    async with admin_session_factory() as session:
        tenant = Tenant()
        gm = User(authgear_subject_id=f"authgear|reach-{uuid.uuid4()}")
        session.add_all([tenant, gm])
        await session.flush()
        tenant_id, gm_id = tenant.id, gm.id
        session.add(Membership(tenant_id=tenant_id, user_id=gm_id, role=MembershipRole.AUTHOR))
        place = await _entry(session, tenant_id, "Harbour", Location)
        dweller = await _entry(session, tenant_id, "Living hill", Being, Location)
        relic = await _entry(session, tenant_id, "Standing stone", Item, Location)
        await session.commit()

        vis = await resolve_information_visibility(session, user_id=gm_id, tenant_id=tenant_id)
        assert place in vis.gm_reachable_entity_ids
        assert dweller not in vis.gm_reachable_entity_ids
        assert relic not in vis.gm_reachable_entity_ids
        assert relic in vis.author_entry_ids
        assert dweller not in vis.author_entry_ids

        await session.delete(await session.get_one(Tenant, tenant_id))
        await session.delete(await session.get_one(User, gm_id))
        await session.commit()


async def test_an_author_does_not_change_an_entry_that_is_also_a_being(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    tenant_id = await make_tenant(test_user_id)
    async with admin_session_factory() as session:
        beast = await _entry(session, tenant_id, "Mimic", Item, Being)
        plain = await _entry(session, tenant_id, "Wolf", Being)
        place = await _entry(session, tenant_id, "Wayshrine", Item, Location)
        (await session.get_one(Membership, (tenant_id, test_user_id))).role = MembershipRole.AUTHOR
        await session.commit()
    url = f"/tenants/{tenant_id}/entities"
    for entry in (beast, plain):
        renamed = await client.patch(f"{url}/{entry}", json={"name": "Renamed"})
        assert renamed.status_code == 403, renamed.text
        assert (await client.delete(f"{url}/{entry}")).status_code == 403
    renamed = await client.patch(f"{url}/{place}", json={"name": "Old shrine"})
    assert renamed.status_code == 200, renamed.text
    await delete_tenant(tenant_id)


# --- ADR 0561 ---------------------------------------------------------------------------------


async def _gm_put(gm: Actor, url: str, body: dict) -> None:
    response = await gm.put(url, json=body)
    assert response.status_code == 200, response.text


async def _hidden_pouch(
    raw_client: AsyncClient, jwks: FakeJwksServer
) -> tuple[Actor, Actor, Actor, uuid.UUID, dict[str, uuid.UUID]]:
    """A Backpack (2) holding a Rope (1) and a Pouch (1) with 3 Coins (1 each): 7 in all. The Pouch
    is also a fact only the inside player knows."""
    gm = await make_actor(raw_client, jwks, "gm")
    inside = await make_actor(raw_client, jwks, "inside", roles=())
    outside = await make_actor(raw_client, jwks, "outside", roles=())
    tenant_id = await gm.create_tenant("Hidden pouches", kind="play")
    sheet = await _sheet(
        tenant_id,
        own_weight=StatValueType.INT,
        contents_weight=StatValueType.INT,
        weight=StatValueType.INT,
    )
    async with admin_session_factory() as session:
        gear = await _entry(session, tenant_id, "Gear", Item)
        await session.commit()
    await _gm_put(
        gm,
        sheet.formula_url(gear, "contents_weight"),
        {"kind": "contents", "source_stat_definition_id": str(sheet["weight"])},
    )
    await _gm_put(
        gm,
        sheet.formula_url(gear, "weight"),
        {
            "kind": "sum",
            "terms": [
                {"stat_definition_id": str(sheet["own_weight"])},
                {"stat_definition_id": str(sheet["contents_weight"])},
            ],
        },
    )
    ids: dict[str, uuid.UUID] = {}
    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=tenant_id)
        seats = {}
        for actor in (inside, outside):
            player = Player(tenant_id=tenant_id, campaign_id=campaign.id, user_id=actor.user_id)
            session.add(player)
            await session.flush()
            seats[actor.user_id] = player.id
        for name, weight, parent, quantity in (
            ("backpack", 2, None, 1),
            ("rope", 1, "backpack", 1),
            ("pouch", 1, "backpack", 1),
            ("coins", 1, "pouch", 3),
        ):
            ids[name] = await _entry(session, tenant_id, name.title(), ItemInstance)
            session.add(
                EntityPrototype(entity_id=ids[name], prototype_id=gear, tenant_id=tenant_id)
            )
            session.add(
                EntityStat(
                    entity_id=ids[name],
                    stat_definition_id=sheet["own_weight"],
                    tenant_id=tenant_id,
                    value_int=weight,
                )
            )
            if parent is not None:
                session.add(
                    Containment(
                        child_entity_id=ids[name],
                        parent_entity_id=ids[parent],
                        tenant_id=tenant_id,
                        quantity=quantity,
                    )
                )
        session.add(Fact(entity_id=ids["pouch"], tenant_id=tenant_id))
        session.add(EntityAudience(entity_id=ids["pouch"], tenant_id=tenant_id, is_public=False))
        session.add(
            EntityKnowledge(
                tenant_id=tenant_id, entity_id=ids["pouch"], knower_player_id=seats[inside.user_id]
            )
        )
        await session.commit()
    return gm, inside, outside, tenant_id, ids


async def test_a_hidden_entry_is_not_in_its_container_nor_in_its_weight(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    gm, inside, outside, tenant_id, ids = await _hidden_pouch(raw_client, fake_jwks_server)
    base = f"/tenants/{tenant_id}/item-instances"
    try:
        for reader, sees in ((gm, True), (inside, True), (outside, False)):
            entry = await reader.get(f"/tenants/{tenant_id}/entities/{ids['backpack']}")
            assert entry.status_code == 200, entry.text
            stats = {s["name"]: s["value"] for s in entry.json()["stats"]}
            assert stats["weight"] == (7 if sees else 3), stats
            children = {c["id"] for c in entry.json()["children"]}
            assert (str(ids["pouch"]) in children) is sees

            one = await reader.get(f"{base}/{ids['backpack']}")
            assert one.json()["weight"] == (7 if sees else 3)
            direct = await reader.get(base, params={"container_id": str(ids["backpack"])})
            listed = {i["entity_id"] for i in direct.json()["items"]}
            assert (str(ids["pouch"]) in listed) is sees
            deep = await reader.get(
                base, params={"container_id": str(ids["backpack"]), "recursive": "true"}
            )
            listed = {i["entity_id"] for i in deep.json()["items"]}
            assert str(ids["rope"]) in listed
            assert (str(ids["pouch"]) in listed) is sees
            assert (str(ids["coins"]) in listed) is sees
            everything = await reader.get(base, params={"size": 100})
            weights = {i["title"]: i["weight"] for i in everything.json()["items"]}
            assert weights["Backpack"] == (7 if sees else 3)
    finally:
        await cleanup([tenant_id], [gm, inside, outside])


async def test_a_hidden_being_is_not_listed_among_its_groups_members(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    gm = await make_actor(raw_client, fake_jwks_server, "gm")
    outside = await make_actor(raw_client, fake_jwks_server, "outside", roles=())
    tenant_id = await gm.create_tenant("Hidden members", kind="play")
    try:
        async with admin_session_factory() as session:
            campaign = await make_campaign(session, tenant_id=tenant_id)
            session.add(
                Player(tenant_id=tenant_id, campaign_id=campaign.id, user_id=outside.user_id)
            )
            party = (await make_being(session, tenant_id=tenant_id, name="Party")).entity_id
            known = (await make_being(session, tenant_id=tenant_id, name="Known")).entity_id
            spy = await _entry(session, tenant_id, "Spy", Being, Fact)
            session.add(EntityAudience(entity_id=spy, tenant_id=tenant_id, is_public=False))
            for member in (known, spy):
                session.add(
                    GroupMember(
                        group_entity_id=party, character_entity_id=member, tenant_id=tenant_id
                    )
                )
            await session.commit()
        url = f"/tenants/{tenant_id}/groups/{party}/members"
        for reader, sees in ((gm, True), (outside, False)):
            members = await reader.get(url)
            assert members.status_code == 200, members.text
            ids = {m["id"] for m in members.json()}
            assert str(known) in ids
            assert (str(spy) in ids) is sees
    finally:
        await cleanup([tenant_id], [gm, outside])


async def test_a_fact_or_event_marker_does_not_widen_an_event_managers_reach_to_a_being() -> None:
    """The Fact and Event markers follow the same rule as the Location marker: on an entry that is
    also a being or an item they add nothing to an event manager's reach."""
    async with admin_session_factory() as session:
        tenant = Tenant()
        gm = User(authgear_subject_id=f"authgear|reach-{uuid.uuid4()}")
        session.add_all([tenant, gm])
        await session.flush()
        tenant_id, gm_id = tenant.id, gm.id
        session.add(Membership(tenant_id=tenant_id, user_id=gm_id, role=MembershipRole.AUTHOR))
        rumour = await _entry(session, tenant_id, "Rumour", Fact)
        battle = await _entry(session, tenant_id, "Battle", StoryEvent)
        witness = await _entry(session, tenant_id, "Witness", Being, Fact)
        omen = await _entry(session, tenant_id, "Omen", Item, StoryEvent)
        await session.commit()

        vis = await resolve_information_visibility(session, user_id=gm_id, tenant_id=tenant_id)
        assert rumour in vis.gm_reachable_entity_ids
        assert battle in vis.gm_reachable_entity_ids
        assert witness not in vis.gm_reachable_entity_ids
        assert omen not in vis.gm_reachable_entity_ids

        await session.delete(await session.get_one(Tenant, tenant_id))
        await session.delete(await session.get_one(User, gm_id))
        await session.commit()
