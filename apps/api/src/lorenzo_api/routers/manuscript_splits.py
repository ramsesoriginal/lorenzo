"""Conditional, retry-safe text splits between complete blocks (ADRs 0346, 0347, 0543)."""

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field

from lorenzo_api.client_ids import existing_in_tenant, insert_with_client_id
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.description_payloads import write_description
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    ManuscriptMoveConflictError,
    PayloadPreconditionRequiredError,
    PreconditionFailedError,
)
from lorenzo_api.manuscript_alternatives import in_slot
from lorenzo_api.manuscript_digests import changed_payloads, payload_digests
from lorenzo_api.manuscript_split_points import split_points
from lorenzo_api.models import ManuscriptSplit, Payload, PayloadDescription
from lorenzo_api.routers.entities import authorize_information_edit
from lorenzo_api.routers.writing import author, entry, manuscript_payloads, result

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class SplitPoint(BaseModel):
    offset: int
    following: str


class SplitPoints(BaseModel):
    source: str
    version: str
    points: list[SplitPoint]
    explanation: str | None = None


class SplitText(BaseModel):
    payload_id: uuid.UUID
    second_payload_id: uuid.UUID
    offset: int = Field(ge=1)


class SplitAcknowledgement(BaseModel):
    operation_id: uuid.UUID
    entry_id: uuid.UUID
    first_payload_id: uuid.UUID
    second_payload_id: uuid.UUID


class UndoneSplit(SplitAcknowledgement):
    version: str = Field(description="The entry's version, for the next save or undo (ADR 0543).")


async def text_payload(
    session: SessionDep, id: uuid.UUID, payloads: list[Payload]
) -> PayloadDescription:
    if id not in {p.id for p in payloads}:
        raise ManuscriptMoveConflictError(detail="Choose a text block in this manuscript.")
    description = await session.get(PayloadDescription, id)
    if description is None:
        raise ManuscriptMoveConflictError(detail="Choose a text block, not a picture.")
    return description


@router.get("/entries/{id}/payloads/{payload_id}/split-points")
async def available(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    payload_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> SplitPoints:
    await author(session, tenant_id, user)
    await entry(session, tenant_id, id, user)
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info is None:
        raise ManuscriptMoveConflictError(detail="This entry has no manuscript text to split.")
    await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    description = await text_payload(session, payload_id, payloads)
    if await in_slot(session, id):
        # An alternative's text is split on its Scene's own page (ADR 0566).
        raise ManuscriptMoveConflictError(detail="Open this alternative's Scene to split its text.")
    current = await result(session, tenant_id, id, user, response)
    if current.uses_scene_manuscript:
        raise ManuscriptMoveConflictError(
            detail="Open the source Scene to split its shared manuscript."
        )
    points = [
        SplitPoint(offset=offset, following=description.content[offset : offset + 100].strip())
        for offset in split_points(description.content)
    ]
    response.headers["Cache-Control"] = "private, no-store"
    return SplitPoints(
        source=description.content,
        version=current.version,
        points=points,
        explanation=None
        if points
        else (
            "No safe section boundary here. Keep lists, quotations and dependent footnotes "
            "together. Text with a contents list, abbreviations or local links must stay "
            "together; you can still extract the whole text block."
        ),
    )


@router.post("/entries/{id}/splits/{operation_id}")
async def split(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: SplitText,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> SplitAcknowledgement:
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info is None:
        raise ManuscriptMoveConflictError(detail="This entry has no manuscript text to split.")
    await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    fingerprint = hashlib.sha256(
        json.dumps(
            {"entry": str(id), "version": if_match, "body": body.model_dump(mode="json")},
            sort_keys=True,
        ).encode()
    ).hexdigest()
    previous = await existing_in_tenant(session, ManuscriptSplit, operation_id, tenant_id)
    response.headers["Cache-Control"] = "private, no-store"
    if previous:
        if (
            previous.actor_id != user.id
            or previous.entry_id != id
            or previous.request_hash != fingerprint
        ):
            raise ClientIdUnavailableError(detail="That split id is already in use.")
        return SplitAcknowledgement(
            operation_id=operation_id,
            entry_id=id,
            first_payload_id=previous.first_payload_id,
            second_payload_id=previous.second_payload_id,
        )
    if await in_slot(session, id):
        # An alternative's text is split on its Scene's own page (ADR 0566).
        raise ManuscriptMoveConflictError(detail="Open this alternative's Scene to split its text.")
    current = await result(session, tenant_id, id, user, response)
    if current.uses_scene_manuscript:
        raise ManuscriptMoveConflictError(
            detail="Open the source Scene to split its shared manuscript."
        )
    if if_match is None:
        raise PayloadPreconditionRequiredError(detail="Read the saved text before splitting it.")
    if if_match != current.version:
        raise PreconditionFailedError(
            detail="This manuscript changed. Reopen the outline before splitting it."
        )
    description = await text_payload(session, body.payload_id, payloads)
    if body.offset not in split_points(description.content):
        raise ManuscriptMoveConflictError(
            detail=(
                "This boundary would change the text's structure or separate a footnote. "
                "Choose a boundary before a complete section."
            )
        )
    if await existing_in_tenant(session, Payload, body.second_payload_id, tenant_id):
        raise ClientIdUnavailableError(detail="That text block id is already in use.")
    original = description.content
    # Checkpoint before changing text; keep all interim order numbers disjoint.
    floor = min(p.order for p in payloads) - len(payloads) - 1
    for index, payload in enumerate(payloads):
        payload.order = floor + index
    await session.flush()
    position = next(n for n, payload in enumerate(payloads) if payload.id == body.payload_id)
    second = Payload(
        id=body.second_payload_id, tenant_id=tenant_id, information_id=info.id, order=position + 1
    )
    await insert_with_client_id(session, second)
    await session.refresh(second, ["description"])
    await write_description(
        session, payload=second, locale=description.locale, content=original[body.offset :]
    )
    first = payloads[position]
    await session.refresh(first, ["description"])
    await write_description(session, payload=first, locale=None, content=original[: body.offset])
    for index, payload in enumerate(payloads):
        payload.order = index if index <= position else index + 1
        payload.updated_at = datetime.now(UTC)
    info.updated_at = row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.flush()
    digests = await payload_digests(session, (body.payload_id, second.id))
    await insert_with_client_id(
        session,
        ManuscriptSplit(
            id=operation_id,
            tenant_id=tenant_id,
            entry_id=id,
            first_payload_id=body.payload_id,
            second_payload_id=second.id,
            actor_id=user.id,
            request_hash=fingerprint,
            first_digest=digests[str(body.payload_id)],
            second_digest=digests[str(second.id)],
        ),
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    del response.headers["ETag"]
    return SplitAcknowledgement(
        operation_id=operation_id,
        entry_id=id,
        first_payload_id=body.payload_id,
        second_payload_id=body.second_payload_id,
    )


@router.delete("/entries/{id}/splits/{operation_id}")
async def undo_split(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> UndoneSplit:
    """Joins the two texts a split made, as they were left (ADRs 0513, 0543).

    Allowed to whoever made the split, while the two texts still follow one another and are as the
    split left them: an edit to another text of the entry does not block it. `If-Match` is
    optional; when it still matches the entry, the texts are not checked. A split recorded before
    its texts were (ADR 0543) needs `If-Match`, as before. The receipt goes with the second text,
    so it is used once. The answer carries the entry's new version.
    """
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info is None:
        raise ManuscriptMoveConflictError(detail="This entry has no manuscript text.")
    await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    receipt = await existing_in_tenant(session, ManuscriptSplit, operation_id, tenant_id)
    if receipt is None or receipt.entry_id != id or receipt.actor_id != user.id:
        raise EntityNotFoundError(detail="No such split to undo.")
    current = await result(session, tenant_id, id, user, response)
    response.headers["Cache-Control"] = "private, no-store"
    recorded = receipt.first_digest is not None and receipt.second_digest is not None
    if not recorded:
        if if_match is None:
            raise PayloadPreconditionRequiredError(
                detail="Read the saved text before undoing a split."
            )
        if if_match != current.version:
            raise PreconditionFailedError(
                detail="This manuscript changed since the split. Reopen it before undoing."
            )
    ids = [p.id for p in payloads]
    first_id, second_id = receipt.first_payload_id, receipt.second_payload_id
    if (
        first_id not in ids
        or second_id not in ids
        or ids.index(second_id) != ids.index(first_id) + 1
    ):
        raise ManuscriptMoveConflictError(
            detail="The two texts no longer follow one another, so the split cannot be undone."
        )
    if recorded and if_match != current.version:
        changed = await changed_payloads(
            session,
            {str(first_id): str(receipt.first_digest), str(second_id): str(receipt.second_digest)},
        )
        if changed:
            which = "first" if changed[0] == first_id else "second"
            raise PreconditionFailedError(
                detail=f"The {which} text was edited since the split, so it cannot be undone."
            )
    first_text = await text_payload(session, first_id, payloads)
    second_text = await text_payload(session, second_id, payloads)
    first = payloads[ids.index(first_id)]
    second = payloads[ids.index(second_id)]
    await session.refresh(first, ["description"])
    await write_description(
        session, payload=first, locale=None, content=first_text.content + second_text.content
    )
    first.updated_at = datetime.now(UTC)
    # The receipt is removed with the second text (its foreign key cascades).
    await session.delete(second)
    await session.flush()
    for index, payload in enumerate(p for p in payloads if p.id != second_id):
        payload.order = index
    info.updated_at = row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    del response.headers["ETag"]
    after = await result(session, tenant_id, id, user, Response())
    return UndoneSplit(
        operation_id=operation_id,
        entry_id=id,
        first_payload_id=first_id,
        second_payload_id=second_id,
        version=after.version,
    )
