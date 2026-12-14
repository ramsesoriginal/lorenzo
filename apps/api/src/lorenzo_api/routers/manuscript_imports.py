"""A Writing archive read back in (ADR 0565)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Form, UploadFile

from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import EntityNotFoundError
from lorenzo_api.manuscript_import import MAX_ARCHIVE_BYTES, ImportResult, make, read_archive
from lorenzo_api.models import Book
from lorenzo_api.routers.writing import author, entry

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing import"],
    dependencies=[Depends(get_tenant_or_404)],
)


@router.post("/imports", status_code=201)
async def import_archive(
    tenant_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    file: UploadFile,
    into_book_id: Annotated[uuid.UUID | None, Form()] = None,
) -> ImportResult:
    """Makes the work a `lorenzo-writing/1` archive holds, in one transaction and always with new
    ids: on its own, or with `into_book_id`, an Edition's archive as that Book's newest Edition.
    Authors only. The archive is checked whole first; a refusal (422) says what is wrong. The
    answer names what was made, the page to open, and what was not found or left out."""
    await author(session, tenant_id, user)
    if into_book_id is not None:
        await entry(session, tenant_id, into_book_id, user, lock=True)
        if await session.get(Book, into_book_id) is None:
            raise EntityNotFoundError(detail="No such Book.")
    # One byte more than the limit is enough to know it is over.
    manifest, files = read_archive(await file.read(MAX_ARCHIVE_BYTES + 1))
    made = await make(session, tenant_id, user, manifest, files, into_book_id)
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return made
