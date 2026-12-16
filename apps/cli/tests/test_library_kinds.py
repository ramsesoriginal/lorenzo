"""Every kind of an entry in a library document, with the data each kind needs (format 2, RFC 0059,
ADR 0557): parsed, written back, exported and planned."""

from __future__ import annotations

import uuid
from typing import Any, cast

import pytest

from lorenzo_cli.library.document import Document, DocumentError, parse
from lorenzo_cli.library.exporter import export, to_toml
from lorenzo_cli.library.planner import ENTRY, make_plan
from lorenzo_cli.library.state import EntryState, LibraryState

DEFINITION = {"months": [{"key": "one", "name": "One", "days": 30}]}

WORLD = """
format = 2
name = "world"

[[entry]]
slug = "harbor"
name = "Harbor"
kinds = ["map", "item", "location"]
map = { system = { kind = "flat" } }

[[entry]]
slug = "gate"
name = "Gate"
kinds = ["location"]

[[entry]]
slug = "road"
name = "Road"
kinds = ["connection"]
connection = { end_a = "harbor", end_b = "gate", one_way = true }

[[entry]]
slug = "reckoning"
name = "Reckoning"
kinds = ["calendar"]
calendar = { definition = { months = [{ key = "one", name = "One", days = 30 }] } }

[[entry]]
slug = "year-1"
name = "Year 1"
kinds = ["calendar_period"]
calendar_period = { calendar = "reckoning", year = 1 }

[[entry]]
slug = "month-1"
name = "One, 1"
kinds = ["calendar_period"]
calendar_period = { calendar = "reckoning", year = 1, segment = "one", parent_period = "year-1" }

[[entry]]
slug = "saga"
name = "Saga"
kinds = ["book"]

[[entry]]
slug = "saga-first"
name = "Saga, first edition"
kinds = ["edition"]
edition = { book = "saga" }
"""


def test_every_kind_reads_with_its_data_and_writes_back_the_same() -> None:
    doc = parse(WORLD)
    harbor = doc.entry_named("harbor")
    assert harbor is not None and harbor.kinds == ["item", "location", "map"]
    assert harbor.map is not None and harbor.map.system == {"kind": "flat"}
    road = doc.entry_named("road")
    assert road is not None and road.connection is not None
    assert (road.connection.end_a, road.connection.end_b, road.connection.one_way) == (
        "harbor",
        "gate",
        True,
    )
    month = doc.entry_named("month-1")
    assert month is not None and month.calendar_period is not None
    assert month.calendar_period.parent_period == "year-1"
    assert parse(to_toml(doc)) == doc


@pytest.mark.parametrize(
    ("change", "said"),
    [
        (('kinds = ["connection"]\n', 'kinds = ["location"]\n'), "connection is only for"),
        (('kinds = ["book"]', 'kinds = ["book", "map"]'), "map needs"),
        (('kinds = ["calendar"]', 'kinds = ["calendar", "session"]'), "kinds"),
        (("format = 2", "format = 1"), "format = 2"),
    ],
)
def test_a_kind_and_its_data_come_together(change: tuple[str, str], said: str) -> None:
    with pytest.raises(DocumentError, match=said):
        parse(WORLD.replace(*change, 1))


def test_a_format_1_document_still_reads() -> None:
    doc = parse('format = 1\nname = "old"\n[[entry]]\nslug = "a"\nname = "A"\nkinds = ["being"]\n')
    assert doc.entry[0].kinds == ["being"]


def _state(*entries: EntryState) -> LibraryState:
    state = LibraryState(tenant=cast(Any, None))
    for e in entries:
        state.entries[e.id] = e
    return state


def _entry(slug: str, kinds: list[str], *parents: EntryState) -> EntryState:
    return EntryState(
        id=uuid.uuid4(),
        slug=slug,
        name=slug,
        kinds=kinds,
        parent_ids=[p.id for p in parents],
        values={},
        information=[],
    )


def test_an_export_carries_each_kinds_data_and_leaves_out_play() -> None:
    root = _entry("root", ["item"])
    gate = _entry("gate", ["location"], root)
    harbor = _entry("harbor", ["item", "location", "map"], root)
    road = _entry("road", ["connection"], root)
    reckoning = _entry("reckoning", ["calendar"], root)
    year = _entry("year-1", ["calendar_period"], root)
    saga = _entry("saga", ["book"], root)
    first = _entry("saga-first", ["edition"], root)
    sight = _entry("sight", ["feature"], root)
    hero = _entry("hero", ["being", "character"], root)
    play = _entry("play", ["session"], root)
    # Each is something others inherit from, so the system's document holds it.
    leaf = _entry("leaf", ["item"], gate, harbor, road, reckoning, year, saga, first, hero, play)
    state = _state(root, gate, harbor, road, reckoning, year, saga, first, sight, hero, play, leaf)
    state.kind_data = {
        harbor.id: {"map": {"system": {"kind": "flat"}}},
        road.id: {"connection": {"end_a": harbor.id, "end_b": gate.id, "one_way": True}},
        reckoning.id: {"calendar": {"definition": DEFINITION}},
        year.id: {"calendar_period": {"calendar": reckoning.id, "year": 1}},
        first.id: {"edition": {"book": saga.id}},
    }
    state.public = {harbor.id: True, root.id: False}
    state.feature_columns = {sight.id: {"repeatable": True, "starts_inactive": False}}
    state.systems["w"] = cast(
        Any,
        type("S", (), {"id": uuid.uuid4(), "slug": "w", "name": "W", "root_entry_id": root.id}),
    )

    doc = export(state, "w")

    rows = {e.slug: e for e in doc.entry}
    assert doc.format == 2
    assert rows["harbor"].kinds == ["item", "location", "map"]
    assert rows["road"].connection is not None and rows["road"].connection.end_a == "harbor"
    assert rows["year-1"].calendar_period is not None
    assert rows["year-1"].calendar_period.calendar == "reckoning"
    assert rows["saga-first"].edition is not None and rows["saga-first"].edition.book == "saga"
    assert rows["hero"].kinds == ["being"]
    assert rows["harbor"].public and "public" not in rows["root"].model_dump(exclude_defaults=True)
    assert (rows["sight"].repeatable, rows["sight"].starts_inactive) == (True, None)
    assert "play" not in rows
    assert any("play" in note for note in state.notes)
    assert parse(to_toml(doc)) == doc


def test_ends_are_created_before_what_joins_them_and_a_loop_adds_the_kind_after() -> None:
    plan = make_plan(parse(WORLD), _state())
    assert plan.problems == []
    levels = {a.key: a.level for a in plan.actions if a.kind == "entry"}
    assert levels["road"] > levels["harbor"] and levels["road"] > levels["gate"]
    assert levels["month-1"] > levels["year-1"] > levels["reckoning"]
    assert levels["saga-first"] > levels["saga"] == ENTRY

    loop = Document.model_validate(
        {
            "format": 2,
            "name": "loop",
            "entry": [
                {
                    "slug": "a",
                    "name": "A",
                    "kinds": ["connection"],
                    "connection": {"end_a": "b", "end_b": "b"},
                },
                {
                    "slug": "b",
                    "name": "B",
                    "kinds": ["connection"],
                    "connection": {"end_a": "a", "end_b": "a"},
                },
            ],
        }
    )
    plan = make_plan(loop, _state())
    assert plan.problems == []
    later = [a for a in plan.actions if a.kind == "kind"]
    assert len(later) == 1 and later[0].key.endswith(": connection")
    created = {a.key: a.level for a in plan.actions if a.kind == "entry"}
    assert later[0].level > max(created.values())


def test_a_reference_to_an_entry_nowhere_is_missing() -> None:
    plan = make_plan(parse(WORLD.replace('end_b = "gate"', 'end_b = "nowhere"')), _state())
    assert any("nowhere" in p for p in plan.problems)


class _Detail:
    """A fake client whose only read is the entry detail."""

    def __init__(self, **fields: Any) -> None:
        self.fields = fields
        self.asked: list[str] = []

    def call(self, op: Any, **_: Any) -> Any:
        self.asked.append(op.operation_id)
        detail = type("D", (), self.fields)
        return type("R", (), {"value": detail})


def test_an_editions_book_and_an_appearances_scene_come_from_the_entry_detail() -> None:
    from lorenzo_cli.library.state import _kind_data

    book, scene, me = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    client = _Detail(edition_book_id=book, appearance_scene_id=scene)
    assert _kind_data(cast(Any, client), uuid.uuid4(), me, "edition") == {"book": book}
    assert _kind_data(cast(Any, client), uuid.uuid4(), me, "scene_appearance") == {"scene": scene}
    assert client.asked == ["get_entity", "get_entity"]
