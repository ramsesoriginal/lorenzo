"""Filters over information lists by kind, outcome, knower, confidence and author (ADR 0551).

Everything here narrows a `select(Information)` that already carries `visible_information_clause`,
in SQL, before pagination. The outcome is the rule of ADR 0549 written in SQL: only verdicts whose
claim and evidence the caller can see count, the newest of them in each chain is its head, and the
heads of a claim agree (that outcome), disagree (`contested`) or are missing (`unresolved`).
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Literal

from sqlalchemy import ColumnElement, Select, and_, case, func, literal, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.exceptions import EntityNotFoundError
from lorenzo_api.information_visibility import InformationVisibility, visible_information_clause
from lorenzo_api.models import Information, InformationVerdict, Knowledge

Outcome = Literal["unresolved", "confirmed", "refuted", "partial", "moot", "contested"]

_OUTCOME_OF = {"confirms": "confirmed", "refutes": "refuted", "partial": "partial", "moot": "moot"}


def outcomes_by_claim(
    vis: InformationVisibility, tenant_id: uuid.UUID
) -> Select[tuple[uuid.UUID, str]]:
    """(claim_information_id, outcome) for every claim with at least one head this caller can see.
    A claim not listed is `unresolved` for them."""
    # Not correlated: the list it filters selects from `information` too.
    visible = (
        select(Information.id)
        .where(Information.tenant_id == tenant_id, visible_information_clause(vis))
        .correlate(None)
    )
    roots = (
        select(
            InformationVerdict.id.label("id"),
            InformationVerdict.id.label("root"),
            literal(0).label("depth"),
        )
        .where(
            InformationVerdict.tenant_id == tenant_id,
            InformationVerdict.supersedes_verdict_id.is_(None),
        )
        .cte("verdict_chain", recursive=True)
    )
    child = InformationVerdict.__table__.alias("child")
    chain = roots.union_all(
        select(child.c.id, roots.c.root, (roots.c.depth + 1).label("depth")).where(
            child.c.supersedes_verdict_id == roots.c.id, child.c.tenant_id == tenant_id
        )
    )
    ranked = (
        select(
            InformationVerdict.claim_information_id.label("claim"),
            InformationVerdict.verdict.label("verdict"),
            func.rank()
            .over(partition_by=chain.c.root, order_by=chain.c.depth.desc())
            .label("place"),
        )
        .join(chain, chain.c.id == InformationVerdict.id)
        .where(
            InformationVerdict.tenant_id == tenant_id,
            InformationVerdict.claim_information_id.in_(visible),
            InformationVerdict.evidence_information_id.in_(visible),
        )
        .subquery("ranked")
    )
    outcome = case(
        (func.count(ranked.c.verdict.distinct()) > 1, literal("contested")),
        *((func.min(ranked.c.verdict) == v, literal(o)) for v, o in _OUTCOME_OF.items()),
    )
    return (
        select(ranked.c.claim, outcome.label("outcome"))
        .where(ranked.c.place == 1)
        .group_by(ranked.c.claim)
    )


def outcome_clause(
    vis: InformationVisibility, tenant_id: uuid.UUID, outcomes: Sequence[Outcome]
) -> ColumnElement[bool]:
    settled = outcomes_by_claim(vis, tenant_id).subquery("settled")
    clauses: list[ColumnElement[bool]] = []
    named = [o for o in outcomes if o != "unresolved"]
    if named:
        clauses.append(
            Information.id.in_(select(settled.c.claim).where(settled.c.outcome.in_(named)))
        )
    if "unresolved" in outcomes:
        clauses.append(Information.id.not_in(select(settled.c.claim)))
    return or_(*clauses)


def require_may_ask_about(vis: InformationVisibility, knower_entity_id: uuid.UUID) -> None:
    """Who knows what is itself a secret (ADR 0109): a knower may be asked about only by whoever
    may act as it, or has GM-tier sight of its entry. Anyone else is told it does not exist."""
    if knower_entity_id in vis.knower_entity_ids or vis.has_gm_sight(knower_entity_id):
        return
    raise EntityNotFoundError(detail=f"No knower {knower_entity_id}")


def apply_epistemic_filters(
    stmt: Select[tuple[Information]],
    *,
    vis: InformationVisibility,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    kinds: Sequence[str] | None,
    outcomes: Sequence[Outcome] | None,
    known_by: uuid.UUID | None,
    confidence_min: int | None,
    confidence_max: int | None,
    authored_by: uuid.UUID | Literal["me"] | None,
) -> Select[tuple[Information]]:
    """Narrows a visible information list. `known_by` must have passed require_may_ask_about."""
    if kinds:
        wanted = sorted({k.strip().lower() for k in kinds if k.strip()})
        stmt = stmt.where(func.lower(Information.epistemic_kind).in_(wanted))
    if outcomes:
        stmt = stmt.where(outcome_clause(vis, tenant_id, outcomes))
    if known_by is not None:
        knows = [
            Knowledge.information_id == Information.id,
            Knowledge.tenant_id == tenant_id,
            Knowledge.knower_entity_id == known_by,
        ]
        if confidence_min is not None:
            knows.append(Knowledge.confidence >= confidence_min)
        if confidence_max is not None:
            knows.append(Knowledge.confidence <= confidence_max)
        stmt = stmt.where(select(Knowledge.id).where(and_(*knows)).exists())
    if authored_by is not None:
        stmt = stmt.where(
            Information.created_by == (user_id if authored_by == "me" else authored_by)
        )
    return stmt


async def epistemic_kinds(
    session: AsyncSession, vis: InformationVisibility, tenant_id: uuid.UUID
) -> list[tuple[str, int]]:
    """The kinds over the rows this caller can see, grouped case-insensitively, most used first,
    each shown in its most used spelling (ties alphabetical)."""
    rows = (
        await session.execute(
            select(Information.epistemic_kind, func.count())
            .where(
                Information.tenant_id == tenant_id,
                Information.epistemic_kind.is_not(None),
                visible_information_clause(vis),
            )
            .group_by(Information.epistemic_kind)
        )
    ).all()
    groups: dict[str, list[tuple[str, int]]] = {}
    for kind, count in rows:
        groups.setdefault(kind.lower(), []).append((kind, count))
    shown = [
        (min(spellings, key=lambda s: (-s[1], s[0]))[0], sum(c for _, c in spellings))
        for spellings in groups.values()
    ]
    return sorted(shown, key=lambda s: (-s[1], s[0].lower(), s[0]))
