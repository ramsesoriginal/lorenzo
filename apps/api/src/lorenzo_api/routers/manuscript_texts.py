"""GET .../writing/entries/{id}/texts: the manuscript texts of an outline in one read (ADR 0542).

The Writing page counts words, and searches a whole work, from the texts of every part of the
outline. Before this read it asked for each entry on its own. Here the same answer comes in one
paged read: each entry as `GET .../writing/entries/{id}` would give it, with the same row-level
security and the same readers rule, so a part the caller may not read is left out without a
trace, and so is everything that is reached only through it.

Each item's `version` is the `ETag` the entry's own read gives, built here by the same rule.
"""

import base64
import binascii
import hashlib
import json
import uuid
from collections import defaultdict
from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, Header, Query, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from lorenzo_api.dependencies import CurrentUser, SessionDep, get_tenant_or_404
from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.etag import matches_if_none_match
from lorenzo_api.exceptions import InvalidOutlineCursorError, OutlineChangedError
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.manuscript_bylines import Byline, seen
from lorenzo_api.manuscript_passages import PASSAGE, Passage
from lorenzo_api.models import (
    Carrier,
    Edition,
    Entity,
    Information,
    ManuscriptAlternatives,
    ManuscriptByline,
    ManuscriptPassage,
    ManuscriptPlacement,
    ManuscriptSlot,
    Payload,
    PayloadDescription,
    SceneTelling,
)
from lorenzo_api.read_as import AS_DESCRIPTION, read_as_reader
from lorenzo_api.routers.writing import entry, passage_versions, result

DEFAULT_PAGE_SIZE = 100
MAX_PAGE_SIZE = 500

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class OutlineText(BaseModel):
    payload_id: uuid.UUID
    content: str
    # The restricted passage this text is in, when it is in one (ADR 0546).
    passage_id: uuid.UUID | None = None


class OutlineEntryTexts(BaseModel):
    entry_id: uuid.UUID
    parent_id: uuid.UUID | None
    version: str
    texts: list[OutlineText]
    # Who wrote the part, in the world, as far as the reader may see (ADR 0564).
    bylines: list[Byline] = []
    # Its place on the page, when it is placed directly in an Edition (ADR 0544).
    slot: Literal["lead", "box", "full"] | None = None
    # An alternative its slot doesn't use (ADR 0566): Read doesn't show it, so counts leave it out.
    unused: bool = False


class OutlineTextsPage(BaseModel):
    items: list[OutlineEntryTexts]
    next_cursor: str | None = None


async def outline_texts(
    session: SessionDep, tenant_id: uuid.UUID, root: uuid.UUID, user: CurrentUser
) -> list[OutlineEntryTexts]:
    """The entry and every part below it, in outline order, each once."""
    await entry(session, tenant_id, root, user)
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    rows = {
        row.id: row
        for row in await session.scalars(
            select(Entity).where(
                Entity.tenant_id == tenant_id, visible_entry_clause(vis, Entity.id)
            )
        )
    }
    visible = set(rows)
    links: dict[uuid.UUID, list[ManuscriptPlacement]] = defaultdict(list)
    placed: dict[uuid.UUID, ManuscriptPlacement] = {}
    for link in await session.scalars(
        select(ManuscriptPlacement)
        .where(ManuscriptPlacement.tenant_id == tenant_id)
        .order_by(ManuscriptPlacement.position, ManuscriptPlacement.child_entity_id)
    ):
        links[link.parent_entity_id].append(link)
        placed[link.child_entity_id] = link
    tellings = {
        t.entity_id: t
        for t in await session.scalars(
            select(SceneTelling).where(SceneTelling.tenant_id == tenant_id)
        )
    }
    carriers = set(
        await session.scalars(select(Carrier.entity_id).where(Carrier.tenant_id == tenant_id))
    )
    slots_of_alternatives = {
        row.entity_id: row.chosen_entity_id
        for row in await session.scalars(
            select(ManuscriptAlternatives).where(ManuscriptAlternatives.tenant_id == tenant_id)
        )
    }
    bylines: dict[uuid.UUID, list[ManuscriptByline]] = defaultdict(list)
    for byline in await session.scalars(
        select(ManuscriptByline)
        .where(ManuscriptByline.tenant_id == tenant_id)
        .order_by(ManuscriptByline.entity_id, ManuscriptByline.position)
    ):
        bylines[byline.entity_id].append(byline)
    names = {id: row.name for id, row in rows.items()}
    editions = set(
        await session.scalars(select(Edition.entity_id).where(Edition.tenant_id == tenant_id))
    )
    slots = {
        row.entity_id: row.slot
        for row in await session.scalars(
            select(ManuscriptSlot).where(ManuscriptSlot.tenant_id == tenant_id)
        )
    }
    manuscripts: dict[uuid.UUID, Information] = {}
    for info in await session.scalars(
        select(Information)
        .where(Information.tenant_id == tenant_id, Information.type == "manuscript")
        .order_by(Information.created_at, Information.id)
        .options(selectinload(Information.knowledge_links))
    ):
        manuscripts.setdefault(info.entity_id, info)
    # The passages each entry holds that the caller reads (ADR 0546), each with its place.
    passages_by_entry: dict[uuid.UUID, list[tuple[Information, ManuscriptPassage]]] = defaultdict(
        list
    )
    for info, place in (
        await session.execute(
            select(Information, ManuscriptPassage)
            .join(ManuscriptPassage, ManuscriptPassage.information_id == Information.id)
            .where(Information.tenant_id == tenant_id, Information.type == PASSAGE)
            .order_by(ManuscriptPassage.position, Information.id)
            .options(selectinload(Information.knowledge_links))
        )
    ).all():
        if info.entity_id in visible and vis.can_see(info):
            passages_by_entry[info.entity_id].append((info, place))
    readable = [info.id for info in manuscripts.values() if info.entity_id in visible] + [
        info.id for group in passages_by_entry.values() for info, _ in group
    ]
    payloads: dict[uuid.UUID, list[Payload]] = defaultdict(list)
    for payload in await session.scalars(
        select(Payload)
        .where(Payload.tenant_id == tenant_id, Payload.information_id.in_(readable))
        .order_by(Payload.order, Payload.id)
    ):
        payloads[payload.information_id].append(payload)
    words = {
        d.payload_id: d.content
        for d in await session.scalars(
            select(PayloadDescription).where(
                PayloadDescription.payload_id.in_(
                    [p.id for group in payloads.values() for p in group]
                )
            )
        )
    }

    out: list[OutlineEntryTexts] = []
    done: set[uuid.UUID] = set()
    root_link = placed.get(root)
    stack: list[tuple[uuid.UUID, uuid.UUID | None]] = [
        (
            root,
            root_link.parent_entity_id
            if root_link and root_link.parent_entity_id in visible
            else None,
        )
    ]
    while stack:
        id, parent = stack.pop()
        if id in done or id not in visible:
            continue
        done.add(id)
        telling = tellings.get(id)
        source = telling.scene_entity_id if telling and telling.uses_scene_manuscript else id
        text_of = manuscripts.get(source) if source in visible else None
        own = payloads.get(text_of.id, []) if text_of else []
        readable_text = text_of is not None and vis.can_see(text_of)
        below = links.get(id, [])
        anchors = {p.id: n for n, p in enumerate(own)}
        passages = sorted(
            (
                Passage(info, place, payloads.get(info.id, []))
                for info, place in (passages_by_entry.get(source, []) if source in visible else [])
            ),
            key=lambda x: (
                anchors.get(x.place.before_payload_id, len(own))
                if x.place.before_payload_id
                else len(own),
                x.place.position,
                x.id,
            ),
        )
        # The same token as the entry's own read (`writing.result`).
        token = hashlib.sha256(
            repr(
                (
                    rows[id].updated_at,
                    (
                        telling.uses_scene_manuscript,
                        telling.viewpoint_entity_id,
                        telling.shows_title,
                    )
                    if telling
                    else None,
                    [(p.id, p.updated_at, p.order) for p in own if readable_text],
                    [
                        (link.child_entity_id, link.before_payload_id, link.position)
                        for link in below
                        if link.child_entity_id in visible
                    ],
                    *passage_versions(sorted(passages, key=lambda x: (x.place.position, x.id))),
                )
            ).encode()
        ).hexdigest()
        version = f'W/"{token}"'
        if (
            id in carriers
            or id in slots_of_alternatives
            or any(link.child_entity_id in slots_of_alternatives for link in below)
        ):
            # A carrier's version also covers the texts it carries, and a slot's, and its
            # parent's, the alternative it uses (ADR 0566): take the read's own answer.
            version = (await result(session, tenant_id, id, user, Response())).version
        out.append(
            OutlineEntryTexts(
                entry_id=id,
                parent_id=parent,
                version=version,
                texts=[
                    OutlineText(payload_id=p.id, content=words[p.id])
                    for p in own
                    if readable_text and p.id in words
                ]
                + [
                    OutlineText(payload_id=p.id, content=words[p.id], passage_id=x.id)
                    for x in passages
                    for p in x.payloads
                    if p.id in words
                ],
                bylines=seen(bylines.get(id, []), names),
                slot=cast(Literal["lead", "box", "full"], slots[id])
                if id in slots and id in placed and placed[id].parent_entity_id in editions
                else None,
                unused=parent in slots_of_alternatives and slots_of_alternatives[parent] != id,
            )
        )
        # Parts in the order the entry's read lists them: those anchored before each of its
        # payloads, then those at its end.
        order: list[uuid.UUID] = []
        for anchor in [p.id for p in own] + [None]:
            order += [
                link.child_entity_id
                for link in below
                if link.before_payload_id == anchor and link.child_entity_id in visible
            ]
        stack += [(child, id) for child in reversed(order)]
    return out


def outline_token(items: list[OutlineEntryTexts]) -> str:
    return hashlib.sha256(
        repr([(i.entry_id, i.parent_id, i.version) for i in items]).encode()
    ).hexdigest()


def encode_cursor(token: str, after: uuid.UUID) -> str:
    raw = json.dumps({"t": token, "a": str(after)}, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[str, uuid.UUID]:
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        return str(data["t"]), uuid.UUID(data["a"])
    except (binascii.Error, ValueError, KeyError, TypeError) as exc:
        raise InvalidOutlineCursorError(detail="This is not a cursor of this read.") from exc


@router.get("/entries/{id}/texts")
async def read_outline_texts(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    cursor: Annotated[
        str | None,
        Query(description="The `next_cursor` of the previous page; leave out for the first."),
    ] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = DEFAULT_PAGE_SIZE,
    if_none_match: Annotated[str | None, Header()] = None,
    as_: Annotated[str | None, Query(alias="as", description=AS_DESCRIPTION)] = None,
) -> OutlineTextsPage:
    """The manuscript texts of this entry and of every part below it in its outline, in outline
    order, each part once, `limit` entries at a time (ADR 0542).

    The `ETag` is built from the versions the whole read holds: on the first page,
    `If-None-Match` with it answers `304`. A cursor remembers it; if the outline or its texts
    changed before the next page is read, the answer is `409` and the read starts again.
    """
    if as_ is not None:
        await read_as_reader(session, tenant_id, id, user, as_)
    items = await outline_texts(session, tenant_id, id, user)
    token = outline_token(items)
    # A reader's copy is the caller's alone, and never kept (ADR 0569).
    cache = "private, no-store" if as_ is not None else "private, no-cache"
    headers = {"ETag": f'W/"{token}"', "Cache-Control": cache}
    start = 0
    if cursor is not None:
        began_with, after = decode_cursor(cursor)
        ids = [item.entry_id for item in items]
        if began_with != token or after not in ids:
            raise OutlineChangedError(
                detail="This outline changed since its first page was read. Read it again."
            )
        start = ids.index(after) + 1
    elif matches_if_none_match(if_none_match, token):
        return Response(status_code=304, headers=headers)  # type: ignore[return-value]
    response.headers.update(headers)
    page = items[start : start + limit]
    more = start + limit < len(items)
    return OutlineTextsPage(
        items=page, next_cursor=encode_cursor(token, page[-1].entry_id) if more else None
    )
