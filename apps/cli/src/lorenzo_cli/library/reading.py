"""Reading what a document is compared with, before a plan and after the writes (ADR 0576)."""

from __future__ import annotations

from collections.abc import Callable

from lorenzo_cli.client.transport import LorenzoClient
from lorenzo_cli.library.document import Document
from lorenzo_cli.library.exporter import chosen
from lorenzo_cli.library.planner import Action, Plan, make_plan
from lorenzo_cli.library.state import (
    LibraryState,
    read,
    read_feature_columns,
    read_formulas,
    read_kind_data,
    read_prerequisites,
    read_public,
)

READING = "Reading the library"


def read_for(
    client: LorenzoClient,
    doc: Document,
    state: LibraryState,
    *,
    prune: bool,
    say: Callable[[str], None] | None = None,
) -> None:
    """What the plan compares and the library's export does not say, for the entries the document
    names: formulas (when pruning a system, on its vocabulary entries too), a feature's columns and
    prerequisites, an item's `public` flag, and the data of each kind (ADR 0573)."""
    held = {e.slug: e for e in state.entries.values() if e.slug is not None}
    formulas = {held[f.on].id for f in doc.formula if f.on in held}
    if prune and doc.system is not None and doc.system.slug in state.systems:
        formulas |= {e.id for e in chosen(state, doc.system.slug)}
    rows = [(row, held[row.slug]) for row in doc.entry if row.slug in held]
    features = {e.id for row, e in rows if row.prerequisites is not None}
    public = {e.id for row, e in rows if "public" in row.model_fields_set and "item" in e.kinds}
    columns = {
        e.id
        for row, e in rows
        if "feature" in e.kinds and (row.repeatable is not None or row.starts_inactive is not None)
    }
    data = {(e.id, kind) for row, e in rows for kind in row.data()}
    several = len(formulas | features | public | columns | {i for i, _ in data})
    if several and say is not None:
        say(f"{READING} · details of {several:,} entries")
    read_formulas(client, state, formulas)
    read_prerequisites(client, state, features)
    read_public(client, state, public)
    read_feature_columns(client, state, columns)
    read_kind_data(
        client, state, {i for i, _ in data}, only=lambda entry_id, kind: (entry_id, kind) in data
    )


def _row(action: Action) -> tuple[str, str]:
    """The row of the document an action is about: where it stands and its name."""
    where = {"root": "system", "enum value": "stat"}.get(action.kind, action.kind)
    if where not in ("system", "group", "stat", "template"):
        where = "entry"
    return where, action.key.split(": ")[0]


def differences(
    client: LorenzoClient, plan: Plan, *, say: Callable[[str], None] | None = None
) -> list[Action]:
    """Where the library does not say what this plan wrote, once all of it is written: the rows it
    touched, read again and compared as a plan compares them. What `--keep` left is not one."""
    written = {_row(a) for a in plan.actions}
    kept = {(a.kind, a.key) for a in plan.kept}
    state = read(client, plan.tenant, say=say)
    doc = plan.document
    touched = doc.model_copy(
        update={
            "entry": [e for e in doc.entry if ("entry", e.slug) in written],
            "formula": [f for f in doc.formula if ("entry", f.on) in written],
        }
    )
    read_for(client, touched, state, prune=False, say=say)
    # With `keep` what the API could not change is a row like the others, and not a problem.
    again = make_plan(touched, state, keep=True)
    found = [*again.actions, *again.kept]
    if plan.prune:
        gone = {(a.kind, a.key) for a in plan.actions if a.verb == "remove"}
        read_for(client, doc, state, prune=True, say=say)
        pruned = make_plan(doc, state, prune=True)
        found += [a for a in pruned.actions if a.verb == "remove" and (a.kind, a.key) in gone]
    found += [Action("change", "document", doc.name, text) for text in again.problems]
    return [
        a
        for a in found
        if a.kind == "document" or (_row(a) in written and (a.kind, a.key) not in kept)
    ]
