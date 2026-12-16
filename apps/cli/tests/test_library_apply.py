"""A run of a plan (ADR 0576): what it says while it goes, how it stops, and what it says at the
end. No API: each write is a function of the test."""

from __future__ import annotations

import io
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from rich.console import Console

from lorenzo_cli import console
from lorenzo_cli.client.models import TenantOut
from lorenzo_cli.interrupts import stoppable
from lorenzo_cli.library import writer
from lorenzo_cli.library.document import Document
from lorenzo_cli.library.planner import AFTER_ENTRIES, ENTRY, GROUP, STAT, Action, Plan
from lorenzo_cli.library.render import by_kind, print_result
from lorenzo_cli.library.state import LibraryState
from lorenzo_cli.library.writer import Result, apply, level_name

TENANT = TenantOut.model_construct(id=uuid.uuid4(), slug="table", name="Table")


def plan(*levels: tuple[int, str, int], kept: list[Action] | None = None) -> Plan:
    """(level, kind, how many) for each level."""
    actions = [
        Action("create", kind, f"{kind}-{level}-{n}", level=level)
        for level, kind, count in levels
        for n in range(count)
    ]
    return Plan(Document(format=1, name="wg"), TENANT, actions=actions, kept=kept or [])


@pytest.fixture
def run(monkeypatch: pytest.MonkeyPatch) -> Callable[..., Result]:
    """`apply` with a function for each write."""

    def running(of: Plan, write: Callable[[Action], None] = lambda a: None, **more: Any) -> Result:
        monkeypatch.setattr(writer._Writer, "run", lambda self, action: write(action))
        return apply(None, of, LibraryState(tenant=TENANT), **more)  # type: ignore[arg-type]

    return running


@pytest.fixture
def stderr(monkeypatch: pytest.MonkeyPatch) -> Iterator[io.StringIO]:
    stream = io.StringIO()
    monkeypatch.setattr(console, "err", Console(file=stream, force_terminal=False, width=120))
    console.reset()
    yield stream
    console.reset()


WORLD = plan((GROUP, "group", 2), (STAT, "stat", 3), (ENTRY, "entry", 4), (ENTRY + 1, "entry", 5))


def test_on_a_pipe_each_level_is_one_plain_line_as_it_ends(
    run: Callable[..., Result], stderr: io.StringIO
) -> None:
    with console.levels(len(WORLD.actions)) as levels:
        run(WORLD, levels=levels)

    # The depths of the entries are one level to a reader.
    assert stderr.getvalue().splitlines() == [
        "Groups: 2 written, 0:00",
        "Stats: 3 written, 0:00",
        "Entries: 9 written, 0:00",
    ]
    assert "\x1b" not in stderr.getvalue()


@pytest.mark.parametrize("flag", ["quiet", "json"])
def test_quiet_and_json_say_nothing_of_the_levels(
    flag: str, run: Callable[..., Result], stderr: io.StringIO
) -> None:
    console.configure(**{flag: True})
    with console.levels(len(WORLD.actions)) as levels:
        run(WORLD, levels=levels)
    assert stderr.getvalue() == ""


def test_no_progress_at_a_terminal_is_the_plain_lines(
    run: Callable[..., Result], monkeypatch: pytest.MonkeyPatch
) -> None:
    stream = io.StringIO()
    terminal = Console(file=stream, force_terminal=True, width=120, color_system=None)
    monkeypatch.setattr(console, "err", terminal)
    console.reset()
    console.configure(no_progress=True)
    with console.levels(len(WORLD.actions)) as levels:
        run(WORLD, levels=levels)
    console.reset()
    assert stream.getvalue().splitlines()[0] == "Groups: 2 written, 0:00"
    assert "\x1b" not in stream.getvalue()


def test_the_bar_counts_rows_names_the_level_and_never_goes_back(
    run: Callable[..., Result], monkeypatch: pytest.MonkeyPatch
) -> None:
    stream = io.StringIO()
    monkeypatch.setattr(
        console, "err", Console(file=stream, force_terminal=True, width=120, color_system=None)
    )
    console.reset()
    monkeypatch.delenv("NO_COLOR", raising=False)
    said: list[str] = []
    with console.levels(len(WORLD.actions)) as levels:
        show = levels._show
        monkeypatch.setattr(levels, "_show", lambda: (said.append(levels.now()), show()))
        run(WORLD, levels=levels)

    assert said[0] == "Groups 0 of 2 · 0 of 14"
    assert said[-1] == "Entries 9 of 9 · 14 of 14"
    assert "Stats 1 of 3 · 3 of 14" in said
    counts = [int(line.split("· ")[1].split(" of")[0]) for line in said]
    assert counts == sorted(counts)
    assert "Entries 9 of 9 · 14 of 14" in stream.getvalue()


def test_a_clock_is_short() -> None:
    assert [console.clock(s) for s in (0, 41.9, 725, 3750)] == ["0:00", "0:41", "12:05", "1:02:30"]


def test_every_level_has_a_name() -> None:
    assert [level_name(n) for n in (GROUP, ENTRY, ENTRY + 30, AFTER_ENTRIES)] == [
        "Groups",
        "Entries",
        "Entries",
        "Values and texts",
    ]


def test_the_result_is_in_the_plan_s_order_whatever_finished_first(
    run: Callable[..., Result],
) -> None:
    def write(action: Action) -> None:
        time.sleep(0.02 if action.key.endswith("-0") else 0)

    result = run(WORLD, write)
    assert result.done == WORLD.actions
    assert not result.interrupted


def test_a_failure_stops_the_levels_after_its_own(
    run: Callable[..., Result], stderr: io.StringIO
) -> None:
    def write(action: Action) -> None:
        if action.key == "stat-2-1":
            raise ValueError("no such group")

    with console.levels(len(WORLD.actions)) as levels:
        result = run(WORLD, write, levels=levels)

    assert [a.key for a in result.done] == ["group-1-0", "group-1-1", "stat-2-0", "stat-2-2"]
    assert [(a.key, why) for a, why in result.failed] == [("stat-2-1", "ValueError: no such group")]
    assert len(result.skipped) == 9
    assert stderr.getvalue().splitlines()[-1] == "Stats: 2 written, 1 refused, 0:00"


def test_the_first_signal_waits_for_the_requests_in_flight_and_starts_none(
    run: Callable[..., Result], stderr: io.StringIO
) -> None:
    many = plan((GROUP, "group", 1), (ENTRY, "entry", 100), (AFTER_ENTRIES, "value", 5))
    begun: list[str] = []
    at = threading.Barrier(writer.CONCURRENCY)

    def write(action: Action) -> None:
        begun.append(action.key)
        if action.kind == "entry":
            if at.wait(5) == 0:  # four are in flight
                signal.raise_signal(signal.SIGINT)
            time.sleep(0.3)

    before = signal.getsignal(signal.SIGINT)
    with stoppable() as stop:
        result = run(many, write, stop=stop)

    assert signal.getsignal(signal.SIGINT) is before
    assert result.interrupted and result.unknown == [] and result.failed == []
    assert len(begun) == 1 + writer.CONCURRENCY
    assert [a.key for a in result.done] == [a.key for a in many.actions if a.key in begun]
    assert len(result.skipped) == len(many.actions) - len(begun)
    assert "Ctrl-C again stops at once" in stderr.getvalue()


def test_the_second_signal_stops_at_once_and_the_rows_in_flight_are_unknown(
    run: Callable[..., Result], stderr: io.StringIO
) -> None:
    many = plan((ENTRY, "entry", 100))
    at = threading.Barrier(writer.CONCURRENCY)
    over = threading.Event()

    def write(action: Action) -> None:
        if at.wait(5) == 0:
            signal.raise_signal(signal.SIGINT)
            time.sleep(0.3)
            signal.raise_signal(signal.SIGINT)
        over.wait(10)

    began = time.monotonic()
    with stoppable() as stop:
        result = run(many, write, stop=stop)
    took = time.monotonic() - began
    over.set()

    assert took < 5
    assert result.interrupted and result.done == []
    assert len(result.unknown) == writer.CONCURRENCY
    assert len(result.skipped) == 100 - writer.CONCURRENCY


def test_the_summary_counts_each_kind_of_row_and_lists_what_was_refused(
    monkeypatch: pytest.MonkeyPatch, stderr: io.StringIO
) -> None:
    stream = io.StringIO()
    monkeypatch.setattr(console, "out", Console(file=stream, force_terminal=False, width=120))
    group, name, gone, value = (
        Action("create", "group", "traits"),
        Action("change", "name", "mira"),
        Action("remove", "tag", "mira: haunted"),
        Action("create", "value", "mira: might"),
    )
    kept = Action("change", "name", "seal")
    of = Plan(
        Document(format=1, name="wg"), TENANT, actions=[group, name, gone, value], kept=[kept]
    )
    result = Result(
        done=[group, gone], failed=[(name, "Not yours.")], skipped=[value], interrupted=True
    )

    assert by_kind(of, result)[1] == {
        "kind": "name",
        "created": 0,
        "changed": 0,
        "removed": 0,
        "kept": 1,
        "refused": 1,
        "not_reached": 0,
        "unknown": 0,
    }
    print_result(of, result)
    table = [line.split() for line in stream.getvalue().splitlines()]
    assert table[0] == ["✓", "done:", "2", "written."]
    assert table[1] == ["what", "created", "removed", "kept", "refused", "not", "reached"]
    assert table[2:] == [["group", "1"], ["name", "1", "1"], ["tag", "1"], ["value", "1"]]
    assert stderr.getvalue().splitlines() == [
        "✗ error: change name mira: Not yours.",
        "⚠ warning: 1 not written, after the interruption; apply again to finish.",
    ]

    result.unknown, result.differences = [value], [name]
    print_result(of, result)
    assert "may or may not be written: value mira: might." in stderr.getvalue()
    assert "not as the files say: name mira" in stderr.getvalue()
    print_result(of, Result(done=[group], differences=[]))
    assert "The library matches the files." in stream.getvalue()


TWICE = """
import signal, threading, time
from lorenzo_cli import interrupts
from lorenzo_cli.library import writer
from lorenzo_cli.library.state import LibraryState
from test_library_apply import ENTRY, TENANT, plan

four = threading.Barrier(writer.CONCURRENCY)

def write(self, action):
    four.wait(10)
    if action.key.endswith("-0"):
        signal.raise_signal(signal.SIGINT)
        time.sleep(0.3)
        signal.raise_signal(signal.SIGINT)
    time.sleep(60)

writer._Writer.run = write
with interrupts.stoppable() as stop:
    result = writer.apply(None, plan((ENTRY, "entry", 9)), LibraryState(tenant=TENANT), stop=stop)
print(len(result.unknown), "unknown")
interrupts.leave_now()
"""


def test_leaving_at_once_does_not_wait_for_the_requests_in_flight() -> None:
    """In a process of its own: the threads would keep it alive until each request is answered."""
    left = subprocess.run(
        [sys.executable, "-c", TWICE],
        cwd=Path(__file__).parent,
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert left.returncode == 130, left.stderr
    assert left.stdout.split() == ["4", "unknown"]
    assert "Traceback" not in left.stderr
