"""`lorenzo plan`, `apply`, `export system|neutral` and `starter` (ADR 0498): a library document
planned against a library, applied to it, and written back from it."""

from __future__ import annotations

from pathlib import Path
from typing import Annotated, Any

import typer
from rich.text import Text

from lorenzo_cli import completers, console, starters
from lorenzo_cli.client.errors import LorenzoApiError, LorenzoConnectionError
from lorenzo_cli.client.models import TenantOut
from lorenzo_cli.client.transport import LorenzoClient
from lorenzo_cli.commands.common import TenantOption
from lorenzo_cli.interrupts import INTERRUPTED, leave_now, stoppable
from lorenzo_cli.library import document as documents
from lorenzo_cli.library.document import Document, DocumentError
from lorenzo_cli.library.exporter import ExportError, chosen, export, to_toml
from lorenzo_cli.library.planner import Plan, make_plan
from lorenzo_cli.library.reading import READING, differences, read_for
from lorenzo_cli.library.render import counts_line, plan_json, print_plan, print_result
from lorenzo_cli.library.state import (
    LibraryState,
    read,
    read_feature_columns,
    read_formulas,
    read_kind_data,
    read_prerequisites,
    read_public,
)
from lorenzo_cli.library.writer import Result
from lorenzo_cli.library.writer import apply as write_plan
from lorenzo_cli.runtime import Runtime, _client, _reporting_errors, may_write
from lorenzo_cli.self_service import SelfServiceError
from lorenzo_cli.tenants import resolve_tenant

app = typer.Typer(help="Plan or apply a library document.", no_args_is_help=True)
export_app = typer.Typer(help="Write a system or the neutral vocabulary as a document.")
starter_app = typer.Typer(help="The documents that ship with the CLI.", no_args_is_help=True)

FileArgument = Annotated[
    Path | None,
    typer.Argument(dir_okay=False, help="A library document (TOML). Or name a --starter."),
]
StarterOption = Annotated[
    str | None, typer.Option("--starter", help="A document that ships with the CLI, by name.")
]
PruneOption = Annotated[
    bool,
    typer.Option(
        "--prune",
        help="Also remove what the document's system no longer names or, for a document without "
        "one, the parents and tags its entries no longer name (shown first).",
    ),
]
KeepOption = Annotated[
    bool,
    typer.Option(
        "--keep",
        help="Overwrite nothing: make what is new, add what is missing, list what differs.",
    ),
]
JsonOption = Annotated[bool, typer.Option("--json", help="Print the plan as one JSON document.")]
FullOption = Annotated[
    bool, typer.Option("--full", help="List every row of a long plan, not a count per kind.")
]


def _document(file: Path | None, starter: str | None) -> Document:
    if (file is None) == (starter is None):
        raise typer.BadParameter("Name a document file or a --starter, one of them.")
    try:
        return starters.load(starter) if starter is not None else documents.load(file)  # type: ignore[arg-type]
    except DocumentError as exc:
        raise SelfServiceError(str(exc)) from exc


def _read(client: LorenzoClient, target: TenantOut, doc: Document, *, prune: bool) -> LibraryState:
    with console.waiting(READING) as say:
        state = read(client, target, say=say if console.animated() else None)
        read_for(client, doc, state, prune=prune, say=say)
    return state


def _planned(
    runtime: Runtime, tenant: str, doc: Document, *, prune: bool, keep: bool, writes: bool
) -> tuple[Plan, LibraryState]:
    with _client(runtime, writes=writes) as client:
        target = resolve_tenant(client, tenant)
        state = _read(client, target, doc, prune=prune)
    return make_plan(doc, state, prune=prune, keep=keep), state


@app.command("plan")
def plan_command(
    ctx: typer.Context,
    tenant: TenantOption,
    file: FileArgument = None,
    starter: StarterOption = None,
    prune: PruneOption = False,
    keep: KeepOption = False,
    full: FullOption = False,
    as_json: JsonOption = False,
) -> None:
    """Work out what applying a document would do, and change nothing.

    Exit codes: 0 nothing to do (with --keep also when only kept rows remain), 2 changes pending,
    1 something it cannot do.
    """
    with _reporting_errors():
        doc = _document(file, starter)
        plan, _ = _planned(ctx.obj, tenant, doc, prune=prune, keep=keep, writes=False)
    if as_json:
        console.emit(plan_json(plan))
    else:
        print_plan(plan, full=full)
    raise typer.Exit(plan.exit_code())


@app.command("apply")
def apply_command(
    ctx: typer.Context,
    tenant: TenantOption,
    file: FileArgument = None,
    starter: StarterOption = None,
    prune: PruneOption = False,
    keep: KeepOption = False,
    dry_run: Annotated[
        bool, typer.Option("--dry-run", help="Show the plan and write nothing (as `plan`).")
    ] = False,
    yes: Annotated[bool, typer.Option("--yes", help="Don't ask before writing.")] = False,
    full: FullOption = False,
    as_json: JsonOption = False,
) -> None:
    """Apply a document: create what the library lacks and set what the document names.

    The document wins: what differs in the library is overwritten, after the plan has shown it;
    --keep leaves it. It never deletes, unless --prune; a second apply finds what the first made.
    Afterwards it reads back what it wrote and compares. Ctrl-C stops it after the requests in
    flight, with a summary; apply again to go on.
    Exit codes: 0 done or nothing to do, 2 not written (asked, declined, or --dry-run with
    changes), 1 refused, failed or not as the document says, 130 interrupted.
    """
    runtime: Runtime = ctx.obj
    with _reporting_errors():
        doc = _document(file, starter)
        with _client(runtime, writes=not dry_run) as client:
            target = resolve_tenant(client, tenant)
            state = _read(client, target, doc, prune=prune)
            plan = make_plan(doc, state, prune=prune, keep=keep)
            if not as_json:
                print_plan(plan, full=full)
            if plan.problems or dry_run or not plan.actions:
                if as_json:
                    console.emit(plan_json(plan))
                raise typer.Exit(plan.exit_code())
            if not yes and as_json:
                console.emit(plan_json(plan))
            may_write(runtime, yes=yes, question=f"Apply {doc.name}: {counts_line(plan)}?")
            with console.levels(len(plan.actions)) as levels, stoppable() as stop:
                result = write_plan(client, plan, state, levels=levels, stop=stop)
            unread = _read_back(client, plan, result)
    if as_json:
        console.emit(plan_json(plan, result))
    else:
        print_result(plan, result)
    if unread is not None:
        console.error(f"Written, but not read back: {unread}")
    elif result.differences == [] and not as_json:
        console.notice(f"Check what it wrote: lorenzo check -t {plan.tenant.slug}")
    if result.unknown:
        leave_now()
    if result.interrupted:
        raise typer.Exit(INTERRUPTED)
    raise typer.Exit(1 if result.failed or result.differences or unread is not None else 0)


def _read_back(client: LorenzoClient, plan: Plan, result: Result) -> str | None:
    """Compare what a whole run wrote with the document, into the result. What stopped the read, if
    something did: a Ctrl-C here interrupts the run, whose writes are done."""
    if result.failed or result.interrupted:
        return None
    try:
        with console.waiting("Reading back what was written") as say:
            result.differences = differences(client, plan, say=say if console.animated() else None)
    except KeyboardInterrupt:
        result.interrupted = True
        return "it was interrupted."
    except (LorenzoApiError, LorenzoConnectionError) as exc:
        return str(exc)
    return None


def _export(ctx: typer.Context, tenant: str, system: str | None, output: Path | None) -> None:
    runtime: Runtime = ctx.obj
    with _reporting_errors(), _client(runtime) as client:
        target = resolve_tenant(client, tenant)
        with console.waiting(READING) as say:
            state = read(client, target, say=say if console.animated() else None)
        try:
            entries = chosen(state, system)
            read_formulas(client, state, {e.id for e in entries})
            features = {e.id for e in entries if "feature" in e.kinds}
            read_prerequisites(client, state, features)
            read_feature_columns(client, state, features)
            read_public(client, state, {e.id for e in entries if "item" in e.kinds})
            read_kind_data(client, state, {e.id for e in entries})
            text = to_toml(export(state, system))
        except ExportError as exc:
            raise SelfServiceError(str(exc)) from exc
    for note in state.notes:
        console.notice(note)
    if output is None:
        console.out.file.write(text)
        return
    output.write_text(text, encoding="utf-8")
    console.notice(f"Wrote {output}.")


OutputOption = Annotated[
    Path | None, typer.Option("--output", "-o", dir_okay=False, help="Write it to this file.")
]


@export_app.command("system")
def export_system(
    ctx: typer.Context,
    system: Annotated[
        str, typer.Argument(help="The system's slug.", autocompletion=completers.system)
    ],
    tenant: TenantOption,
    output: OutputOption = None,
) -> None:
    """A system as a document: its groups and stats, and the entries under its root that others
    inherit from or that are features. `lorenzo export SLUG` is the same."""
    _export(ctx, tenant, system, output)


@export_app.command("neutral")
def export_neutral(ctx: typer.Context, tenant: TenantOption, output: OutputOption = None) -> None:
    """The neutral vocabulary as a document: the groups of no system, their stats, and the
    entries outside every system that others inherit from."""
    _export(ctx, tenant, None, output)


@starter_app.command("list")
def starter_list(
    as_json: Annotated[bool, typer.Option("--json", help="Print one JSON document.")] = False,
) -> None:
    """The documents that ship with the CLI. Needs no login."""
    found: list[dict[str, Any]] = []
    for name in starters.names():
        doc = starters.load(name)
        found.append(
            {
                "name": name,
                "system": doc.system.slug if doc.system else None,
                "requires": doc.requires,
                "stats": len(doc.stat),
                "entries": len(doc.entry),
            }
        )
    if as_json:
        console.emit({"starters": found})
        return
    if not found:
        console.out.print("No starters ship with this version.")
        return
    for row in found:
        system = f"system {row['system']}" if row["system"] else "neutral"
        needs = f", requires {', '.join(row['requires'])}" if row["requires"] else ""
        console.out.print(
            Text(f"{row['name']}  {system}: {row['stats']} stats, {row['entries']} entries{needs}")
        )


@starter_app.command("show")
def starter_show(
    name: Annotated[
        str, typer.Argument(help="The starter's name.", autocompletion=completers.starter)
    ],
) -> None:
    """Print a starter as it ships, to read or to save and change. Needs no login."""
    try:
        console.out.file.write(starters.text(name))
    except DocumentError as exc:
        console.error(str(exc))
        raise typer.Exit(1) from exc
