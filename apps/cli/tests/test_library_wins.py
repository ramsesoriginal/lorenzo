"""The document wins (ADR 0573): every field it names is compared with what the library says, and
what is not written is refused, kept or noted, never passed over."""

from __future__ import annotations

import datetime
import uuid
from typing import Any

import pytest
from test_library_planner import entry, group, library, stat

from lorenzo_cli.client.models import InformationOut
from lorenzo_cli.library.compare import alike, from_to, lines_changed, same
from lorenzo_cli.library.document import parse
from lorenzo_cli.library.exporter import export
from lorenzo_cli.library.planner import CHANGE, CHANGE_LATER, ENTRY, Plan, make_plan
from lorenzo_cli.library.render import plan_json
from lorenzo_cli.library.state import EntryState, LibraryState

NOW = datetime.datetime(2026, 12, 16, tzinfo=datetime.UTC)


def world(row: str) -> Any:
    return parse(f'format = 2\nname = "w"\n\n[[entry]]\nslug = "mira"\n{row}\n')


def holding(*entries: EntryState, **named: Any) -> LibraryState:
    state = library()
    state.entries = {e.id: e for e in entries}
    for name, value in named.items():
        setattr(state, name, value)
    return state


def mira(kinds: tuple[str, ...] = ("being",), name: str = "Mira", **fields: Any) -> EntryState:
    found = entry("mira", **fields)
    found.name, found.kinds = name, list(kinds)
    return found


def described(*texts: tuple[str, str]) -> InformationOut:
    return InformationOut.model_validate(
        {
            "id": uuid.uuid4(),
            "title": "Mira",
            "type": "description",
            "is_public": True,
            "order": 0,
            "updated_at": NOW,
            "payloads": [
                {
                    "kind": "description",
                    "id": uuid.uuid4(),
                    "order": order,
                    "updated_at": NOW,
                    "content": content,
                    "locale": locale,
                }
                for order, (content, locale) in enumerate(texts)
            ],
        }
    )


def rows(plan: Plan) -> list[tuple[str, str, str, str]]:
    return [(a.verb, a.kind, a.key, a.detail) for a in plan.actions]


def test_a_renamed_entry_is_a_change_that_shows_both_names() -> None:
    plan = make_plan(world('name = "Mira Vane"\nkinds = ["being"]'), holding(mira()))

    assert rows(plan) == [("change", "name", "mira", "Mira -> Mira Vane")]
    assert plan.exit_code() == 2
    said = plan_json(plan)["actions"][0]
    assert (said["from"], said["to"]) == ("Mira", "Mira Vane")


@pytest.mark.parametrize("kinds", [(), ("feature",)])
def test_a_name_the_api_cannot_change_is_refused(kinds: tuple[str, ...]) -> None:
    doc = world(f'name = "Mira Vane"\nkinds = [{", ".join(repr(k) for k in kinds)}]')
    plan = make_plan(doc, holding(mira(kinds)))

    assert plan.actions == [] and plan.exit_code() == 1
    assert "entry mira: it is called Mira here" in plan.problems[0]


def test_an_entry_that_gains_a_kind_gains_it_first_and_is_then_renamed() -> None:
    doc = world('name = "Mira Vane"\nkinds = ["being", "location"]')
    plan = make_plan(doc, holding(mira(())))

    assert [(a.kind, a.key, a.level) for a in plan.actions] == [
        ("kind", "mira: being", CHANGE),
        ("kind", "mira: location", CHANGE),
        ("name", "mira", CHANGE),
    ]


def test_a_kind_the_document_does_not_name_is_a_note_and_one_it_leaves_out_is_nothing() -> None:
    more = make_plan(world('name = "Mira"\nkinds = ["being"]'), holding(mira(("being", "fact"))))
    silent = make_plan(world('name = "Mira"'), holding(mira()))

    assert more.actions == []
    assert "is also fact in the library" in more.notes[0]
    assert silent.actions == [] and silent.notes == []


def test_public_is_compared_for_an_item_and_refused_for_anything_else() -> None:
    sword = mira(("item",))
    doc = world('name = "Mira"\npublic = true')

    assert rows(make_plan(doc, holding(sword, public={sword.id: False}))) == [
        ("change", "public", "mira", "false -> true")
    ]
    assert make_plan(doc, holding(sword, public={sword.id: True})).actions == []
    assert "it is no item" in make_plan(doc, holding(mira())).problems[0]


def test_a_features_columns_are_compared() -> None:
    sight = mira(("feature",))
    columns = {sight.id: {"repeatable": False, "starts_inactive": True}}
    doc = world('name = "Mira"\nkinds = ["feature"]\nrepeatable = true\nstarts_inactive = true')

    plan = make_plan(doc, holding(sight, feature_columns=columns))

    assert rows(plan) == [("change", "data", "mira: feature", "repeatable: false -> true")]


def ends(**data: Any) -> LibraryState:
    gate, coast = entry("gate"), entry("coast")
    road = mira(("connection",))
    held = {"end_a": gate.id, "end_b": coast.id, "one_way": False, **data}
    return holding(gate, coast, road, kind_data={road.id: {"connection": held}})


def test_the_ends_of_a_connection_are_compared_by_slug() -> None:
    row = 'name = "Mira"\nkinds = ["connection"]\nconnection = { end_a = "gate", end_b = "%s"%s }'

    assert make_plan(world(row % ("coast", "")), ends()).actions == []
    # `one_way` is not named, so what the library says of it stands.
    assert make_plan(world(row % ("coast", "")), ends(one_way=True)).actions == []
    plan = make_plan(world(row % ("gate", ", one_way = true")), ends())
    assert rows(plan) == [
        ("change", "data", "mira: connection", "end_b: coast -> gate; one_way: false -> true")
    ]


def test_a_change_that_names_something_new_is_made_after_it() -> None:
    doc = world(
        'name = "Mira"\nkinds = ["connection"]\nconnection = { end_a = "gate", end_b = "isle" }\n'
        '\n[[entry]]\nslug = "isle"\nname = "Isle"'
    )
    plan = make_plan(doc, ends())

    levels = {a.kind: a.level for a in plan.actions}
    assert CHANGE < ENTRY <= levels["entry"] < levels["data"] == CHANGE_LATER


def period() -> LibraryState:
    tides = entry("tides")
    day = mira(("calendar_period",))
    data = {"calendar": tides.id, "year": 412}
    return holding(tides, day, kind_data={day.id: {"calendar_period": data}})


def test_what_the_api_does_not_change_of_a_kind_is_refused_with_the_reason() -> None:
    row = (
        'name = "Mira"\nkinds = ["calendar_period"]\n'
        'calendar_period = { calendar = "tides", year = %d }'
    )

    assert make_plan(world(row % 412), period()).problems == []
    plan = make_plan(world(row % 413), period())
    assert plan.actions == []
    assert plan.problems == [
        "entry mira's calendar_period: year: 412 -> 413. The API does not change the year of a "
        "calendar period."
    ]


SEGMENTS = [{"key": "thaw", "name": "Thaw", "days": 40}]


def test_what_the_api_fills_into_a_definition_is_no_difference() -> None:
    tides = mira(("calendar",))
    held = {
        "format": "lorenzo.calendar/1",
        "segments": [{**SEGMENTS[0], "kind": "month", "in_week": True}],
        "moons": [],
    }
    state = holding(tides, kind_data={tides.id: {"calendar": {"definition": held}}})
    row = (
        'name = "Mira"\nkinds = ["calendar"]\n[entry.calendar.definition]\n'
        'segments = [{ key = "thaw", name = "Thaw", days = %d }]'
    )

    assert make_plan(world(row % 40), state).actions == []
    assert rows(make_plan(world(row % 41), state)) == [
        ("change", "data", "mira: calendar", "definition: segments")
    ]
    assert "definition" in make_plan(world(row % 0), state).problems[0]


def test_a_list_only_grows_and_says_what_is_beyond_it() -> None:
    old, new = entry("old"), entry("new")
    state = holding(old, new, mira(("item",)))
    held = next(e for e in state.entries.values() if e.slug == "mira")
    held.parent_ids = [old.id]
    doc = world('name = "Mira"\nparents = ["new"]')

    plan = make_plan(doc, state)
    assert rows(plan) == [("change", "parents", "mira", "+ new")]
    assert plan.notes == ["entry mira: 1 more parent in the library: old."]

    pruned = make_plan(doc, state, prune=True)
    assert rows(pruned)[1] == ("remove", "parents", "mira", "- old")
    assert pruned.notes == [] and pruned.problems == []


def test_a_parent_the_document_attaches_is_not_beyond_its_list() -> None:
    old = entry("old")
    held = mira(("item",))
    held.parent_ids = [old.id]
    doc = world('name = "Mira"\nparents = []\n\n[[attach]]\nentry = "mira"\nparent = "old"')

    plan = make_plan(doc, holding(old, held), prune=True)

    assert plan.actions == [] and plan.notes == []


def stats(kind: str, *, role: str | None = None, **extra: object) -> tuple[LibraryState, uuid.UUID]:
    of = group("traits", role=role)
    found = stat("trait", of, kind, **extra)
    return holding(mira(), groups={"traits": of}, stats={"trait": found}), found.id


def test_a_text_value_is_compared_as_it_is_written() -> None:
    state, trait = stats("text")
    next(iter(state.entries.values())).values = {trait: "red"}

    assert make_plan(world('name = "Mira"\nstats = { trait = "red" }'), state).actions == []
    plan = make_plan(world('name = "Mira"\nstats = { trait = "Red" }'), state)
    assert rows(plan) == [("change", "value", "mira: trait", "red -> Red")]


def test_a_tag_more_in_the_library_is_a_note_that_prune_removes() -> None:
    state, trait = stats("bool", role="tags")
    next(iter(state.entries.values())).values = {trait: True}
    doc = world('name = "Mira"\ntags = []')

    assert make_plan(doc, state).notes == ["entry mira: 1 more tag in the library: trait."]
    assert rows(make_plan(doc, state, prune=True)) == [("remove", "tag", "mira: trait", "")]


def test_a_description_that_differs_is_rewritten_and_counted_in_lines() -> None:
    held = mira()
    held.information = [described(("One.\nTwo.\n", "en-US"), ("Eins.", "de"))]
    row = 'name = "Mira"\ndescription = """\n%s"""'

    assert make_plan(world(row % "One.\nTwo."), holding(held)).actions == []
    plan = make_plan(world(row % "One.\nTwo and a half.\nThree."), holding(held))
    assert rows(plan) == [("change", "description", "mira", "+2 -1 lines")]
    assert plan.actions[0].as_json()["from"] == "One.\nTwo.\n"


def test_a_description_of_several_texts_is_refused_not_joined() -> None:
    held = mira()
    held.information = [described(("One.", "en-US"), ("Two.", "en-US"))]

    plan = make_plan(world('name = "Mira"\ndescription = "Three."'), holding(held))

    assert "is 2 texts in the library" in plan.problems[0]


def test_a_text_in_another_language_is_left_alone_and_an_export_says_it_leaves_it_out() -> None:
    held = mira(("item",))
    held.information = [described(("One.", "en-US"), ("Eins.", "de"))]
    held.parent_ids = []
    state = holding(held, entry("under", held))

    doc = export(state, None)

    assert [e.description for e in doc.entry] == ["One."]
    assert state.notes == [
        "mira: 1 more part of its description left out (another language, or no text)."
    ]
    assert make_plan(doc, state).actions == []


def test_keep_overwrites_nothing_adds_what_is_missing_and_lists_the_rest() -> None:
    of = group("traits")
    might, wit = stat("might", of), stat("wit", of)
    new = entry("new")
    held = mira(("being",), values={might.id: 3})
    state = holding(new, held, groups={"traits": of}, stats={"might": might, "wit": wit})
    doc = world('name = "Mira Vane"\nparents = ["new"]\nstats = { might = 4, wit = 2 }')

    plan = make_plan(doc, state, keep=True)

    assert rows(plan) == [
        ("change", "parents", "mira", "+ new"),
        ("create", "value", "mira: wit", "2"),
    ]
    assert [(a.kind, a.key) for a in plan.kept] == [("name", "mira"), ("value", "mira: might")]
    assert plan.exit_code() == 2
    only_kept = make_plan(world('name = "Mira Vane"'), state, keep=True)
    assert (len(only_kept.kept), only_kept.exit_code()) == (1, 0)
    refused = make_plan(world('name = "Mira Vane"'), holding(mira(())), keep=True)
    assert (refused.problems, len(refused.kept), refused.exit_code()) == ([], 1, 0)


def test_keep_sets_a_field_of_a_stat_the_library_says_nothing_of() -> None:
    state, _ = stats("int", max_value=10.0)
    doc = parse(
        'format = 1\nname = "n"\n[[stat]]\nname = "trait"\ngroup = "traits"\ntype = "int"\n'
        'max = 20\nunit = "kg"\n'
    )
    plan = make_plan(doc, state, keep=True)

    assert rows(plan) == [("change", "stat", "trait", "unit")]
    assert [(a.key, a.detail) for a in plan.kept] == [("trait", "max")]


def test_an_enum_gains_values_after_those_it_has_and_is_not_put_in_another_order() -> None:
    state, _ = stats("enum", enum_values=["low", "high"])
    row = (
        'format = 1\nname = "n"\n[[stat]]\nname = "trait"\ngroup = "traits"\n'
        'type = "enum"\nvalues = %s\n'
    )

    assert rows(make_plan(parse(row % '["low", "high", "huge"]'), state)) == [
        ("create", "enum value", "trait: huge", "")
    ]
    assert make_plan(parse(row % '["low"]'), state).notes == [
        "stat trait: 1 more value in the library: high."
    ]
    assert (
        "its values are low, high here"
        in make_plan(parse(row % '["high", "low"]'), state).problems[0]
    )


def test_what_counts_as_the_same() -> None:
    assert same("W6", "1d6") and same("Rare", "rare") and not same("Rare", "rare", "text")
    assert same(4, 4.0) and not same(True, 1)
    assert alike({"period": "29.5", "offset": None}, {"period": 29.5})
    assert not alike([1, 2], [1]) and not alike({"a": True}, {"a": 1.5})
    assert from_to(None, True) == "nothing -> true"
    assert from_to("a" * 60, "b").startswith("a" * 39 + "…")
    assert lines_changed("a\nb", "a\nc\nd") == "+2 -1 lines"
