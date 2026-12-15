"""Keep only this one: a slot of alternatives gives way to the alternative it uses (ADR 0566).

The chosen telling takes the slot's place. The others leave the work, as "Remove from here" leaves
a telling (ADR 0342): their Scenes and texts stay. The slot goes. The receipt keeps what the slot
was, where it stood and what it held, so the step is undone in the page's one history, and the
undo refuses only when what the step left has changed since (ADR 0543).
"""

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel
from sqlalchemy import select

from lorenzo_api.client_ids import existing_in_tenant, insert_with_client_id
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    EventOrderPreconditionRequiredError,
    InformationManagementForbiddenError,
    ManuscriptMoveConflictError,
    PreconditionFailedError,
)
from lorenzo_api.manuscript_alternatives import may_write_work
from lorenzo_api.models import (
    Chapter,
    Entity,
    EntityAudience,
    EntityKnowledge,
    ManuscriptAlternatives,
    ManuscriptAlternativesKeep,
    ManuscriptPlacement,
    Tenant,
)
from lorenzo_api.routers.story_sessions import create_entry
from lorenzo_api.routers.writing import children, entry, result

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class KeepAcknowledgement(BaseModel):
    operation_id: uuid.UUID
    slot_id: uuid.UUID
    # The telling that took the slot's place, and the part it stands in, with its new version.
    kept_id: uuid.UUID
    parent_id: uuid.UUID
    parent_version: str


async def writer(
    session: SessionDep, tenant_id: uuid.UUID, user: CurrentUser, id: uuid.UUID
) -> None:
    """Whoever may write the work changes its alternatives; graph changes are serialized."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await session.scalar(select(Tenant.id).where(Tenant.id == tenant_id).with_for_update())
    if not await may_write_work(session, tenant_id=tenant_id, user_id=user.id, entry_id=id):
        raise InformationManagementForbiddenError(
            detail="Only those who may write this work change its alternatives."
        )


async def acknowledge(
    session: SessionDep,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    operation_id: uuid.UUID,
    checkpoint: dict,  # type: ignore[type-arg]
) -> KeepAcknowledgement:
    parent = uuid.UUID(checkpoint["parent"])
    return KeepAcknowledgement(
        operation_id=operation_id,
        slot_id=uuid.UUID(checkpoint["slot"]),
        kept_id=uuid.UUID(checkpoint["chosen"]),
        parent_id=parent,
        parent_version=(await result(session, tenant_id, parent, user, Response())).version,
    )


@router.post("/alternatives/{id}/keeps/{operation_id}")
async def keep_only(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> KeepAcknowledgement:
    """Keep only the alternative the slot uses: it takes the slot's place, the others leave the
    work with their Scenes kept, and the slot goes. `If-Match` is the slot's version."""
    response.headers["Cache-Control"] = "private, no-store"
    fingerprint = hashlib.sha256(
        json.dumps({"slot": str(id), "version": if_match}, sort_keys=True).encode()
    ).hexdigest()
    previous = await existing_in_tenant(
        session, ManuscriptAlternativesKeep, operation_id, tenant_id
    )
    if previous:
        if (
            previous.actor_id != user.id
            or previous.checkpoint.get("slot") != str(id)
            or previous.request_hash != fingerprint
        ):
            raise ClientIdUnavailableError(detail="That step id is already in use.")
        await entry(session, tenant_id, previous.entry_id, user)
        return await acknowledge(session, tenant_id, user, operation_id, previous.checkpoint)
    slot = await entry(session, tenant_id, id, user, lock=True)
    await writer(session, tenant_id, user, id)
    alternatives = await session.get(ManuscriptAlternatives, id)
    if alternatives is None:
        raise EntityNotFoundError(detail="No such set of alternatives.")
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the alternatives before keeping one."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="These alternatives changed. Read them again.")
    placement = await session.get(ManuscriptPlacement, id)
    if placement is None:
        raise ManuscriptMoveConflictError(detail="Place these alternatives in a work first.")
    parent = await entry(session, tenant_id, placement.parent_entity_id, user, lock=True)
    tellings = [link.child_entity_id for link in await children(session, tenant_id, id)]
    chosen = alternatives.chosen_entity_id
    audience = await session.get(EntityAudience, id)
    knowers = list(
        await session.scalars(select(EntityKnowledge).where(EntityKnowledge.entity_id == id))
    )
    checkpoint = {
        "slot": str(id),
        "name": slot.name,
        "parent": str(placement.parent_entity_id),
        "tellings": [str(t) for t in tellings],
        "chosen": str(chosen),
        "is_public": audience.is_public if audience else False,
        "shared_with_participants": audience.shared_with_participants if audience else False,
        "knowers": [
            {
                "entity": str(k.knower_entity_id) if k.knower_entity_id else None,
                "player": str(k.knower_player_id) if k.knower_player_id else None,
            }
            for k in knowers
        ],
    }
    before, position = placement.before_payload_id, placement.position
    # The slot and its placements go; the chosen telling stands where the slot stood.
    await session.delete(alternatives)
    for link in await children(session, tenant_id, id):
        await session.delete(link)
    await session.delete(placement)
    await session.flush()
    session.add(
        ManuscriptPlacement(
            child_entity_id=chosen,
            parent_entity_id=parent.id,
            tenant_id=tenant_id,
            before_payload_id=before,
            position=position,
        )
    )
    await session.delete(slot)
    parent.updated_at = datetime.now(UTC)
    parent.updated_by = user.id
    await insert_with_client_id(
        session,
        ManuscriptAlternativesKeep(
            id=operation_id,
            tenant_id=tenant_id,
            entry_id=chosen,
            actor_id=user.id,
            request_hash=fingerprint,
            checkpoint=checkpoint,
        ),
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await acknowledge(session, tenant_id, user, operation_id, checkpoint)


@router.delete("/alternatives/{id}/keeps/{operation_id}")
async def undo_keep(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> KeepAcknowledgement:
    """Undo Keep only this one: the slot comes back in the kept telling's place, with the
    alternatives it held, in their order, and the same one used. Refused, in words, when what the
    step left has changed: the kept telling moved, or another alternative was placed or removed."""
    response.headers["Cache-Control"] = "private, no-store"
    receipt = await existing_in_tenant(session, ManuscriptAlternativesKeep, operation_id, tenant_id)
    if receipt is None or receipt.checkpoint.get("slot") != str(id):
        raise EntityNotFoundError(detail="No such step to undo.")
    checkpoint = receipt.checkpoint
    parent_id = uuid.UUID(checkpoint["parent"])
    chosen = uuid.UUID(checkpoint["chosen"])
    tellings = [uuid.UUID(t) for t in checkpoint["tellings"]]
    await entry(session, tenant_id, chosen, user, lock=True)
    await writer(session, tenant_id, user, chosen)
    parent = await entry(session, tenant_id, parent_id, user, lock=True)
    kept = await session.get(ManuscriptPlacement, chosen)
    if kept is None or kept.parent_entity_id != parent_id:
        raise PreconditionFailedError(
            detail="The alternative that was kept has moved since. Undo can't put it back."
        )
    for telling in tellings:
        if telling == chosen:
            continue
        row = await session.get(Entity, telling)
        if row is None or row.tenant_id != tenant_id:
            raise PreconditionFailedError(
                detail="An alternative was deleted since. Undo can't put it back."
            )
        if await session.get(ManuscriptPlacement, telling) is not None:
            raise PreconditionFailedError(
                detail=f"“{row.name}” was placed elsewhere since. Undo can't put it back."
            )
    if await session.get(Entity, id) is not None:
        raise ManuscriptMoveConflictError(detail="That set of alternatives is back already.")
    before, position = kept.before_payload_id, kept.position
    await create_entry(session, tenant_id, user, id, checkpoint["name"])
    session.add(Chapter(entity_id=id, tenant_id=tenant_id))
    await session.flush()
    audience = await session.get(EntityAudience, id)
    assert audience is not None
    audience.is_public = checkpoint["is_public"]
    audience.shared_with_participants = checkpoint["shared_with_participants"]
    for knower in checkpoint["knowers"]:
        session.add(
            EntityKnowledge(
                tenant_id=tenant_id,
                entity_id=id,
                knower_entity_id=uuid.UUID(knower["entity"]) if knower["entity"] else None,
                knower_player_id=uuid.UUID(knower["player"]) if knower["player"] else None,
            )
        )
    await session.delete(kept)
    await session.flush()
    session.add(
        ManuscriptPlacement(
            child_entity_id=id,
            parent_entity_id=parent_id,
            tenant_id=tenant_id,
            before_payload_id=before,
            position=position,
        )
    )
    for at, telling in enumerate(tellings):
        session.add(
            ManuscriptPlacement(
                child_entity_id=telling,
                parent_entity_id=id,
                tenant_id=tenant_id,
                before_payload_id=None,
                position=at,
            )
        )
    await session.flush()
    session.add(ManuscriptAlternatives(entity_id=id, tenant_id=tenant_id, chosen_entity_id=chosen))
    parent.updated_at = datetime.now(UTC)
    parent.updated_by = user.id
    await session.delete(receipt)
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await acknowledge(session, tenant_id, user, operation_id, checkpoint)
