"""A run of `lorenzo apply` against the real API (ADR 0576): what it wrote is read back, a difference
is said, and an interrupted run is finished by the next."""

from __future__ import annotations

import json
import signal
from pathlib import Path
from typing import Any

import pytest

from e2e.stack import Stack
from e2e.test_library_wins import World, edited
from lorenzo_cli.commands import library as library_command
from lorenzo_cli.library import writer


@pytest.fixture
def empty(stack: Stack, tmp_path: Path, request: pytest.FixtureRequest) -> World:
    """The coast as a file, and a library with nothing in it."""
    return World(stack, tmp_path, f"runs-{abs(hash(request.node.name)) % 10**8}")


def test_a_run_says_its_levels_its_summary_and_that_the_library_matches(empty: World) -> None:
    applied = empty.cli("apply", str(empty.file), "-t", empty.tenant, "--yes")

    assert applied.exit_code == 0, applied.output
    lines = applied.stderr.splitlines()
    assert lines[0] == "Reading the library…"
    levels = [line.split(":")[0] for line in lines if " written, " in line]
    assert levels == ["Groups", "Stats", "Entries", "Values and texts"]
    assert "\x1b" not in applied.stderr
    assert "The library matches the files." in applied.stdout
    assert "entry" in applied.stdout and "created" in applied.stdout

    empty.write(edited())
    again = empty.apply()["result"]
    assert again["differences"] == [] and again["interrupted"] is False
    assert {
        key: row[key]
        for row in again["by_kind"]
        if row["kind"] == "name"
        for key in ("kind", "created", "changed", "removed")
    } == {"kind": "name", "created": 0, "changed": 8, "removed": 0}


def test_what_changed_while_it_ran_is_a_difference_and_exit_1(
    empty: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    write_plan = library_command.write_plan

    def and_then(client: Any, plan: Any, state: Any, **more: Any) -> Any:
        """Someone renames Mira and moves the road's end right after they are written."""
        result = write_plan(client, plan, state, **more)
        mira, road = empty.entry("mira"), empty.entry("road")
        with empty.api() as api:
            path = f"/tenants/{plan.tenant.id}"
            renamed = api.patch(f"{path}/entities/{mira['id']}", json={"name": "Mira of the Gull"})
            assert renamed.status_code == 200, renamed.text
            ends = {"end_a": mira["id"], "end_b": empty.entry("port")["id"]}
            moved = api.put(f"{path}/entities/{road['id']}/kinds/connection", json=ends)
            assert moved.status_code == 200, moved.text
        return result

    monkeypatch.setattr(library_command, "write_plan", and_then)
    result = empty.apply(code=1)["result"]

    assert result["failed"] == []
    assert {(d["kind"], d["key"]): d["detail"] for d in result["differences"]} == {
        ("name", "mira"): "Mira of the Gull -> Mira",
        ("data", "road: connection"): "end_a: mira -> coast",
    }


def test_what_keep_left_is_not_a_difference(empty: World) -> None:
    empty.apply()
    empty.write(edited())

    kept = empty.apply("--keep")

    assert kept["kept"] != [] and kept["result"]["differences"] == []


def test_a_pruned_run_is_read_back_too(empty: World) -> None:
    empty.write(edited())
    empty.apply()
    empty.write(edited().replace('parents = ["folk", "guild"]', 'parents = ["guild"]'))

    pruned = empty.apply("--prune")

    assert [(a["verb"], a["kind"]) for a in pruned["actions"]] == [("remove", "parents")]
    assert pruned["result"]["differences"] == []


def test_an_interrupted_run_says_where_it_was_and_the_next_one_finishes(
    empty: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    run = writer._Writer.run
    seen: list[str] = []

    def interrupted(self: Any, action: Any) -> None:
        seen.append(action.key)
        if len(seen) == 8:
            signal.raise_signal(signal.SIGINT)
        run(self, action)

    monkeypatch.setattr(writer._Writer, "run", interrupted)
    stopped = empty.apply(code=130)["result"]
    monkeypatch.undo()

    assert stopped["interrupted"] is True and stopped["differences"] is None
    assert stopped["failed"] == [] and stopped["unknown"] == []
    assert len(stopped["done"]) >= 8 and stopped["skipped"] != []
    assert len(stopped["done"]) == len(seen)

    rest = empty.apply()
    assert len(rest["actions"]) == len(stopped["skipped"])
    assert rest["result"]["differences"] == []
    empty.plan(code=0)


def test_the_report_has_the_shape_the_schema_gives(empty: World) -> None:
    report = empty.apply()
    said = json.loads(empty.cli("schema", "output", "apply").stdout)["$defs"]["_Result"]
    assert said["properties"].keys() == report["result"].keys() == set(said["required"])
