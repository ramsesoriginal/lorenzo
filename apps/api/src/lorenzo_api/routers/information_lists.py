"""The tenant-wide information list and kind suggestions (ADR 0551).

Included before `routers.information`, whose `/{information_id}` would otherwise take
`epistemic-kinds` for an id.
"""

import uuid
from dataclasses import dataclass
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi_pagination import Page
from fastapi_pagination.ext.sqlalchemy import apaginate
from pydantic import BaseModel
from sqlalchemy import Select, select

from lorenzo_api.dependencies import (
    CurrentUser,
    ParamsDep,
    SessionDep,
    get_tenant_or_404,
    require_tenant_participant,
)
from lorenzo_api.exceptions import InvalidEpistemicFilterError
from lorenzo_api.information_filters import (
    Outcome,
    apply_epistemic_filters,
    epistemic_kinds,
    require_may_ask_about,
)
from lorenzo_api.information_visibility import (
    InformationVisibility,
    resolve_information_visibility,
    visible_information_clause,
)
from lorenzo_api.models import Information
from lorenzo_api.schemas.entities import InformationOut

router = APIRouter(
    prefix="/tenants/{tenant_id}/information",
    tags=["information"],
    dependencies=[Depends(get_tenant_or_404)],
)


@dataclass
class EpistemicQuery:
    """The filters of ADR 0551, shared by this list and an entry's."""

    epistemic_kind: Annotated[
        list[str] | None,
        Query(description="Only these kinds, matched ignoring case (repeatable)."),
    ] = None
    outcome: Annotated[
        list[Outcome] | None,
        Query(description="Only claims with this outcome for you (repeatable, ADR 0549)."),
    ] = None
    known_by: Annotated[
        uuid.UUID | None,
        Query(
            description=(
                "Only what this character or group knows. Yours, or one you have GM-tier "
                "sight of; anyone else's is 404."
            )
        ),
    ] = None
    confidence_min: Annotated[int | None, Query(ge=0, le=100)] = None
    confidence_max: Annotated[int | None, Query(ge=0, le=100)] = None
    authored_by: Annotated[
        uuid.UUID | Literal["me"] | None,
        Query(description="Only rows this user wrote; `me` for your own."),
    ] = None

    def apply(
        self,
        stmt: Select[tuple[Information]],
        *,
        vis: InformationVisibility,
        tenant_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Select[tuple[Information]]:
        if (self.confidence_min is not None or self.confidence_max is not None) and (
            self.known_by is None
        ):
            raise InvalidEpistemicFilterError(
                detail="A confidence belongs to one knower: send known_by with it"
            )
        if self.known_by is not None:
            require_may_ask_about(vis, self.known_by)
        return apply_epistemic_filters(
            stmt,
            vis=vis,
            tenant_id=tenant_id,
            user_id=user_id,
            kinds=self.epistemic_kind,
            outcomes=self.outcome,
            known_by=self.known_by,
            confidence_min=self.confidence_min,
            confidence_max=self.confidence_max,
            authored_by=self.authored_by,
        )


EpistemicQueryDep = Annotated[EpistemicQuery, Depends()]


class EpistemicKindOut(BaseModel):
    kind: str
    count: int


@router.get("/epistemic-kinds")
async def list_epistemic_kinds(
    tenant_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> list[EpistemicKindOut]:
    """The kinds this library already uses, over the rows you can see, most used first."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    vis = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    return [
        EpistemicKindOut(kind=kind, count=count)
        for kind, count in await epistemic_kinds(session, vis, tenant_id)
    ]


@router.get("")
async def list_information(
    tenant_id: uuid.UUID,
    request: Request,
    params: ParamsDep,
    session: SessionDep,
    user: CurrentUser,
    filters: EpistemicQueryDep,
) -> Page[InformationOut]:
    """Every piece of information you can see in this library, newest first, filtered in SQL
    before pagination (ADR 0551)."""
    from lorenzo_api.routers.entities import _INFORMATION_LOAD_OPTIONS

    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    vis = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    stmt = (
        select(Information)
        .where(Information.tenant_id == tenant_id, visible_information_clause(vis))
        .options(*_INFORMATION_LOAD_OPTIONS)
        .order_by(Information.created_at.desc(), Information.id.desc())
    )
    stmt = filters.apply(stmt, vis=vis, tenant_id=tenant_id, user_id=user.id)
    page: Page[InformationOut] = await apaginate(
        session,
        stmt,
        params,
        transformer=lambda rows: [InformationOut.from_information(row, request) for row in rows],
    )
    return page
