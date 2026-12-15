"""Book creation and conditional manuscript composition (ADR 0341)."""

import hashlib
import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, Header, Query, Response
from fastapi_pagination import Page
from fastapi_pagination.ext.sqlalchemy import apaginate
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from lorenzo_api.campaign_access import is_tenant_author
from lorenzo_api.client_ids import existing_in_tenant
from lorenzo_api.dependencies import (
    CurrentUser,
    ParamsDep,
    SessionDep,
    get_tenant_or_404,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.entry_visibility import require_visible_entry, visible_entry_clause
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityNotFoundError,
    EventOrderPreconditionRequiredError,
    InformationManagementForbiddenError,
    InvalidKindRequestError,
    PreconditionFailedError,
)
from lorenzo_api.information_visibility import InformationVisibility, resolve_information_visibility
from lorenzo_api.lorenzoscript import rename_parts
from lorenzo_api.manuscript_alternatives import may_write_work
from lorenzo_api.manuscript_bylines import CARRY_BYLINES, Byline, bylines_of, seen
from lorenzo_api.manuscript_bylines import named as named_by
from lorenzo_api.manuscript_passages import PASSAGE, Passage, passages_of
from lorenzo_api.manuscript_redirects import require_unjoined
from lorenzo_api.models import (
    Being,
    Book,
    CalendarPeriod,
    Carrier,
    Chapter,
    Edition,
    Entity,
    EntityAudience,
    EntityKnowledge,
    EntryCalendarPeriod,
    Information,
    ManuscriptAlternatives,
    ManuscriptByline,
    ManuscriptContents,
    ManuscriptLook,
    ManuscriptNumbering,
    ManuscriptPassage,
    ManuscriptPlacement,
    ManuscriptRedirect,
    ManuscriptSlot,
    Payload,
    PayloadDescription,
    PayloadDocument,
    PayloadNumber,
    PayloadPicture,
    Scene,
    SceneTelling,
    Tenant,
    WritingBiography,
)
from lorenzo_api.read_as import AS_DESCRIPTION, WorkReader, list_work_readers, read_as_reader
from lorenzo_api.routers.story_sessions import create_entry

router = APIRouter(
    prefix="/tenants/{tenant_id}/writing",
    tags=["Writing"],
    dependencies=[Depends(get_tenant_or_404)],
)


class NewManuscript(BaseModel):
    id: uuid.UUID = Field(default_factory=uuid.uuid4)
    name: str = Field(min_length=1, max_length=300)


class NewBook(NewManuscript):
    first_edition_id: uuid.UUID = Field(default_factory=uuid.uuid4)


class NewEdition(NewManuscript):
    source_edition_id: uuid.UUID
    # The new issue's number; by default the source's plus one, if it has one (ADR 0545).
    issue_number: int | None = Field(default=None, ge=1, le=1_000_000)


class IssueDate(BaseModel):
    """An Edition's in-world date: the period, in its calendar's own words (ADR 0545)."""

    entity_id: uuid.UUID
    name: str


class Element(BaseModel):
    id: uuid.UUID
    kind: Literal["payload", "chapter", "scene_telling", "coverage", "passage", "alternatives"]
    name: str | None = None
    target_id: uuid.UUID | None = None
    payload_id: uuid.UUID | None = None
    # A restricted passage's blocks, in its own order (ADR 0546). Its `id` is its Information.
    payloads: list[uuid.UUID] = []
    # A slot of alternatives (ADR 0566): its tellings the reader sees, in order, and the one used.
    # Whoever can't write the work sees the used one alone.
    alternatives: list[uuid.UUID] = []
    chosen_id: uuid.UUID | None = None


class ManuscriptSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str


class JoinedDestination(BaseModel):
    id: uuid.UUID
    name: str
    element_id: uuid.UUID


WritingKind = Literal[
    "book", "edition", "chapter", "scene", "scene_telling", "biography", "carrier", "alternatives"
]


class PathStep(BaseModel):
    """An entry the part is placed in, on the way up to its work (ADR 0556)."""

    id: uuid.UUID
    name: str
    kind: WritingKind


class WritingEntry(BaseModel):
    id: uuid.UUID
    name: str
    kind: WritingKind
    book_id: uuid.UUID | None = None
    parent_id: uuid.UUID | None = None
    scene_id: uuid.UUID | None = None
    viewpoint_id: uuid.UUID | None = None
    manuscript_source_id: uuid.UUID | None = None
    uses_scene_manuscript: bool = False
    # Whether a telling's name is printed above its text where it is told; true for every other
    # kind (ADR 0552).
    shows_title: bool = True
    # How Read and print show the work: an Edition's, or a Chapter's or Scene's that stands alone
    # (ADR 0553). A part inside a work is shown in its work's look, and says Plain here.
    look: Literal["plain", "book", "tome", "scroll", "newspaper"] = "plain"
    # Who wrote it, in the world, in order, as far as the reader may see (ADR 0564).
    bylines: list[Byline] = []
    # Where a part placed in an Edition sits on the Newspaper look's page; null for Column, and
    # for a part that isn't placed directly in an Edition (ADR 0544).
    slot: Literal["lead", "box", "full"] | None = None
    # An Edition's issue number and in-world date, the first of its dates the reader can see
    # (ADR 0545). Null for any other part, and for an Edition without them.
    issue_number: int | None = None
    issue_date: IssueDate | None = None
    # A slot of alternatives: the telling that is used (ADR 0566). Null for any other part.
    chosen_id: uuid.UUID | None = None
    joined: bool = False
    joined_destination: JoinedDestination | None = None
    editions: list[ManuscriptSummary] = []
    elements: list[Element] = []
    # The entries it is placed in, the work's top first and its own parent last, up to the first
    # the reader can't see: a page reads them all at once instead of one after another (ADR 0556).
    path: list[PathStep] = []
    version: str


class Composition(BaseModel):
    elements: list[uuid.UUID]


async def author(session: SessionDep, tenant_id: uuid.UUID, user: CurrentUser) -> None:
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    if not await is_tenant_author(session, tenant_id=tenant_id, user_id=user.id):
        raise InformationManagementForbiddenError(
            detail="Only library Authors can arrange manuscripts."
        )
    # Serialize graph mutations, including edition duplication, before taking entry locks.
    await session.scalar(select(Tenant.id).where(Tenant.id == tenant_id).with_for_update())


async def entry(
    session: SessionDep,
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    user: CurrentUser,
    *,
    lock: bool = False,
) -> Entity:
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await require_visible_entry(session, tenant_id=tenant_id, entity_id=id, user_id=user.id)
    query = select(Entity).where(Entity.id == id, Entity.tenant_id == tenant_id)
    row = await session.scalar(query.with_for_update() if lock else query)
    if row is None or row.tenant_id != tenant_id:
        raise EntityNotFoundError(detail="No such manuscript in this library.")
    return row


async def manuscript_payloads(
    session: SessionDep, tenant_id: uuid.UUID, id: uuid.UUID, *, lock: bool = False
) -> tuple[Information | None, list[Payload]]:
    if lock:
        await require_unjoined(session, id)
    stmt = (
        select(Information)
        .where(
            Information.tenant_id == tenant_id,
            Information.entity_id == id,
            Information.type == "manuscript",
        )
        .options(selectinload(Information.knowledge_links))
    )
    info = await session.scalar(stmt.with_for_update() if lock else stmt)
    rows = (
        list(
            await session.scalars(
                select(Payload)
                .where(Payload.information_id == info.id)
                .order_by(Payload.order, Payload.id)
            )
        )
        if info
        else []
    )
    return info, rows


async def children(
    session: SessionDep, tenant_id: uuid.UUID, id: uuid.UUID
) -> list[ManuscriptPlacement]:
    return list(
        await session.scalars(
            select(ManuscriptPlacement)
            .where(
                ManuscriptPlacement.tenant_id == tenant_id,
                ManuscriptPlacement.parent_entity_id == id,
            )
            .order_by(ManuscriptPlacement.position, ManuscriptPlacement.child_entity_id)
        )
    )


async def chapter_and_slot(
    session: SessionDep, id: uuid.UUID
) -> tuple[Chapter, ManuscriptAlternatives | None] | None:
    """The Chapter ``id`` and, if it is a slot of alternatives, its slot row (ADR 0566).

    One statement for both, so telling a slot from a Chapter costs a read nothing more.
    """
    found = (
        await session.execute(
            select(Chapter, ManuscriptAlternatives)
            .outerjoin(
                ManuscriptAlternatives,
                (ManuscriptAlternatives.entity_id == Chapter.entity_id)
                & (ManuscriptAlternatives.tenant_id == Chapter.tenant_id),
            )
            .where(Chapter.entity_id == id)
        )
    ).first()
    return None if found is None else (found[0], found[1])


async def writing_kind(session: SessionDep, id: uuid.UUID) -> WritingKind:
    kind: WritingKind
    if await session.get(Carrier, id):
        kind = "carrier"
    elif await session.get(Book, id):
        kind = "book"
    elif await session.get(Edition, id):
        kind = "edition"
    elif chapter := await chapter_and_slot(session, id):
        kind = "chapter" if chapter[1] is None else "alternatives"
    elif await session.get(SceneTelling, id):
        kind = "scene_telling"
    elif await session.get(Scene, id):
        kind = "scene"
    elif await session.get(WritingBiography, id):
        kind = "biography"
    else:
        raise EntityNotFoundError(detail="No such writing entry.")
    return kind


async def writing_kinds(session: SessionDep, id: uuid.UUID) -> set[str]:
    """Every Writing kind an entry has: an entry may hold more than one (ADR 0557)."""
    models = {
        "carrier": Carrier,
        "book": Book,
        "edition": Edition,
        "chapter": Chapter,
        "scene_telling": SceneTelling,
        "scene": Scene,
        "biography": WritingBiography,
    }
    return {kind for kind, model in models.items() if await session.get(model, id)}


def passage_element(passage: Passage) -> Element:
    return Element(
        id=passage.id, kind="passage", name=None, payloads=[p.id for p in passage.payloads]
    )


def passage_versions(passages: list[Passage]) -> list[object]:
    """What of the passages a reader reads changes the outline's version: nothing at all of one
    they don't read (ADR 0546)."""
    return [
        (
            x.id,
            x.info.updated_at,
            x.place.before_payload_id,
            x.place.position,
            [(p.id, p.updated_at, p.order) for p in x.payloads],
        )
        for x in passages
    ]


async def slot_of(
    session: SessionDep, id: uuid.UUID, placement: ManuscriptPlacement | None
) -> Literal["lead", "box", "full"] | None:
    """A part's slot, if it is placed directly in an Edition; otherwise it has none (ADR 0544)."""
    if placement is None or await session.get(Edition, placement.parent_entity_id) is None:
        return None
    row = await session.get(ManuscriptSlot, id)
    return cast(Literal["lead", "box", "full"], row.slot) if row else None


async def issue_date_of(
    session: SessionDep, tenant_id: uuid.UUID, id: uuid.UUID, vis: InformationVisibility
) -> IssueDate | None:
    """An Edition's in-world date: the first of its dates the reader can see, in the order the
    entry's dates are listed (ADR 0545)."""
    row = (
        await session.execute(
            select(Entity.id, Entity.name)
            .join(CalendarPeriod, CalendarPeriod.entity_id == Entity.id)
            .join(
                EntryCalendarPeriod,
                EntryCalendarPeriod.period_entity_id == CalendarPeriod.entity_id,
            )
            .where(
                EntryCalendarPeriod.entity_id == id,
                EntryCalendarPeriod.tenant_id == tenant_id,
                visible_entry_clause(vis, CalendarPeriod.entity_id),
            )
            .order_by(
                CalendarPeriod.calendar_entity_id,
                CalendarPeriod.year,
                CalendarPeriod.segment,
                CalendarPeriod.day,
            )
            .limit(1)
        )
    ).first()
    return IssueDate(entity_id=row[0], name=row[1]) if row else None


async def result(
    session: SessionDep, tenant_id: uuid.UUID, id: uuid.UUID, user: CurrentUser, response: Response
) -> WritingEntry:
    row = await entry(session, tenant_id, id, user)
    kind = await writing_kind(session, id)
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    info, payloads = await manuscript_payloads(session, tenant_id, id)
    links = await children(session, tenant_id, id)
    telling = await session.get(SceneTelling, id)
    edition = await session.get(Edition, id)
    book_id = id if kind == "book" else edition.book_entity_id if edition else None
    placement = await session.get(ManuscriptPlacement, id)
    redirect = await session.get(ManuscriptRedirect, id)
    # Which of the entries this outline names the reader sees, and their names: those, not the
    # library's (ADR 0556).
    named = {link.child_entity_id for link in links} | {id}
    if telling:
        named |= {x for x in (telling.scene_entity_id, telling.viewpoint_entity_id) if x}
    if placement:
        named.add(placement.parent_entity_id)
    if book_id:
        named.add(book_id)
    if redirect:
        named |= {x for x in (redirect.destination_id, redirect.child_id) if x}
    # Slots of alternatives among the children, and their tellings in order (ADR 0566).
    # One statement for the part and its children; their tellings only where there is a slot.
    slots_here = {
        row.entity_id: row
        for row in await session.scalars(
            select(ManuscriptAlternatives).where(
                ManuscriptAlternatives.tenant_id == tenant_id,
                ManuscriptAlternatives.entity_id.in_(
                    [id, *(link.child_entity_id for link in links)]
                ),
            )
        )
    }
    alternatives = slots_here.pop(id, None)
    child_slots = slots_here
    slot_tellings: dict[uuid.UUID, list[uuid.UUID]] = {}
    if child_slots:
        for placed in await session.scalars(
            select(ManuscriptPlacement)
            .where(
                ManuscriptPlacement.tenant_id == tenant_id,
                ManuscriptPlacement.parent_entity_id.in_(child_slots),
            )
            .order_by(ManuscriptPlacement.position, ManuscriptPlacement.child_entity_id)
        ):
            slot_tellings.setdefault(placed.parent_entity_id, []).append(placed.child_entity_id)
    named |= {telling for tellings in slot_tellings.values() for telling in tellings}
    own_bylines = (await bylines_of(session, tenant_id, [id]))[id]
    named |= named_by(own_bylines)
    # The way up to the work, its own parent first.
    above: list[uuid.UUID] = []
    up = placement.parent_entity_id if placement else None
    while up is not None and up != id and up not in above and len(above) < 24:
        above.append(up)
        link = await session.get(ManuscriptPlacement, up)
        up = link.parent_entity_id if link else None
    named.update(above)
    names: dict[uuid.UUID, str] = {
        row.id: row.name
        for row in await session.execute(
            select(Entity.id, Entity.name).where(
                Entity.tenant_id == tenant_id,
                Entity.id.in_(named),
                visible_entry_clause(vis, Entity.id),
            )
        )
    }
    visible = set(names)
    look_row = await session.get(ManuscriptLook, id)
    look = look_row.look if look_row else "plain"
    slot = await slot_of(session, id, placement)
    issue_date = await issue_date_of(session, tenant_id, id, vis) if edition else None
    source_id = telling.scene_entity_id if telling and telling.uses_scene_manuscript else id
    if source_id in visible:
        info, payloads = await manuscript_payloads(session, tenant_id, source_id)
        # A passage is listed only to those who read it; for anyone else the outline and its
        # version are as if it didn't exist (ADR 0546).
        passages = [
            x for x in await passages_of(session, tenant_id, source_id) if vis.can_see(x.info)
        ]
    else:
        info, payloads, passages = None, [], []
    token = hashlib.sha256(
        repr(
            (
                row.updated_at,
                (telling.uses_scene_manuscript, telling.viewpoint_entity_id, telling.shows_title)
                if telling
                else None,
                [(p.id, p.updated_at, p.order) for p in payloads if info and vis.can_see(info)],
                [
                    (p.child_entity_id, p.before_payload_id, p.position)
                    for p in links
                    if p.child_entity_id in visible
                ],
                *passage_versions(passages),
                # Only where there are alternatives, so no other part's version changes.
                *(
                    [
                        (
                            alternatives.chosen_entity_id if alternatives else None,
                            [
                                (
                                    slot,
                                    child_slots[slot].chosen_entity_id,
                                    [t for t in told if t in visible],
                                )
                                for slot, told in sorted(slot_tellings.items())
                                if slot in visible
                            ],
                        )
                    ]
                    if alternatives or child_slots
                    else []
                ),
            )
        ).encode()
    ).hexdigest()
    version = f'W/"{token}"'
    elements: list[Element] = []

    telling_ids = set(
        await session.scalars(
            select(SceneTelling.entity_id).where(
                SceneTelling.tenant_id == tenant_id,
                SceneTelling.entity_id.in_([link.child_entity_id for link in links]),
            )
        )
    )

    def add_links(anchor: uuid.UUID | None) -> None:
        here: list[tuple[int, uuid.UUID, Element]] = [
            (
                link.position,
                link.child_entity_id,
                Element(
                    id=link.child_entity_id,
                    kind="scene_telling"
                    if telling_ids and link.child_entity_id in telling_ids
                    else "alternatives"
                    if link.child_entity_id in child_slots
                    else "chapter",
                    alternatives=[
                        t for t in slot_tellings.get(link.child_entity_id, []) if t in visible
                    ],
                    chosen_id=child_slots[link.child_entity_id].chosen_entity_id
                    if link.child_entity_id in child_slots
                    else None,
                ),
            )
            for link in links
            if link.before_payload_id == anchor and link.child_entity_id in visible
        ]
        here += [
            (x.place.position, x.id, passage_element(x))
            for x in passages
            if x.place.before_payload_id == anchor
        ]
        elements.extend(element for _, _, element in sorted(here, key=lambda row: row[:2]))

    for p in payloads:
        add_links(p.id)
        if info and vis.can_see(info):
            elements.append(Element(id=p.id, kind="payload"))
    add_links(None)
    for el in elements:
        if el.kind not in {"payload", "passage"}:
            el.name = names[el.id]
    if kind == "carrier":
        from lorenzo_api.routers.carriers import covered_elements

        elements = await covered_elements(session, tenant_id, id, user, elements)
        version = 'W/"' + hashlib.sha256((version + repr(elements)).encode()).hexdigest() + '"'
    editions = []
    if book_id and book_id in visible:
        editions = [
            ManuscriptSummary(id=e.id, name=e.name)
            for e in await session.scalars(
                select(Entity)
                .join(Edition, Edition.entity_id == Entity.id)
                .where(
                    Edition.book_entity_id == book_id,
                    Entity.tenant_id == tenant_id,
                    visible_entry_clause(vis, Entity.id),
                )
                .order_by(Entity.created_at, Entity.id)
            )
        ]
    response.headers["ETag"] = version
    response.headers["Cache-Control"] = "private, no-store"
    destination = None
    if (
        redirect
        and redirect.destination_id in visible
        and not await session.get(ManuscriptRedirect, redirect.destination_id)
    ):
        target_info, target_payloads = await manuscript_payloads(
            session, tenant_id, redirect.destination_id
        )
        anchor = None
        if (
            target_info
            and vis.can_see(target_info)
            and redirect.payload_id in {p.id for p in target_payloads}
        ):
            anchor = redirect.payload_id
        if redirect.child_id in visible:
            child_link = await session.get(ManuscriptPlacement, redirect.child_id)
            if child_link and child_link.parent_entity_id == redirect.destination_id:
                anchor = redirect.child_id
        if anchor:
            destination = JoinedDestination(
                id=redirect.destination_id, name=names[redirect.destination_id], element_id=anchor
            )
    path: list[PathStep] = []
    for step in above:
        if step not in visible:
            break
        path.insert(0, PathStep(id=step, name=names[step], kind=await writing_kind(session, step)))
    return WritingEntry(
        path=path,
        joined=redirect is not None,
        joined_destination=destination,
        scene_id=telling.scene_entity_id
        if telling and telling.scene_entity_id in visible
        else None,
        viewpoint_id=telling.viewpoint_entity_id
        if telling and telling.viewpoint_entity_id in visible
        else None,
        manuscript_source_id=source_id if source_id in visible else None,
        uses_scene_manuscript=bool(telling and telling.uses_scene_manuscript),
        shows_title=telling.shows_title if telling else True,
        look=look,
        slot=slot,
        issue_number=edition.issue_number if edition else None,
        issue_date=issue_date,
        chosen_id=alternatives.chosen_entity_id if alternatives else None,
        bylines=seen(own_bylines, names),
        parent_id=placement.parent_entity_id
        if placement and placement.parent_entity_id in visible
        else None,
        id=id,
        name=row.name,
        kind=kind,
        book_id=book_id if book_id in visible else None,
        editions=editions,
        elements=elements,
        version=version,
    )


@router.get("/entries/{id}")
async def read_entry(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    as_: Annotated[str | None, Query(alias="as", description=AS_DESCRIPTION)] = None,
) -> WritingEntry:
    if as_ is not None:
        await read_as_reader(session, tenant_id, id, user, as_)
    return await result(session, tenant_id, id, user, response)


@router.get("/entries/{id}/readers")
async def read_work_readers(
    tenant_id: uuid.UUID, id: uuid.UUID, response: Response, session: SessionDep, user: CurrentUser
) -> list[WorkReader]:
    """The readers `as` takes for this part (ADR 0569): everyone, the players, and the characters
    and groups its Share names, with each group's members. Only for those who may write it."""
    await entry(session, tenant_id, id, user)
    response.headers["Cache-Control"] = "private, no-store"
    return await list_work_readers(session, tenant_id, id, user)


@router.post("/books", status_code=201)
async def create_book(
    tenant_id: uuid.UUID, body: NewBook, response: Response, session: SessionDep, user: CurrentUser
) -> WritingEntry:
    await author(session, tenant_id, user)
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        first = await session.get(Edition, body.first_edition_id)
        if (
            old.created_by != user.id
            or old.name != body.name
            or not first
            or first.book_entity_id != body.id
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
    else:
        await create_entry(session, tenant_id, user, body.id, body.name)
        session.add(Book(entity_id=body.id, tenant_id=tenant_id))
        await session.flush()
        await create_entry(session, tenant_id, user, body.first_edition_id, body.name)
        session.add(
            Edition(entity_id=body.first_edition_id, tenant_id=tenant_id, book_entity_id=body.id)
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.post("/chapters", status_code=201)
async def create_chapter(
    tenant_id: uuid.UUID,
    body: NewManuscript,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> WritingEntry:
    await author(session, tenant_id, user)
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        if (
            old.created_by != user.id
            or old.name != body.name
            or not await session.get(Chapter, body.id)
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
    else:
        await create_entry(session, tenant_id, user, body.id, body.name)
        session.add(Chapter(entity_id=body.id, tenant_id=tenant_id))
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.put("/entries/{id}/composition")
async def arrange(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Composition,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    alternatives: ManuscriptAlternatives | None = None
    if not await session.get(Edition, id):
        if not (chapter := await chapter_and_slot(session, id)):
            raise InvalidKindRequestError(detail="Arrange an Edition or Chapter.")
        alternatives = chapter[1]
    _, payloads = await manuscript_payloads(session, tenant_id, id, lock=True)
    passages = {x.id: x for x in await passages_of(session, tenant_id, id, lock=True)}
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the current outline before arranging it."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="This manuscript changed. Read its current outline.")
    ids = body.elements
    own = {p.id for p in payloads}
    if len(ids) != len(set(ids)) or not own.issubset(ids):
        raise InvalidKindRequestError(detail="Include each prose and picture element exactly once.")
    # Only Authors compose, and an Author reads every passage: each is placed again, or the
    # composition is refused, so that none is dropped unseen (ADR 0546).
    if not set(passages).issubset(ids):
        raise InvalidKindRequestError(detail="Include each passage exactly once.")
    wanted = set(ids) - own - set(passages)
    for child_id in wanted:
        await entry(session, tenant_id, child_id, user)
        await require_unjoined(session, child_id)
        if not await session.get(Chapter, child_id) and not await session.get(
            SceneTelling, child_id
        ):
            raise InvalidKindRequestError(
                detail="Only Chapters or Scene tellings can be placed here."
            )
        link = await session.get(ManuscriptPlacement, child_id)
        if link and link.parent_entity_id != id:
            raise InvalidKindRequestError(
                detail="Remove this entry from its current outline first."
            )
        ancestor: uuid.UUID | None = id
        while ancestor is not None:
            if ancestor == child_id:
                raise InvalidKindRequestError(
                    detail="A Chapter cannot contain itself or an ancestor."
                )
            above = await session.get(ManuscriptPlacement, ancestor)
            ancestor = above.parent_entity_id if above else None
    if alternatives:
        # A slot holds Scene tellings only, at least one, and keeps the one that is used
        # (ADR 0566).
        tellings = set(
            await session.scalars(
                select(SceneTelling.entity_id).where(SceneTelling.entity_id.in_(wanted))
            )
        )
        if own or passages or wanted - tellings:
            raise InvalidKindRequestError(detail="A set of alternatives holds Scenes only.")
        if alternatives.chosen_entity_id not in ids:
            raise InvalidKindRequestError(
                detail="Choose another alternative before removing the one that is used."
            )
    if ids == [el.id for el in current.elements]:
        return current
    # Unique payload positions use a disjoint temporary range before their final order.
    for n, p in enumerate(payloads):
        p.order = -n - 1
    await session.flush()
    by_id = {p.id: p for p in payloads}
    for n, pid in enumerate(x for x in ids if x in own):
        by_id[pid].order = n
    await session.execute(
        delete(ManuscriptPlacement).where(
            ManuscriptPlacement.parent_entity_id == id, ManuscriptPlacement.tenant_id == tenant_id
        )
    )
    anchor = None
    for n, child_id in reversed(list(enumerate(ids))):
        if child_id in own:
            anchor = child_id
        elif child_id in passages:
            passages[child_id].place.before_payload_id = anchor
            passages[child_id].place.position = n
        else:
            session.add(
                ManuscriptPlacement(
                    child_entity_id=child_id,
                    parent_entity_id=id,
                    tenant_id=tenant_id,
                    before_payload_id=anchor,
                    position=n,
                )
            )
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


async def copy_manuscript(
    session: SessionDep,
    tenant_id: uuid.UUID,
    source_id: uuid.UUID,
    target: uuid.UUID,
    user: CurrentUser,
) -> dict[uuid.UUID, uuid.UUID]:
    payload_map: dict[uuid.UUID, uuid.UUID] = {}
    info, payloads = await manuscript_payloads(session, tenant_id, source_id, lock=True)
    passages = await passages_of(session, tenant_id, source_id, lock=True)
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    if (info and not vis.can_see(info)) or any(not vis.can_see(x.info) for x in passages):
        raise InformationManagementForbiddenError(
            detail="The entire manuscript must be readable to copy this Edition."
        )

    async def copy_bundle(title: str, type_: str, blocks: list[Payload]) -> uuid.UUID:
        # Copied without its readers (ADR 0341): GMs and Authors read it until they are chosen.
        copied = Information(
            id=uuid.uuid4(),
            entity_id=target,
            tenant_id=tenant_id,
            title=title,
            type=type_,
            is_public=False,
            created_by=user.id,
        )
        session.add(copied)
        await session.flush()
        for p in blocks:
            new_id = uuid.uuid4()
            payload_map[p.id] = new_id
            session.add(
                Payload(id=new_id, information_id=copied.id, tenant_id=tenant_id, order=p.order)
            )
            await session.flush()
            for model in (PayloadDescription, PayloadPicture, PayloadNumber, PayloadDocument):
                content = await session.get(model, p.id)
                if content:
                    values = {
                        c.name: getattr(content, c.name)
                        for c in model.__table__.columns
                        if c.name not in {"payload_id", "tenant_id"} and c.computed is None
                    }
                    session.add(model(payload_id=new_id, tenant_id=tenant_id, **values))
        return copied.id

    if info:
        await copy_bundle(info.title, "manuscript", payloads)
    # Each passage too, in the same place, and without its readers (ADR 0546).
    for x in passages:
        copied_passage = await copy_bundle(x.info.title, PASSAGE, x.payloads)
        session.add(
            ManuscriptPassage(
                information_id=copied_passage,
                tenant_id=tenant_id,
                before_payload_id=payload_map.get(x.place.before_payload_id)
                if x.place.before_payload_id
                else None,
                position=x.place.position,
            )
        )
    await session.flush()
    return payload_map


@router.post("/editions", status_code=201)
async def duplicate_edition(
    tenant_id: uuid.UUID,
    body: NewEdition,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> WritingEntry:
    await author(session, tenant_id, user)
    await entry(session, tenant_id, body.source_edition_id, user, lock=True)
    source = await session.get(Edition, body.source_edition_id)
    if not source:
        raise EntityNotFoundError(detail="No such Edition.")
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        marker = await session.get(Edition, body.id)
        if (
            old.created_by != user.id
            or old.name != body.name
            or not marker
            or marker.book_entity_id != source.book_entity_id
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
        return await result(session, tenant_id, body.id, user, response)
    # Iterative traversal has no Python recursion or user-facing nesting limit.
    pending = [body.source_edition_id]
    mapping = {body.source_edition_id: body.id}
    payload_map: dict[uuid.UUID, uuid.UUID] = {}
    placements: list[ManuscriptPlacement] = []
    # Each slot of alternatives copied, and the source telling it uses (ADR 0566).
    slots: dict[uuid.UUID, uuid.UUID] = {}
    while pending:
        source_id = pending.pop()
        source_entry = await entry(session, tenant_id, source_id, user, lock=True)
        target = mapping[source_id]
        await create_entry(
            session,
            tenant_id,
            user,
            target,
            body.name if source_id == body.source_edition_id else source_entry.name,
        )
        source_telling = await session.get(SceneTelling, source_id)
        session.add(
            Edition(
                entity_id=target,
                tenant_id=tenant_id,
                book_entity_id=source.book_entity_id,
                # A new issue follows the one it is made from (ADR 0545).
                issue_number=body.issue_number
                or (source.issue_number + 1 if source.issue_number else None),
            )
            if source_id == body.source_edition_id
            else SceneTelling(
                entity_id=target,
                tenant_id=tenant_id,
                scene_entity_id=source_telling.scene_entity_id,
                viewpoint_entity_id=source_telling.viewpoint_entity_id,
                uses_scene_manuscript=source_telling.uses_scene_manuscript,
                shows_title=source_telling.shows_title,
            )
            if source_telling
            else Chapter(entity_id=target, tenant_id=tenant_id)
        )
        presentation = await session.get(ManuscriptContents, source_id)
        if presentation:
            session.add(
                ManuscriptContents(
                    entity_id=target, tenant_id=tenant_id, settings=presentation.settings.copy()
                )
            )
        for byline in (await bylines_of(session, tenant_id, [source_id]))[source_id]:
            # A copied part keeps who wrote it (ADR 0564).
            session.add(
                ManuscriptByline(
                    tenant_id=tenant_id,
                    entity_id=target,
                    position=byline.position,
                    named_entity_id=byline.named_entity_id,
                    name=byline.name,
                )
            )
        look = await session.get(ManuscriptLook, source_id)
        if look:
            # A duplicated Edition keeps its look (ADR 0553).
            session.add(ManuscriptLook(entity_id=target, tenant_id=tenant_id, look=look.look))
        kept = await session.get(ManuscriptSlot, source_id)
        if kept:
            # A copied piece keeps its place on the page (ADR 0544).
            session.add(ManuscriptSlot(entity_id=target, tenant_id=tenant_id, slot=kept.slot))
        alternatives = await session.get(ManuscriptAlternatives, source_id)
        if alternatives:
            slots[target] = alternatives.chosen_entity_id
        numbering = await session.get(ManuscriptNumbering, source_id)
        if numbering:
            session.add(
                ManuscriptNumbering(
                    entity_id=target, tenant_id=tenant_id, settings=numbering.settings.copy()
                )
            )
        source_telling = await session.get(SceneTelling, source_id)
        if not source_telling or not source_telling.uses_scene_manuscript:
            payload_map.update(await copy_manuscript(session, tenant_id, source_id, target, user))
        links = await children(session, tenant_id, source_id)
        placements.extend(links)
        for link in links:
            mapping[link.child_entity_id] = uuid.uuid4()
            pending.append(link.child_entity_id)
        await session.flush()
    for link in placements:
        session.add(
            ManuscriptPlacement(
                child_entity_id=mapping[link.child_entity_id],
                parent_entity_id=mapping[link.parent_entity_id],
                tenant_id=tenant_id,
                before_payload_id=payload_map.get(link.before_payload_id)
                if link.before_payload_id
                else None,
                position=link.position,
            )
        )
    await session.flush()
    # The copy's own texts name its own parts (ADR 0568). A Scene's text, which every telling
    # of it shares, still names the parts it named.
    for copied in await session.scalars(
        select(PayloadDescription).where(
            PayloadDescription.payload_id.in_(payload_map.values()),
            PayloadDescription.tenant_id == tenant_id,
        )
    ):
        copied.content = rename_parts(copied.content, mapping)
    for target, chosen in slots.items():
        # A copied slot keeps its alternatives and the one it uses (ADR 0566).
        session.add(
            ManuscriptAlternatives(
                entity_id=target, tenant_id=tenant_id, chosen_entity_id=mapping[chosen]
            )
        )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


class NewTelling(NewManuscript):
    scene_id: uuid.UUID
    viewpoint_id: uuid.UUID | None = None
    uses_scene_manuscript: bool = True
    # Whether its name is printed above its text where it is told (ADR 0552).
    shows_title: bool = True


async def require_viewpoint(
    session: SessionDep, tenant_id: uuid.UUID, id: uuid.UUID | None, user: CurrentUser
) -> None:
    if id is not None:
        await entry(session, tenant_id, id, user)
        if not await session.get(Being, id):
            raise EntityNotFoundError(detail="Choose a Being as the viewpoint.")


@router.post("/tellings", status_code=201)
async def create_telling(
    tenant_id: uuid.UUID,
    body: NewTelling,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> WritingEntry:
    await author(session, tenant_id, user)
    await entry(session, tenant_id, body.scene_id, user)
    if not await session.get(Scene, body.scene_id):
        raise EntityNotFoundError(detail="Choose an existing Scene.")
    await require_viewpoint(session, tenant_id, body.viewpoint_id, user)
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        marker = await session.get(SceneTelling, body.id)
        if (
            not marker
            or old.created_by != user.id
            or old.name != body.name
            or marker.scene_entity_id != body.scene_id
            or marker.viewpoint_entity_id != body.viewpoint_id
            or marker.shows_title != body.shows_title
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
    else:
        await create_entry(session, tenant_id, user, body.id, body.name)
        session.add(
            SceneTelling(
                entity_id=body.id,
                tenant_id=tenant_id,
                scene_entity_id=body.scene_id,
                viewpoint_entity_id=body.viewpoint_id,
                uses_scene_manuscript=body.uses_scene_manuscript,
                shows_title=body.shows_title,
            )
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.post("/tellings/{id}/independent")
async def make_independent(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    telling = await session.get(SceneTelling, id)
    if not telling:
        raise EntityNotFoundError(detail="No such telling.")
    if not telling.uses_scene_manuscript:
        return await result(session, tenant_id, id, user, response)
    await entry(session, tenant_id, telling.scene_entity_id, user, lock=True)
    await manuscript_payloads(session, tenant_id, telling.scene_entity_id, lock=True)
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read this telling before making it independent."
        )
    if if_match != current.version:
        raise PreconditionFailedError(
            detail="The Scene changed. Read its current manuscript first."
        )
    own, _ = await manuscript_payloads(session, tenant_id, id, lock=True)
    if own:
        raise InvalidKindRequestError(detail="This telling already has its own manuscript.")
    await copy_manuscript(session, tenant_id, telling.scene_entity_id, id, user)
    telling.uses_scene_manuscript = False
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class Viewpoint(BaseModel):
    viewpoint_id: uuid.UUID | None


@router.put("/tellings/{id}/viewpoint")
async def change_viewpoint(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Viewpoint,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    telling = await session.get(SceneTelling, id)
    if not telling:
        raise EntityNotFoundError(detail="No such telling.")
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the telling before changing its viewpoint."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="This telling changed. Read it again.")
    await require_viewpoint(session, tenant_id, body.viewpoint_id, user)
    telling.viewpoint_entity_id = body.viewpoint_id
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class Title(BaseModel):
    shows_title: bool


@router.put("/tellings/{id}/title")
async def change_title(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Title,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """Whether the telling's name is printed above its text where it is told (ADR 0552)."""
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    telling = await session.get(SceneTelling, id)
    if not telling:
        raise EntityNotFoundError(detail="No such telling.")
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the telling before changing whether its title is shown."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="This telling changed. Read it again.")
    if telling.shows_title == body.shows_title:
        return current
    telling.shows_title = body.shows_title
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class NewAlternatives(BaseModel):
    """A slot made from a telling in its place, with a second, new Scene told after it (ADR 0566).
    The ids are the client's, so the call can be repeated."""

    id: uuid.UUID = Field(default_factory=uuid.uuid4)
    telling_id: uuid.UUID
    scene_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    alternative_id: uuid.UUID = Field(default_factory=uuid.uuid4)
    name: str = Field(min_length=1, max_length=300)


class Chosen(BaseModel):
    telling_id: uuid.UUID


async def copy_outer_audience(
    session: SessionDep, tenant_id: uuid.UUID, source: uuid.UUID, targets: list[uuid.UUID]
) -> None:
    """New entries made beside one are read by its readers, as Make a Scene's are (ADR 0378)."""
    await session.flush()
    outer = await session.get(EntityAudience, source)
    grants = list(
        await session.scalars(select(EntityKnowledge).where(EntityKnowledge.entity_id == source))
    )
    for target in targets:
        target_outer = await session.get(EntityAudience, target)
        assert target_outer is not None
        target_outer.is_public = outer.is_public if outer else True
        target_outer.shared_with_participants = outer.shared_with_participants if outer else False
        for grant in grants:
            session.add(
                EntityKnowledge(
                    tenant_id=tenant_id,
                    entity_id=target,
                    knower_entity_id=grant.knower_entity_id,
                    knower_player_id=grant.knower_player_id,
                )
            )


async def add_alternative(
    session: SessionDep,
    tenant_id: uuid.UUID,
    body: NewAlternatives,
    response: Response,
    user: CurrentUser,
) -> WritingEntry:
    """A new Scene, with an empty text, told in the slot `body.id` after `body.telling_id`, read
    by the slot's readers, as the slot's second was made (ADR 0566). It isn't chosen."""
    if body.alternative_id == body.telling_id:
        raise ClientIdUnavailableError(detail="That creation id is already in use.")
    old = await session.get(SceneTelling, body.alternative_id)
    if old:
        placed = await session.get(ManuscriptPlacement, body.alternative_id)
        made = await session.get(Entity, body.alternative_id)
        if (
            old.scene_entity_id != body.scene_id
            or not placed
            or placed.parent_entity_id != body.id
            or not made
            or made.created_by != user.id
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
        return await result(session, tenant_id, body.id, user, response)
    await entry(session, tenant_id, body.id, user, lock=True)
    for new_id in (body.scene_id, body.alternative_id):
        if await existing_in_tenant(session, Entity, new_id, tenant_id):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
    telling = await session.get(SceneTelling, body.telling_id)
    assert telling is not None
    await create_entry(session, tenant_id, user, body.scene_id, body.name)
    session.add(Scene(entity_id=body.scene_id, tenant_id=tenant_id))
    await session.flush()
    await create_entry(session, tenant_id, user, body.alternative_id, body.name)
    session.add(
        SceneTelling(
            entity_id=body.alternative_id,
            tenant_id=tenant_id,
            scene_entity_id=body.scene_id,
            uses_scene_manuscript=True,
            shows_title=telling.shows_title,
        )
    )
    await copy_outer_audience(session, tenant_id, body.id, [body.scene_id, body.alternative_id])
    # Numbered again in order, with the new one just after the telling it was made from.
    order = list(
        await session.scalars(
            select(ManuscriptPlacement)
            .where(
                ManuscriptPlacement.tenant_id == tenant_id,
                ManuscriptPlacement.parent_entity_id == body.id,
            )
            .order_by(ManuscriptPlacement.position, ManuscriptPlacement.child_entity_id)
        )
    )
    new = ManuscriptPlacement(
        child_entity_id=body.alternative_id,
        parent_entity_id=body.id,
        tenant_id=tenant_id,
        before_payload_id=None,
        position=0,
    )
    at = next(i for i, p in enumerate(order) if p.child_entity_id == body.telling_id) + 1
    order.insert(at, new)
    for position, placed in enumerate(order):
        placed.position = position
    session.add(new)
    slot = await session.get(Entity, body.id)
    assert slot is not None
    slot.updated_at = datetime.now(UTC)
    slot.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.post("/alternatives", status_code=201)
async def create_alternatives(
    tenant_id: uuid.UUID,
    body: NewAlternatives,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> WritingEntry:
    """Make a slot of alternatives in a telling's place (ADR 0566): the telling moves into it as
    the one used, and a new Scene, with an empty text, is told after it as the second. A telling
    already in the slot `id` gets a new alternative after it instead."""
    await author(session, tenant_id, user)
    placed_now = await session.get(ManuscriptPlacement, body.telling_id)
    in_slot = placed_now is not None and placed_now.parent_entity_id == body.id
    if in_slot and await session.get(ManuscriptAlternatives, body.id) is not None:
        return await add_alternative(session, tenant_id, body, response, user)
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        made = await session.get(ManuscriptAlternatives, body.id)
        placed = await session.get(ManuscriptPlacement, body.telling_id)
        alternative = await session.get(SceneTelling, body.alternative_id)
        if (
            not made
            or old.created_by != user.id
            or made.chosen_entity_id != body.telling_id
            or not placed
            or placed.parent_entity_id != body.id
            or not alternative
            or alternative.scene_entity_id != body.scene_id
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
        return await result(session, tenant_id, body.id, user, response)
    await entry(session, tenant_id, body.telling_id, user, lock=True)
    telling = await session.get(SceneTelling, body.telling_id)
    if not telling:
        raise InvalidKindRequestError(detail="Make alternatives from a Scene where it is told.")
    await require_unjoined(session, body.telling_id)
    placement = await session.get(ManuscriptPlacement, body.telling_id)
    if placement is None:
        raise InvalidKindRequestError(detail="Place this Scene in a work first.")
    await entry(session, tenant_id, placement.parent_entity_id, user, lock=True)
    if await session.get(ManuscriptAlternatives, placement.parent_entity_id):
        raise InvalidKindRequestError(detail="This Scene is already one of a set of alternatives.")
    for new_id in (body.scene_id, body.alternative_id):
        if await existing_in_tenant(session, Entity, new_id, tenant_id):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
    parent, before, position = (
        placement.parent_entity_id,
        placement.before_payload_id,
        placement.position,
    )
    name = (await session.get(Entity, body.telling_id)).name  # type: ignore[union-attr]
    await create_entry(session, tenant_id, user, body.id, name)
    session.add(Chapter(entity_id=body.id, tenant_id=tenant_id))
    await create_entry(session, tenant_id, user, body.scene_id, body.name)
    session.add(Scene(entity_id=body.scene_id, tenant_id=tenant_id))
    await session.flush()
    await create_entry(session, tenant_id, user, body.alternative_id, body.name)
    session.add(
        SceneTelling(
            entity_id=body.alternative_id,
            tenant_id=tenant_id,
            scene_entity_id=body.scene_id,
            uses_scene_manuscript=True,
            shows_title=telling.shows_title,
        )
    )
    await copy_outer_audience(
        session, tenant_id, body.telling_id, [body.id, body.scene_id, body.alternative_id]
    )
    # The slot takes the telling's place; the telling and the new one go into it.
    await session.delete(placement)
    await session.flush()
    session.add_all(
        [
            ManuscriptPlacement(
                child_entity_id=body.id,
                parent_entity_id=parent,
                tenant_id=tenant_id,
                before_payload_id=before,
                position=position,
            ),
            ManuscriptPlacement(
                child_entity_id=body.telling_id,
                parent_entity_id=body.id,
                tenant_id=tenant_id,
                before_payload_id=None,
                position=0,
            ),
            ManuscriptPlacement(
                child_entity_id=body.alternative_id,
                parent_entity_id=body.id,
                tenant_id=tenant_id,
                before_payload_id=None,
                position=1,
            ),
        ]
    )
    await session.flush()
    session.add(
        ManuscriptAlternatives(
            entity_id=body.id, tenant_id=tenant_id, chosen_entity_id=body.telling_id
        )
    )
    above = await session.get(Entity, parent)
    assert above is not None
    above.updated_at = datetime.now(UTC)
    above.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.put("/alternatives/{id}/chosen")
async def choose_alternative(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Chosen,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """Which alternative readers get (ADR 0566): one write, by whoever may write the work."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    row = await entry(session, tenant_id, id, user, lock=True)
    alternatives = await session.get(ManuscriptAlternatives, id)
    if not alternatives:
        raise EntityNotFoundError(detail="No such set of alternatives.")
    if not await may_write_work(session, tenant_id=tenant_id, user_id=user.id, entry_id=id):
        raise InformationManagementForbiddenError(
            detail="Only those who may write this work choose its alternatives."
        )
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the alternatives before choosing one."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="These alternatives changed. Read them again.")
    placed = await session.get(ManuscriptPlacement, body.telling_id)
    if placed is None or placed.parent_entity_id != id:
        raise InvalidKindRequestError(detail="Choose one of these alternatives.")
    if alternatives.chosen_entity_id == body.telling_id:
        return current
    alternatives.chosen_entity_id = body.telling_id
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class Look(BaseModel):
    look: Literal["plain", "book", "tome", "scroll", "newspaper"]


@router.put("/entries/{id}/look")
async def change_look(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Look,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """How Read and print show an Edition, or a Chapter or Scene that stands alone (ADR 0553).
    Plain removes the setting."""
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    kind = await writing_kind(session, id)
    placed = await session.get(ManuscriptPlacement, id)
    if kind not in ("edition", "chapter", "scene", "scene_telling") or (
        kind != "edition" and placed is not None
    ):
        raise InvalidKindRequestError(
            detail="Choose the look of an Edition, or of a Chapter or Scene that stands alone."
        )
    if body.look == "newspaper" and kind != "edition":
        # The Newspaper look lays out an Edition's pieces; a part on its own has none (ADR 0544).
        raise InvalidKindRequestError(detail="The Newspaper look is for an Edition.")
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(detail="Read the work before changing its look.")
    if if_match != current.version:
        raise PreconditionFailedError(detail="This work changed. Read it again.")
    if current.look == body.look:
        return current
    await session.execute(
        delete(ManuscriptLook).where(
            ManuscriptLook.tenant_id == tenant_id, ManuscriptLook.entity_id == id
        )
    )
    if body.look != "plain":
        session.add(ManuscriptLook(entity_id=id, tenant_id=tenant_id, look=body.look))
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class Slot(BaseModel):
    slot: Literal["lead", "column", "box", "full"]


@router.put("/entries/{id}/slot")
async def change_slot(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Slot,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """Where a part placed in an Edition sits on the Newspaper look's page (ADR 0544). Column
    removes the setting."""
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    placed = await session.get(ManuscriptPlacement, id)
    if placed is None or await session.get(Edition, placed.parent_entity_id) is None:
        raise InvalidKindRequestError(
            detail="A slot is a place on an issue's page: place this part in an Edition first."
        )
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(detail="Read the part before changing its slot.")
    if if_match != current.version:
        raise PreconditionFailedError(detail="This part changed. Read it again.")
    if (current.slot or "column") == body.slot:
        return current
    await session.execute(
        delete(ManuscriptSlot).where(
            ManuscriptSlot.tenant_id == tenant_id, ManuscriptSlot.entity_id == id
        )
    )
    if body.slot != "column":
        session.add(ManuscriptSlot(entity_id=id, tenant_id=tenant_id, slot=body.slot))
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class IssueNumber(BaseModel):
    issue_number: int | None = Field(ge=1, le=1_000_000)


@router.put("/entries/{id}/issue-number")
async def change_issue_number(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: IssueNumber,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """An Edition's own number, "Issue 14" (ADR 0545); null takes it away."""
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    edition = await session.get(Edition, id)
    if edition is None:
        raise InvalidKindRequestError(detail="Only an Edition has an issue number.")
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the Edition before changing its number."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="This Edition changed. Read it again.")
    if edition.issue_number == body.issue_number:
        return current
    edition.issue_number = body.issue_number
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class NewByline(BaseModel):
    """An entry the byline names, or a name typed for it that is no entry."""

    entity_id: uuid.UUID | None = None
    name: str | None = Field(default=None, max_length=200)


class Bylines(BaseModel):
    bylines: list[NewByline] = Field(max_length=50)


@router.put("/entries/{id}/bylines")
async def change_bylines(
    tenant_id: uuid.UUID,
    id: uuid.UUID,
    body: Bylines,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> WritingEntry:
    """Who wrote a part, in the world, in order (ADR 0564). The list replaces the bylines the
    author can see; one naming an entry they can't see stays where it was."""
    await author(session, tenant_id, user)
    row = await entry(session, tenant_id, id, user, lock=True)
    if not await writing_kinds(session, id) & CARRY_BYLINES:
        raise InvalidKindRequestError(
            detail="Only a Scene, a Chapter or a Carrier says who wrote it."
        )
    current = await result(session, tenant_id, id, user, response)
    if if_match is None:
        raise EventOrderPreconditionRequiredError(
            detail="Read the part before changing its bylines."
        )
    if if_match != current.version:
        raise PreconditionFailedError(detail="This part changed. Read it again.")
    wanted: list[tuple[uuid.UUID | None, str | None]] = []
    for byline in body.bylines:
        if byline.entity_id is not None:
            wanted.append((byline.entity_id, None))
            continue
        typed = (byline.name or "").strip()
        if not typed:
            raise InvalidKindRequestError(detail="Name an entry, or type a name.")
        wanted.append((None, typed))
    entries = {x for x, _ in wanted if x is not None}
    if entries:
        vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
        readable = set(
            await session.scalars(
                select(Entity.id).where(
                    Entity.tenant_id == tenant_id,
                    Entity.id.in_(entries),
                    visible_entry_clause(vis, Entity.id),
                )
            )
        )
        if entries - readable:
            raise EntityNotFoundError(detail="Choose an entry you can read.")
    # What the author can't see stays, at the place it had (ADR 0564).
    visible_now = {b.entity_id for b in current.bylines if b.entity_id}
    rows = (await bylines_of(session, tenant_id, [id]))[id]
    hidden = [
        (index, (r.named_entity_id, r.name))
        for index, r in enumerate(rows)
        if r.named_entity_id is not None and r.named_entity_id not in visible_now
    ]
    for index, kept in hidden:
        wanted.insert(min(index, len(wanted)), kept)
    if [(r.named_entity_id, r.name) for r in rows] == wanted:
        return current
    await session.execute(
        delete(ManuscriptByline).where(
            ManuscriptByline.tenant_id == tenant_id, ManuscriptByline.entity_id == id
        )
    )
    await session.flush()
    for position, (named_id, written) in enumerate(wanted):
        session.add(
            ManuscriptByline(
                tenant_id=tenant_id,
                entity_id=id,
                position=position,
                named_entity_id=named_id,
                name=written,
            )
        )
    row.updated_at = datetime.now(UTC)
    row.updated_by = user.id
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, id, user, response)


class SignedPart(BaseModel):
    """A part whose bylines name an entry, with the works it stands in, top first."""

    id: uuid.UUID
    name: str
    kind: WritingKind
    path: list[PathStep] = []


@router.get("/bylines/{entity_id}")
async def signed_by(
    tenant_id: uuid.UUID, entity_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> list[SignedPart]:
    """What an entry wrote in this library, as far as the reader can see: the parts whose
    bylines name it, for its card's "Wrote" (ADR 0564)."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await require_visible_entry(session, tenant_id=tenant_id, entity_id=entity_id, user_id=user.id)
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    parts = list(
        await session.execute(
            select(Entity.id, Entity.name)
            .join(ManuscriptByline, ManuscriptByline.entity_id == Entity.id)
            .where(
                Entity.tenant_id == tenant_id,
                ManuscriptByline.tenant_id == tenant_id,
                ManuscriptByline.named_entity_id == entity_id,
                visible_entry_clause(vis, Entity.id),
            )
            .distinct()
            .order_by(Entity.name, Entity.id)
            .limit(200)
        )
    )
    out: list[SignedPart] = []
    for part_id, part_name in parts:
        path: list[PathStep] = []
        link = await session.get(ManuscriptPlacement, part_id)
        seen_ids = {part_id}
        while link is not None and link.parent_entity_id not in seen_ids and len(path) < 24:
            up = link.parent_entity_id
            seen_ids.add(up)
            up_name = await session.scalar(
                select(Entity.name).where(
                    Entity.tenant_id == tenant_id,
                    Entity.id == up,
                    visible_entry_clause(vis, Entity.id),
                )
            )
            if up_name is None:
                break
            path.insert(0, PathStep(id=up, name=up_name, kind=await writing_kind(session, up)))
            link = await session.get(ManuscriptPlacement, up)
        out.append(
            SignedPart(
                id=part_id, name=part_name, kind=await writing_kind(session, part_id), path=path
            )
        )
    return out


@router.post("/biographies", status_code=201)
async def create_biography(
    tenant_id: uuid.UUID,
    body: NewManuscript,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> WritingEntry:
    await author(session, tenant_id, user)
    old = await existing_in_tenant(session, Entity, body.id, tenant_id)
    if old:
        if (
            old.created_by != user.id
            or old.name != body.name
            or not await session.get(WritingBiography, body.id)
        ):
            raise ClientIdUnavailableError(detail="That creation id is already in use.")
        response.status_code = 200
    else:
        await create_entry(session, tenant_id, user, body.id, body.name)
        session.add(Being(entity_id=body.id, tenant_id=tenant_id))
        await session.flush()
        session.add(WritingBiography(entity_id=body.id, tenant_id=tenant_id))
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await result(session, tenant_id, body.id, user, response)


@router.get("/biographies")
async def list_biographies(
    tenant_id: uuid.UUID,
    params: ParamsDep,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> Page[ManuscriptSummary]:
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    response.headers["Cache-Control"] = "private, no-store"
    page: Page[ManuscriptSummary] = await apaginate(
        session,
        select(Entity.id, Entity.name)
        .join(WritingBiography, WritingBiography.entity_id == Entity.id)
        .where(Entity.tenant_id == tenant_id, visible_entry_clause(vis, Entity.id))
        .order_by(Entity.name, Entity.id),
        params=params,
    )
    return page


class TellingPlace(BaseModel):
    id: uuid.UUID
    name: str
    kind: Literal["book", "edition", "chapter", "scene_telling"]


class SceneTellingSummary(BaseModel):
    """Where a Scene is told (ADR 0555): a telling, whose text it has, and the work it is in."""

    id: uuid.UUID
    name: str
    # Its own text, made independent; else it reads the Scene's manuscript.
    own_text: bool
    viewpoint: ManuscriptSummary | None = None
    # The parts it stands in, the outermost first: a Book, its Edition, the Chapters. Only parts
    # the reader can see are named; the list stops below one they can't.
    within: list[TellingPlace] = []


@router.get("/scenes/{scene_id}/tellings")
async def scene_tellings(
    tenant_id: uuid.UUID,
    scene_id: uuid.UUID,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> list[SceneTellingSummary]:
    """The tellings of a Scene the reader can see, each with where it stands (ADR 0555)."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await require_visible_entry(session, tenant_id=tenant_id, entity_id=scene_id, user_id=user.id)
    if await session.get(Scene, scene_id) is None:
        raise EntityNotFoundError(detail="No such Scene in this library.")
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    response.headers["Cache-Control"] = "private, no-store"
    rows = (
        await session.execute(
            select(SceneTelling, Entity.name)
            .join(Entity, Entity.id == SceneTelling.entity_id)
            .where(
                SceneTelling.tenant_id == tenant_id,
                SceneTelling.scene_entity_id == scene_id,
                visible_entry_clause(vis, Entity.id),
            )
            .order_by(Entity.name, Entity.id)
        )
    ).all()

    async def place(id: uuid.UUID) -> TellingPlace | None:
        entity = await session.get(Entity, id)
        if entity is None or entity.tenant_id != tenant_id or not vis.can_see_entry(id):
            return None
        kind = await writing_kind(session, id)
        if kind not in ("book", "edition", "chapter", "scene_telling"):
            return None
        return TellingPlace(id=id, name=entity.name, kind=kind)

    out: list[SceneTellingSummary] = []
    for telling, name in rows:
        within: list[TellingPlace] = []
        seen = {telling.entity_id}
        child = telling.entity_id
        while (link := await session.get(ManuscriptPlacement, child)) is not None:
            parent = link.parent_entity_id
            found = None if parent in seen else await place(parent)
            if found is None:
                break
            seen.add(parent)
            within.insert(0, found)
            child = parent
        # An Edition's Book stands around it.
        edition = await session.get(Edition, child) if within else None
        if edition is not None and (book := await place(edition.book_entity_id)) is not None:
            within.insert(0, book)
        viewpoint = None
        if telling.viewpoint_entity_id is not None and vis.can_see_entry(
            telling.viewpoint_entity_id
        ):
            being = await session.get(Entity, telling.viewpoint_entity_id)
            if being is not None:
                viewpoint = ManuscriptSummary(id=being.id, name=being.name)
        out.append(
            SceneTellingSummary(
                id=telling.entity_id,
                name=name,
                own_text=not telling.uses_scene_manuscript,
                viewpoint=viewpoint,
                within=within,
            )
        )
    return out
