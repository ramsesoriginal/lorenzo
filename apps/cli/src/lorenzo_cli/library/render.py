"""A plan and its result, for a person (a table with a symbol and a word on every row) and as
`--json` (ADR 0495)."""

from __future__ import annotations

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
        document["result"] = result.as_json()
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


def print_result(result: Result) -> None:
    done = len(result.done)
    console.out.print(console.status("done", f"{done} written."), soft_wrap=True)
    for action, why in result.failed:
        console.error(f"{action.verb} {action.kind} {action.key}: {why}")
    if result.skipped:
        console.warning(
            f"{len(result.skipped)} not written, after the failure; apply again to finish."
        )
