"""`lorenzo information`: what kind a piece of information is, how sure a knower is of it, what
settles it and what it retells (RFC 0029, ADR 0547 to 0551).

Outcomes are worked out for whoever asks: two people may see different outcomes for one claim,
so nothing here keeps one between runs.
"""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

import typer
from rich.table import Table
from rich.text import Text

from lorenzo_cli import console
from lorenzo_cli.client import ops
from lorenzo_cli.client.models import (
    DerivationCreate,
    InformationOut,
    InformationUpdate,
    KnowerBody,
    Verdict,
    VerdictCreate,
)
from lorenzo_cli.client.paging import all_items
from lorenzo_cli.commands.common import ItemTenant
from lorenzo_cli.runtime import _client, _reporting_errors, may_write
from lorenzo_cli.tenants import resolve_tenant
from lorenzo_cli.terminal_script import safe

app = typer.Typer(
    help="Kinds, confidence, verdicts and retellings of information, and finding it by them.",
    no_args_is_help=True,
)

Json = Annotated[bool, typer.Option("--json", help="Print one JSON document.")]
Yes = Annotated[bool, typer.Option("--yes", help="Don't ask before writing.")]
OUTCOMES = ("unresolved", "confirmed", "refuted", "partial", "moot", "contested")


def _outcome(value: str) -> str:
    if value not in OUTCOMES:
        raise typer.BadParameter(f"One of {', '.join(OUTCOMES)}.")
    return value


@app.command("list")
def information_list(
    ctx: typer.Context,
    tenant: ItemTenant,
    entry: Annotated[
        UUID | None, typer.Option("--entry", help="Only this entry's information.")
    ] = None,
    kind: Annotated[
        list[str] | None,
        typer.Option("--kind", help="Only this kind, ignoring case (repeat for several)."),
    ] = None,
    outcome: Annotated[
        list[str] | None,
        typer.Option(
            "--outcome",
            help=f"Only claims with this outcome for you: {', '.join(OUTCOMES)} (repeatable).",
        ),
    ] = None,
    known_by: Annotated[
        UUID | None,
        typer.Option("--known-by", help="Only what this character or group knows."),
    ] = None,
    confidence_min: Annotated[
        int | None,
        typer.Option("--confidence-min", min=0, max=100, help="With --known-by: at least this."),
    ] = None,
    confidence_max: Annotated[
        int | None,
        typer.Option("--confidence-max", min=0, max=100, help="With --known-by: at most this."),
    ] = None,
    mine: Annotated[bool, typer.Option("--mine", help="Only what you wrote.")] = False,
    as_json: Json = False,
) -> None:
    """The information you can see, newest first, narrowed by kind, outcome, knower and author."""
    if (confidence_min is not None or confidence_max is not None) and known_by is None:
        raise typer.BadParameter("A confidence belongs to one knower: add --known-by.")
    query: dict[str, Any] = {
        "epistemic_kind": kind or None,
        "outcome": [_outcome(o) for o in outcome] if outcome else None,
        "known_by": str(known_by) if known_by else None,
        "confidence_min": confidence_min,
        "confidence_max": confidence_max,
        "authored_by": "me" if mine else None,
    }
    with _reporting_errors(), _client(ctx.obj) as client:
        tid = resolve_tenant(client, tenant).id
        if entry is None:
            op, path = ops.LIST_INFORMATION, {"tenant_id": tid}
        else:
            op, path = ops.LIST_ENTITY_INFORMATION, {"tenant_id": tid, "entity_id": entry}
        rows = list(all_items(client, op, path=path, query=query, of=InformationOut))
    if as_json:
        console.emit({"information": [r.model_dump(mode="json") for r in rows]})
        return
    if not rows:
        console.out.print("Nothing you can see matches.")
        return
    table = Table("id", "title", "kind", "type", box=None, pad_edge=False)
    for row in rows:
        table.add_row(
            str(row.id), Text(safe(row.title)), Text(safe(row.epistemic_kind or "")), row.type
        )
    console.out.print(table)


@app.command("kinds")
def information_kinds(ctx: typer.Context, tenant: ItemTenant, as_json: Json = False) -> None:
    """The kinds this library already uses, over what you can see, most used first."""
    with _reporting_errors(), _client(ctx.obj) as client:
        tid = resolve_tenant(client, tenant).id
        rows = client.call(ops.LIST_EPISTEMIC_KINDS, path={"tenant_id": tid}).value
    if as_json:
        console.emit({"kinds": [r.model_dump(mode="json") for r in rows]})
        return
    if not rows:
        console.out.print("No kinds yet: `lorenzo information set-kind ID KIND` gives one.")
        return
    table = Table("kind", "count", box=None, pad_edge=False)
    for row in rows:
        table.add_row(Text(safe(row.kind)), str(row.count))
    console.out.print(table)


@app.command("set-kind")
def information_set_kind(
    ctx: typer.Context,
    information: Annotated[UUID, typer.Argument(help="The information's id.")],
    tenant: ItemTenant,
    kind: Annotated[
        str | None, typer.Argument(help="Your library's word: rumour, prophecy, guess, ...")
    ] = None,
    none: Annotated[bool, typer.Option("--none", help="Clear the kind.")] = False,
    yes: Yes = False,
    as_json: Json = False,
) -> None:
    """Set what kind of information this is, or clear it."""
    if (kind is None or not kind.strip()) != none:
        raise typer.BadParameter("Name a kind, or --none.")
    value = kind.strip() if kind else None
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        path = {"tenant_id": tid, "information_id": information}
        current = client.call(ops.GET_INFORMATION, path=path)
        said = f"a {value}" if value else "no kind"
        may_write(ctx.obj, yes=yes, question=f"Make {current.value.title} {said}?", default=True)
        edited = client.call(
            ops.UPDATE_INFORMATION,
            path=path,
            body=InformationUpdate(epistemic_kind=value),
            if_match=current.etag,
        ).value
    if as_json:
        console.emit(edited.model_dump(mode="json"))
    else:
        console.out.print(console.status("done", f"{safe(edited.title)} is {said}."))


@app.command("knower")
def information_knower(
    ctx: typer.Context,
    information: Annotated[UUID, typer.Argument(help="The information's id.")],
    knower: Annotated[UUID, typer.Argument(help="The character or group who knows it.")],
    tenant: ItemTenant,
    confidence: Annotated[
        int | None,
        typer.Option("--confidence", min=0, max=100, help="How sure they are, 0 to 100."),
    ] = None,
    clear: Annotated[
        bool, typer.Option("--clear-confidence", help="Make their confidence unstated.")
    ] = False,
    yes: Yes = False,
    as_json: Json = False,
) -> None:
    """Make a character or group know this, and say how sure they are. Someone who does not
    know it yet comes to know it."""
    if confidence is not None and clear:
        raise typer.BadParameter("Give --confidence or --clear-confidence, not both.")
    body = (
        KnowerBody(confidence=None)
        if clear
        else KnowerBody(confidence=confidence)
        if confidence is not None
        else None
    )
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        may_write(ctx.obj, yes=yes, question=f"Make {knower} know {information}?", default=True)
        client.call(
            ops.ADD_INFORMATION_KNOWER,
            path={"tenant_id": tid, "information_id": information, "knower_entity_id": knower},
            body=body,
        )
    said = "unstated" if clear else str(confidence) if confidence is not None else "as it was"
    if as_json:
        console.emit({"knower": str(knower), "information": str(information), "confidence": said})
    else:
        console.out.print(console.status("done", f"{knower} knows it; confidence {said}."))


@app.command("links")
def information_links(
    ctx: typer.Context,
    information: Annotated[UUID, typer.Argument(help="The information's id.")],
    tenant: ItemTenant,
    as_json: Json = False,
) -> None:
    """Its outcome for you, the verdicts you can see on it and by it, and what it retells."""
    with _reporting_errors(), _client(ctx.obj) as client:
        tid = resolve_tenant(client, tenant).id
        links = client.call(
            ops.GET_INFORMATION_LINKS, path={"tenant_id": tid, "information_id": information}
        ).value
    if as_json:
        console.emit(links.model_dump(mode="json"))
        return
    console.out.print(f"outcome for you: {links.outcome.value}")
    for title, verdicts, other in (
        ("verdicts on it", links.verdicts_on_claim, "evidence_information_id"),
        ("verdicts it gives", links.verdicts_as_evidence, "claim_information_id"),
    ):
        if verdicts:
            table = Table("id", "verdict", "other row", "after", box=None, pad_edge=False)
            for v in verdicts:
                after = str(v.supersedes_verdict_id) if v.supersedes_verdict_id else ""
                table.add_row(str(v.id), v.verdict.value, str(getattr(v, other)), after)
            console.out.print(title)
            console.out.print(table)
    for title, derivations, attribute in (
        ("retells", links.derived_from, "to_information_id"),
        ("retold by", links.retold_by, "from_information_id"),
    ):
        for d in derivations:
            console.out.print(f"{title} {getattr(d, attribute)} (link {d.id})")


@app.command("verdict")
def information_verdict(
    ctx: typer.Context,
    claim: Annotated[UUID, typer.Argument(help="The claim it settles.")],
    evidence: Annotated[UUID, typer.Argument(help="The information that settles it.")],
    verdict: Annotated[Verdict, typer.Argument(help="confirms, refutes, partial or moot.")],
    tenant: ItemTenant,
    supersedes: Annotated[
        UUID | None,
        typer.Option("--supersedes", help="The verdict this one comes after in its chain."),
    ] = None,
    yes: Yes = False,
    as_json: Json = False,
) -> None:
    """Say that one piece of information settles a claim."""
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        may_write(
            ctx.obj, yes=yes, question=f"Say {evidence} {verdict.value} {claim}?", default=True
        )
        made = client.call(
            ops.CREATE_VERDICT,
            path={"tenant_id": tid, "information_id": claim},
            body=VerdictCreate(
                evidence_information_id=evidence,
                verdict=verdict,
                **({"supersedes_verdict_id": supersedes} if supersedes else {}),
            ),
        ).value
    if as_json:
        console.emit(made.model_dump(mode="json"))
    else:
        console.out.print(console.status("done", f"verdict {made.id}: {verdict.value}."))


@app.command("delete-verdict")
def information_delete_verdict(
    ctx: typer.Context,
    verdict: Annotated[UUID, typer.Argument(help="The verdict's id, from `links`.")],
    tenant: ItemTenant,
    yes: Yes = False,
) -> None:
    """Delete the last verdict of a chain."""
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        may_write(ctx.obj, yes=yes, question=f"Delete verdict {verdict}?", default=False)
        client.call(ops.DELETE_VERDICT, path={"tenant_id": tid, "verdict_id": verdict})
    console.out.print(console.status("done", f"deleted verdict {verdict}."))


@app.command("retells")
def information_retells(
    ctx: typer.Context,
    retelling: Annotated[UUID, typer.Argument(help="The information that retells.")],
    source: Annotated[UUID, typer.Argument(help="The information it retells.")],
    tenant: ItemTenant,
    yes: Yes = False,
    as_json: Json = False,
) -> None:
    """Say that one piece of information retells another."""
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        may_write(ctx.obj, yes=yes, question=f"Say {retelling} retells {source}?", default=True)
        made = client.call(
            ops.CREATE_DERIVATION,
            path={"tenant_id": tid, "information_id": retelling},
            body=DerivationCreate(to_information_id=source),
        ).value
    if as_json:
        console.emit(made.model_dump(mode="json"))
    else:
        console.out.print(console.status("done", f"link {made.id}: {retelling} retells {source}."))


@app.command("delete-retelling")
def information_delete_retelling(
    ctx: typer.Context,
    link: Annotated[UUID, typer.Argument(help="The link's id, from `links`.")],
    tenant: ItemTenant,
    yes: Yes = False,
) -> None:
    """Delete a retelling link."""
    with _reporting_errors(), _client(ctx.obj, writes=True) as client:
        tid = resolve_tenant(client, tenant).id
        may_write(ctx.obj, yes=yes, question=f"Delete link {link}?", default=False)
        client.call(ops.DELETE_DERIVATION, path={"tenant_id": tid, "derivation_id": link})
    console.out.print(console.status("done", f"deleted link {link}."))
