"""A repository update carries restricted passages: their text and their place, never their readers
(ADR 0546, ADR 0438, #1513)."""

import uuid

from _admin_db import admin_session_factory
from _author_world import Actor, make_world
from _fake_jwks import FakeJwksServer
from httpx import AsyncClient
from sqlalchemy import select, update
from test_manuscript_passages import add_payload, write

from lorenzo_api.models import (
    Information,
    Knowledge,
    ManuscriptPassage,
    Payload,
    PayloadDescription,
    RepositoryCopyLinkEntity,
)


async def read(actor: Actor, base: str, id: str) -> dict:
    response = await actor.get(base + f"/writing/entries/{id}")
    assert response.status_code == 200, response.text
    return response.json()


async def make_passage(
    raw: AsyncClient, actor: Actor, base: str, id: str, blocks: list[str]
) -> str:
    passage = str(uuid.uuid4())
    made = await raw.post(
        base + f"/writing/entries/{id}/passages/{uuid.uuid4()}",
        headers={**actor.headers, "If-Match": (await read(actor, base, id))["version"]},
        json={"passage_id": passage, "payload_ids": blocks},
    )
    assert made.status_code == 200, made.text
    return passage


async def texts(passage: uuid.UUID) -> list[str]:
    async with admin_session_factory() as session:
        return list(
            await session.scalars(
                select(PayloadDescription.content)
                .join(Payload, Payload.id == PayloadDescription.payload_id)
                .where(Payload.information_id == passage)
                .order_by(Payload.order)
            )
        )


async def test_an_update_adds_changes_and_removes_passages_without_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        chapter = (await owner.post(source + "/writing/chapters", json={"name": "Dawn"})).json()[
            "id"
        ]
        await write(owner, source, chapter, "One.")
        b, c, d = [await add_payload(world, chapter, text) for text in ("Two.", "Three.", "Four.")]
        changed = await make_passage(raw_client, owner, source, chapter, [b])
        removed = await make_passage(raw_client, owner, source, chapter, [d])

        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text
        async with admin_session_factory() as session:
            link = await session.scalar(
                select(RepositoryCopyLinkEntity).where(
                    RepositoryCopyLinkEntity.tenant_id == target,
                    RepositoryCopyLinkEntity.source_id == uuid.UUID(chapter),
                )
            )
            assert link is not None and link.manuscript_baseline is not None
            local = str(link.entity_id)
            # The copy remembers its passages and which copied passage is which.
            assert [p["id"] for p in link.manuscript_baseline["passages"]] == [changed, removed]
            mine = {
                origin: uuid.UUID(own)
                for own, origin in link.manuscript_baseline["passage_identities"].items()
            }
            assert {changed, removed} <= mine.keys()
            # Readers chosen here, which no update may take away or add to.
            await session.execute(
                update(Information)
                .where(Information.id == mine[changed])
                .values(shared_with_participants=True)
            )
            await session.commit()
        url = base + f"/writing/entries/{local}/repository-updates"
        # Nothing changed upstream: no passage row.
        assert not [
            row for row in (await owner.get(url)).json()["rows"] if row["field"] == "passages"
        ]

        # Upstream: one passage's text changes, a new passage is made of a block of the text, and
        # one passage is deleted.
        async with admin_session_factory() as session:
            block = await session.scalar(
                select(Payload.id).where(Payload.information_id == uuid.UUID(changed))
            )
            await session.execute(
                update(PayloadDescription)
                .where(PayloadDescription.payload_id == block)
                .values(content="Two, again.")
            )
            await session.commit()
        added = await make_passage(raw_client, owner, source, chapter, [c])
        async with admin_session_factory() as session:
            await session.execute(
                ManuscriptPassage.__table__.delete().where(
                    ManuscriptPassage.information_id == uuid.UUID(removed)
                )
            )
            await session.execute(
                Payload.__table__.delete().where(Payload.information_id == uuid.UUID(removed))
            )
            await session.execute(
                Information.__table__.delete().where(Information.id == uuid.UUID(removed))
            )
            await session.commit()

        comparison = await owner.get(url)
        assert comparison.status_code == 200, comparison.text
        rows = {row["id"]: row for row in comparison.json()["rows"]}
        row = rows[f"{chapter}:passages"]
        assert row["state"] == "upstream"
        assert [p["id"] for p in row["upstream"]] == [changed, added]
        assert row["upstream"][0]["payloads"][0]["fields"]["content"] == "Two, again."
        assert f"{chapter}:bundle" in rows  # Three. left the text for the new passage.
        names = comparison.json()["names"]
        assert names[added] == "Passage 2 in Dawn"

        # The passage alone can't go: its new passage takes a block the local text still holds.
        alone = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:passages": "upstream"}},
        )
        assert alone.status_code == 422, alone.text

        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": {f"{chapter}:passages": "upstream", f"{chapter}:bundle": "upstream"}},
        )
        assert accepted.status_code == 200, accepted.text

        async with admin_session_factory() as session:
            passages = {
                info.id: info
                for info in await session.scalars(
                    select(Information).where(
                        Information.tenant_id == target,
                        Information.entity_id == uuid.UUID(local),
                        Information.type == "manuscript_passage",
                    )
                )
            }
            link = await session.get(RepositoryCopyLinkEntity, (target, uuid.UUID(chapter)))
            assert link is not None and link.manuscript_baseline is not None
            mine = {
                origin: uuid.UUID(own)
                for own, origin in link.manuscript_baseline["passage_identities"].items()
            }
            knowledge = await session.scalar(
                select(Knowledge.information_id).where(Knowledge.information_id.in_(list(passages)))
            )
        # Changed in place, still with the readers chosen here.
        assert passages.keys() == {mine[changed], mine[added]}
        assert passages[mine[changed]].shared_with_participants is True
        assert await texts(mine[changed]) == ["Two, again."]
        # Added without readers: GMs and Authors read it until they are chosen.
        new = passages[mine[added]]
        assert (new.is_public, new.shared_with_participants, knowledge) == (False, False, None)
        assert await texts(mine[added]) == ["Three."]
        # Removed, and every passage in its place.
        assert mine[removed] not in passages
        elements = (await read(owner, base, local))["elements"]
        assert [el["kind"] for el in elements] == ["payload", "passage", "passage"]
        assert [el["id"] for el in elements[1:]] == [str(mine[changed]), str(mine[added])]
        # Taken: nothing more to review.
        assert not (await owner.get(url)).json()["rows"]

        # Upstream returns a passage to the text: the update can't take its text out of a passage
        # that has readers of its own here. Returning it is done in the writing.
        returned = await raw_client.post(
            source + f"/writing/entries/{chapter}/passage-returns/{uuid.uuid4()}",
            headers={**owner.headers, "If-Match": (await read(owner, source, chapter))["version"]},
            json={"passage_id": changed},
        )
        assert returned.status_code == 200, returned.text
        comparison = await owner.get(url)
        choices = {row["id"]: "upstream" for row in comparison.json()["rows"] if row["selectable"]}
        assert {f"{chapter}:passages", f"{chapter}:bundle"} <= choices.keys()
        refused = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": choices},
        )
        assert refused.status_code == 422, refused.text
        assert "out of a restricted passage" in refused.json()["detail"]
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)


async def test_an_added_chapter_brings_its_passages_without_readers(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    from conftest import delete_tenant

    world = await make_world(raw_client, fake_jwks_server, kind="repository")
    owner = world.owner
    source = f"/tenants/{world.tenant_id}"
    target = None
    try:
        chapter = (await owner.post(source + "/writing/chapters", json={"name": "Dawn"})).json()[
            "id"
        ]
        a = await write(owner, source, chapter, "One.")
        target = await owner.create_tenant("Copy")
        await owner.put(source + f"/subscribers/{target}")
        await owner.put(source + "/published")
        base = f"/tenants/{target}"
        copied = await owner.post(base + f"/repositories/{world.tenant_id}/copy")
        assert copied.status_code == 201, copied.text
        async with admin_session_factory() as session:
            local = str(
                await session.scalar(
                    select(RepositoryCopyLinkEntity.entity_id).where(
                        RepositoryCopyLinkEntity.tenant_id == target,
                        RepositoryCopyLinkEntity.source_id == uuid.UUID(chapter),
                    )
                )
            )

        # Upstream, a new Chapter inside Dawn, with a passage of its own.
        child = (await owner.post(source + "/writing/chapters", json={"name": "Dusk"})).json()["id"]
        await write(owner, source, child, "Late.")
        y = await add_payload(world, child, "Later.")
        passage = await make_passage(raw_client, owner, source, child, [y])
        arranged = await raw_client.put(
            source + f"/writing/entries/{chapter}/composition",
            headers={**owner.headers, "If-Match": (await read(owner, source, chapter))["version"]},
            json={"elements": [a, child]},
        )
        assert arranged.status_code == 200, arranged.text

        url = base + f"/writing/entries/{local}/repository-updates"
        comparison = await owner.get(url)
        choices = {row["id"]: "upstream" for row in comparison.json()["rows"] if row["selectable"]}
        assert f"{child}:entry" in choices, comparison.json()["rows"]
        accepted = await raw_client.post(
            url,
            headers={**owner.headers, "If-Match": comparison.headers["etag"]},
            json={"choices": choices},
        )
        assert accepted.status_code == 200, accepted.text

        async with admin_session_factory() as session:
            link = await session.get(RepositoryCopyLinkEntity, (target, uuid.UUID(child)))
            assert link is not None and link.entity_id is not None
            added = link.entity_id
            infos = list(
                await session.scalars(
                    select(Information).where(
                        Information.tenant_id == target,
                        Information.entity_id == added,
                        Information.type == "manuscript_passage",
                    )
                )
            )
        assert len(infos) == 1
        assert (infos[0].is_public, infos[0].shared_with_participants) == (False, False)
        assert await texts(infos[0].id) == ["Later."]
        elements = (await read(owner, base, str(added)))["elements"]
        assert [el["kind"] for el in elements] == ["payload", "passage"]
        assert elements[1]["id"] == str(infos[0].id)
        assert passage in {
            origin for origin in (link.manuscript_baseline or {})["passage_identities"].values()
        }
        assert not (await owner.get(url)).json()["rows"]
    finally:
        if target:
            await delete_tenant(target)
        await delete_tenant(world.tenant_id)
