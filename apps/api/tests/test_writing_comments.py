"""A comment sits on a passage, in a thread: those who may write the work read every thread, a
reviewer reads the threads they started, and nobody else reads any (ADR 0567, C1)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, World, make_world
from _fake_jwks import FakeJwksServer
from _repository_actors import cleanup, make_actor
from httpx import AsyncClient
from sqlalchemy import delete, select
from test_manuscript_passages import add_passage, add_payload
from test_writing_alternatives import book_with_a_scene, publish

from lorenzo_api.models import Entity, Information, Payload, Player


async def payloads_of(scene: str) -> list[str]:
    """The blocks of an entry's manuscript, in order."""
    async with admin_session_factory() as session:
        return [
            str(id)
            for id in await session.scalars(
                select(Payload.id)
                .join(Information, Information.id == Payload.information_id)
                .where(Information.entity_id == uuid.UUID(scene), Information.type == "manuscript")
                .order_by(Payload.order)
            )
        ]


async def comment(actor: Actor, base: str, **body: object) -> tuple[str, dict]:
    id = str(uuid.uuid4())
    made = await actor.put(base + f"/writing/comments/{id}", json=body)
    assert made.status_code == 201, made.text
    return id, made.json()


async def threads(actor: Actor, base: str, part: str, **params: str) -> list[dict]:
    got = await actor.get(base + f"/writing/entries/{part}/comments", params=params)
    assert got.status_code == 200, got.text
    assert got.headers["cache-control"] == "private, no-store"
    return got.json()["threads"]


async def make_player(world: World) -> uuid.UUID:
    from conftest import make_campaign

    async with admin_session_factory() as session:
        campaign = await make_campaign(session, tenant_id=world.tenant_id)
        player = Player(
            tenant_id=world.tenant_id, campaign_id=campaign.id, user_id=world.outsider.user_id
        )
        session.add(player)
        await session.commit()
        return player.id


async def test_those_who_write_the_work_comment_reply_resolve_and_delete(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author, orga = world.author, world.orga
    base = f"/tenants/{world.tenant_id}"
    try:
        _, edition, scene, telling = await book_with_a_scene(author, base, raw_client)
        (block,) = await payloads_of(scene)
        thread, made = await comment(
            author,
            base,
            entry_id=telling,
            payload_id=block,
            quote="they crossed",
            content="Who rows?",
        )
        assert made["quote"] == "they crossed" and made["payload_id"] == block
        assert made["mine"] and not made["resolved"] and made["replies"] == []
        # A retry is the same message.
        again = await author.put(
            base + f"/writing/comments/{thread}",
            json={
                "entry_id": telling,
                "payload_id": block,
                "quote": "they crossed",
                "content": "Who rows?",
            },
        )
        assert again.status_code == 200, again.text
        # Read from the Edition, the thread on the telling below it is there.
        (listed,) = await threads(orga, base, edition)
        assert listed["id"] == thread and not listed["mine"]

        # A reply; a reply to a reply is a reply to the thread.
        reply, answered = await comment(
            orga, base, entry_id=telling, parent_id=thread, content="Ada"
        )
        assert [r["id"] for r in answered["replies"]] == [reply]
        _, deeper = await comment(author, base, entry_id=telling, parent_id=reply, content="Sure?")
        assert len(deeper["replies"]) == 2

        # Resolved by someone who writes the work, left out on request, reopened by a reply.
        resolved = await orga.put(base + f"/writing/comments/{thread}/resolved")
        assert resolved.status_code == 200 and resolved.json()["resolved"], resolved.text
        assert resolved.json()["resolved_by_name"]
        assert await threads(author, base, edition, resolved="false") == []
        assert len(await threads(author, base, edition)) == 1
        refused = await author.put(base + f"/writing/comments/{reply}/resolved")
        assert refused.status_code == 422, refused.text
        _, reopened = await comment(author, base, entry_id=telling, parent_id=thread, content="No")
        assert not reopened["resolved"]
        assert (await orga.put(base + f"/writing/comments/{thread}/resolved")).status_code == 200
        reopen = await author.delete(base + f"/writing/comments/{thread}/resolved")
        assert reopen.status_code == 200 and not reopen.json()["resolved"]

        # Each person changes only their own words, after reading them.
        url = base + f"/writing/comments/{thread}"
        changed = {
            "entry_id": telling,
            "payload_id": block,
            "quote": "they crossed",
            "content": "Who rows the ferry?",
        }
        assert (await author.put(url, json=changed)).status_code == 428
        assert (await orga.put(url, json=changed)).status_code == 403
        stale = await raw_client.put(url, headers={**author.headers, "If-Match": "2"}, json=changed)
        assert stale.status_code == 412, stale.text
        edited = await raw_client.put(
            url, headers={**author.headers, "If-Match": "1"}, json=changed
        )
        assert edited.status_code == 200 and edited.json()["version"] == 2, edited.text
        moved = await author.put(url, json={**changed, "entry_id": edition})
        assert moved.status_code == 409, moved.text

        # What a thread may be on.
        for bad in [
            {"entry_id": telling, "quote": "no block", "content": "x"},
            {"entry_id": edition, "payload_id": block, "content": "another part's block"},
            {"entry_id": telling, "payload_id": block, "quote": "x" * 501, "content": "x"},
            {"entry_id": telling, "parent_id": thread, "payload_id": block, "content": "x"},
        ]:
            got = await author.put(base + f"/writing/comments/{uuid.uuid4()}", json=bad)
            assert got.status_code == 422, (bad, got.text)

        # Nobody deletes another's reply; those who write the work delete any thread.
        assert (await author.delete(base + f"/writing/comments/{reply}")).status_code == 403
        assert (await orga.delete(base + f"/writing/comments/{reply}")).status_code == 204
        assert (await orga.delete(url)).status_code == 204
        assert await threads(author, base, edition) == []

        # A thread on a whole part, and on a block that is removed, which falls back to its part.
        await comment(author, base, entry_id=edition, content="The title is long.")
        other = await add_payload(world, scene, "In the morning, fog.")
        _, on_block = await comment(author, base, entry_id=telling, payload_id=other, content="?")
        async with admin_session_factory() as session:
            await session.execute(delete(Payload).where(Payload.id == uuid.UUID(other)))
            await session.commit()
        kept = {t["content"]: t for t in await threads(author, base, edition)}
        assert kept["?"]["payload_id"] is None and kept["?"]["id"] == on_block["id"]
        assert kept["The title is long."]["payload_id"] is None
    finally:
        await world.clean_up()


async def test_a_player_reads_no_comment_unless_they_made_the_work(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author, player = world.author, world.outsider
    base = f"/tenants/{world.tenant_id}"
    try:
        player_id = await make_player(world)
        book, edition, scene, telling = await book_with_a_scene(author, base, raw_client)
        await publish(book, edition, scene, telling)
        (block,) = await payloads_of(scene)
        thread, _ = await comment(author, base, entry_id=telling, payload_id=block, content="!")
        # A passage only the Authors read.
        _, (hidden,) = await add_passage(world, scene, ["The ferryman's secret."])
        _, on_passage = await comment(
            author, base, entry_id=telling, payload_id=hidden, content="Keep this hidden."
        )
        assert len(await threads(author, base, edition)) == 2

        # A player who reads the work neither reads nor writes a comment.
        assert (await player.get(base + f"/writing/entries/{edition}/comments")).status_code == 404
        denied = await player.put(
            base + f"/writing/comments/{uuid.uuid4()}", json={"entry_id": telling, "content": "?"}
        )
        assert denied.status_code == 404, denied.text
        reply = await player.put(
            base + f"/writing/comments/{uuid.uuid4()}",
            json={"entry_id": telling, "parent_id": thread, "content": "?"},
        )
        assert reply.status_code == 404, reply.text

        # The player who made the work comments and reads every thread, except one on text
        # they don't read.
        async with admin_session_factory() as session:
            (await session.get(Entity, uuid.UUID(book))).created_by = player.user_id  # type: ignore[union-attr]
            await session.commit()
        assert [t["id"] for t in await threads(player, base, edition)] == [thread]
        await comment(player, base, entry_id=telling, parent_id=thread, content="Fixed.")
        on_hidden = await player.put(
            base + f"/writing/comments/{uuid.uuid4()}",
            json={"entry_id": telling, "payload_id": hidden, "content": "?"},
        )
        assert on_hidden.status_code == 422, on_hidden.text
        assert on_passage["id"] not in [t["id"] for t in await threads(player, base, edition)]
        # Once they are among the passage's readers, they read its thread too.
        _, (shared,) = await add_passage(
            world, scene, ["Told to the player."], players=(player_id,)
        )
        _, on_shared = await comment(
            author, base, entry_id=telling, payload_id=shared, content="ok"
        )
        assert on_shared["id"] in [t["id"] for t in await threads(player, base, edition)]
    finally:
        await world.clean_up()


async def test_a_reviewer_reads_only_the_threads_they_started(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    world = await make_world(raw_client, fake_jwks_server)
    author = world.author
    base = f"/tenants/{world.tenant_id}"
    reviewer = await make_actor(raw_client, fake_jwks_server, "comment-reviewer", roles=())
    second = await make_actor(raw_client, fake_jwks_server, "second-reviewer", roles=())
    try:
        _, edition, scene, telling = await book_with_a_scene(author, base, raw_client)
        (block,) = await payloads_of(scene)
        for actor in (reviewer, second):
            granted = await author.put(
                base + f"/writing/reviews/{edition}/reviewers/{actor.user_id}"
            )
            assert granted.status_code == 204, granted.text
        own, _ = await comment(author, base, entry_id=telling, payload_id=block, content="Mine")
        theirs, _ = await comment(
            reviewer, base, entry_id=telling, payload_id=block, quote="night", content="Moon?"
        )
        _, replied = await comment(author, base, entry_id=telling, parent_id=theirs, content="Yes")
        (seen,) = await threads(reviewer, base, edition)
        assert seen["id"] == theirs and seen["mine"]
        assert [r["content"] for r in seen["replies"]] == ["Yes"]
        # The names of those who write the work, never their address.
        assert all("@" not in r["author_name"] for r in seen["replies"])
        assert await threads(second, base, edition) == []
        assert {t["id"] for t in await threads(author, base, edition)} == {own, theirs}

        # Another reviewer can't reply, resolve or delete; the reviewer can't reach the Authors'
        # thread; the reviewer resolves their own and can't delete the Author's reply.
        for call in [
            second.put(
                base + f"/writing/comments/{uuid.uuid4()}",
                json={"entry_id": telling, "parent_id": theirs, "content": "Me too"},
            ),
            second.put(base + f"/writing/comments/{theirs}/resolved"),
            second.delete(base + f"/writing/comments/{theirs}"),
            reviewer.put(
                base + f"/writing/comments/{uuid.uuid4()}",
                json={"entry_id": telling, "parent_id": own, "content": "Hm"},
            ),
        ]:
            assert (await call).status_code == 404
        assert (
            await reviewer.put(base + f"/writing/comments/{theirs}/resolved")
        ).status_code == 200
        reply_id = replied["replies"][0]["id"]
        assert (await reviewer.delete(base + f"/writing/comments/{reply_id}")).status_code == 403

        # A reviewer comments only on what the review shows: not a passage, not a part outside
        # the Edition, not an alternative that isn't used.
        _, (hidden,) = await add_passage(world, scene, ["Hidden."])
        outside = (await author.post(base + "/writing/chapters", json={"name": "Elsewhere"})).json()
        made = await author.post(
            base + "/writing/alternatives", json={"telling_id": telling, "name": "By day"}
        )
        assert made.status_code == 201, made.text
        unused = made.json()["elements"][1]["id"]
        for body, status in [
            ({"entry_id": telling, "payload_id": hidden, "content": "?"}, 422),
            ({"entry_id": outside["id"], "content": "?"}, 404),
            ({"entry_id": unused, "content": "?"}, 404),
        ]:
            got = await reviewer.put(base + f"/writing/comments/{uuid.uuid4()}", json=body)
            assert got.status_code == status, (body, got.text)

        # Revoked, the reviewer reads and writes nothing; the Authors keep the thread.
        revoked = await author.delete(
            base + f"/writing/reviews/{edition}/reviewers/{reviewer.user_id}"
        )
        assert revoked.status_code == 204
        assert (
            await reviewer.get(base + f"/writing/entries/{edition}/comments")
        ).status_code == 404
        assert theirs in {t["id"] for t in await threads(author, base, edition)}
    finally:
        await world.clean_up()
        await cleanup([], [reviewer, second])
