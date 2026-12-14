"""The library document against the real API (ADR 0498, ADR 0499): applied, applied again with
nothing to do, exported back to the same document, and edited one row at a time."""

from __future__ import annotations

import json
import tomllib
from pathlib import Path

from e2e.helpers import make_tenant, run_cli
from e2e.stack import Stack

DOCUMENT = """
format = 1
name = "ds"

[system]
slug = "ds"
name = "Dust and Sun"
root = "ds-root"

[[group]]
name = "ds_vitals"
system = true
position = 0

[[stat]]
name = "ds_stamina"
group = "ds_vitals"
type = "int"
min = 0
max = 20
position = 0

[[stat]]
name = "ds_wounds"
group = "ds_vitals"
type = "int"
max_hint = "ds_stamina"
position = 1

[[stat]]
name = "ds_bite"
group = "ds_vitals"
type = "dice"
position = 2

[[entry]]
slug = "ds-root"
name = "Dust and Sun"
description = "Everything of Dust and Sun descends from this."

[[entry]]
slug = "ds-hunter"
name = "Hunter"
parents = ["ds-root"]
stats = { ds_stamina = 12, ds_bite = "1d6" }

[[entry]]
slug = "ds-stalker"
name = "Stalker"
parents = ["ds-hunter"]

[[entry]]
slug = "ds-keen-eye"
name = "Keen eye"
kinds = ["feature"]
parents = ["ds-root"]
"""


def test_a_document_is_applied_once_found_again_and_exported_back(
    stack: Stack, tmp_path: Path
) -> None:
    token = stack.creator_token("library-document")
    tenant = make_tenant(stack, token)
    path = tmp_path / "ds.toml"
    path.write_text(DOCUMENT, encoding="utf-8")

    def cli(*args: str):  # noqa: ANN202
        return run_cli(stack, token, tmp_path, *args)

    planned = cli("plan", str(path), "-t", tenant, "--json")
    assert planned.exit_code == 2, planned.output
    counts = json.loads(planned.stdout)["counts"]
    assert counts["create"] > 0 and counts["remove"] == 0

    nobody = cli("apply", str(path), "-t", tenant)
    assert nobody.exit_code == 2 and "--yes" in nobody.output  # nothing to ask, nothing written

    applied = cli("apply", str(path), "-t", tenant, "--yes", "--json")
    assert applied.exit_code == 0, applied.output
    result = json.loads(applied.stdout)["result"]
    assert result["failed"] == [] and len(result["done"]) == counts["create"] + counts["change"]

    again = cli("plan", str(path), "-t", tenant)
    assert again.exit_code == 0, again.output  # a second apply finds what the first made

    exported = cli("export", "ds", "-t", tenant)
    assert exported.exit_code == 0, exported.output
    back = tomllib.loads(exported.stdout)
    sent = tomllib.loads(DOCUMENT)
    assert back["system"] == sent["system"]
    assert [s["name"] for s in back["stat"]] == [s["name"] for s in sent["stat"]]
    # The leaf Stalker is content under the root, not vocabulary, so it is not exported.
    assert [e["slug"] for e in back["entry"]] == ["ds-root", "ds-hunter", "ds-keen-eye"]
    hunter = next(e for e in back["entry"] if e["slug"] == "ds-hunter")
    assert hunter["stats"]["ds_stamina"] == 12
    assert hunter["stats"]["ds_bite"].lower() in ("d6", "1d6")  # the API's own notation

    # The export applies to the library it came from with nothing to do.
    (tmp_path / "back.toml").write_text(exported.stdout, encoding="utf-8")
    assert cli("plan", str(tmp_path / "back.toml"), "-t", tenant).exit_code == 0


def test_systems_and_the_vocabulary_one_row_at_a_time(stack: Stack, tmp_path: Path) -> None:
    token = stack.creator_token("library-rows")
    tenant = make_tenant(stack, token)

    def cli(*args: str):  # noqa: ANN202
        return run_cli(stack, token, tmp_path, *args)

    made = cli("system", "create", "wg", "Wrath", "-t", tenant, "--yes", "--json")
    assert made.exit_code == 0, made.output
    assert json.loads(made.stdout)["slug"] == "wg"
    assert cli("system", "create", "Bad Slug", "X", "-t", tenant, "--yes").exit_code == 1

    group = cli("stat-group", "create", "wg_attributes", "-t", tenant, "--system", "wg", "--yes")
    assert group.exit_code == 0, group.output
    refused = cli(
        "stat-definition", "create", "strength", "-t", tenant,
        "--group", "wg_attributes", "--type", "int", "--yes",
    )  # fmt: skip
    assert refused.exit_code == 1 and "wg_strength" in refused.output
    bounded = cli(
        "stat-definition", "create", "wg_strength", "-t", tenant,
        "--group", "wg_attributes", "--type", "int", "--min", "1", "--max", "12", "--yes",
    )  # fmt: skip
    assert bounded.exit_code == 0, bounded.output

    listed = json.loads(
        cli("stat-definition", "list", "-t", tenant, "--system", "wg", "--json").stdout
    )
    strength = next(s for s in listed["stat_definitions"] if s["name"] == "wg_strength")
    assert (strength["min_value"], strength["max_value"]) == (1, 12)
    table = cli("stat-group", "list", "-t", tenant)
    assert "wg_attributes" in table.output and "wg" in table.output

    shown = json.loads(cli("system", "show", "wg", "-t", tenant, "--json").stdout)
    assert shown["groups"] == ["wg_attributes"]
    still_used = cli("system", "delete", "wg", "-t", tenant, "--yes")
    assert still_used.exit_code == 1 and "wg_attributes" in still_used.output


def test_the_schema_needs_no_login(stack: Stack, tmp_path: Path) -> None:
    schema = run_cli(stack, "", tmp_path, "schema", "document")
    assert schema.exit_code == 0
    assert json.loads(schema.stdout)["title"] == "Lorenzo library document"
    plan = json.loads(run_cli(stack, "", tmp_path, "schema", "output", "plan").stdout)
    assert "actions" in plan["properties"]


WORLD = """
format = 2
name = "w"

[system]
slug = "w"
name = "World"
root = "w-root"

[[entry]]
slug = "w-root"
name = "World"

[[entry]]
slug = "w-harbor"
name = "Harbor"
kinds = ["item", "location", "map"]
parents = ["w-root"]
map = { system = { format = "lorenzo.map-system/1", kind = "plane", extent = [0, 0, 1000, 800] } }

[[entry]]
slug = "w-gate"
name = "Gate"
kinds = ["location"]
parents = ["w-root"]

[[entry]]
slug = "w-road"
name = "Road"
kinds = ["connection"]
parents = ["w-root"]
connection = { end_a = "w-harbor", end_b = "w-gate", one_way = true }

[[entry]]
slug = "w-ferry"
name = "Ferry"
kinds = ["connection"]
parents = ["w-root"]
connection = { end_a = "w-harbor", end_b = "w-ferry-back" }

[[entry]]
slug = "w-ferry-back"
name = "Ferry back"
kinds = ["connection"]
parents = ["w-root"]
connection = { end_a = "w-ferry", end_b = "w-gate" }

[[entry]]
slug = "w-reckoning"
name = "Reckoning"
kinds = ["calendar"]
parents = ["w-root"]

[entry.calendar.definition]
format = "lorenzo.calendar/1"
segments = [{ key = "first", name = "First", days = 27 }]

[[entry]]
slug = "w-year-1"
name = "Year 1"
kinds = ["calendar_period"]
parents = ["w-root"]
calendar_period = { calendar = "w-reckoning", year = 1 }

[[entry]]
slug = "w-first-1"
name = "First, 1"
kinds = ["calendar_period"]
parents = ["w-root"]
calendar_period = { calendar = "w-reckoning", year = 1, segment = "first", parent_period = "w-year-1" }

[[entry]]
slug = "w-saga"
name = "Saga"
kinds = ["book"]
parents = ["w-root"]

[[entry]]
slug = "w-saga-first"
name = "Saga, first edition"
kinds = ["edition"]
parents = ["w-root"]
edition = { book = "w-saga" }

[[entry]]
slug = "w-saga-two"
name = "Saga, a book and an edition"
kinds = ["book", "edition"]
parents = ["w-root"]
edition = { book = "w-saga" }

[[entry]]
slug = "w-tale"
name = "Tale"
kinds = ["scene"]
parents = ["w-root"]

[[entry]]
slug = "w-tale-told"
name = "Tale, on its own"
kinds = ["scene_appearance"]
parents = ["w-root"]
scene_appearance = { scene = "w-tale" }

[[entry]]
slug = "w-everything"
name = "Everything"
parents = ["w-harbor", "w-gate", "w-road", "w-ferry", "w-ferry-back", "w-reckoning", "w-year-1", "w-first-1", "w-saga", "w-saga-first", "w-saga-two", "w-tale", "w-tale-told"]
"""


def test_every_kind_and_its_data_go_in_and_come_back_out(stack: Stack, tmp_path: Path) -> None:
    """RFC 0059: format 2 carries each kind's own data; ends and periods rest on entries made
    first, and the ferries, each the end of the other, get their kind once both exist."""
    token = stack.creator_token("library-kinds")
    tenant = make_tenant(stack, token)
    path = tmp_path / "w.toml"
    path.write_text(WORLD, encoding="utf-8")

    def cli(*args: str):  # noqa: ANN202
        return run_cli(stack, token, tmp_path, *args)

    applied = cli("apply", str(path), "-t", tenant, "--yes", "--json")
    assert applied.exit_code == 0, applied.output
    assert json.loads(applied.stdout)["result"]["failed"] == []

    exported = cli("export", "w", "-t", tenant)
    assert exported.exit_code == 0, exported.output
    back = {e["slug"]: e for e in tomllib.loads(exported.stdout)["entry"]}
    sent = {e["slug"]: e for e in tomllib.loads(WORLD)["entry"]}
    assert tomllib.loads(exported.stdout)["format"] == 2
    for slug, entry in sent.items():
        if slug == "w-everything":
            continue  # a leaf, not vocabulary
        assert back[slug].get("kinds", ["item"]) == entry.get("kinds", ["item"]), slug
        for kind in ("connection", "calendar_period", "edition", "scene_appearance"):
            if kind in entry:
                assert (
                    back[slug][kind] == {"one_way": False, **entry[kind]}
                    or back[slug][kind] == entry[kind]
                ), slug
    assert back["w-harbor"]["map"]["system"]["kind"] == "plane"
    assert back["w-reckoning"]["calendar"]["definition"]["segments"][0]["key"] == "first"

    (tmp_path / "back.toml").write_text(exported.stdout, encoding="utf-8")
    again = cli("plan", str(tmp_path / "back.toml"), "-t", tenant)
    assert again.exit_code == 0, again.output
