"""Make a restricted passage of whole blocks, and return one to the text (ADR 0546).

Both are structural steps like a split (ADR 0346): conditional on the entry's version, retry-safe
under the caller's operation id, and undone through a receipt whose digests let an edit to another
text of the entry through (ADR 0543). A passage is made of blocks that follow one another in the
outline, with nothing placed between them; a selection inside a block is split at its paragraph
boundaries first, through the split route. A new passage has no readers of its own, so GMs and
Authors read it until its readers are chosen through its audience.
"""

import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete

from lorenzo_api.client_ids import existing_in_tenant, insert_with_client_id
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_tenant_or_404,
    set_tenant_rls_context,
)
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    ManuscriptMoveConflictError,
    PayloadPreconditionRequiredError,
    PreconditionFailedError,
)
from lorenzo_api.manuscript_digests import payload_digests, require_unchanged
from lorenzo_api.manuscript_passages import PASSAGE, Passage, passages_of
from lorenzo_api.models import (
    Entity,
    Information,
    Knowledge,
    ManuscriptPassage,
    ManuscriptPassageChange,
    ManuscriptPlacement,
    Payload,
)
from lorenzo_api.routers.entities import authorize_information_edit
from lorenzo_api.routers.manuscript_extraction import place
from lorenzo_api.routers.writing import (
    WritingEntry,
    author,
    children,
    entry,
    manuscript_payloads,
    result,
    writing_kind,
)

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class MakePassage(BaseModel):
    passage_id: uuid.UUID = Field(description="The new passage's id, chosen by the client.")
    payload_ids: list[uuid.UUID] = Field(
        min_length=1,
        description="Blocks of the manuscript that follow one another, in the outline's order.",
    )


class ReturnPassage(BaseModel):
    passage_id: uuid.UUID


class PassageChange(BaseModel):
    operation_id: uuid.UUID
    entry_id: uuid.UUID
    passage_id: uuid.UUID
    payload_ids: list[uuid.UUID] = Field(description="The passage's blocks, in order.")
    version: str = Field(description="The entry's version, for the next save or undo (ADR 0543).")


@dataclass
class Outline:
    tenant_id: uuid.UUID
    row: Entity
    info: Information
    payloads: list[Payload]
    passages: dict[uuid.UUID, Passage]
    current: WritingEntry

    @property
    def ids(self) -> list[uuid.UUID]:
        return [el.id for el in self.current.elements]


async def outline(
    session: SessionDep,
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    user: CurrentUser,
    response: Response,
) -> Outline:
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    if await writing_kind(session, id) == "carrier":
        raise ManuscriptMoveConflictError(
            detail="A Carrier's text has the Carrier's readers. Restrict the text it points at."
        )
    info, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    if info is None:
        raise ManuscriptMoveConflictError(detail="This entry has no manuscript text.")
    await authorize_information_edit(session, tenant_id=tenant_id, user=user, information=info)
    passages = {x.id: x for x in await passages_of(session, tenant_id, id, lock=True)}
    current = await result(session, tenant_id, id, user, response)
    response.headers["Cache-Control"] = "private, no-store"
    if current.uses_scene_manuscript:
        raise ManuscriptMoveConflictError(
            detail="Open the source Scene to change its shared manuscript."
        )
    links = await children(session, tenant_id, id)
    if {el.id for el in current.elements} != {p.id for p in payloads} | {
        p.child_entity_id for p in links
    } | set(passages):
        raise ManuscriptMoveConflictError(detail="Read the complete outline before changing it.")
    return Outline(tenant_id, row, info, payloads, passages, current)


def require_version(if_match: str | None, version: str) -> None:
    if if_match is None:
        raise PayloadPreconditionRequiredError(detail="Read the saved text before changing it.")
    if if_match != version:
        raise PreconditionFailedError(
            detail="This manuscript changed. Reopen the outline before changing it."
        )


def fingerprint(id: uuid.UUID, if_match: str | None, body: BaseModel) -> str:
    return hashlib.sha256(
        json.dumps(
            {"entry": str(id), "version": if_match, "body": body.model_dump(mode="json")},
            sort_keys=True,
        ).encode()
    ).hexdigest()


async def stage(session: SessionDep, payloads: list[Payload]) -> None:
    """Moves the orders out of the way first, so the unique (information, order) never collides,
    and the revision trigger snapshots the bundles as they were."""
    floor = min((p.order for p in payloads), default=0) - len(payloads) - 1
    for n, payload in enumerate(payloads):
        payload.order = floor + n
    await session.flush()


async def make(
    session: SessionDep,
    state: Outline,
    passage_id: uuid.UUID,
    run: list[uuid.UUID],
    audience: dict[str, Any] | None = None,
) -> Passage:
    """Moves the blocks into a new passage that stands where they stood. Whatever stood before
    the first of them now stands before the passage."""
    ids = state.ids
    own = {p.id for p in state.payloads}
    if len(set(run)) != len(run) or not set(run) <= own:
        raise ManuscriptMoveConflictError(detail="Choose text or pictures of this manuscript.")
    start = ids.index(run[0])
    if ids[start : start + len(run)] != run:
        raise ManuscriptMoveConflictError(
            detail="Choose blocks that follow one another, with nothing placed between them."
        )
    if await existing_in_tenant(session, Information, passage_id, state.tenant_id):
        raise ClientIdUnavailableError(detail="That passage id is already in use.")
    kept = audience or {}
    info = Information(
        id=passage_id,
        tenant_id=state.tenant_id,
        entity_id=state.row.id,
        title=kept.get("title", state.info.title),
        type=PASSAGE,
        created_by=(
            (uuid.UUID(kept["created_by"]) if kept["created_by"] else None)
            if "created_by" in kept
            else state.info.created_by
        ),
        is_public=kept.get("is_public", False),
        shared_with_participants=kept.get("shared_with_participants", False),
    )
    await insert_with_client_id(session, info)
    for knower, player in kept.get("knowledge", []):
        session.add(
            Knowledge(
                tenant_id=state.tenant_id,
                information_id=passage_id,
                knower_entity_id=uuid.UUID(knower) if knower else None,
                knower_player_id=uuid.UUID(player) if player else None,
            )
        )
    row = ManuscriptPassage(
        information_id=passage_id, tenant_id=state.tenant_id, before_payload_id=None, position=0
    )
    session.add(row)
    await stage(session, state.payloads)
    by_id = {p.id: p for p in state.payloads}
    blocks = [by_id[x] for x in run]
    for n, payload in enumerate(blocks):
        payload.information_id = passage_id
        payload.order = n
        payload.updated_at = datetime.now(UTC)
    for n, payload in enumerate(p for p in state.payloads if p.id not in set(run)):
        payload.order = n
        payload.updated_at = datetime.now(UTC)
    passage = Passage(info, row, blocks)
    after = ids[:start] + [passage_id] + ids[start + len(run) :]
    await session.execute(
        delete(ManuscriptPlacement).where(
            ManuscriptPlacement.tenant_id == state.tenant_id,
            ManuscriptPlacement.parent_entity_id == state.row.id,
        )
    )
    place(
        session,
        state.tenant_id,
        state.row.id,
        after,
        own - set(run),
        state.passages | {passage_id: passage},
    )
    await session.flush()
    return passage


async def unmake(session: SessionDep, state: Outline, passage: Passage) -> dict[str, Any]:
    """Returns the passage's blocks to the manuscript in its place and deletes the passage; answers
    what the passage was, for an undo to make it again."""
    ids = state.ids
    at = ids.index(passage.id)
    blocks = passage.payloads
    after = ids[:at] + [p.id for p in blocks] + ids[at + 1 :]
    kept = {
        "title": passage.info.title,
        "created_by": str(passage.info.created_by) if passage.info.created_by else None,
        "is_public": passage.info.is_public,
        "shared_with_participants": passage.info.shared_with_participants,
        "knowledge": [
            [
                str(k.knower_entity_id) if k.knower_entity_id else None,
                str(k.knower_player_id) if k.knower_player_id else None,
            ]
            for k in passage.info.knowledge_links
        ],
    }
    everything = [*state.payloads, *blocks]
    await stage(session, everything)
    by_id = {p.id: p for p in everything}
    for n, payload in enumerate(by_id[x] for x in after if x in by_id):
        payload.information_id = state.info.id
        payload.order = n
        payload.updated_at = datetime.now(UTC)
    await session.flush()
    await session.execute(
        delete(ManuscriptPlacement).where(
            ManuscriptPlacement.tenant_id == state.tenant_id,
            ManuscriptPlacement.parent_entity_id == state.row.id,
        )
    )
    others = {k: v for k, v in state.passages.items() if k != passage.id}
    place(session, state.tenant_id, state.row.id, after, set(by_id), others)
    await session.flush()
    # The place row and the passage's readers go with it.
    await session.delete(passage.place)
    await session.flush()
    await session.execute(delete(Information).where(Information.id == passage.id))
    session.expunge(passage.info)
    return kept


async def finish(
    session: SessionDep,
    state: Outline,
    user: CurrentUser,
    operation_id: uuid.UUID,
    passage_id: uuid.UUID,
    payload_ids: list[uuid.UUID],
    response: Response,
) -> PassageChange:
    state.info.updated_at = state.row.updated_at = datetime.now(UTC)
    state.row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, state.tenant_id)
    if "ETag" in response.headers:
        del response.headers["ETag"]
    after = await result(session, state.tenant_id, state.row.id, user, Response())
    return PassageChange(
        operation_id=operation_id,
        entry_id=state.row.id,
        passage_id=passage_id,
        payload_ids=payload_ids,
        version=after.version,
    )


async def previous(
    session: SessionDep,
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    user: CurrentUser,
    kind: str,
    request_hash: str,
    response: Response,
) -> PassageChange | None:
    receipt = await existing_in_tenant(session, ManuscriptPassageChange, operation_id, tenant_id)
    if receipt is None:
        return None
    if (
        receipt.actor_id != user.id
        or receipt.entry_id != id
        or receipt.kind != kind
        or receipt.request_hash != request_hash
    ):
        raise ClientIdUnavailableError(detail="That operation id is already in use.")
    current = await result(session, tenant_id, id, user, response)
    response.headers["Cache-Control"] = "private, no-store"
    return PassageChange(
        operation_id=operation_id,
        entry_id=id,
        passage_id=receipt.passage_id,
        payload_ids=[uuid.UUID(x) for x in receipt.record["payloads"]],
        version=current.version,
    )


async def receipt_of(
    session: SessionDep,
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    user: CurrentUser,
    kind: str,
    what: str,
) -> ManuscriptPassageChange:
    receipt = await existing_in_tenant(session, ManuscriptPassageChange, operation_id, tenant_id)
    if (
        receipt is None
        or receipt.entry_id != id
        or receipt.actor_id != user.id
        or receipt.kind != kind
    ):
        raise EntityNotFoundError(detail=f"No such {what} to undo.")
    return receipt


@router.post("/entries/{id}/passages/{operation_id}")
async def make_passage(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: MakePassage,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> PassageChange:
    """Makes the given blocks a passage in their place, read by GMs and Authors only.

    The blocks must follow one another in the outline, with no Chapter, telling or passage between
    them. `If-Match` carries the entry's version. A retry with the same operation id and request
    answers the same. A Carrier, and a telling that shares its Scene's text, hold no passages.
    """
    state = await outline(session, tenant_id, id, user, response)
    request_hash = fingerprint(id, if_match, body)
    done = await previous(
        session, tenant_id, id, operation_id, user, "made", request_hash, response
    )
    if done:
        return done
    require_version(if_match, state.current.version)
    passage = await make(session, state, body.passage_id, body.payload_ids)
    await insert_with_client_id(
        session,
        ManuscriptPassageChange(
            id=operation_id,
            tenant_id=tenant_id,
            entry_id=id,
            passage_id=passage.id,
            kind="made",
            actor_id=user.id,
            request_hash=request_hash,
            record={
                "payloads": [str(x) for x in body.payload_ids],
                "digests": await payload_digests(session, body.payload_ids),
            },
        ),
    )
    return await finish(session, state, user, operation_id, passage.id, body.payload_ids, response)


@router.delete("/entries/{id}/passages/{operation_id}")
async def undo_make_passage(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> PassageChange:
    """Returns a passage the caller made to the text, while it holds the blocks it was made of, as
    they were left. An edit to another text of the entry does not block it; `If-Match` is optional
    and, while it matches, the blocks are not checked."""
    state = await outline(session, tenant_id, id, user, response)
    receipt = await receipt_of(session, tenant_id, id, operation_id, user, "made", "passage")
    passage = state.passages.get(receipt.passage_id)
    if passage is None or [str(p.id) for p in passage.payloads] != receipt.record["payloads"]:
        raise ManuscriptMoveConflictError(
            detail="This passage changed since it was made, so it cannot be undone."
        )
    await require_unchanged(
        session,
        if_match,
        state.current.version,
        receipt.record["digests"],
        "A text of this passage was edited since it was made, so it cannot be undone.",
    )
    blocks = [p.id for p in passage.payloads]
    await unmake(session, state, passage)
    await session.delete(receipt)
    return await finish(session, state, user, operation_id, receipt.passage_id, blocks, response)


@router.post("/entries/{id}/passage-returns/{operation_id}")
async def return_passage(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    body: ReturnPassage,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> PassageChange:
    """Returns a passage's blocks to the text in its place, read by the work's readers again, and
    deletes the passage. `If-Match` carries the entry's version."""
    state = await outline(session, tenant_id, id, user, response)
    request_hash = fingerprint(id, if_match, body)
    done = await previous(
        session, tenant_id, id, operation_id, user, "returned", request_hash, response
    )
    if done:
        return done
    require_version(if_match, state.current.version)
    passage = state.passages.get(body.passage_id)
    if passage is None:
        raise ManuscriptMoveConflictError(detail="Choose a passage of this entry.")
    blocks = [p.id for p in passage.payloads]
    kept = await unmake(session, state, passage)
    await insert_with_client_id(
        session,
        ManuscriptPassageChange(
            id=operation_id,
            tenant_id=tenant_id,
            entry_id=id,
            passage_id=passage.id,
            kind="returned",
            actor_id=user.id,
            request_hash=request_hash,
            record={
                "payloads": [str(x) for x in blocks],
                "digests": await payload_digests(session, blocks),
                "passage": kept,
            },
        ),
    )
    return await finish(session, state, user, operation_id, passage.id, blocks, response)


@router.delete("/entries/{id}/passage-returns/{operation_id}")
async def undo_return_passage(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    operation_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> PassageChange:
    """Makes a passage the caller returned again, with the same id and readers, while its blocks
    still follow one another in the text as they were left. `If-Match` is optional, as for the
    other undos."""
    state = await outline(session, tenant_id, id, user, response)
    receipt = await receipt_of(
        session, tenant_id, id, operation_id, user, "returned", "returned passage"
    )
    blocks = [uuid.UUID(x) for x in receipt.record["payloads"]]
    ids = state.ids
    own = {p.id for p in state.payloads}
    if (
        not set(blocks) <= own
        or ids[ids.index(blocks[0]) : ids.index(blocks[0]) + len(blocks)] != blocks
    ):
        raise ManuscriptMoveConflictError(
            detail="The returned text was moved since, so the passage cannot be made again."
        )
    await require_unchanged(
        session,
        if_match,
        state.current.version,
        receipt.record["digests"],
        "The returned text was edited since, so the passage cannot be made again.",
    )
    await make(session, state, receipt.passage_id, blocks, receipt.record["passage"])
    await session.delete(receipt)
    return await finish(session, state, user, operation_id, receipt.passage_id, blocks, response)
