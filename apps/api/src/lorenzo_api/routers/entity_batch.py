"""POST /tenants/{t}/entities/batch (ADR 0578): many new entries with their values and notes, whole
or not at all. `lorenzo_api.entry_batch` does the work.

Its own router and registered before `entities`, as the export is."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Response

from lorenzo_api.dependencies import CurrentUser, SessionDep, get_tenant_context
from lorenzo_api.entry_batch import write_batch
from lorenzo_api.exceptions import EntityBatchForbiddenError
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.schemas.entity_batch import (
    EntityBatchOut,
    EntityBatchProblem,
    EntityBatchRequest,
)

router = APIRouter(
    prefix="/tenants/{tenant_id}/entities",
    tags=["entities"],
    dependencies=[Depends(get_tenant_context)],
)


@router.post(
    "/batch",
    status_code=201,
    responses={
        200: {"model": EntityBatchOut, "description": "Everything was there: nothing was written."},
        422: {
            "model": EntityBatchProblem,
            "description": "Rows are at fault: nothing was written.",
        },
    },
)
async def create_entities(
    tenant_id: uuid.UUID,
    body: EntityBatchRequest,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> EntityBatchOut:
    """Makes up to 200 entries in one transaction, each with its link name, kinds, parents, own
    values and notes. The entries may name one another in any order: as a parent, an end, a scene, a
    book, a calendar or a knower.

    It creates and never changes. An entry or a note whose id is there already is left as it is,
    values included, and a note that is missing on such an entry is made; `200` says there was
    nothing to make. One row at fault refuses them all, with `422` and every such row: its place in
    the request, its field and the answer its own route gives.

    `403` for a caller who may not write the whole library (an Owner or an Organizer without a
    campaign they opted out of, and in a repository an Author too): use the routes for one entry.
    """
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    if not (visibility.is_admin or visibility.author_sees_all):
        raise EntityBatchForbiddenError(
            detail="Only someone who may write the whole library makes entries in bulk. "
            "Use the routes for one entry."
        )
    rows, written = await write_batch(
        session,
        tenant_id=tenant_id,
        user_id=user.id,
        visibility=visibility,
        entries=body.entries,
    )
    if written:
        await session.commit()
    else:
        response.status_code = 200
    return EntityBatchOut(entries=rows)
