"""An item whose entry has a restricted audience (it is also a fact) is read like any other entry
with one: a player outside the audience does not find it, nor an instance made from it."""

import uuid

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _repository_actors import Actor, cleanup, make_actor
from conftest import make_campaign
from httpx import AsyncClient

from lorenzo_api.models import EntityAudience, EntityKnowledge, Fact, Player


async def _restricted_item(
    raw_client: AsyncClient, jwks: FakeJwksServer
) -> tuple[Actor, Actor, Actor, uuid.UUID, uuid.UUID, uuid.UUID]:
    """A play tenant with a GM, a player inside the audience and one outside, an item that is
    also a fact known only to the first player, and an unowned instance of it."""
    gm = await make_actor(raw_client, jwks, "gm")
    inside = await make_actor(raw_client, jwks, "inside", roles=())
    outside = await make_actor(raw_client, jwks, "outside", roles=())
    tenant = await gm.create_tenant("Restricted items", kind="play")
    response = await gm.post(
        f"/tenants/{tenant}/items", json={"name": "Cursed Ring", "in_public_catalog": True}
    )
    assert response.status_code == 201, response.text
    item = uuid.UUID(response.json()["entity_id"])
    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=tenant)
        seats = {}
        for actor in (inside, outside):
            player = Player(tenant_id=tenant, campaign_id=campaign.id, user_id=actor.user_id)
            session.add(player)
            await session.flush()
            seats[actor.user_id] = player.id
        session.add(Fact(entity_id=item, tenant_id=tenant))
        session.add(EntityAudience(entity_id=item, tenant_id=tenant, is_public=False))
        session.add(
            EntityKnowledge(
                tenant_id=tenant, entity_id=item, knower_player_id=seats[inside.user_id]
            )
        )
        await session.commit()
    response = await gm.post(f"/tenants/{tenant}/item-instances", json={"prototype_id": str(item)})
    assert response.status_code == 201, response.text
    instance = uuid.UUID(response.json()["entity_id"])
    return gm, inside, outside, tenant, item, instance


async def test_item_reads_leave_out_an_entry_outside_the_audience(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    gm, inside, outside, tenant, item, _ = await _restricted_item(raw_client, fake_jwks_server)
    try:
        for reader in (gm, inside):
            assert (await reader.get(f"/tenants/{tenant}/items/{item}")).status_code == 200
            listed = await reader.get(f"/tenants/{tenant}/items")
            assert str(item) in [i["entity_id"] for i in listed.json()["items"]]
        assert (await outside.get(f"/tenants/{tenant}/items/{item}")).status_code == 404
        listed = await outside.get(f"/tenants/{tenant}/items")
        assert listed.status_code == 200
        assert str(item) not in [i["entity_id"] for i in listed.json()["items"]]
    finally:
        await cleanup([tenant], [gm, inside, outside])


async def test_an_instance_of_an_item_outside_the_audience_is_not_found(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    gm, inside, outside, tenant, _, instance = await _restricted_item(raw_client, fake_jwks_server)
    try:
        for reader, found in ((gm, True), (inside, True), (outside, False)):
            one = await reader.get(f"/tenants/{tenant}/item-instances/{instance}")
            assert one.status_code == (200 if found else 404), one.text
            listed = await reader.get(f"/tenants/{tenant}/item-instances")
            ids = [i["entity_id"] for i in listed.json()["items"]]
            assert (str(instance) in ids) is found
            unowned = await reader.get(f"/tenants/{tenant}/item-instances/unowned")
            assert (str(instance) in unowned.text) is found
    finally:
        await cleanup([tenant], [gm, inside, outside])
