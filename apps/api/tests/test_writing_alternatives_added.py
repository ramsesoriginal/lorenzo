"""Add an alternative to a slot that already holds some: Writing's "Add an alternative" on an
alternative makes the next one after it, read by the slot's readers (ADR 0566, A3)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from test_writing_alternatives import book_with_a_scene, read

from lorenzo_api.models import EntityAudience


async def test_an_alternative_is_added_after_the_one_it_was_made_from(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    try:
        _, edition, _, telling = await book_with_a_scene(author, base, raw_client)
        slot, second = str(uuid.uuid4()), str(uuid.uuid4())
        made = await author.post(
            base + "/writing/alternatives",
            json={"id": slot, "telling_id": telling, "alternative_id": second, "name": "By day"},
        )
        assert made.status_code == 201, made.text
        # The slot's readers, as they are now, read what is added to it.
        async with admin_session_factory() as session:
            audience = await session.get(EntityAudience, uuid.UUID(slot))
            assert audience is not None
            audience.is_public = False
            audience.shared_with_participants = True
            await session.commit()

        third_scene, third = str(uuid.uuid4()), str(uuid.uuid4())
        body = {
            "id": slot,
            "telling_id": telling,
            "scene_id": third_scene,
            "alternative_id": third,
            "name": "At dawn",
        }
        added = await author.post(base + "/writing/alternatives", json=body)
        assert added.status_code == 201, added.text
        assert added.json()["id"] == slot
        assert added.json()["chosen_id"] == telling
        assert [e["id"] for e in added.json()["elements"]] == [telling, third, second]
        outline = await read(author, base, edition)
        assert outline["elements"][0]["alternatives"] == [telling, third, second]
        told = await read(author, base, third)
        assert told["scene_id"] == third_scene and told["name"] == "At dawn"
        async with admin_session_factory() as session:
            for id in (third_scene, third):
                audience = await session.get(EntityAudience, uuid.UUID(id))
                assert audience is not None
                assert not audience.is_public and audience.shared_with_participants

        # The same call again is the same alternative; its ids for another are refused.
        again = await author.post(base + "/writing/alternatives", json=body)
        assert again.status_code == 200, again.text
        assert again.json()["version"] == added.json()["version"]
        taken = await author.post(
            base + "/writing/alternatives", json={**body, "scene_id": str(uuid.uuid4())}
        )
        assert taken.status_code == 409, taken.text
        reused = await author.post(
            base + "/writing/alternatives",
            json={**body, "alternative_id": str(uuid.uuid4()), "scene_id": third_scene},
        )
        assert reused.status_code == 409, reused.text

        # The last one gets the next after it, at the end.
        last = str(uuid.uuid4())
        at_end = await author.post(
            base + "/writing/alternatives",
            json={"id": slot, "telling_id": second, "alternative_id": last, "name": "At dusk"},
        )
        assert at_end.status_code == 201, at_end.text
        assert [e["id"] for e in at_end.json()["elements"]] == [telling, third, second, last]

        # The texts read says which ones aren't used, so counts leave them out.
        texts = await author.get(base + f"/writing/entries/{edition}/texts")
        assert texts.status_code == 200, texts.text
        unused = {i["entry_id"]: i["unused"] for i in texts.json()["items"]}
        assert unused[telling] is False and unused[slot] is False and unused[edition] is False
        assert unused[third] and unused[second] and unused[last]

        # Only the library's writers add one.
        refused = await world.outsider.post(
            base + "/writing/alternatives",
            json={"id": slot, "telling_id": telling, "name": "Mine"},
        )
        assert refused.status_code in (403, 404), refused.text
        assert len((await read(author, base, slot))["elements"]) == 4
    finally:
        await world.clean_up()
