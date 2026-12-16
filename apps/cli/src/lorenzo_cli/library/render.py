"""A plan and its result, for a person (a table with a symbol and a word on every row) and as
`--json` (ADR 0495)."""

from __future__ import annotations

from collections import Counter
from typing import Any

from rich.table import Table
from rich.text import Text

from lorenzo_cli import console
from lorenzo_cli.library.planner import Action, Plan
from lorenzo_cli.library.writer import Result
from lorenzo_cli.terminal_script import safe


def plan_json(plan: Plan, result: Result | None = None) -> dict[str, Any]:
    document: dict[str, Any] = {
        "document": plan.document.name,
        "library": plan.tenant.slug,
        "prune": plan.prune,
        "keep": plan.keep,
        "counts": plan.counts(),
        "actions": [a.as_json() for a in plan.actions],
        "kept": [a.as_json() for a in plan.kept],
        "problems": plan.problems,
        "notes": plan.notes,
    }
    if result is not None:
        document["result"] = {**result.as_json(), "by_kind": by_kind(plan, result)}
    return document


def counts_line(plan: Plan) -> str:
    counts = plan.counts()
    said = [f"{counts['create']} to create", f"{counts['change']} to change"]
    if plan.prune:
        said.append(f"{counts['remove']} to remove")
    if plan.kept:
        said.append(f"{len(plan.kept)} kept as the library has them")
    return ", ".join(said)


# A plan longer than this shows what it creates as a count per kind; what it changes or removes in
# what a library already holds is always listed row by row (until it is this long itself).
LONG = 30
# How many names a summary row shows before "and N more".
EXAMPLES = 3


def print_plan(plan: Plan, *, full: bool = False) -> None:
    out = console.out
    out.print(
        Text(f"{plan.document.name} into {plan.tenant.slug}: {counts_line(plan)}."), soft_wrap=True
    )
    # Each row with the word it is listed under: a kept one is a change that is not made.
    rows: list[tuple[str, Action]] = [(a.verb, a) for a in plan.actions]
    rows += [("kept", a) for a in plan.kept]
    listed, summed = rows, []
    if not full and len(rows) > LONG:
        listed = [r for r in rows if r[0] != "create"]
        summed = [r for r in rows if r[0] == "create"]
        if len(listed) > LONG:
            listed, summed = [], rows
    if summed:
        groups: dict[tuple[str, str], list[str]] = {}
        for word, action in summed:
            groups.setdefault((word, action.kind), []).append(action.key)
        table = Table("", "what", "how many", "for example", box=None, pad_edge=False)
        for (word, kind), keys in groups.items():
            more = f", and {len(keys) - EXAMPLES} more" if len(keys) > EXAMPLES else ""
            table.add_row(
                console.status(word),
                kind,
                str(len(keys)),
                Text(safe(", ".join(keys[:EXAMPLES]) + more)),
            )
        out.print(table)
    if listed:
        table = Table("", "what", "name", "detail", box=None, pad_edge=False)
        for word, action in listed:
            table.add_row(
                console.status(word),
                action.kind,
                Text(safe(action.key)),
                Text(safe(action.detail)),
            )
        out.print(table)
    if summed:
        console.notice(
            f"{len(summed)} rows are counted, not listed: --full lists each one, "
            "--json has them all."
        )
    for note in plan.notes:
        console.err.print(console.status("note", note), soft_wrap=True)
    for problem in plan.problems:
        console.err.print(console.status("refused", problem), soft_wrap=True)


def by_kind(plan: Plan, result: Result) -> list[dict[str, Any]]:
    """For each kind of row, in the plan's order, how many were created, changed and so on."""
    counted: dict[str, Counter[str]] = {}
    for a in [*plan.actions, *plan.kept]:
        counted.setdefault(a.kind, Counter())
    said = {"create": "created", "change": "changed", "remove": "removed"}
    for a in result.done:
        counted[a.kind][said[a.verb]] += 1
    for word, actions in (
        ("kept", plan.kept),
        ("refused", [a for a, _ in result.failed]),
        ("not reached", result.skipped),
        ("unknown", result.unknown),
    ):
        for a in actions:
            counted[a.kind][word] += 1
    return [
        {"kind": kind} | {word.replace(" ", "_"): counts[word] for word in OUTCOMES}
        for kind, counts in counted.items()
    ]


OUTCOMES = ("created", "changed", "removed", "kept", "refused", "not reached", "unknown")


def print_result(plan: Plan, result: Result) -> None:
    """The same after success, failure and interruption (ADR 0576): what happened to each kind of
    row, then each refused row with the API's message, then where the library differs."""
    out = console.out
    out.print(console.status("done", f"{len(result.done)} written."), soft_wrap=True)
    rows = by_kind(plan, result)
    shown = [w for w in OUTCOMES if any(row[w.replace(" ", "_")] for row in rows)]
    table = Table("what", *shown, box=None, pad_edge=False)
    for row in rows:
        table.add_row(row["kind"], *(str(row[w.replace(" ", "_")] or "") for w in shown))
    out.print(table)
    for action, why in result.failed:
        console.error(f"{action.verb} {action.kind} {action.key}: {why}")
    if result.unknown:
        names = ", ".join(f"{a.kind} {a.key}" for a in result.unknown)
        console.warning(
            f"stopped at once: {len(result.unknown)} sent without an answer, so they may or may "
            f"not be written: {names}."
        )
    if result.skipped:
        after = "the interruption" if result.interrupted else "the failure"
        console.warning(f"{len(result.skipped)} not written, after {after}; apply again to finish.")
    if result.differences:
        for action in result.differences:
            console.error(f"not as the files say: {action.kind} {action.key}: {action.detail}")
    elif result.differences is not None:
        out.print(console.status("done", "The library matches the files."), soft_wrap=True)
