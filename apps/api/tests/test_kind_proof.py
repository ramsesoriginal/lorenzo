"""The generated proof (ADR 0558, RFC 0059 slice S2): an entry of any kinds round-trips when what
each kind writes does, so the proof is driven by the registry, not by a list of combinations.

Each kind a repository holds is proved alone; each pair of kinds that shares state (a field
`kind_footprint.SHARED` declares, or the one audience row the audience-bearing kinds share) is
proved together; and a seeded draw of small sets of kinds is proved on top. Every entry goes through
a first copy, an update that adds one like it, an update that changes its name, parents and stats,
and a purge, and after each the oracle holds: for each kind of the entry, the rows of every table
the registry says that kind owns, as they stand for the entry in the library, equal those of the
repository, ids translated through the copy links.

The proof does not lean on the kind route (which lets any sound combination through since slice
S3): a kind is grafted onto an entry straight in the database: an entry of that kind alone is
made the way the matrix makes one, and its marker row is moved over.
The 46 rows of `test_kind_matrix.py` stay the golden subset.

`KIND_PROOF_SEED` and `KIND_PROOF_SUBSETS` change the draw, for a deeper run than CI's.
"""

import itertools
import os
import random
import uuid
from collections import Counter
from datetime import date, datetime
from typing import Any

import pytest
from _admin_db import admin_session_factory
from _fake_jwks import FakeJwksServer
from _kind_round_trip import _describe, _expected, _make, _marker_counts, _share, _stat
from _repository_actors import Actor, cleanup, make_actor
from httpx import AsyncClient
from sqlalchemy import delete, select, update

from lorenzo_api import entity_kinds
from lorenzo_api.copyable_tables import REGISTRY
from lorenzo_api.entity_kinds import _AUDIENCE_KINDS
from lorenzo_api.kind_footprint import SHARED
from lorenzo_api.models import (
    Entity,
    EntityAudience,
    EntityPrototype,
    RepositoryCopyLinkEntity,
    StatDefinition,
    StatGroup,
    StatValueType,
)
from lorenzo_api.routers.entities import _KINDS

MARKER_TABLE = {kind: model.__tablename__ for kind, model in _KINDS}
_BY_NAME = {t.name: t for t in REGISTRY}

# The kinds a repository holds: those whose marker table a copy carries. A session and a scene
# appearance are a campaign's, never copied, so neither is here (a scene appearance without a
# session is slice S7).
REPOSITORY_KINDS = frozenset(
    kind
    for kind, table in MARKER_TABLE.items()
    if _BY_NAME[table].content and _BY_NAME[table].copy == "rows"
)

# The tables each kind owns, by the registry's owner of each line.
OWNED: dict[str, tuple[Any, ...]] = {
    kind: tuple(t for t in REGISTRY if t.owner == kind and t.copy == "rows")
    for kind in REPOSITORY_KINDS
}


def sound(kinds: frozenset[str]) -> bool:
    """A set of kinds an entry can have at all: a character is a being, and an instance is never
    the thing it is an instance of."""
    return not (
        {"item", "item_instance"} <= kinds
        or {"feature", "feature_instance"} <= kinds
        or ("character" in kinds and "being" not in kinds)
    )


def alone(kind: str) -> tuple[str, ...]:
    """The smallest sound set holding the kind."""
    return tuple(_expected(("being", kind) if kind == "character" else (kind,)))


def _sharing_pairs() -> list[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for shared in SHARED.values():
        found |= set(itertools.combinations(sorted(shared.owners & REPOSITORY_KINDS), 2))
    found |= set(itertools.combinations(sorted(_AUDIENCE_KINDS & REPOSITORY_KINDS), 2))
    return sorted(p for p in found if sound(frozenset(p)))


PAIRS = _sharing_pairs()
# The pairs are proved together in one repository per first kind, so the cost of a copy is paid
# once per group, and xdist still spreads the groups.
PAIR_GROUPS = {
    first: [tuple(_expected(p)) for p in pairs]
    for first, pairs in itertools.groupby(PAIRS, key=lambda p: p[0])
}

SEED = int(os.environ.get("KIND_PROOF_SEED", "559"))
SUBSETS = int(os.environ.get("KIND_PROOF_SUBSETS", "6"))


def _draw(seed: int, count: int) -> list[tuple[str, ...]]:
    rng = random.Random(seed)
    pool = sorted(REPOSITORY_KINDS)
    drawn: list[tuple[str, ...]] = []
    while len(drawn) < count:
        kinds = set(rng.sample(pool, rng.randint(3, 5)))
        if "character" in kinds:
            kinds.add("being")
        if sound(frozenset(kinds)):
            drawn.append(tuple(_expected(tuple(kinds))))
    return drawn


DRAWN = _draw(SEED, SUBSETS)


def test_the_proof_covers_every_kind_a_repository_holds_and_the_shared_pairs() -> None:
    assert {kind for kind, _ in _KINDS} - {"session", "scene_appearance"} == REPOSITORY_KINDS
    assert ("feature", "item") in PAIRS
    assert all(OWNED[kind] for kind in REPOSITORY_KINDS)


# Building an entry of any kinds.

_YEARS = itertools.count(100)


async def _period(author: Actor, repository: uuid.UUID, name: str) -> uuid.UUID:
    calendars = await author.get(f"/tenants/{repository}/calendars")
    calendar_id = next(
        (c["entity_id"] for c in calendars.json()["items"] if c["name"] == "Proof calendar"),
        None,
    )
    if calendar_id is None:
        calendar = await author.post(
            f"/tenants/{repository}/calendars",
            json={
                "name": "Proof calendar",
                "is_public": True,
                "definition": {"segments": [{"key": "month", "name": "Month", "days": 30}]},
            },
        )
        assert calendar.status_code == 201, calendar.text
        calendar_id = calendar.json()["entity_id"]
    period = await author.post(
        f"/tenants/{repository}/calendars/{calendar_id}/periods",
        json={"year": next(_YEARS), "is_public": True},
    )
    assert period.status_code == 200, period.text
    entity_id = period.json()["entity_id"]
    renamed = await author.patch(f"/tenants/{repository}/entities/{entity_id}", json={"name": name})
    assert renamed.status_code == 200, renamed.text
    return uuid.UUID(entity_id)


async def _alone(
    author: Actor, repository: uuid.UUID, name: str, kind: str, parents: list[uuid.UUID]
) -> uuid.UUID:
    if kind == "calendar_period":
        entity_id = await _period(author, repository, name)
        response = await author.put(
            f"/tenants/{repository}/entities/{entity_id}/parents",
            json={"parent_ids": [str(p) for p in parents]},
        )
        assert response.status_code == 200, response.text
        return entity_id
    return await _make(author, repository, name, alone(kind), parents)


async def _graft(repository: uuid.UUID, target: uuid.UUID, donor: uuid.UUID, kind: str) -> None:
    """Moves the donor's marker row of the kind (and its audience row, where the target has none)
    to the target, then deletes the donor."""
    model = dict(_KINDS)[kind]
    async with admin_session_factory() as session:
        if kind in _AUDIENCE_KINDS and await session.get(EntityAudience, target) is None:
            await session.execute(
                update(EntityAudience)
                .where(EntityAudience.entity_id == donor)
                .values(entity_id=target)
            )
        await session.execute(
            update(model).where(model.entity_id == donor).values(entity_id=target)
        )
        await session.execute(delete(Entity).where(Entity.id == donor))
        await session.commit()


async def build(
    author: Actor,
    repository: uuid.UUID,
    name: str,
    kinds: tuple[str, ...],
    parents: list[uuid.UUID],
) -> uuid.UUID:
    """An entry of exactly those kinds: made as the matrix makes it where the kind is alone, and
    grafted kind by kind onto a bare entry otherwise."""
    if kinds == alone(kinds[-1]):
        return await _alone(author, repository, name, kinds[-1], parents)
    target = await _make(author, repository, name, (), parents)
    for kind in _expected(kinds):
        donor = await _alone(author, repository, f"{name} of {kind}", kind, parents)
        await _graft(repository, target, donor, kind)
    return target


# The oracle.

# Who made a row and when are the library's own, not what was copied.
_STAMPS = frozenset({"created_at", "updated_at", "created_by", "updated_by"})


def _norm(value: Any, ids: dict[uuid.UUID, uuid.UUID]) -> Any:
    """A value with every entry id translated (an id not a copied entry's becomes `<id>`)."""
    if isinstance(value, uuid.UUID):
        return str(ids.get(value, value)) if value in ids or value in ids.values() else "<id>"
    if isinstance(value, str):
        try:
            return _norm(uuid.UUID(value), ids)
        except ValueError:
            return value
    if isinstance(value, dict):
        return tuple(sorted((k, repr(_norm(v, ids))) for k, v in value.items()))
    if isinstance(value, list):
        return tuple(repr(_norm(v, ids)) for v in value)
    if isinstance(value, datetime | date):
        return value.isoformat()
    return value


async def _rows(
    tenant: uuid.UUID, table: str, entry: uuid.UUID, ids: dict[uuid.UUID, uuid.UUID]
) -> Counter[tuple[Any, ...]]:
    """The table's rows of the tenant that name the entry, normalized."""
    model = _BY_NAME[table].model
    columns = [c for c in model.__table__.columns if c.name not in _STAMPS | {"tenant_id"}]
    async with admin_session_factory() as session:
        found = (
            await session.execute(select(*columns).where(model.__table__.c.tenant_id == tenant))
        ).all()
    target = str(ids.get(entry, entry))
    rows: Counter[tuple[Any, ...]] = Counter()
    for row in found:
        normalized = tuple((c.name, repr(_norm(v, ids))) for c, v in zip(columns, row, strict=True))
        if any(target in v for _, v in normalized):
            rows[normalized] += 1
    return rows


async def _copy_ids(library: uuid.UUID, source: uuid.UUID) -> dict[uuid.UUID, uuid.UUID]:
    async with admin_session_factory() as session:
        links = await session.execute(
            select(RepositoryCopyLinkEntity.source_id, RepositoryCopyLinkEntity.entity_id).where(
                RepositoryCopyLinkEntity.tenant_id == library,
                RepositoryCopyLinkEntity.source_tenant_id == source,
                RepositoryCopyLinkEntity.entity_id.is_not(None),
            )
        )
        mapped = {s: e for s, e in links.all() if e is not None}
    assert mapped, f"nothing of {source} is copied"
    return mapped


async def assert_projection(
    repository: uuid.UUID, library: uuid.UUID, entries: dict[uuid.UUID, tuple[str, ...]]
) -> None:
    """Each entry's rows, kind by kind, in the library equal those in the repository."""
    to_copy = await _copy_ids(library, repository)
    same = {v: v for v in to_copy.values()}
    for entry, kinds in entries.items():
        assert entry in to_copy, (entry, kinds)
        tables = {t.name for kind in kinds for t in OWNED[kind]}
        if set(kinds) & _AUDIENCE_KINDS:
            tables.add("entity_audience")
        for table in sorted(tables):
            theirs = await _rows(repository, table, entry, to_copy)
            mine = await _rows(library, table, to_copy[entry], same)
            assert mine == theirs, (kinds, table, sorted(theirs), sorted(mine))
        for kind in kinds:
            marker = await _rows(repository, MARKER_TABLE[kind], entry, to_copy)
            assert marker, (kinds, kind, "has no marker row")


# The round trip, for many entries at once.


async def _names(tenant: uuid.UUID) -> set[str]:
    async with admin_session_factory() as session:
        return set(await session.scalars(select(Entity.name).where(Entity.tenant_id == tenant)))


async def round_trip(
    raw_client: AsyncClient,
    jwks: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
    sets: list[tuple[str, ...]],
) -> None:
    # The publish gate still holds only the golden combinations (until slice S9); what is proved
    # here is let through for this test alone.
    monkeypatch.setattr(
        entity_kinds,
        "PUBLISHABLE_KIND_COMBINATIONS",
        entity_kinds.PUBLISHABLE_KIND_COMBINATIONS | {tuple(sorted(k)) for k in sets},
    )
    author = await make_actor(raw_client, jwks, "author")
    gm = await make_actor(raw_client, jwks, "gm")
    repository = await author.create_tenant("Armoury", kind="repository")
    table = await gm.create_tenant("My Table")
    base_url = f"/tenants/{table}/repositories/{repository}"
    try:
        async with admin_session_factory() as session:
            group = StatGroup(tenant_id=repository, name="Body")
            session.add(group)
            await session.flush()
            weight = StatDefinition(
                tenant_id=repository,
                stat_group_id=group.id,
                name="Weight",
                value_type=StatValueType.INT,
            )
            session.add(weight)
            await session.commit()
            weight_id = weight.id
        base = await _make(author, repository, "Base", (), [])
        alphas: dict[uuid.UUID, tuple[str, ...]] = {}
        for i, kinds in enumerate(sets):
            entry = await build(author, repository, f"Alpha {i}", kinds, [base])
            await _stat(repository, entry, weight_id, 5)
            await _describe(repository, entry, "An old thing.")
            alphas[entry] = kinds
        await _share(author, repository, table)

        async def publish() -> None:
            response = await author.put(
                f"/tenants/{repository}/published", json={"acknowledge_breaking": True}
            )
            assert response.status_code == 200, response.text

        async def updates() -> dict[str, Any]:
            response = await gm.get(f"{base_url}/updates")
            assert response.status_code == 200, response.text
            return response.json()  # type: ignore[no-any-return]

        async def apply(actions: list[dict[str, Any]]) -> None:
            response = await gm.post(
                f"{base_url}/updates", json={"actions": [{"confirm": True, **a} for a in actions]}
            )
            assert response.status_code == 200, response.text
            assert response.json()["not_applied"] == [], response.json()["not_applied"]

        async def kinds_in_library(name: str) -> list[str]:
            async with admin_session_factory() as session:
                entity_id = (
                    await session.scalars(
                        select(Entity.id).where(Entity.tenant_id == table, Entity.name == name)
                    )
                ).one()
            response = await gm.get(f"/tenants/{table}/entities/{entity_id}")
            assert response.status_code == 200, response.text
            return response.json()["kinds"]  # type: ignore[no-any-return]

        # 1. The first copy.
        await publish()
        copied = await gm.post(f"{base_url}/copy", json={})
        assert copied.status_code == 201, copied.text
        for i, kinds in enumerate(sets):
            assert sorted(await kinds_in_library(f"Alpha {i}")) == sorted(kinds)
        await assert_projection(repository, table, alphas)

        # 2. An update that adds an entry like each.
        betas: dict[uuid.UUID, tuple[str, ...]] = {}
        for i, kinds in enumerate(sets):
            betas[await build(author, repository, f"Beta {i}", kinds, [base])] = kinds
        await publish()
        added = {a["name"] for a in (await updates())["added"] if a["kind"] == "entity"}
        assert {f"Beta {i}" for i in range(len(sets))} <= added
        await apply([{"kind": "entity", "source_id": str(b), "action": "add"} for b in betas])
        for i, kinds in enumerate(sets):
            assert sorted(await kinds_in_library(f"Beta {i}")) == sorted(kinds)
        await assert_projection(repository, table, alphas | betas)

        # 3. An update that changes each Alpha's name, parents and stats.
        gamma = await _make(author, repository, "Base Two", (), [])
        async with admin_session_factory() as session:
            for i, entry in enumerate(alphas):
                (await session.get_one(Entity, entry)).name = f"Alpha {i} Renamed"
            await session.execute(
                delete(EntityPrototype).where(
                    EntityPrototype.entity_id.in_(list(alphas)),
                    EntityPrototype.prototype_id == base,
                )
            )
            session.add_all(
                EntityPrototype(entity_id=a, prototype_id=gamma, tenant_id=repository)
                for a in alphas
            )
            await session.commit()
        for entry in alphas:
            await _stat(repository, entry, weight_id, 9)
        await publish()
        found = await updates()
        for row in found["changed"]:
            if row["name"].startswith("Alpha"):
                assert {f["field"] for f in row["fields"]} == {
                    "name",
                    "prototypes",
                    f"stats:{weight_id}",
                }, row
        await apply(
            [{"kind": "entity", "source_id": str(gamma), "action": "add"}]
            + [{"kind": "entity", "source_id": str(a), "action": "apply"} for a in alphas]
        )
        for i, kinds in enumerate(sets):
            assert sorted(await kinds_in_library(f"Alpha {i} Renamed")) == sorted(kinds)
        assert (await updates())["changed"] == []
        await assert_projection(repository, table, alphas | betas)

        # 4. A purge, and the copy that replaces it.
        before = await _names(table)
        again = await gm.post(f"{base_url}/copy", json={"again": "purge"})
        assert again.status_code == 201, again.text
        assert await _names(table) == before
        await assert_projection(repository, table, alphas | betas)
        assert await _marker_counts(table) == await _marker_counts(repository)
    finally:
        await cleanup([table, repository], [author, gm])


@pytest.mark.parametrize("kind", sorted(REPOSITORY_KINDS))
async def test_a_kind_alone_round_trips(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
) -> None:
    await round_trip(raw_client, fake_jwks_server, monkeypatch, [alone(kind)])


@pytest.mark.parametrize("first", sorted(PAIR_GROUPS))
async def test_kinds_that_share_state_round_trip_in_pairs(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
    first: str,
) -> None:
    await round_trip(raw_client, fake_jwks_server, monkeypatch, PAIR_GROUPS[first])


@pytest.mark.parametrize("kinds", DRAWN, ids=lambda k: "+".join(k))
async def test_a_drawn_set_of_kinds_round_trips(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
    kinds: tuple[str, ...],
) -> None:
    await round_trip(raw_client, fake_jwks_server, monkeypatch, [kinds])


# The kinds that need no data of their own (RFC 0059 slice S3): the kind route gives one to a copied
# entry and takes it away again, and an update carries each change into the library.
FREE_KINDS = ("book", "carrier", "chapter", "clock", "event", "fact", "scene")


async def test_a_free_kind_added_and_removed_after_the_copy_round_trips(
    raw_client: AsyncClient,
    fake_jwks_server: FakeJwksServer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        entity_kinds,
        "PUBLISHABLE_KIND_COMBINATIONS",
        entity_kinds.PUBLISHABLE_KIND_COMBINATIONS
        | {tuple(sorted(("item", k))) for k in FREE_KINDS},
    )
    author = await make_actor(raw_client, fake_jwks_server, "author")
    gm = await make_actor(raw_client, fake_jwks_server, "gm")
    repository = await author.create_tenant("Armoury", kind="repository")
    table = await gm.create_tenant("My Table")
    base_url = f"/tenants/{table}/repositories/{repository}"
    try:
        holders = {
            k: await _make(author, repository, f"Holder {k}", ("item",), []) for k in FREE_KINDS
        }
        await _share(author, repository, table)

        async def publish_and_apply() -> None:
            response = await author.put(
                f"/tenants/{repository}/published", json={"acknowledge_breaking": True}
            )
            assert response.status_code == 200, response.text
            found = await gm.get(f"{base_url}/updates")
            assert found.status_code == 200, found.text
            actions = [
                {"kind": "entity", "source_id": str(h), "action": "apply", "confirm": True}
                for h in holders.values()
            ]
            applied = await gm.post(f"{base_url}/updates", json={"actions": actions})
            assert applied.status_code == 200, applied.text
            assert applied.json()["not_applied"] == [], applied.json()["not_applied"]
            assert (await gm.get(f"{base_url}/updates")).json()["changed"] == []

        response = await author.put(
            f"/tenants/{repository}/published", json={"acknowledge_breaking": True}
        )
        assert response.status_code == 200, response.text
        copied = await gm.post(f"{base_url}/copy", json={})
        assert copied.status_code == 201, copied.text

        for kind, holder in holders.items():
            added = await author.put(f"/tenants/{repository}/entities/{holder}/kinds/{kind}")
            assert added.status_code == 201, added.text
        await publish_and_apply()
        await assert_projection(
            repository, table, {h: tuple(_expected(("item", k))) for k, h in holders.items()}
        )

        for kind, holder in holders.items():
            removed = await author.delete(f"/tenants/{repository}/entities/{holder}/kinds/{kind}")
            assert removed.status_code == 200, removed.text
        await publish_and_apply()
        await assert_projection(repository, table, {h: ("item",) for h in holders.values()})
        assert await _marker_counts(table) == await _marker_counts(repository)
    finally:
        await cleanup([table, repository], [author, gm])
