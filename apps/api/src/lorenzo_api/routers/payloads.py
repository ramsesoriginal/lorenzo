import hashlib
import uuid
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header
from fastapi.responses import Response
from sqlalchemy import exists, select
from sqlalchemy.orm import selectinload

from lorenzo_api.activity_log import record_activity
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.description_payloads import write_description
from lorenzo_api.entity_access import prototype_descendants_cte
from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.etag import check_if_match, etag_for, matches_if_none_match
from lorenzo_api.exceptions import (
    PayloadContentNotFoundError,
    PayloadKindNotEditableError,
    PayloadNotFoundError,
    PayloadNotRemovableError,
    PayloadPreconditionRequiredError,
)
from lorenzo_api.information_bundles import touch_bundle
from lorenzo_api.information_visibility import InformationVisibility, resolve_information_visibility
from lorenzo_api.learning import require_no_learning
from lorenzo_api.models import Entity, Information, Payload
from lorenzo_api.routers.entities import authorize_information_edit
from lorenzo_api.routers.information import locked_information
from lorenzo_api.schemas.payloads import (
    PayloadDescriptionOut,
    PayloadDescriptionUpdate,
    description_payload_out,
)

# The content read admits tenant participants, then checks the information's audience
# (ADR 0306). Writes use self-or-managed standing and sight/authorship (ADR 0101).
router = APIRouter(
    prefix="/tenants/{tenant_id}/payloads",
    tags=["payloads"],
    dependencies=[Depends(get_tenant_or_404)],
)


def _content_disposition(disposition_type: str, filename: str) -> str:
    # Same encoding Starlette's own FileResponse uses for a filename it
    # can't losslessly quote as a plain ASCII token - see
    # starlette.responses.FileResponse.__init__. Not exposed as a public
    # helper there, so replicated rather than depended on across a private
    # boundary.
    quoted = quote(filename)
    if quoted != filename:
        return f"{disposition_type}; filename*=utf-8''{quoted}"
    return f'{disposition_type}; filename="{filename}"'


async def _inherited_from_hidden(
    session: SessionDep, visibility: InformationVisibility, information: Information
) -> bool:
    """Whether the payload is a text or picture that an entry the repository it came with hides
    gives to an entry the reader can see (ADR 0437): the hidden entry is not named, listed or
    opened, and what it gives to the entries below it reaches the reader as theirs, the bytes of a
    picture included. Only a description's, which is all an entry gives down (ADR 0111), and only
    where an audience lets the reader read it and an entry they can see has the hidden one among
    its ancestors."""
    if (
        information.type not in ("description", "main_picture")
        or not visibility.is_hidden_by_source(information.entity_id)
        or not visibility.can_see_inherited(information)
    ):
        return False
    heirs = prototype_descendants_cte(information.entity_id, information.tenant_id)
    return bool(
        await session.scalar(
            select(
                exists().where(
                    Entity.tenant_id == information.tenant_id,
                    Entity.id.in_(select(heirs.c.descendant_id)),
                    visible_entry_clause(visibility, Entity.id),
                )
            )
        )
    )


@router.get(
    "/{payload_id}/content",
    name="payload_content",
    responses={304: {"description": "The picture is unchanged; reuse the cached bytes."}},
)
async def get_payload_content(
    tenant_id: uuid.UUID,
    payload_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Raw bytes for a picture/document payload, with the correct
    Content-Type - and Content-Disposition for documents - rather than
    embedding the bytes inline in a JSON response. See ADR 0020.

    Same information_visibility check as GET /entities/{id} (ADR 0028's
    addendum) - a payload is only as visible as the Information it
    belongs to. "Doesn't exist," "wrong tenant," and "exists but you can't
    see its information" all raise the exact same PayloadNotFoundError,
    same body - matching get_tenant_context's own established precedent
    (ADR 0023) of not letting a caller distinguish "not found" from
    "found, but not for you."
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    stmt = (
        select(Payload)
        .where(Payload.id == payload_id, Payload.tenant_id == tenant_id)
        .options(
            selectinload(Payload.picture),
            selectinload(Payload.document),
            selectinload(Payload.information).selectinload(Information.knowledge_links),
        )
    )
    payload = (await session.execute(stmt)).scalar_one_or_none()
    if payload is None:
        raise PayloadNotFoundError(
            detail=f"No payload with id {payload_id} in library or repository {tenant_id}"
        )

    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    if not visibility.can_see(payload.information) and not await _inherited_from_hidden(
        session, visibility, payload.information
    ):
        raise PayloadNotFoundError(
            detail=f"No payload with id {payload_id} in library or repository {tenant_id}"
        )

    if payload.picture is not None:
        # The representation includes its media type. Hashing the bytes also covers direct
        # replacements and identical re-uploads, without relying on a parent's timestamp.
        digest = hashlib.sha256(
            payload.picture.file_type.encode() + b"\0" + payload.picture.data
        ).hexdigest()
        headers = {
            "ETag": f'"{digest}"',
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
        }
        if payload.picture.file_type == "image/svg+xml":
            # An SVG is only ever drawn as an image (ADR 0360); opened as a page it runs and shows
            # nothing.
            headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
            headers["Content-Disposition"] = _content_disposition("attachment", "picture.svg")
        # Always authorize above, even when a browser already holds a matching picture.
        if matches_if_none_match(if_none_match, digest):
            return Response(status_code=304, headers=headers)
        return Response(
            content=payload.picture.data, media_type=payload.picture.file_type, headers=headers
        )
    if payload.document is not None:
        return Response(
            content=payload.document.data,
            media_type=payload.document.file_type,
            headers={
                "content-disposition": _content_disposition("attachment", payload.document.filename)
            },
        )
    raise PayloadContentNotFoundError(
        detail=f"Payload {payload_id} has no picture or document content"
    )


async def _get_payload_for_edit_or_404(
    session: SessionDep, payload_id: uuid.UUID, tenant_id: uuid.UUID
) -> Payload:
    stmt = (
        select(Payload)
        .where(Payload.id == payload_id, Payload.tenant_id == tenant_id)
        .options(
            selectinload(Payload.description),
            selectinload(Payload.information).selectinload(Information.knowledge_links),
        )
        # updated_at is set by the database on write - a re-read must
        # replace the identity-map copy (expire_on_commit=False).
        .execution_options(populate_existing=True)
    )
    payload = (await session.execute(stmt)).scalar_one_or_none()
    if payload is None:
        raise PayloadNotFoundError(
            detail=f"No payload with id {payload_id} in library or repository {tenant_id}"
        )
    return payload


@router.delete("/{payload_id}", status_code=204)
async def delete_payload(
    tenant_id: uuid.UUID,
    payload_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> None:
    """Removes text or a picture from its information (ADR 0306). Same gate as editing
    the information (sight of the row 404, standing over its entry 403). Text removal requires
    the payload ETag. Existing picture callers may omit it for compatibility.
    Numbers and documents are not authored through this editor yet.
    The entry's `main_picture` goes with its one picture, since it is nothing
    without it. Logged, with the payload's id only (ADR 0084).
    """
    stmt = (
        select(Payload)
        .where(Payload.id == payload_id, Payload.tenant_id == tenant_id)
        .options(
            selectinload(Payload.picture),
            selectinload(Payload.description),
            selectinload(Payload.information).selectinload(Information.knowledge_links),
        )
    )
    payload = (await session.execute(stmt)).scalar_one_or_none()
    if payload is None:
        raise PayloadNotFoundError(
            detail=f"No payload with id {payload_id} in library or repository {tenant_id}"
        )
    information = await locked_information(session, payload.information_id, tenant_id)
    await authorize_information_edit(
        session, tenant_id=tenant_id, user=user, information=information
    )
    if payload.picture is None and payload.description is None:
        raise PayloadNotRemovableError(
            detail="Only text and pictures can be removed through this editor."
        )
    # Reload its own version after acquiring the entry lock: a concurrent text edit or
    # reorder must not let a stale editor remove content it has never read.
    current_version = await session.scalar(
        select(Payload.updated_at).where(Payload.id == payload_id, Payload.tenant_id == tenant_id)
    )
    if current_version is None:
        raise PayloadNotFoundError(
            detail=f"No payload with id {payload_id} in library or repository {tenant_id}"
        )
    if payload.description is not None and if_match is None:
        raise PayloadPreconditionRequiredError(
            detail="Send the payload ETag as If-Match before removing text."
        )
    check_if_match(if_match, updated_at=current_version)

    if information.type == "main_picture":
        await require_no_learning(session, tenant_id, information_id=information.id)
        await session.delete(information)
    else:
        touch_bundle(information)
        await session.delete(payload)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="payload.deleted",
        target_type="payload",
        target_id=payload_id,
        detail=f"information={information.id}",
    )
    await session.commit()


@router.patch("/{payload_id}")
async def update_payload(
    tenant_id: uuid.UUID,
    payload_id: uuid.UUID,
    body: PayloadDescriptionUpdate,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> PayloadDescriptionOut:
    """Replaces a description payload's text and/or locale - ADR 0101, the
    endpoint RFC 0027's description editor needs. Check order: the payload
    exists (404), sight of its Information row or authorship (404, like a
    missing payload), standing over the entity (403), description kind
    (409 - other kinds aren't editable yet), If-Match against the payload's
    own updated_at (412).

    The text goes through description_payloads.write_description, the one
    write path for it; `content` is stored as given. Not logged (ADR 0084:
    descriptive content).
    """
    payload = await _get_payload_for_edit_or_404(session, payload_id, tenant_id)
    await locked_information(session, payload.information_id, tenant_id)
    payload = await _get_payload_for_edit_or_404(session, payload_id, tenant_id)
    await authorize_information_edit(
        session, tenant_id=tenant_id, user=user, information=payload.information
    )
    if payload.description is None:
        raise PayloadKindNotEditableError(
            detail=f"Payload {payload_id} is not a description payload"
        )
    check_if_match(if_match, updated_at=payload.updated_at)

    await write_description(session, payload=payload, content=body.content, locale=body.locale)
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    payload = await _get_payload_for_edit_or_404(session, payload_id, tenant_id)
    response.headers["ETag"] = etag_for(payload.updated_at)
    return description_payload_out(payload)
