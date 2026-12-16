"""The bulk write of entries with their values and notes (ADR 0578): it writes what the single
routes write, refuses what they refuse in their words, whole or not at all, and costs the same
number of statements for ten entries as for two hundred."""

import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from _admin_db import admin_session_factory
from conftest import delete_tenant, make_opted_out_admin, make_plain_participant, make_tenant
from httpx import AsyncClient, Response
from sqlalchemy import func, inspect, select
from test_item_read_statements import _statements

from lorenzo_api import maps as limits
from lorenzo_api.entity_kinds import ENTRY_TABLES
from lorenzo_api.models import (
    AuditLog,
    ContentReference,
    Entity,
    EntityStat,
    EntityStatChange,
    EntityStatGroup,
    Information,
    Knowledge,
    Membership,
    MembershipRole,
    Payload,
    PayloadDescription,
    Tenant,
    TenantKind,
)
from lorenzo_api.schemas import entity_batch as schema

DEFINITION = {
    "format": "lorenzo.calendar/1",
    "segments": [{"key": "thaw", "name": "Thaw", "days": 40}],
}
SYSTEM = {"format": "lorenzo.map-system/1", "kind": "plane", "extent": [0, 0, 1000, 800]}

TABLES = (
    Entity,
    *ENTRY_TABLES,
    EntityStat,
    EntityStatGroup,
    EntityStatChange,
    Information,
    Payload,
    PayloadDescription,
    ContentReference,
    Knowledge,
)


class _World:
    """A library with a stat of each kind that has rules, and the ids its entries are known by."""

    def __init__(self, client: AsyncClient, tenant: uuid.UUID) -> None:
        self.client = client
        self.tenant = tenant
        self.ids: dict[str, str] = {}

    @property
    def url(self) -> str:
        return f"/tenants/{self.tenant}"

    def id(self, name: str) -> str:
        return self.ids.setdefault(name, str(uuid.uuid4()))

    def filled(self, value: Any) -> Any:
        """The value with every `@name` the id of that name."""
        if isinstance(value, dict):
            return {key: self.filled(each) for key, each in value.items()}
        if isinstance(value, list):
            return [self.filled(each) for each in value]
        return self.id(value[1:]) if isinstance(value, str) and value.startswith("@") else value

    def named(self, text: str) -> str:
        """The text with every id as its `@name`."""
        for name, identity in self.ids.items():
            text = text.replace(identity, f"@{name}")
        return text.replace(str(self.tenant), "@tenant")

    async def batch(self, *entries: dict[str, Any]) -> Response:
        return await self.client.post(
            f"{self.url}/entities/batch", json={"entries": self.filled(list(entries))}
        )

    async def one_by_one(self, *entries: dict[str, Any]) -> Response:
        """The same entries by the single routes, as far as the first refusal."""
        response: Response | None = None
        for entry in self.filled(list(entries)):
            stats, notes = entry.pop("stats", []), entry.pop("information", [])
            here = f"{self.url}/entities/{entry['id']}"
            sends = [("POST", f"{self.url}/entities", entry)]
            sends += [
                (
                    "PUT",
                    f"{here}/stats/{stat['stat_definition_id']}",
                    {"value": stat["value"], "acquire_group": True},
                )
                for stat in stats
            ]
            for note in notes:
                knowers = note.pop("knowers", [])
                sends.append(("POST", f"{here}/information", note))
                sends += [
                    (
                        "PUT",
                        f"{self.url}/information/{note['id']}/knowers/{knower['entity_id']}",
                        {"confidence": knower.get("confidence")},
                    )
                    for knower in knowers
                ]
            for method, url, body in sends:
                response = await self.client.request(method, url, json=body)
                if response.status_code >= 300:
                    return response
        assert response is not None
        return response

    async def count(self, model: Any) -> int:
        async with admin_session_factory() as session:
            return int(
                await session.scalar(
                    select(func.count()).select_from(model).where(model.tenant_id == self.tenant)
                )
                or 0
            )

    async def counts(self) -> list[int]:
        return [await self.count(model) for model in (*TABLES, AuditLog)]

    async def rows(self) -> dict[str, list[str]]:
        """Every row of the library that an entry is made of, with ids as names, without the ids
        the server makes and the times."""
        found: dict[str, list[str]] = {}
        async with admin_session_factory() as session:
            payloads = {
                str(row.id): f"of {self.named(str(row.information_id))}"
                for row in await session.scalars(
                    select(Payload).where(Payload.tenant_id == self.tenant)
                )
            }
            for model in TABLES:
                rows = await session.execute(
                    select(*inspect(model).columns).where(model.tenant_id == self.tenant)
                )
                kept = []
                for row in rows.mappings():
                    values = {
                        key: payloads.get(str(value), self.named(str(value)))
                        for key, value in row.items()
                        if key not in ("created_at", "updated_at")
                        and not (key == "id" and str(value) not in self.ids.values())
                    }
                    kept.append(json.dumps(values, sort_keys=True))
                found[model.__tablename__] = sorted(kept)
        return found


@asynccontextmanager
async def _world(client: AsyncClient, user_id: uuid.UUID) -> AsyncIterator[_World]:
    world = _World(client, await make_tenant(user_id))
    try:
        group = await client.post(
            f"{world.url}/stat-groups", json={"name": "body", "priority": 0, "mandatory": False}
        )
        assert group.status_code == 201, group.text
        world.ids["body"] = group.json()["id"]
        for name, extra in {
            "might": {"value_type": "int", "min_value": 1, "max_value": 20},
            "mood": {"value_type": "enum", "enum_values": ["calm", "wild"]},
            "strike": {"value_type": "dice"},
            "motto": {"value_type": "text"},
        }.items():
            made = await client.post(
                f"{world.url}/stat-definitions",
                json={"name": name, "stat_group_id": world.ids["body"], **extra},
            )
            assert made.status_code == 201, made.text
            world.ids[name] = made.json()["id"]
        yield world
    finally:
        await delete_tenant(world.tenant)


def _entry(name: str, *kinds: str, **fields: Any) -> dict[str, Any]:
    return {"id": f"@{name}", "name": name.title(), "kinds": list(kinds), **fields}


def _note(name: str, **fields: Any) -> dict[str, Any]:
    return {"id": f"@{name}", "title": name, "type": "note", "content": "Text", **fields}


# One of everything, in an order the single routes can take too.
ENTRIES: list[dict[str, Any]] = [
    _entry("folk", "being", slug="folk", stats=[{"stat_definition_id": "@might", "value": 10}]),
    _entry(
        "mira",
        "being",
        "item",
        slug="mira",
        parents=["@folk"],
        in_public_catalog=True,
        stats=[
            {"stat_definition_id": "@mood", "value": "wild"},
            {"stat_definition_id": "@strike", "value": "2d6"},
            {"stat_definition_id": "@motto", "value": "Onward"},
        ],
        information=[
            _note("d1", type="description", is_public=True, content="See [[folk]] and [[coast]]."),
            _note("n1", order=7, epistemic_kind="rumour"),
            _note("n2", knowers=[{"entity_id": "@folk", "confidence": 40}]),
        ],
    ),
    _entry("coast", "location", slug="coast"),
    _entry("port", "location", parents=["@coast", "@folk"]),
    _entry("chart", "map", system=SYSTEM),
    _entry("road", "connection", end_a="@coast", end_b="@port", one_way=True),
    _entry("fears", "relationship", end_a="@mira", end_b="@coast"),
    _entry("trait", "feature", repeatable=True),
    _entry("tides", "calendar", definition=DEFINITION),
    _entry("year", "calendar_period", calendar_id="@tides", year=3),
    _entry(
        "month",
        "calendar_period",
        calendar_id="@tides",
        year=3,
        segment="thaw",
        parent_period_id="@year",
    ),
    _entry("feast", "observance", calendar_id="@tides", rule={"segment": "thaw", "day": 2}),
    _entry("salt", "book"),
    _entry("first", "edition", book_id="@salt"),
    _entry("gull", "scene"),
    _entry("told", "scene_telling", scene_id="@gull"),
    _entry("shown", "scene_appearance", scene_id="@gull"),
    _entry("web", "social_web", layout="radial"),
    _entry("theft", "event", visibility="participants"),
    _entry("truth", "fact", visibility="library"),
    _entry("bell", "clock"),
    _entry("bare"),
]


async def test_it_writes_what_the_single_routes_write(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as one, _world(client, test_user_id) as many:
        last = await one.one_by_one(*ENTRIES)
        assert last.status_code < 300, last.text
        made = await many.batch(*ENTRIES)
        assert made.status_code == 201, made.text
        assert await many.rows() == await one.rows()
        assert [row["id"] for row in made.json()["entries"]] == [
            many.id(entry["id"][1:]) for entry in ENTRIES
        ]
        assert {row["status"] for row in made.json()["entries"]} == {"created"}
        read = await client.get(f"{many.url}/entities/{many.id('mira')}")
        assert read.json()["updated_at"] == made.json()["entries"][1]["updated_at"]


async def test_the_entries_may_name_one_another_in_any_order(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as forward, _world(client, test_user_id) as back:
        assert (await forward.batch(*ENTRIES)).status_code == 201
        made = await back.batch(*reversed(ENTRIES))
        assert made.status_code == 201, made.text
        assert await back.rows() == await forward.rows()
        # And in a circle: each knows what the other has.
        circle = await back.batch(
            _entry("ada", information=[_note("a", knowers=[{"entity_id": "@bo"}])]),
            _entry("bo", information=[_note("b", knowers=[{"entity_id": "@ada"}])]),
        )
        assert circle.status_code == 201, circle.text


async def test_the_same_request_again_writes_nothing(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as world:
        first = await world.batch(*ENTRIES)
        assert first.status_code == 201, first.text
        before = await world.counts()
        again = await world.batch(*ENTRIES)
        assert again.status_code == 200, again.text
        assert await world.counts() == before
        assert again.json() == {
            "entries": [row | {"status": "existing"} for row in first.json()["entries"]]
        }


async def test_an_entry_that_is_there_keeps_its_own_and_gets_the_missing_note(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as world:
        mira = _entry("mira", "being", information=[_note("n1", order=4)])
        assert (await world.batch(mira)).status_code == 201
        changed = mira | {
            "name": "Other",
            "stats": [{"stat_definition_id": "@might", "value": 3}],
            "information": [_note("n1", title="other"), _note("n2"), _note("n3")],
        }
        sent = await world.batch(changed, _entry("new"))
        assert sent.status_code == 201, sent.text
        assert [row["status"] for row in sent.json()["entries"]] == ["existing", "created"]
        read = (await client.get(f"{world.url}/entities/{world.id('mira')}")).json()
        assert read["name"] == "Mira"
        assert await world.count(EntityStat) == 0
        assert [(n["title"], n["order"]) for n in read["information"]] == [
            ("n1", 4),
            ("n2", 5),
            ("n3", 6),
        ]
        async with admin_session_factory() as session:
            rows = await session.execute(
                select(AuditLog.action, AuditLog.detail).where(
                    AuditLog.tenant_id == world.tenant, AuditLog.target_type != "stat_definition"
                )
            )
            actions = [tuple(row) for row in rows if row.action in _RECORDED]
        # One row for each entry, and one for each note an entry gained later (ADR 0084).
        assert sorted(actions) == sorted(
            [
                ("entity.created", "kinds=being,parents=0,information=1"),
                ("entity.created", "kinds=none,parents=0,information=0"),
                *[
                    (
                        "information.created",
                        f"entity={world.id('mira')}, visibility=restricted",
                    )
                ]
                * 2,
            ]
        )


_RECORDED = ("entity.created", "information.created", "information.knower_added")

# What is there before a row is refused, then the row and the field at fault.
THERE: list[dict[str, Any]] = [
    _entry("mira", "being", slug="mira", information=[_note("held")]),
    _entry("coast", "location"),
    _entry("fears", "relationship", end_a="@mira", end_b="@coast"),
    _entry("tides", "calendar", definition=DEFINITION),
    _entry("year", "calendar_period", calendar_id="@tides", year=3),
    _entry("gull", "scene"),
]
PERIOD = {"calendar_id": "@tides", "year": 3}
REFUSED: dict[str, tuple[dict[str, Any], str]] = {
    "a link name that is taken": (_entry("x", slug="mira"), "slug"),
    "a parent that is not there": (_entry("x", parents=["@gone", "@mira"]), "parents"),
    "a connection without an end": (_entry("x", "connection", end_a="@mira"), "end_a"),
    "a connection to itself": (
        _entry("x", "connection", end_a="@mira", end_b="@mira"),
        "end_a",
    ),
    "an end that is not there": (
        _entry("x", "connection", end_a="@mira", end_b="@gone"),
        "end_a",
    ),
    "an end that is a relationship": (
        _entry("x", "relationship", end_a="@mira", end_b="@fears"),
        "end_a",
    ),
    "a map without a system": (_entry("x", "map"), "system"),
    "a map with a system that is none": (_entry("x", "map", system={"kind": "cube"}), "system"),
    "a calendar without a definition": (_entry("x", "calendar"), "definition"),
    "a social web without a layout": (_entry("x", "social_web"), "layout"),
    "an edition without a book": (_entry("x", "edition"), "book_id"),
    "an edition of what is no book": (_entry("x", "edition", book_id="@mira"), "book_id"),
    "a telling of what is no scene": (_entry("x", "scene_telling", scene_id="@mira"), "scene_id"),
    "a period without a calendar": (_entry("x", "calendar_period", year=3), "calendar_id"),
    "a period of what is no calendar": (
        _entry("x", "calendar_period", calendar_id="@mira", year=3),
        "calendar_id",
    ),
    "a year that is taken": (_entry("x", "calendar_period", **PERIOD), "calendar_id"),
    "a month without its year": (
        _entry("x", "calendar_period", **PERIOD, segment="thaw"),
        "calendar_id",
    ),
    "a month the calendar has not": (
        _entry("x", "calendar_period", **PERIOD, segment="frost", parent_period_id="@year"),
        "calendar_id",
    ),
    "a month of another year": (
        _entry(
            "x",
            "calendar_period",
            calendar_id="@tides",
            year=4,
            segment="thaw",
            parent_period_id="@year",
        ),
        "calendar_id",
    ),
    "an observance on no day": (
        _entry("x", "observance", calendar_id="@tides", rule={"segment": "thaw", "day": 99}),
        "rule",
    ),
    "a stat that is not there": (
        _entry("x", stats=[{"stat_definition_id": "@gone", "value": 1}]),
        "stats[0].stat_definition_id",
    ),
    "a value of another type": (
        _entry(
            "x",
            stats=[
                {"stat_definition_id": "@motto", "value": "Onward"},
                {"stat_definition_id": "@might", "value": "ten"},
            ],
        ),
        "stats[1].value",
    ),
    "a value off the scale": (
        _entry("x", stats=[{"stat_definition_id": "@might", "value": 21}]),
        "stats[0].value",
    ),
    "a value that is not a choice": (
        _entry("x", stats=[{"stat_definition_id": "@mood", "value": "grim"}]),
        "stats[0].value",
    ),
    "dice that are none": (
        _entry("x", stats=[{"stat_definition_id": "@strike", "value": "many"}]),
        "stats[0].value",
    ),
    "a second description": (
        _entry("x", information=[_note("a", type="description"), _note("b", type="description")]),
        "information[1].type",
    ),
    "a passage": (
        _entry("x", "chapter", information=[_note("a", type="manuscript_passage")]),
        "information[0].type",
    ),
    "a manuscript of a telling that shares its scene's": (
        _entry(
            "x",
            "scene_telling",
            scene_id="@gull",
            information=[_note("a", type="manuscript")],
        ),
        "information[0].type",
    ),
    "a place that is taken": (
        _entry("x", information=[_note("a"), _note("b", order=0)]),
        "information[1].order",
    ),
    "the id of another entry's note": (
        _entry("x", information=[_note("held")]),
        "information[0].id",
    ),
    "a knower who is not there": (
        _entry("x", information=[_note("a", knowers=[{"entity_id": "@gone"}])]),
        "information[0].knowers[0].entity_id",
    ),
}


@pytest.mark.parametrize("case", list(REFUSED))
async def test_it_refuses_what_the_single_route_refuses_in_its_words(
    client: AsyncClient, test_user_id: uuid.UUID, case: str
) -> None:
    entry, field = REFUSED[case]
    async with _world(client, test_user_id) as world:
        assert (await world.batch(*THERE)).status_code == 201
        before = await world.counts()
        refused = await world.batch(_entry("sound"), entry)
        assert refused.status_code == 422, refused.text
        assert await world.counts() == before, "something was written"
        problem = refused.json()
        assert problem["type"] == "entity-batch-refused"
        assert problem["refused_count"] == 1, problem
        row = problem["refused"][0]
        assert (row.pop("index"), row.pop("id"), row.pop("field")) == (1, world.id("x"), field)

        single = await world.one_by_one(entry)
        assert single.status_code >= 400, single.text
        assert row == {key: single.json().get(key) for key in row}


async def test_every_row_at_fault_is_named_at_once(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as world:
        refused = await world.batch(
            _entry("a", slug="same"),
            _entry("b", slug="same"),
            _entry("c", parents=["@d"]),
            _entry("d", parents=["@e"]),
            _entry("e", parents=["@c"]),
            _entry("f", parents=["@e"]),
            _entry("g", "map", stats=[{"stat_definition_id": "@might", "value": 0}]),
            _entry("h", "relationship", end_a="@a", end_b="@b"),
            _entry("i", "relationship", end_a="@a", end_b="@h"),
            _entry("y1", "calendar_period", calendar_id="@tides", year=1),
            _entry("tides", "calendar", definition=DEFINITION),
            _entry("y2", "calendar_period", calendar_id="@tides", year=1),
        )
        assert refused.status_code == 422, refused.text
        rows = refused.json()["refused"]
        assert [(row["index"], row["field"], row["status"]) for row in rows] == [
            (1, "slug", 409),
            (2, "parents", 422),
            (3, "parents", 422),
            (4, "parents", 422),
            (6, "system", 422),
            (6, "stats[0].value", 422),
            (7, "end_a", 422),
            (8, "end_a", 422),
            (11, "calendar_id", 409),
        ]
        assert await world.count(Entity) == 0

        many = await world.batch(*[_entry(f"m{n}", parents=["@gone"]) for n in range(120)])
        assert len(many.json()["refused"]) == schema.MAX_REFUSALS
        assert many.json()["refused_count"] == 120


async def test_an_id_of_another_library_is_the_generic_409(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as mine, _world(client, test_user_id) as theirs:
        assert (
            await theirs.batch(_entry("mira", information=[_note("secret")]))
        ).status_code == 201
        mine.ids |= {name: theirs.id(name) for name in ("mira", "secret")}
        for entry, field in (
            (_entry("mira"), "id"),
            (_entry("x", information=[_note("secret")]), "information[0].id"),
        ):
            refused = await mine.batch(_entry("sound"), entry)
            assert refused.status_code == 422, refused.text
            [row] = refused.json()["refused"]
            assert (row["index"], row["field"], row["status"]) == (1, field, 409)
            assert row["title"] == "Id not available"
            assert str(theirs.tenant) not in refused.text
            assert await mine.count(Entity) == 0
        for named in ({"parents": ["@mira"]}, {"kinds": ["edition"], "book_id": "@mira"}):
            assert (await mine.batch(_entry("x") | named)).status_code == 422


async def test_a_body_over_the_limits_is_refused(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async with _world(client, test_user_id) as world:
        big = "a" * (schema.MAX_TEXT_BYTES // 2 + 1)
        for entries, reason in (
            ([], "at least 1 item"),
            ([_entry(f"e{n}") for n in range(schema.MAX_ENTRIES + 1)], "at most 200 items"),
            (
                [_entry("x", information=[_note(f"n{n}") for n in range(schema.MAX_NOTES + 1)])],
                "at most 1,000 notes",
            ),
            (
                [_entry("x", information=[_note("a", content=big), _note("b", content=big)])],
                "at most 4,000,000 bytes of text",
            ),
            ([_entry("x"), _entry("x")], "id is given twice"),
            ([_entry("x", information=[_note("a"), _note("a")])], "id is given twice"),
            (
                [_entry("x", stats=[{"stat_definition_id": "@might", "value": 1}] * 2)],
                "stat is given twice",
            ),
            (
                [_entry("x", information=[_note("a", knowers=[{"entity_id": "@x"}] * 2)])],
                "knower is given twice",
            ),
            ([{"name": "No id"}], "Field required"),
        ):
            refused = await world.batch(*entries)
            assert refused.status_code == 422
            assert reason in refused.text, refused.text[:400]
        assert await world.count(Entity) == 0


async def test_the_library_s_limit_of_maps_counts_the_whole_request(
    client: AsyncClient, test_user_id: uuid.UUID, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(limits, "MAX_MAPS_PER_LIBRARY", 2)
    async with _world(client, test_user_id) as world:
        maps = [_entry(f"m{n}", "map", system=SYSTEM) for n in range(3)]
        refused = await world.batch(*maps)
        assert refused.status_code == 422
        assert "at most 2 maps" in refused.json()["refused"][0]["detail"].lower()
        assert (await world.batch(*maps[:2])).status_code == 201


async def test_only_someone_who_may_write_the_whole_library(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    async def status(world: _World, role: MembershipRole) -> int:
        async with admin_session_factory() as session:
            (await session.get_one(Membership, (world.tenant, test_user_id))).role = role
            await session.commit()
        return (await world.batch(_entry(uuid.uuid4().hex, "item"))).status_code

    async with _world(client, test_user_id) as world:
        assert await status(world, MembershipRole.ORGA) == 201
        assert await status(world, MembershipRole.AUTHOR) == 403
        assert await status(world, MembershipRole.OWNER) == 201
        await make_opted_out_admin(world.tenant, test_user_id)
        assert (await world.batch(_entry("x"))).status_code == 403
        await make_plain_participant(world.tenant, test_user_id)
        assert (await world.batch(_entry("x"))).status_code == 404
    async with admin_session_factory() as session:
        repository = Tenant(name="Old Coast", kind=TenantKind.REPOSITORY)
        session.add(repository)
        await session.flush()
        session.add(
            Membership(tenant_id=repository.id, user_id=test_user_id, role=MembershipRole.AUTHOR)
        )
        await session.commit()
    world = _World(client, repository.id)
    assert (await world.batch(_entry("x", "being"))).status_code == 201
    await delete_tenant(repository.id)


def _many(count: int) -> list[dict[str, Any]]:
    """Entries of every table, as many of each as makes `count`."""
    rows = [_entry("tides", "calendar", definition=DEFINITION)]
    for n in range(count - 1):
        entry = _entry(f"e{n}", slug=f"e{n}", parents=[f"@e{n - 1}"] if n % 10 else [])
        entry["stats"] = [
            {"stat_definition_id": "@might", "value": 5},
            {"stat_definition_id": "@mood", "value": "calm"},
        ]
        entry["information"] = [
            _note(f"d{n}", type="description", content="See [[e1]]."),
            _note(f"n{n}", knowers=[{"entity_id": "@e0"}]),
        ]
        if n % 3 == 1:
            entry |= {"kinds": ["connection"], "end_a": "@e0", "end_b": "@e3"}
        elif n % 3 == 2:
            entry |= {"kinds": ["calendar_period"], "calendar_id": "@tides", "year": n}
        else:
            entry["kinds"] = ["being", "event"]
        rows.append(entry)
    return rows


async def test_the_number_of_statements_does_not_depend_on_the_rows(
    client: AsyncClient, test_user_id: uuid.UUID
) -> None:
    counts = []
    for size in (10, schema.MAX_ENTRIES):
        async with _world(client, test_user_id) as world:
            entries = _many(size)
            with _statements() as seen:
                made = await world.batch(*entries)
            assert made.status_code == 201, made.text
            assert await world.count(Entity) == size
            counts.append(len(seen))
    assert counts[0] == counts[1], counts
