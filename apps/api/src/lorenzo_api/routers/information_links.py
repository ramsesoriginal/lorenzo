"""Verdicts and derivations between information rows (ADR 0549).

A link is shown only to a caller who can see both of its rows. The outcome of a claim is derived
for each caller from the verdicts they can see, and never stored. Writing or deleting a link
changes neither row, so no ETag moves.
"""

import uuid
from collections.abc import Collection, Iterable

from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from lorenzo_api.activity_log import record_activity
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import (
    EpistemicLinkInUseError,
    InformationLinkNotFoundError,
    InformationNotFoundError,
    VerdictExistsError,
    VerdictForbiddenError,
    VerdictVisibilityWideningError,
)
from lorenzo_api.information_visibility import (
    InformationReader,
    resolve_information_reader,
    resolve_information_visibility,
)
from lorenzo_api.models import Information, InformationDerivation, InformationVerdict
from lorenzo_api.routers.entities import authorize_information_edit, get_information_or_404
from lorenzo_api.schemas.information_links import (
    DerivationCreate,
    DerivationOut,
    InformationLinks,
    Outcome,
    VerdictCreate,
    VerdictOut,
)

router = APIRouter(
    prefix="/tenants/{tenant_id}",
    tags=["information"],
    dependencies=[Depends(get_tenant_or_404)],
)

_OUTCOMES: dict[str, Outcome] = {
    "confirms": "confirmed",
    "refutes": "refuted",
    "partial": "partial",
    "moot": "moot",
}


async def _information(
    session: AsyncSession, tenant_id: uuid.UUID, ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, Information]:
    wanted = set(ids)
    if not wanted:
        return {}
    rows = await session.scalars(
        select(Information)
        .where(Information.tenant_id == tenant_id, Information.id.in_(wanted))
        .options(selectinload(Information.knowledge_links))
    )
    return {row.id: row for row in rows}


async def _reader(
    session: AsyncSession,
    user: CurrentUser,
    tenant_id: uuid.UUID,
    rows: dict[uuid.UUID, Information],
) -> InformationReader:
    return await resolve_information_reader(
        session, user_id=user.id, tenant_id=tenant_id, information=rows.values()
    )


async def _chains(
    session: AsyncSession, tenant_id: uuid.UUID, claims: Iterable[uuid.UUID]
) -> list[InformationVerdict]:
    """Every verdict on these claims: whole chains, which the nearest visible ancestor needs."""
    wanted = set(claims)
    if not wanted:
        return []
    return list(
        await session.scalars(
            select(InformationVerdict).where(
                InformationVerdict.tenant_id == tenant_id,
                InformationVerdict.claim_information_id.in_(wanted),
            )
        )
    )


class _Sight:
    """Which verdicts of some chains a caller can see, and how each looks to them."""

    def __init__(
        self,
        verdicts: list[InformationVerdict],
        rows: dict[uuid.UUID, Information],
        reader: InformationReader,
    ) -> None:
        self.by_id = {v.id: v for v in verdicts}
        seen = {i for i, row in rows.items() if reader.can_see(row)}
        self.visible = {
            v.id
            for v in verdicts
            if v.claim_information_id in seen and v.evidence_information_id in seen
        }

    def ancestor(self, verdict: InformationVerdict) -> uuid.UUID | None:
        """The nearest earlier verdict in the chain that the caller can see."""
        current = verdict.supersedes_verdict_id
        while current is not None and current not in self.visible:
            current = self.by_id[current].supersedes_verdict_id
        return current

    def out(self, verdict: InformationVerdict) -> VerdictOut:
        return VerdictOut(
            id=verdict.id,
            claim_information_id=verdict.claim_information_id,
            evidence_information_id=verdict.evidence_information_id,
            verdict=verdict.verdict,
            supersedes_verdict_id=self.ancestor(verdict),
            created_at=verdict.created_at,
        )

    def heads(self, claim_id: uuid.UUID) -> list[InformationVerdict]:
        """For each chain on the claim, the last verdict the caller can see."""
        on_claim = [
            v
            for v in self.by_id.values()
            if v.claim_information_id == claim_id and v.id in self.visible
        ]
        superseded = {a for v in on_claim if (a := self.ancestor(v)) is not None}
        return [v for v in on_claim if v.id not in superseded]

    def outcome(self, claim_id: uuid.UUID) -> Outcome:
        values = {v.verdict for v in self.heads(claim_id)}
        if not values:
            return "unresolved"
        if len(values) > 1:
            return "contested"
        return _OUTCOMES[values.pop()]


async def _sight_of_claims(
    session: AsyncSession,
    user: CurrentUser,
    tenant_id: uuid.UUID,
    claims: Iterable[uuid.UUID],
    also: Iterable[uuid.UUID] = (),
) -> tuple[_Sight, list[InformationVerdict]]:
    verdicts = await _chains(session, tenant_id, claims)
    rows = await _information(
        session,
        tenant_id,
        {v.claim_information_id for v in verdicts}
        | {v.evidence_information_id for v in verdicts}
        | set(also),
    )
    return _Sight(verdicts, rows, await _reader(session, user, tenant_id, rows)), verdicts


@router.get("/information/{information_id}/links")
async def get_information_links(
    tenant_id: uuid.UUID, information_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> InformationLinks:
    """The verdicts and derivations of one row, both ways, that this caller can see both ends of,
    and the row's outcome as a claim, derived for this caller."""
    information = await get_information_or_404(session, information_id, tenant_id)
    as_evidence_claims = set(
        await session.scalars(
            select(InformationVerdict.claim_information_id).where(
                InformationVerdict.tenant_id == tenant_id,
                InformationVerdict.evidence_information_id == information_id,
            )
        )
    )
    derivations = list(
        await session.scalars(
            select(InformationDerivation).where(
                InformationDerivation.tenant_id == tenant_id,
                or_(
                    InformationDerivation.from_information_id == information_id,
                    InformationDerivation.to_information_id == information_id,
                ),
            )
        )
    )
    verdicts = await _chains(session, tenant_id, as_evidence_claims | {information_id})
    rows = await _information(
        session,
        tenant_id,
        {v.claim_information_id for v in verdicts}
        | {v.evidence_information_id for v in verdicts}
        | {d.from_information_id for d in derivations}
        | {d.to_information_id for d in derivations},
    )
    rows[information.id] = information
    reader = await _reader(session, user, tenant_id, rows)
    if not reader.can_see(information):
        raise InformationNotFoundError(
            detail=f"No information with id {information_id} in library or repository {tenant_id}"
        )
    sight = _Sight(verdicts, rows, reader)
    seen = {i for i, row in rows.items() if reader.can_see(row)}
    shown = sorted((v for v in verdicts if v.id in sight.visible), key=lambda v: v.id)
    derivation_out = [
        DerivationOut(
            id=d.id,
            from_information_id=d.from_information_id,
            to_information_id=d.to_information_id,
            created_at=d.created_at,
        )
        for d in sorted(derivations, key=lambda d: d.id)
        if d.from_information_id in seen and d.to_information_id in seen
    ]
    return InformationLinks(
        outcome=sight.outcome(information_id),
        verdicts_on_claim=[sight.out(v) for v in shown if v.claim_information_id == information_id],
        verdicts_as_evidence=[
            sight.out(v) for v in shown if v.evidence_information_id == information_id
        ],
        derived_from=[d for d in derivation_out if d.from_information_id == information_id],
        retold_by=[d for d in derivation_out if d.to_information_id == information_id],
    )


async def _authorize_verdict(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    claim: Information,
    evidence: Information,
) -> None:
    """ADR 0549: the edit gate on both rows, and one of (i) GM-tier sight of the claim's entry,
    (ii) having written the claim, (iii) evidence that is not public."""
    for row in (claim, evidence):
        await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=row)
    if not evidence.is_public or claim.created_by == user.id:
        return
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    if not visibility.has_gm_sight(claim.entity_id):
        raise VerdictForbiddenError(
            detail="Use evidence that is not public, or ask the claim's author or a GM"
        )


@router.post("/information/{information_id}/verdicts", status_code=201)
async def create_verdict(
    tenant_id: uuid.UUID,
    information_id: uuid.UUID,
    body: VerdictCreate,
    session: SessionDep,
    user: CurrentUser,
) -> VerdictOut:
    """Settles a claim with evidence that already exists. When the caller can see a verdict on
    the claim, the new one supersedes the newest of them (409 otherwise)."""
    claim = await get_information_or_404(session, information_id, tenant_id)
    evidence = await get_information_or_404(session, body.evidence_information_id, tenant_id)
    await _authorize_verdict(
        session, tenant_id=tenant_id, user=user, claim=claim, evidence=evidence
    )
    sight, _ = await _sight_of_claims(session, user, tenant_id, [claim.id])
    heads = sight.heads(claim.id)
    if body.supersedes_verdict_id is None:
        if heads:
            raise VerdictExistsError(detail="Supersede the newest verdict on this claim")
    else:
        superseded = sight.by_id.get(body.supersedes_verdict_id)
        if (
            superseded is None
            or superseded.id not in sight.visible
            or superseded.claim_information_id != claim.id
        ):
            raise InformationLinkNotFoundError(
                detail=f"No verdict {body.supersedes_verdict_id} on this claim"
            )
        if superseded not in heads:
            raise VerdictExistsError(detail="Supersede the newest verdict on this claim")
    verdict = InformationVerdict(
        tenant_id=tenant_id,
        claim_information_id=claim.id,
        evidence_information_id=evidence.id,
        verdict=body.verdict,
        supersedes_verdict_id=body.supersedes_verdict_id,
        created_by=user.id,
    )
    session.add(verdict)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise VerdictExistsError(detail="Read the claim's links again") from None
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="information.verdict_created",
        target_type="information",
        target_id=claim.id,
        detail=(
            f"verdict_id={verdict.id}; evidence={evidence.id}; verdict={verdict.verdict}; "
            f"supersedes={verdict.supersedes_verdict_id}"
        ),
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    await session.refresh(verdict, ["created_at"])
    sight.by_id[verdict.id] = verdict
    sight.visible.add(verdict.id)
    return sight.out(verdict)


@router.delete("/information-verdicts/{verdict_id}", status_code=204)
async def delete_verdict(
    tenant_id: uuid.UUID, verdict_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> None:
    """Takes a verdict off the top of its chain, under the gate that created it. A verdict that
    another one supersedes cannot be deleted."""
    verdict = await session.scalar(
        select(InformationVerdict).where(
            InformationVerdict.tenant_id == tenant_id, InformationVerdict.id == verdict_id
        )
    )
    if verdict is None:
        raise InformationLinkNotFoundError(detail=f"No verdict {verdict_id}")
    sight, verdicts = await _sight_of_claims(
        session, user, tenant_id, [verdict.claim_information_id]
    )
    if verdict.id not in sight.visible:
        raise InformationLinkNotFoundError(detail=f"No verdict {verdict_id}")
    claim = await get_information_or_404(session, verdict.claim_information_id, tenant_id)
    evidence = await get_information_or_404(session, verdict.evidence_information_id, tenant_id)
    await _authorize_verdict(
        session, tenant_id=tenant_id, user=user, claim=claim, evidence=evidence
    )
    if any(v.supersedes_verdict_id == verdict.id for v in verdicts):
        raise EpistemicLinkInUseError(detail="Delete the verdicts after it first")
    await session.delete(verdict)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="information.verdict_deleted",
        target_type="information",
        target_id=claim.id,
        detail=f"verdict_id={verdict.id}; evidence={evidence.id}; verdict={verdict.verdict}",
    )
    await session.commit()


@router.post("/information/{information_id}/derivations", status_code=201)
async def create_derivation(
    tenant_id: uuid.UUID,
    information_id: uuid.UUID,
    body: DerivationCreate,
    session: SessionDep,
    user: CurrentUser,
) -> DerivationOut:
    """Says this row retells another. Needs the edit gate on both."""
    retelling = await get_information_or_404(session, information_id, tenant_id)
    source = await get_information_or_404(session, body.to_information_id, tenant_id)
    for row in (retelling, source):
        await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=row)
    if retelling.id == source.id:
        raise InformationLinkNotFoundError(detail="A row does not retell itself")
    existing = await session.scalar(
        select(InformationDerivation).where(
            InformationDerivation.tenant_id == tenant_id,
            InformationDerivation.from_information_id == retelling.id,
            InformationDerivation.to_information_id == source.id,
        )
    )
    if existing is None:
        existing = InformationDerivation(
            tenant_id=tenant_id,
            from_information_id=retelling.id,
            to_information_id=source.id,
            created_by=user.id,
        )
        session.add(existing)
        await session.flush()
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="information.derivation_created",
            target_type="information",
            target_id=retelling.id,
            detail=f"derivation_id={existing.id}; source={source.id}",
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
        await session.refresh(existing, ["created_at"])
    return DerivationOut(
        id=existing.id,
        from_information_id=existing.from_information_id,
        to_information_id=existing.to_information_id,
        created_at=existing.created_at,
    )


@router.delete("/information-derivations/{derivation_id}", status_code=204)
async def delete_derivation(
    tenant_id: uuid.UUID, derivation_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> None:
    derivation = await session.scalar(
        select(InformationDerivation).where(
            InformationDerivation.tenant_id == tenant_id,
            InformationDerivation.id == derivation_id,
        )
    )
    if derivation is None:
        raise InformationLinkNotFoundError(detail=f"No derivation {derivation_id}")
    rows = await _information(
        session, tenant_id, [derivation.from_information_id, derivation.to_information_id]
    )
    reader = await _reader(session, user, tenant_id, rows)
    if not all(reader.can_see(row) for row in rows.values()):
        raise InformationLinkNotFoundError(detail=f"No derivation {derivation_id}")
    for row in rows.values():
        await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=row)
    await session.delete(derivation)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="information.derivation_deleted",
        target_type="information",
        target_id=derivation.from_information_id,
        detail=f"derivation_id={derivation.id}; source={derivation.to_information_id}",
    )
    await session.commit()


async def require_verdicts_visible_for_delete(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    information_id: uuid.UUID | None = None,
    entity_ids: Collection[uuid.UUID] = (),
) -> None:
    """ADR 0549 D3: deleting a row cascades away its verdicts, and every verdict after them in
    their chains. Refused, with nothing named, when the caller cannot see one of them.
    Deleting an entry deletes its information, so `entity_ids` checks every row on them."""
    ids: set[uuid.UUID] = {information_id} if information_id else set()
    if entity_ids:
        ids |= set(
            await session.scalars(
                select(Information.id).where(
                    Information.tenant_id == tenant_id, Information.entity_id.in_(entity_ids)
                )
            )
        )
    if not ids:
        return
    touching = list(
        await session.execute(
            select(InformationVerdict.id, InformationVerdict.claim_information_id).where(
                InformationVerdict.tenant_id == tenant_id,
                or_(
                    InformationVerdict.claim_information_id.in_(ids),
                    InformationVerdict.evidence_information_id.in_(ids),
                ),
            )
        )
    )
    if not touching:
        return
    sight, verdicts = await _sight_of_claims(session, user, tenant_id, {c for _, c in touching})
    gone = {v for v, _ in touching}
    changed = True
    while changed:
        changed = False
        for v in verdicts:
            if v.id not in gone and v.supersedes_verdict_id in gone:
                gone.add(v.id)
                changed = True
    if gone - sight.visible:
        raise EpistemicLinkInUseError(detail="Ask a GM to remove what depends on this first")


async def require_no_verdict_widening(
    session: AsyncSession, *, tenant_id: uuid.UUID, user: CurrentUser, information: Information
) -> None:
    """ADR 0549: making a row public while it is evidence needs, for every verdict it is
    evidence for, GM-tier sight of the claim's entry or having written the claim."""
    claims = list(
        await session.scalars(
            select(Information)
            .join(
                InformationVerdict,
                InformationVerdict.claim_information_id == Information.id,
            )
            .where(
                InformationVerdict.tenant_id == tenant_id,
                InformationVerdict.evidence_information_id == information.id,
            )
        )
    )
    others = [c for c in claims if c.created_by != user.id]
    if not others:
        return
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    if not all(visibility.has_gm_sight(c.entity_id) for c in others):
        raise VerdictVisibilityWideningError(
            detail="Ask the claim's author or a GM to make this public"
        )


async def copy_verdicts(
    session: AsyncSession, *, tenant_id: uuid.UUID, source_id: uuid.UUID, target_id: uuid.UUID
) -> None:
    """A manuscript operation that moves text onto a new row carries the source row's verdicts
    with it, on both sides (as claim and as evidence), supersession chains included."""
    verdicts = list(
        await session.scalars(
            select(InformationVerdict)
            .where(
                InformationVerdict.tenant_id == tenant_id,
                or_(
                    InformationVerdict.claim_information_id == source_id,
                    InformationVerdict.evidence_information_id == source_id,
                ),
            )
            .order_by(InformationVerdict.created_at, InformationVerdict.id)
        )
    )
    new_ids = {v.id: uuid.uuid4() for v in verdicts}
    for v in verdicts:
        session.add(
            InformationVerdict(
                id=new_ids[v.id],
                tenant_id=tenant_id,
                claim_information_id=(
                    target_id if v.claim_information_id == source_id else v.claim_information_id
                ),
                evidence_information_id=(
                    target_id
                    if v.evidence_information_id == source_id
                    else v.evidence_information_id
                ),
                verdict=v.verdict,
                supersedes_verdict_id=(
                    new_ids.get(v.supersedes_verdict_id) if v.supersedes_verdict_id else None
                ),
                created_by=v.created_by,
            )
        )
        await session.flush()
