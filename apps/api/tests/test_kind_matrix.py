"""The round-trip matrix (ADR 0217, RFC 0041 section 2): each of the 46 golden combinations of
kinds goes through a first copy, an update that adds the entry, an update that changes its
name, parents and stats, a kind added and removed after the copy, and a purge - in a plain
repository and in a bridge (RFC 0033).

These 46 rows were once the only combinations a publish let through. Since RFC 0059 slice S9 any
combination publishes (ADR 0558) and the generated proof of `test_kind_proof.py` covers the rest;
the rows stay as its golden subset, each through the full round trip in both kinds of repository.
"""

import pytest
from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _kind_round_trip import _expected, _make, _marker_counts, _scene, _stat
from _repository_actors import cleanup
from httpx import AsyncClient
from sqlalchemy import func, select

from lorenzo_api.copyable_tables import content_kinds
from lorenzo_api.models import (
    Entity,
    EntityPrototype,
    PayloadDescription,
    RepositoryCopyLinkEntity,
)

# Each combination of kinds, as the snapshot writes it, and the kind a repository's author adds
# and then removes after the copy: none where no route can (an inventory item never takes `item`
# and a being that is a character never loses `being`; both are made and unmade in the library,
# not by an update).
MATRIX: dict[tuple[str, ...], str | None] = {
    (): "item",
    ("item",): "being",
    ("fact",): None,
    ("calendar",): None,
    ("clock",): None,
    ("calendar_period",): None,
    ("event",): None,
    ("observance",): None,
    ("book",): None,
    ("carrier",): None,
    ("edition",): None,
    ("chapter",): None,
    ("scene_telling",): None,
    ("scene",): None,
    ("being",): "item",
    ("being", "item"): "being",
    ("item_instance",): None,
    ("being", "character"): None,
    # ADR 0331: a Location beside every other kind, in pairs.
    ("location",): "item",
    ("being", "location"): None,
    ("calendar", "location"): None,
    ("calendar_period", "location"): None,
    ("clock", "location"): None,
    ("event", "location"): None,
    ("fact", "location"): None,
    ("item", "location"): None,
    ("item_instance", "location"): None,
    ("location", "observance"): None,
    ("location", "scene"): None,
    # ADR 0336: a Map beside every other kind, in pairs.
    ("map",): "item",
    ("being", "map"): None,
    ("calendar", "map"): None,
    ("calendar_period", "map"): None,
    ("clock", "map"): None,
    ("event", "map"): None,
    ("fact", "map"): None,
    ("item", "map"): None,
    ("item_instance", "map"): None,
    ("location", "map"): None,
    ("map", "observance"): None,
    ("map", "scene"): None,
    # ADR 0363: a connection is alone here; it combines with any kind since ADR 0557.
    ("connection",): None,
    # ADR 0399: a relationship is alone here; it combines with any kind since ADR 0557.
    ("relationship",): None,
    # ADR 0406: a SocialWeb is alone here; it combines with any kind since ADR 0557.
    ("social_web",): None,
    # ADR 0454: a feature and what a holder has of one are each alone here; each combines with
    # any kind but the other since ADR 0557.
    ("feature",): None,
    ("feature_instance",): None,
}


def test_the_golden_rows_are_all_there_and_each_publishes() -> None:
    assert len(MATRIX) == 46
    assert all(set(kinds) <= content_kinds() for kinds in MATRIX)


@pytest.mark.parametrize("bridge", [False, True], ids=["plain", "bridge"])
@pytest.mark.parametrize("kinds", sorted(MATRIX), ids=lambda k: "+".join(k) or "bare")
async def test_a_combination_of_kinds_survives_copy_update_and_purge(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    kinds: tuple[str, ...],
    bridge: bool,
) -> None:
    scene = await _scene(raw_client, fake_jwks_server, kinds, bridge=bridge)
    author, repository, ids = scene.author, scene.repository, scene.ids
    try:
        # 1. The first copy: the same kinds, the parent, the stat, the note and the link.
        alpha = await scene.library_entry("Alpha")
        base = await scene.library_entry("Base")
        assert alpha["kinds"] == _expected(kinds)
        assert [p["id"] for p in alpha["prototypes"] if p["name"] == "Base"] == [base["id"]]
        assert [(s["name"], s["value"], s["own"]) for s in alpha["stats"]] == [("Weight", 5, True)]
        assert [(i["title"]) for i in alpha["information"]] == ["Lore"]
        if bridge:
            assert {p["name"] for p in alpha["prototypes"]} == {"Base", "Silvered"}

        # 2. An update that adds the entry.
        beta = await _make(author, repository, "Beta", kinds, [ids["Base"]])
        await scene.publish()
        found = await scene.updates()
        assert [(a["kind"], a["name"]) for a in found["added"]] == [("entity", "Beta")]
        await scene.apply([{"kind": "entity", "source_id": str(beta), "action": "add"}])
        assert (await scene.library_entry("Beta"))["kinds"] == _expected(kinds)
        assert (await scene.updates())["added"] == []

        # 3. An update that changes the name, the parents and the stats; a note changed upstream
        # is not carried by an update, so the library's stays as it was copied.
        gamma = await _make(author, repository, "Base Two", (), [])
        async with admin_session_factory() as session:
            entity = await session.get_one(Entity, ids["Alpha"])
            entity.name = "Alpha Renamed"
            await session.execute(
                EntityPrototype.__table__.delete().where(
                    EntityPrototype.entity_id == ids["Alpha"],
                    EntityPrototype.prototype_id == ids["Base"],
                )
            )
            session.add(
                EntityPrototype(entity_id=ids["Alpha"], prototype_id=gamma, tenant_id=repository)
            )
            await session.commit()
        await _stat(repository, ids["Alpha"], scene.weight, 9)
        async with admin_session_factory() as session:
            for payload in await session.scalars(
                select(PayloadDescription).where(PayloadDescription.tenant_id == repository)
            ):
                payload.content = "A new thing."
            await session.commit()
        await scene.publish()
        found = await scene.updates()
        fields = {
            f["field"] for row in found["changed"] if row["name"] == "Alpha" for f in row["fields"]
        }
        assert fields == {"name", "prototypes", f"stats:{scene.weight}"}
        await scene.apply(
            [
                {"kind": "entity", "source_id": str(gamma), "action": "add"},
                {"kind": "entity", "source_id": str(ids["Alpha"]), "action": "apply"},
            ]
        )
        renamed = await scene.library_entry("Alpha Renamed")
        assert renamed["kinds"] == _expected(kinds)
        assert [(s["name"], s["value"]) for s in renamed["stats"]] == [("Weight", 9)]
        assert "Base Two" in {p["name"] for p in renamed["prototypes"]}
        assert "Base" not in {p["name"] for p in renamed["prototypes"]}
        if bridge:
            assert "Silvered" in {p["name"] for p in renamed["prototypes"]}
        assert [i["title"] for i in renamed["information"]] == ["Lore"]

        # 4. A kind added and removed after the copy, where a route can.
        extra = MATRIX[kinds]
        if extra is not None:
            # Taken away first where the entry has it, added first where it has not; then back.
            for verb in ("delete", "put") if extra in kinds else ("put", "delete"):
                response = await getattr(author, verb)(
                    f"/tenants/{repository}/entities/{ids['Alpha']}/kinds/{extra}"
                )
                assert response.status_code in (200, 201), response.text
                expected = _expected(
                    tuple({*kinds, extra} if verb == "put" else set(kinds) - {extra})
                )
                assert response.json()["kinds"] == expected
                await scene.publish()
                await scene.apply(
                    [{"kind": "entity", "source_id": str(ids["Alpha"]), "action": "apply"}]
                )
                assert (await scene.library_entry("Alpha Renamed"))["kinds"] == expected
                assert [row["name"] for row in (await scene.updates())["changed"]] == []

        # 5. A purge: copying again deletes what the first copy made, and the copy that replaces
        # it is the repository's now, with nothing of the old one left behind.
        before = await scene.library_names()
        again = await scene.gm.post(
            f"/tenants/{scene.table}/repositories/{repository}/copy",
            json={"again": "purge"},
        )
        assert again.status_code == 201, again.text
        assert again.json()["previous"]["mode"] == "purge"
        assert await scene.library_names() == before
        assert (await scene.library_entry("Alpha Renamed"))["kinds"] == _expected(kinds)
        async with admin_session_factory() as session:
            repo_entities = await session.scalar(
                select(func.count()).select_from(Entity).where(Entity.tenant_id == repository)
            )
            copied = await session.scalar(
                select(func.count())
                .select_from(RepositoryCopyLinkEntity)
                .where(
                    RepositoryCopyLinkEntity.tenant_id == scene.table,
                    RepositoryCopyLinkEntity.source_tenant_id == repository,
                    RepositoryCopyLinkEntity.entity_id.is_not(None),
                )
            )
        assert copied == repo_entities
        # No marker row of the old copy is left over: the library holds as many of each kind as
        # the repository does (and, in a bridge, the bridge's own item).
        mine, theirs = await _marker_counts(scene.table), await _marker_counts(repository)
        silvered = 1 if bridge else 0
        assert mine["item"] == theirs["item"] + silvered
        for kind in ("item_instance", "feature", "feature_instance", "being", "character"):
            assert mine[kind] == theirs[kind], kind
        if bridge:
            # The copy the bridge attached to went with the purge, so its parent did too, and the
            # library is shown it as an attachment it took and no longer has (ADR 0172).
            shown = (
                await scene.gm.get(f"/tenants/{scene.table}/repositories/{scene.bridge}/updates")
            ).json()
            assert [
                (a["child_name"], a["parent_name"]) for a in shown["attachments_deleted_locally"]
            ] == [("Alpha Renamed", "Silvered")], shown
    finally:
        await cleanup(scene.tenants, [scene.author, scene.gm])
