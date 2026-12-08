"""Undoing a split joins the two texts again, once, and only while the split's own two texts are
as it left them (ADRs 0513, 0543)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import make_world
from _fake_jwks import FakeJwksServer
from _manuscript_edits import edit, read, split, texts, write
from _repository_actors import cleanup
from httpx import AsyncClient

from lorenzo_api.models import ManuscriptSplit


async def test_undo_a_split(raw_client: AsyncClient, fake_jwks_server: FakeJwksServer) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        chapter = (await actor.post(base + "/writing/chapters", json={"name": "Undo me"})).json()[
            "id"
        ]
        original = "First section.\n\nSecond section."
        first = await write(actor, base, chapter, original)
        _, split_url = await split(raw_client, actor, base, chapter, first)
        assert len(await texts(actor, base, chapter)) == 2
        # A stranger finds nothing; the author needs no version, and gets the new one back.
        assert (await world.outsider.delete(split_url)).status_code in {403, 404}
        undone = await actor.delete(split_url)
        assert undone.status_code == 200, undone.text
        assert list((await texts(actor, base, chapter)).values()) == [original]
        assert undone.json()["version"] == (await read(actor, base, chapter))["version"]
        # Once: the receipt went with the second text.
        assert (await actor.delete(split_url)).status_code == 404
    finally:
        await cleanup([], [])
        await world.clean_up()


async def test_an_edit_elsewhere_does_not_block_the_undo_and_an_edit_to_its_text_does(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        chapter = (await actor.post(base + "/writing/chapters", json={"name": "Steps"})).json()[
            "id"
        ]
        whole = await write(
            actor, base, chapter, "Alpha section.\n\nBeta section.\n\nGamma section."
        )
        # Two splits in a row: [Alpha Beta | Gamma], then [Alpha | Beta | Gamma].
        gamma, outer = await split(raw_client, actor, base, chapter, whole, point=1)
        beta, inner = await split(raw_client, actor, base, chapter, whole)
        await edit(raw_client, actor, base, chapter, gamma, "Gamma, rewritten.")

        # Typing in Gamma is not part of the inner split, so it undoes with a stale version.
        stale = 'W/"read before the edit"'
        undone = await raw_client.delete(inner, headers={**actor.headers, "If-Match": stale})
        assert undone.status_code == 200, undone.text
        assert list((await texts(actor, base, chapter)).values()) == [
            "Alpha section.\n\nBeta section.\n\n",
            "Gamma, rewritten.",
        ]
        assert beta not in await texts(actor, base, chapter)

        # Gamma is the outer split's own second text: its undo is refused, and says why.
        refused = await actor.delete(outer)
        assert refused.status_code == 412, refused.text
        assert "second text was edited" in refused.json()["detail"]
        # With the version as now read, the author takes the edit into account: it goes ahead.
        version = (await read(actor, base, chapter))["version"]
        undone = await raw_client.delete(outer, headers={**actor.headers, "If-Match": version})
        assert undone.status_code == 200, undone.text
        assert list((await texts(actor, base, chapter)).values()) == [
            "Alpha section.\n\nBeta section.\n\nGamma, rewritten."
        ]
    finally:
        await cleanup([], [])
        await world.clean_up()


async def test_a_split_recorded_before_its_texts_keeps_the_version_check(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server, kind="play")
    base = f"/tenants/{world.tenant_id}"
    actor = world.author
    try:
        chapter = (await actor.post(base + "/writing/chapters", json={"name": "Older"})).json()[
            "id"
        ]
        first = await write(actor, base, chapter, "First section.\n\nSecond section.")
        _, url = await split(raw_client, actor, base, chapter, first)
        async with admin_session_factory() as session:
            receipt = await session.get(ManuscriptSplit, uuid.UUID(url.rsplit("/", 1)[1]))
            assert receipt is not None and receipt.first_digest and receipt.second_digest
            receipt.first_digest = receipt.second_digest = None
            await session.commit()
        assert (await actor.delete(url)).status_code == 428
        assert (
            await raw_client.delete(url, headers={**actor.headers, "If-Match": 'W/"old"'})
        ).status_code == 412
        version = (await read(actor, base, chapter))["version"]
        undone = await raw_client.delete(url, headers={**actor.headers, "If-Match": version})
        assert undone.status_code == 200, undone.text
    finally:
        await cleanup([], [])
        await world.clean_up()
