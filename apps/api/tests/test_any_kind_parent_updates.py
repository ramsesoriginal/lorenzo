"""A kind that rests on another entry, added upstream after a copy, reaches the library (the
2026-12-14 addenda of ADR 0560 and ADR 0563): a calendar period with its calendar, year, segment,
day and parent period, an observance with its calendar, an Edition with its Book, a Scene telling
and a Scene appearance with their Scene. What it rests on is named in the snapshot by origin and
translated to the library's own copy; the kind is skipped with the reason while that copy is not
there yet, and taking the kind away upstream takes it away in the library too.

A library copied before the snapshot carried these keys holds snapshots without them: a missing key
is unknown, never a change, and the rows the release saw stay released."""

import uuid
from dataclasses import replace
from typing import Any

from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _release_world import ReleaseWorld, release_world
from httpx import AsyncClient
from sqlalchemy import select, update
from test_calendars import DEFINITION
from test_repository_kind_updates import _local

from lorenzo_api.models import (
    CalendarObservance,
    CalendarPeriod,
    Entity,
    RepositoryCopyLinkEntity,
    RepositoryRelease,
    RepositoryReleasedRow,
    SceneAppearance,
)
from lorenzo_api.models.manuscript import Edition, ManuscriptPlacement, SceneTelling
from lorenzo_api.repository_content import load_content
from lorenzo_api.repository_digest import digest_of, live_rows
from lorenzo_api.repository_updates import PARENT_KEYS

RULE = {"segment": "first", "day": 2}


def _kinds(t: Any, identity: Any, kind: str) -> str:
    return f"/tenants/{t}/entities/{identity}/kinds/{kind}"


async def _bare(w: ReleaseWorld, *names: str) -> list[uuid.UUID]:
    async with admin_session_factory() as session:
        made = [Entity(tenant_id=w.repository, name=name) for name in names]
        session.add_all(made)
        await session.commit()
        return [m.id for m in made]


async def _give(w: ReleaseWorld, origin: uuid.UUID, kind: str, body: dict[str, Any]) -> None:
    response = await w.author.put(_kinds(w.repository, origin, kind), json=body or None)
    assert response.status_code == 201, response.text


async def _take(w: ReleaseWorld, origin: uuid.UUID, kind: str) -> None:
    response = await w.author.delete(_kinds(w.repository, origin, kind))
    assert response.status_code == 200, response.text


async def _apply(w: ReleaseWorld, actions: list[tuple[str, uuid.UUID]]) -> list[dict[str, Any]]:
    response = await w.gm.post(
        f"/tenants/{w.table}/repositories/{w.repository}/updates",
        json={
            "actions": [
                {"kind": "entity", "source_id": str(origin), "action": action, "confirm": True}
                for action, origin in actions
            ]
        },
    )
    assert response.status_code == 200, response.text
    return response.json()["not_applied"]  # type: ignore[no-any-return]


async def _row(model: Any, entity_id: uuid.UUID) -> Any:
    async with admin_session_factory() as session:
        return await session.get(model, entity_id)


async def _world(
    raw_client: AsyncClient, jwks: FakeJwksServer
) -> tuple[ReleaseWorld, dict[str, uuid.UUID]]:
    """Armoury with a calendar, a Book and a Scene, and six bare holders, copied by a library."""
    w = await release_world(raw_client, jwks, published=False)
    names = (
        "Reckoning",
        "Chronicle",
        "Ambush",
        "Year",
        "Month",
        "Feast",
        "Folio",
        "Retold",
        "Cameo",
    )
    ids = dict(zip(names, await _bare(w, *names), strict=True))
    await _give(w, ids["Reckoning"], "calendar", {"definition": DEFINITION})
    await _give(w, ids["Chronicle"], "book", {})
    await _give(w, ids["Ambush"], "scene", {})
    await w.publish(label="1.0")
    await w.copy()
    return w, ids


async def _gain_all(w: ReleaseWorld, ids: dict[str, uuid.UUID]) -> None:
    calendar = str(ids["Reckoning"])
    await _give(w, ids["Year"], "calendar_period", {"calendar_id": calendar, "year": 1})
    await _give(
        w,
        ids["Month"],
        "calendar_period",
        {
            "calendar_id": calendar,
            "year": 1,
            "segment": "first",
            "parent_period_id": str(ids["Year"]),
        },
    )
    await _give(w, ids["Feast"], "observance", {"calendar_id": calendar, "rule": RULE})
    await _give(w, ids["Folio"], "edition", {"book_id": str(ids["Chronicle"])})
    await _give(w, ids["Retold"], "scene_telling", {"scene_id": str(ids["Ambush"])})
    await _give(w, ids["Cameo"], "scene_appearance", {"scene_id": str(ids["Ambush"])})


HOLDERS = ("Year", "Month", "Feast", "Folio", "Retold", "Cameo")


async def test_each_kind_that_rests_on_an_entry_reaches_the_library_and_leaves_it(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w, ids = await _world(raw_client, fake_jwks_server)
    try:
        await _gain_all(w, ids)
        await w.publish(label="1.1", acknowledge_breaking=True)
        assert await _apply(w, [("apply", ids[h]) for h in HOLDERS]) == []
        local = {name: await _local(w, origin) for name, origin in ids.items()}

        year = await _row(CalendarPeriod, local["Year"])
        assert (year.calendar_entity_id, year.year, year.segment, year.parent_entity_id) == (
            local["Reckoning"],
            1,
            None,
            None,
        )
        assert year.tenant_id == w.table
        month = await _row(CalendarPeriod, local["Month"])
        assert (month.calendar_entity_id, month.segment, month.parent_entity_id) == (
            local["Reckoning"],
            "first",
            local["Year"],
        )
        feast = await _row(CalendarObservance, local["Feast"])
        assert feast.calendar_entity_id == local["Reckoning"] and feast.rule["segment"] == "first"
        assert (await _row(Edition, local["Folio"])).book_entity_id == local["Chronicle"]
        assert (await _row(SceneTelling, local["Retold"])).scene_entity_id == local["Ambush"]
        cameo = await _row(SceneAppearance, local["Cameo"])
        assert cameo.scene_entity_id == local["Ambush"] and cameo.session_entity_id is None
        assert (await w.updates())["changed"] == []

        # Taken away upstream, taken away here: the month before the year it rests on.
        for holder in HOLDERS[1:]:
            kind = {
                "Month": "calendar_period",
                "Feast": "observance",
                "Folio": "edition",
                "Retold": "scene_telling",
                "Cameo": "scene_appearance",
            }[holder]
            await _take(w, ids[holder], kind)
        await w.publish(label="1.2", acknowledge_breaking=True)
        assert await _apply(w, [("apply", ids[h]) for h in HOLDERS[1:]]) == []
        await _take(w, ids["Year"], "calendar_period")
        await w.publish(label="1.3", acknowledge_breaking=True)
        assert await _apply(w, [("apply", ids["Year"])]) == []
        for model, holder in (
            (CalendarPeriod, "Year"),
            (CalendarPeriod, "Month"),
            (CalendarObservance, "Feast"),
            (Edition, "Folio"),
            (SceneTelling, "Retold"),
            (SceneAppearance, "Cameo"),
        ):
            assert await _row(model, local[holder]) is None, holder
            assert await _row(Entity, local[holder]) is not None, holder
        assert (await w.updates())["changed"] == []
    finally:
        await w.done()


async def test_a_kind_whose_entry_is_not_copied_yet_is_skipped_with_the_reason(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w, ids = await _world(raw_client, fake_jwks_server)
    try:
        # A Scene made after the copy, told by an entry the library has.
        (later,) = await _bare(w, "Later scene")
        await _give(w, later, "scene", {})
        await _give(w, ids["Retold"], "scene_telling", {"scene_id": str(later)})
        await w.publish(label="1.1", acknowledge_breaking=True)
        skipped = await _apply(w, [("apply", ids["Retold"])])
        assert [s["field"] for s in skipped] == ["kinds", "scene_telling_scene"], skipped
        assert "Copy" in skipped[0]["reason"], skipped
        retold = await _local(w, ids["Retold"])
        assert await _row(SceneTelling, retold) is None
        # Still offered, and taken once the Scene is here.
        assert await _apply(w, [("add", later), ("apply", ids["Retold"])]) == []
        assert (await _row(SceneTelling, retold)).scene_entity_id == await _local(w, later)
    finally:
        await w.done()


async def test_an_older_snapshot_without_the_keys_offers_no_change_and_stays_released(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w, ids = await _world(raw_client, fake_jwks_server)
    try:
        # Given their kinds before the copy, so both sides have them.
        await _gain_all(w, ids)
        await w.publish(label="1.1", acknowledge_breaking=True)
        assert await _apply(w, [("apply", ids[h]) for h in HOLDERS]) == []
        holders = {ids[h] for h in HOLDERS}

        # As a release and a copy made before the keys were in the snapshot keep them: the
        # library's snapshots lack them, the released rows were hashed without them.
        async with admin_session_factory() as session:
            for link in await session.scalars(
                select(RepositoryCopyLinkEntity).where(
                    RepositoryCopyLinkEntity.tenant_id == w.table,
                    RepositoryCopyLinkEntity.source_id.in_(holders),
                )
            ):
                assert set(PARENT_KEYS) & set(link.snapshot), link.snapshot
                link.snapshot = {k: v for k, v in link.snapshot.items() if k not in PARENT_KEYS}
            live = live_rows(await load_content(session, w.repository))
            older = {key: row.legacy or row.hash for key, row in live.items()}
            assert all(live[("entity", h, None)].legacy for h in holders)
            for (kind, row_id, parent_id), hashed in older.items():
                await session.execute(
                    update(RepositoryReleasedRow)
                    .where(
                        RepositoryReleasedRow.tenant_id == w.repository,
                        RepositoryReleasedRow.kind == kind,
                        RepositoryReleasedRow.row_id == row_id,
                        RepositoryReleasedRow.parent_id.is_not_distinct_from(parent_id),
                    )
                    .values(hash=hashed)
                )
            await session.execute(
                update(RepositoryRelease)
                .where(
                    RepositoryRelease.tenant_id == w.repository, RepositoryRelease.label == "1.1"
                )
                .values(
                    digest=digest_of(replace(row, hash=older[key]) for key, row in live.items())
                )
            )
            await session.commit()

        preview = await w.preview()
        assert preview["matches"] is True, preview
        assert preview["changed"] == [], preview
        found = await w.updates()
        assert [r for r in found["changed"] if uuid.UUID(r["source_id"]) in holders] == []
    finally:
        await w.done()


async def test_an_edition_with_a_place_in_a_manuscript_here_keeps_its_kind(
    raw_client: AsyncClient, fake_jwks_server: FakeJwksServer
) -> None:
    w, ids = await _world(raw_client, fake_jwks_server)
    try:
        await _give(w, ids["Folio"], "edition", {"book_id": str(ids["Chronicle"])})
        await _give(w, ids["Retold"], "edition", {"book_id": str(ids["Chronicle"])})
        await w.publish(label="1.1", acknowledge_breaking=True)
        assert await _apply(w, [("apply", ids["Folio"]), ("apply", ids["Retold"])]) == []
        folio, retold = await _local(w, ids["Folio"]), await _local(w, ids["Retold"])
        # The library placed its Folio in the Book's outline.
        async with admin_session_factory() as session:
            session.add(
                ManuscriptPlacement(
                    child_entity_id=folio,
                    parent_entity_id=await _local(w, ids["Chronicle"]),
                    tenant_id=w.table,
                    position=0,
                )
            )
            await session.commit()

        await _take(w, ids["Folio"], "edition")
        await _take(w, ids["Retold"], "edition")
        await w.publish(label="1.2", acknowledge_breaking=True)
        skipped = await _apply(w, [("apply", ids["Folio"]), ("apply", ids["Retold"])])
        assert [(s["source_id"], s["field"]) for s in skipped if s["field"] == "kinds"] == [
            (str(ids["Folio"]), "kinds")
        ], skipped
        assert "manuscript" in next(s["reason"] for s in skipped if s["field"] == "kinds")
        assert await _row(Edition, folio) is not None
        assert await _row(Edition, retold) is None
    finally:
        await w.done()
