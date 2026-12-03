"""A library says which type of relationship means membership; staff are told where a group does
not hold the being (ADR 0533)."""

from typing import Any

from test_distance_read import definition, give
from test_event_participation import being
from test_placement import entry
from test_relationships import made
from test_story_sessions import world


async def mark(owner: Any, t: Any, stat: str | None) -> None:
    current = (await owner.get(f"/tenants/{t}")).headers["etag"]
    done = await owner.client.patch(
        f"/tenants/{t}",
        headers={**owner.headers, "If-Match": current},
        json={"relationship_membership_stat_id": stat},
    )
    assert done.status_code == 200, done.text


async def problems(actor: Any, t: Any) -> list[dict[str, Any]]:
    read = await actor.get(f"/tenants/{t}/relationship-problems")
    assert read.status_code == 200, read.text
    return list(read.json()["items"])


async def test_a_membership_the_group_does_not_hold_is_reported(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm, owner = w.tenant_id, w.author, w.owner
        flag = await definition(gm, t, "is membership", "bool")
        member_of = await entry(gm, t, "Member of")
        ally_of = await entry(gm, t, "Ally of")
        mara = await being(owner, t, "Mara")
        guild = await entry(gm, t, "Weavers")
        await give(gm, t, member_of, flag, True)
        tie = await made(gm, t, mara, guild, "Mara in Weavers", prototypes=[member_of])
        await made(gm, t, mara, guild, "Mara and Weavers", prototypes=[ally_of])
        # Without the setting nothing is a membership.
        assert await problems(gm, t) == []
        await mark(owner, t, flag)
        found = await problems(gm, t)
        assert [(x["kind"], x["relationship"]["id"]) for x in found] == [
            ("member_not_in_group", tie["id"])
        ]
        assert found[0]["detail"] == "Mara is not a member of Weavers."
        # Once the group holds her, there is nothing to say.
        added = await owner.put(f"/tenants/{t}/groups/{guild}/members/{mara}")
        assert added.status_code == 200, added.text
        assert await problems(gm, t) == []
    finally:
        await w.clean_up()


async def test_a_type_inherits_it_and_can_say_it_does_not_mean_it(raw_client, fake_jwks_server):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm, owner = w.tenant_id, w.author, w.owner
        flag = await definition(gm, t, "is membership", "bool")
        belonging = await entry(gm, t, "Belonging")
        sworn = await entry(gm, t, "Sworn to")
        visiting = await entry(gm, t, "Visiting")
        for child in (sworn, visiting):
            listed = await gm.put(
                f"/tenants/{t}/entities/{child}/parents", json={"parent_ids": [belonging]}
            )
            assert listed.status_code == 200, listed.text
        await give(gm, t, belonging, flag, True)
        await give(gm, t, visiting, flag, False)
        await mark(owner, t, flag)
        mara = await being(owner, t, "Mara")
        wren = await being(owner, t, "Wren")
        order = await entry(gm, t, "Order")
        inherits = await made(gm, t, mara, order, "Sworn", prototypes=[sworn])
        await made(gm, t, wren, order, "Visits", prototypes=[visiting])
        assert [x["relationship"]["id"] for x in await problems(gm, t)] == [inherits["id"]]
    finally:
        await w.clean_up()


async def test_only_a_being_and_its_group_are_compared_and_only_staff_may_ask(
    raw_client, fake_jwks_server
):
    w, _, _ = await world(raw_client, fake_jwks_server)
    try:
        t, gm, owner, player = w.tenant_id, w.author, w.owner, w.outsider
        flag = await definition(gm, t, "is membership", "bool")
        member_of = await entry(gm, t, "Member of")
        await give(gm, t, member_of, flag, True)
        await mark(owner, t, flag)
        mara = await being(owner, t, "Mara")
        wren = await being(owner, t, "Wren")
        order = await entry(gm, t, "Order")
        empire = await entry(gm, t, "Empire")
        # Two beings, and two groups (a nesting), are not a being in a group: nothing is said.
        await made(gm, t, mara, wren, "Two beings", prototypes=[member_of])
        await made(gm, t, order, empire, "Nested", prototypes=[member_of])
        assert await problems(gm, t) == []
        # Along a one-way tie from the group to the being, the group is not the member.
        await made(gm, t, order, mara, "Backwards", prototypes=[member_of], one_way=True)
        assert await problems(gm, t) == []
        # A hidden tie is still staff's to see; a player may not ask at all.
        await made(gm, t, mara, order, "Secret", prototypes=[member_of], is_public=False)
        assert [x["relationship"]["name"] for x in await problems(gm, t)] == ["Secret"]
        assert (await player.get(f"/tenants/{t}/relationship-problems")).status_code == 403
    finally:
        await w.clean_up()
