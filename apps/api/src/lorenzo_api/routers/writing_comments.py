"""Comments on a passage of a work, in threads (ADR 0567).

Two kinds of people comment. Those who may write the work (ADR 0566) comment on any part of it
and read every thread on it. A reviewer with a grant on an Edition (ADR 0343) comments on what
the review read shows them and reads only the threads they started, with every reply in them.
Everyone else is answered as if the part had no comments. A thread on text a person can't read
(a passage with readers of its own, ADR 0546) is not theirs to read either.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from lorenzo_api.client_ids import insert_with_client_id
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    EventOrderPreconditionRequiredError,
    InformationManagementForbiddenError,
    InvalidKindRequestError,
    PreconditionFailedError,
    TenantNotFoundError,
)
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.manuscript_alternatives import may_write_work
from lorenzo_api.models import (
    Information,
    ManuscriptPlacement,
    Payload,
    Tenant,
    User,
    WritingComment,
    WritingReviewGrant,
)
from lorenzo_api.routers.writing import entry
from lorenzo_api.routers.writing_reviews import review_reach, sources

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing comments"],
    dependencies=[Depends(get_tenant_or_404)],
)

MAX_QUOTE = 500
MAX_CONTENT = 10_000


def missing() -> EntityNotFoundError:
    return EntityNotFoundError(detail="There are no comments here for you.")


class CommentInput(BaseModel):
    entry_id: uuid.UUID
    parent_id: uuid.UUID | None = Field(
        default=None, description="The thread this message replies to; leave out for a thread."
    )
    payload_id: uuid.UUID | None = Field(
        default=None, description="The block a thread is on; leave out for the whole part."
    )
    quote: str | None = Field(
        default=None,
        max_length=MAX_QUOTE,
        description="The words a thread is on, within its block; leave out for the whole block.",
    )
    content: str = Field(min_length=1, max_length=MAX_CONTENT)


class CommentMessage(BaseModel):
    id: uuid.UUID
    author_id: uuid.UUID | None
    author_name: str
    created_at: datetime
    content: str
    version: int
    mine: bool


class CommentThread(CommentMessage):
    entry_id: uuid.UUID
    payload_id: uuid.UUID | None
    quote: str | None
    resolved: bool
    resolved_at: datetime | None
    resolved_by_name: str | None
    replies: list[CommentMessage]


class CommentThreads(BaseModel):
    threads: list[CommentThread]


@dataclass
class Access:
    """What the caller may do with comments on the parts of one work."""

    writes: bool
    # For a reviewer: every part their grants reach. For someone who writes the work: empty,
    # since what they read is the entry gate's answer.
    reach: set[uuid.UUID] = field(default_factory=set)
    placements: list[ManuscriptPlacement] = field(default_factory=list)


async def access(
    session: SessionDep,
    tenant_id: uuid.UUID,
    entry_id: uuid.UUID,
    user: CurrentUser,
    *,
    write: bool = False,
) -> Access:
    # A revoked grant or a moved part can't overtake a comment, as for the review read.
    await session.scalar(
        select(Tenant.id).where(Tenant.id == tenant_id).with_for_update(read=not write)
    )
    if await may_write_work(session, tenant_id=tenant_id, user_id=user.id, entry_id=entry_id):
        # Who may write a work but can't open it here (no longer a member, or the part is hidden
        # from them) comments only as far as a review grant lets them.
        try:
            await entry(session, tenant_id, entry_id, user)
        except EntityNotFoundError, TenantNotFoundError:
            pass
        else:
            return Access(writes=True)
    editions = list(
        await session.scalars(
            select(WritingReviewGrant.edition_id).where(
                WritingReviewGrant.tenant_id == tenant_id,
                WritingReviewGrant.user_id == user.id,
            )
        )
    )
    found = Access(writes=False)
    for edition_id in editions:
        reach, placements = await review_reach(session, tenant_id, edition_id)
        found.reach |= reach
        found.placements += placements
    if entry_id not in found.reach:
        raise missing()
    return found


async def tree_of(
    session: SessionDep, tenant_id: uuid.UUID, root: uuid.UUID, user: CurrentUser, acc: Access
) -> set[uuid.UUID]:
    """The part and every part it holds that the caller reads."""
    if acc.writes:
        links = list(
            await session.scalars(
                select(ManuscriptPlacement).where(ManuscriptPlacement.tenant_id == tenant_id)
            )
        )
        vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
        readable = vis.can_see_entry
    else:
        links = acc.placements

        def readable(entity_id: uuid.UUID) -> bool:
            return entity_id in acc.reach

    children: dict[uuid.UUID, list[uuid.UUID]] = {}
    for link in links:
        children.setdefault(link.parent_entity_id, []).append(link.child_entity_id)
    tree = {root}
    pending = [root]
    while pending:
        for child in children.get(pending.pop(), []):
            if child not in tree and readable(child):
                tree.add(child)
                pending.append(child)
    return tree


async def blocks_read(
    session: SessionDep,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    acc: Access,
    payload_ids: set[uuid.UUID],
) -> dict[uuid.UUID, uuid.UUID]:
    """Of these blocks, those the caller reads, each with the entry whose text holds it. A
    reviewer reads a part's own manuscript only; someone who writes the work reads its passages
    too, as far as they are among a passage's readers (ADR 0546)."""
    if not payload_ids:
        return {}
    rows = list(
        await session.execute(
            select(Payload.id, Information)
            .join(Information, Information.id == Payload.information_id)
            .where(
                Payload.tenant_id == tenant_id,
                Payload.id.in_(payload_ids),
                Information.type.in_(["manuscript", "manuscript_passage"]),
            )
            .options(selectinload(Information.knowledge_links))
        )
    )
    vis = (
        await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
        if acc.writes
        else None
    )
    return {
        payload_id: information.entity_id
        for payload_id, information in rows
        if (vis.can_see(information) if vis is not None else information.type == "manuscript")
    }


def readable_threads(
    threads: list[WritingComment],
    user: CurrentUser,
    acc: Access,
    blocks: dict[uuid.UUID, uuid.UUID],
) -> list[WritingComment]:
    return [
        t
        for t in threads
        if (acc.writes or t.author_id == user.id)
        and (t.payload_id is None or t.payload_id in blocks)
    ]


async def names(
    session: SessionDep, ids: set[uuid.UUID | None], *, writes: bool
) -> dict[uuid.UUID, str]:
    """What a comment's author is called. A reviewer reads the names of those who write the work
    who replied to them, never their email address."""
    found = {u for u in ids if u is not None}
    if not found:
        return {}
    return {
        u.id: u.display_name or u.nickname or (u.email if writes else None) or "Someone"
        for u in await session.scalars(select(User).where(User.id.in_(found)))
    }


async def threads_view(
    session: SessionDep, threads: list[WritingComment], user: CurrentUser, acc: Access
) -> list[CommentThread]:
    replies = (
        list(
            await session.scalars(
                select(WritingComment)
                .where(WritingComment.parent_id.in_([t.id for t in threads]))
                .order_by(WritingComment.created_at, WritingComment.id)
            )
        )
        if threads
        else []
    )
    called = await names(
        session,
        {t.author_id for t in threads}
        | {t.resolved_by for t in threads}
        | {r.author_id for r in replies},
        writes=acc.writes,
    )

    def message(m: WritingComment) -> CommentMessage:
        return CommentMessage(
            id=m.id,
            author_id=m.author_id,
            author_name=called.get(m.author_id, "Someone") if m.author_id else "Someone",
            created_at=m.created_at,
            content=m.content,
            version=m.version,
            mine=m.author_id == user.id,
        )

    by_thread: dict[uuid.UUID, list[CommentMessage]] = {}
    for r in replies:
        by_thread.setdefault(r.parent_id, []).append(message(r))  # type: ignore[arg-type]
    return [
        CommentThread(
            **message(t).model_dump(),
            entry_id=t.entry_id,
            payload_id=t.payload_id,
            quote=t.quote,
            resolved=t.resolved_at is not None,
            resolved_at=t.resolved_at,
            resolved_by_name=called.get(t.resolved_by) if t.resolved_by else None,
            replies=by_thread.get(t.id, []),
        )
        for t in threads
    ]


@router.get("/entries/{id}/comments")
async def read_comments(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    resolved: Annotated[
        bool | None,
        Query(description="`false` leaves out resolved threads; leave out for every thread."),
    ] = None,
) -> CommentThreads:
    """The threads the caller reads on this part and on every part it holds, each with its
    replies, oldest first (ADR 0567)."""
    acc = await access(session, tenant_id, id, user)
    tree = await tree_of(session, tenant_id, id, user, acc)
    query = select(WritingComment).where(
        WritingComment.tenant_id == tenant_id,
        WritingComment.entry_id.in_(tree),
        WritingComment.parent_id.is_(None),
    )
    if not acc.writes:
        query = query.where(WritingComment.author_id == user.id)
    if resolved is False:
        query = query.where(WritingComment.resolved_at.is_(None))
    threads = list(
        await session.scalars(query.order_by(WritingComment.created_at, WritingComment.id))
    )
    blocks = await blocks_read(
        session, tenant_id, user, acc, {t.payload_id for t in threads if t.payload_id}
    )
    shown = readable_threads(threads, user, acc, blocks)
    response.headers["Cache-Control"] = "private, no-store"
    return CommentThreads(threads=await threads_view(session, shown, user, acc))


async def thread_for(
    session: SessionDep,
    tenant_id: uuid.UUID,
    comment: WritingComment,
    user: CurrentUser,
    *,
    write: bool = True,
) -> tuple[WritingComment, Access]:
    """The thread a message belongs to, if the caller reads it; otherwise as if it were not
    there."""
    if comment.tenant_id != tenant_id:
        raise missing()
    thread = (
        comment
        if comment.parent_id is None
        else await session.get(WritingComment, comment.parent_id)
    )
    if thread is None:
        raise missing()
    acc = await access(session, tenant_id, thread.entry_id, user, write=write)
    blocks = await blocks_read(
        session, tenant_id, user, acc, {thread.payload_id} if thread.payload_id else set()
    )
    if not readable_threads([thread], user, acc, blocks):
        raise missing()
    return thread, acc


async def answer(
    session: SessionDep,
    tenant_id: uuid.UUID,
    thread_id: uuid.UUID,
    user: CurrentUser,
    acc: Access,
    response: Response,
) -> CommentThread:
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    thread = await session.get(WritingComment, thread_id, populate_existing=True)
    assert thread is not None
    response.headers["Cache-Control"] = "private, no-store"
    return (await threads_view(session, [thread], user, acc))[0]


@router.put("/comments/{id}")
async def write_comment(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: CommentInput,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> CommentThread:
    """Writes one message: a new thread, a reply (`parent_id`), or new words for one's own
    message, with its `version` in `If-Match`. The same id and the same body again is a retry.
    Answers with the whole thread. A reply to a resolved thread opens it again."""
    existing = await session.get(WritingComment, id)
    if existing is not None:
        if existing.tenant_id != tenant_id:
            raise ClientIdUnavailableError(detail="That comment id is already in use.")
        thread, acc = await thread_for(session, tenant_id, existing, user)
        same = existing.entry_id == body.entry_id and (
            existing.parent_id == body.parent_id
            if existing.parent_id is None or body.parent_id is None
            else body.parent_id in {existing.parent_id, thread.id}
        )
        if existing.parent_id is None:
            same = same and (existing.payload_id, existing.quote) == (
                body.payload_id,
                body.quote,
            )
        if not same:
            raise ClientIdUnavailableError(detail="That comment id is already in use.")
        if existing.author_id != user.id:
            raise InformationManagementForbiddenError(
                detail="Only the person who wrote a comment may change it."
            )
        if existing.content != body.content:
            if if_match is None:
                raise EventOrderPreconditionRequiredError(
                    detail="Read the comment before changing it."
                )
            if if_match.strip('"') != str(existing.version):
                raise PreconditionFailedError(
                    detail="This comment changed. Read it again before saving."
                )
            existing.content = body.content
            existing.version += 1
            response.status_code = 200
        return await answer(session, tenant_id, thread.id, user, acc, response)
    if body.parent_id is not None:
        parent = await session.get(WritingComment, body.parent_id)
        if parent is None:
            raise missing()
        thread, acc = await thread_for(session, tenant_id, parent, user)
        if thread.entry_id != body.entry_id:
            raise InvalidKindRequestError(detail="A reply is on its thread's part.")
        if body.payload_id is not None or body.quote is not None:
            raise InvalidKindRequestError(detail="A reply is on its thread's words.")
        made = WritingComment(
            id=id,
            tenant_id=tenant_id,
            entry_id=thread.entry_id,
            parent_id=thread.id,
            author_id=user.id,
            content=body.content,
        )
        thread.resolved_at = None
        thread.resolved_by = None
    else:
        acc = await access(session, tenant_id, body.entry_id, user, write=True)
        if body.payload_id is None:
            if body.quote is not None:
                raise InvalidKindRequestError(detail="Quote words within a block.")
        else:
            blocks = await blocks_read(session, tenant_id, user, acc, {body.payload_id})
            owners = await sources(session, tenant_id, {body.entry_id})
            if blocks.get(body.payload_id) != owners.get(body.entry_id):
                raise InvalidKindRequestError(detail="Comment on a block of this part's text.")
        made = WritingComment(
            id=id,
            tenant_id=tenant_id,
            entry_id=body.entry_id,
            payload_id=body.payload_id,
            quote=body.quote or None,
            author_id=user.id,
            content=body.content,
        )
        thread = made
    await insert_with_client_id(session, made)
    response.status_code = 201
    return await answer(session, tenant_id, thread.id, user, acc, response)


async def resolution(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    *,
    resolved: bool,
) -> CommentThread:
    comment = await session.get(WritingComment, id)
    if comment is None:
        raise missing()
    thread, acc = await thread_for(session, tenant_id, comment, user)
    if thread.id != comment.id:
        raise InvalidKindRequestError(detail="Resolve the thread, not a reply.")
    if not (acc.writes or thread.author_id == user.id):
        raise InformationManagementForbiddenError(
            detail="Only those who write the work, or who started the thread, resolve it."
        )
    if resolved and thread.resolved_at is None:
        thread.resolved_at = datetime.now(UTC)
        thread.resolved_by = user.id
    elif not resolved:
        thread.resolved_at = None
        thread.resolved_by = None
    return await answer(session, tenant_id, thread.id, user, acc, response)


@router.put("/comments/{id}/resolved")
async def resolve_comment(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> CommentThread:
    """Resolves a thread: by those who may write the work, or by the person who started it."""
    return await resolution(tenant_id, id, response, session, user, resolved=True)


@router.delete("/comments/{id}/resolved")
async def reopen_comment(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> CommentThread:
    """Opens a resolved thread again."""
    return await resolution(tenant_id, id, response, session, user, resolved=False)


@router.delete("/comments/{id}", status_code=204)
async def delete_comment(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> None:
    """Deletes one's own message; a thread's first message takes its replies with it. Those who
    may write the work delete any thread, but nobody else's reply."""
    comment = await session.get(WritingComment, id)
    if comment is None:
        raise missing()
    _, acc = await thread_for(session, tenant_id, comment, user)
    if comment.author_id != user.id and not (acc.writes and comment.parent_id is None):
        raise InformationManagementForbiddenError(
            detail="Only the person who wrote a comment may delete it."
        )
    await session.delete(comment)
    await session.commit()
