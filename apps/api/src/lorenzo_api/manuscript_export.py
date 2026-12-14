"""A bounded, permission-projected saved manuscript export (ADR 0478)."""

import base64
import hashlib
import io
import json
import uuid
import zipfile
from typing import Any, Literal, cast

from fastapi import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from lorenzo_api.campaign_access import is_tenant_author, is_tenant_participant
from lorenzo_api.chapter_numbering import projection
from lorenzo_api.dependencies import CurrentUser
from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.exceptions import ManuscriptExportError
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.manuscript_alternatives import may_write_work
from lorenzo_api.manuscript_bylines import Byline, visible_bylines
from lorenzo_api.manuscript_contents import contents_tree, visible_contents
from lorenzo_api.manuscript_passages import PASSAGE
from lorenzo_api.models import (
    Edition,
    Entity,
    Information,
    ManuscriptAlternatives,
    ManuscriptContents,
    ManuscriptLook,
    ManuscriptNumbering,
    ManuscriptSlot,
    Payload,
    PayloadDescription,
    PayloadPicture,
    SceneTelling,
)
from lorenzo_api.routers.chapter_numbering import read_numbering
from lorenzo_api.routers.manuscript_contents import read_contents
from lorenzo_api.routers.writing import (
    Element,
    IssueDate,
    JoinedDestination,
    issue_date_of,
    result,
    writing_kind,
)
from lorenzo_api.routers.writing_reviews import scope, sources

MAX_ENTRIES = 5_000
MAX_OCCURRENCES = 20_000
MAX_BYTES = 50 * 1024 * 1024


class ExportPayload(BaseModel):
    id: uuid.UUID
    kind: Literal["text", "picture"]
    information_id: uuid.UUID
    locale: str | None = None
    content: str | None = None
    media_type: str | None = None
    data: str | None = None
    sha256: str


class ExportPassageReaders(BaseModel):
    """Who a passage's own audience names, for an Author's export: everyone, and the characters,
    groups and players its Knowledge rows name (ADR 0546)."""

    everyone: bool
    entries: list[uuid.UUID] = Field(default_factory=list)
    players: list[uuid.UUID] = Field(default_factory=list)


class ExportPassage(BaseModel):
    """A restricted passage of an entry: its place is its element in `elements`, its blocks are
    that element's `payloads`. `readers` is given to an Author only (ADR 0546)."""

    id: uuid.UUID
    title: str
    readers: ExportPassageReaders | None = None


class ExportEntry(BaseModel):
    id: uuid.UUID
    name: str
    kind: str
    elements: list[Element]
    scene_id: uuid.UUID | None = None
    viewpoint_id: uuid.UUID | None = None
    uses_scene_manuscript: bool = False
    # Whether a telling's name is printed above its text where it is told (ADR 0552).
    shows_title: bool = True
    joined: bool = False
    joined_destination: JoinedDestination | None = None
    number: str | None = None
    numbering: dict[str, Any] | None = None
    contents_settings: dict[str, Any] | None = None
    contents: list[dict[str, Any]] | None = None
    passages: list[ExportPassage] = Field(default_factory=list)
    # Who wrote the part, in the world, as far as the exporter can see (ADR 0564).
    bylines: list[Byline] = Field(default_factory=list)
    # Its place on the page, when it is placed directly in an Edition (ADR 0544).
    slot: Literal["lead", "box", "full"] | None = None
    # An Edition's number and in-world date, for its dateline (ADR 0545).
    issue_number: int | None = None
    issue_date: IssueDate | None = None
    # Its look in Read and print, when it has one other than Plain (ADR 0553, ADR 0565).
    look: str | None = None


class ExportSnapshot(BaseModel):
    # 1.1 adds slots of alternatives (ADR 0566); an archive of 1 reads as it did.
    format: Literal["lorenzo-writing/1.1"] = "lorenzo-writing/1.1"
    root_id: uuid.UUID
    version: str = ""
    # The Book an exported Edition belongs to, so that an import can name it (ADR 0565).
    book_name: str | None = None
    entries: list[ExportEntry]
    payloads: list[ExportPayload] = Field(default_factory=list)


def too_large() -> ManuscriptExportError:
    return ManuscriptExportError(
        detail="This writing is too large to export together. Choose a smaller section."
    )


async def ordinary_entries(
    session: AsyncSession, tenant: uuid.UUID, root: uuid.UUID, user: CurrentUser
) -> list[ExportEntry]:
    loaded: dict[uuid.UUID, ExportEntry] = {}
    whole: set[uuid.UUID] = set()
    selected: dict[uuid.UUID, set[uuid.UUID]] = {}
    tasks: list[tuple[uuid.UUID, uuid.UUID | None]] = [(root, None)]
    while tasks:
        id, payload = tasks.pop()
        if id in whole or (payload is not None and payload in selected.get(id, set())):
            continue
        if payload is None:
            whole.add(id)
        else:
            selected.setdefault(id, set()).add(payload)
        if id not in loaded:
            if len(loaded) >= MAX_ENTRIES:
                raise too_large()
            view = await result(session, tenant, id, user, Response())
            if (
                sum(len(entry.elements) for entry in loaded.values()) + len(view.elements)
                > MAX_OCCURRENCES
            ):
                raise too_large()
            if view.kind == "book":
                raise ManuscriptExportError(detail="Choose an Edition of this Book to export.")
            loaded[id] = ExportEntry(
                id=id,
                name=view.name,
                kind=view.kind,
                elements=view.elements,
                scene_id=view.scene_id,
                viewpoint_id=view.viewpoint_id,
                uses_scene_manuscript=view.uses_scene_manuscript,
                shows_title=view.shows_title,
                joined=view.joined,
                joined_destination=view.joined_destination,
                bylines=view.bylines,
                slot=view.slot,
                issue_number=view.issue_number,
                issue_date=view.issue_date,
            )
        if payload is None:
            for element in reversed(loaded[id].elements):
                if element.kind == "coverage" and element.target_id:
                    tasks.append((element.target_id, element.payload_id))
                elif element.kind in {"chapter", "scene_telling", "alternatives"}:
                    tasks.append((element.id, None))
    for id, entry in loaded.items():
        if id not in whole:
            # A Carrier's coverage selects blocks; a block of a passage is kept only for those who
            # read the passage, which is who the entry's read already gave it to (ADR 0546).
            kept: list[Element] = []
            for item in entry.elements:
                if item.kind == "payload" and item.id in selected[id]:
                    kept.append(item)
                elif item.kind == "passage" and selected[id] & set(item.payloads):
                    kept.append(
                        item.model_copy(
                            update={"payloads": [p for p in item.payloads if p in selected[id]]}
                        )
                    )
            entry.elements = kept
        if entry.kind in {"edition", "chapter"} and not entry.joined:
            numbers = await read_numbering(session, tenant, id, user, Response())
            entry.number = numbers.labels.get(id)
            contents = await read_contents(session, tenant, id, user, Response())
            if (
                id == contents.root_id and contents.root_enabled
            ) or id in contents.contents_chapters:
                entry.contents = [
                    row.model_dump(mode="json") for row in contents.rows if row.id in loaded
                ]
    return list(loaded.values())


async def review_entries(
    session: AsyncSession, tenant: uuid.UUID, root: uuid.UUID, user: CurrentUser
) -> list[ExportEntry]:
    # Reuse the review grant's authority, but never load notes or unbounded prose.
    _, _, reachable, placements = await scope(session, tenant, root, user)
    if len(reachable) > MAX_ENTRIES:
        raise too_large()
    manuscript_sources = await sources(session, tenant, reachable)
    rows = list(
        await session.scalars(
            select(Entity)
            .where(Entity.tenant_id == tenant, Entity.id.in_(reachable))
            .order_by(Entity.id)
        )
    )
    kinds = {item.id: await writing_kind(session, item.id) for item in rows}
    untitled = set(
        await session.scalars(
            select(SceneTelling.entity_id).where(
                SceneTelling.tenant_id == tenant,
                SceneTelling.entity_id.in_(reachable),
                SceneTelling.shows_title.is_(False),
            )
        )
    )
    payloads = list(
        await session.execute(
            select(Payload.id, Information.entity_id)
            .join(Information, Information.id == Payload.information_id)
            .where(
                Payload.tenant_id == tenant,
                Information.tenant_id == tenant,
                Information.type == "manuscript",
                Information.entity_id.in_(set(manuscript_sources.values())),
            )
            .order_by(Payload.order, Payload.id)
            .limit(MAX_OCCURRENCES + 1)
        )
    )
    if len(payloads) > MAX_OCCURRENCES:
        raise too_large()
    numbers = await projection(session, tenant, root, reachable, placements)
    presentation, contents = await contents_tree(session, tenant, root, reachable, placements)
    signed = await visible_bylines(session, tenant, user.id, reachable)
    # A slot counts only on a part placed directly in an Edition (ADR 0544).
    in_edition = set(
        await session.scalars(
            select(Edition.entity_id).where(
                Edition.tenant_id == tenant,
                Edition.entity_id.in_({link.parent_entity_id for link in placements}),
            )
        )
    )
    slots = {
        row.entity_id: row.slot
        for row in await session.scalars(
            select(ManuscriptSlot).where(
                ManuscriptSlot.tenant_id == tenant,
                ManuscriptSlot.entity_id.in_(
                    [
                        link.child_entity_id
                        for link in placements
                        if link.parent_entity_id in in_edition
                    ]
                ),
            )
        )
    }
    # The issue's number, and its date only for a reader of the library: a reviewer from outside
    # sees no period of it, as with a byline naming an entry (ADR 0545).
    editions = {
        row.entity_id: row
        for row in await session.scalars(
            select(Edition).where(Edition.tenant_id == tenant, Edition.entity_id.in_(reachable))
        )
    }
    dates = {}
    if editions and await is_tenant_participant(session, tenant_id=tenant, user_id=user.id):
        vis = await resolve_information_visibility(session, tenant_id=tenant, user_id=user.id)
        dates = {id: await issue_date_of(session, tenant, id, vis) for id in editions}
    entries = []
    for item in rows:
        elements: list[Element] = []
        children: dict[uuid.UUID | None, list[Element]] = {}
        for link in placements:
            if link.parent_entity_id == item.id:
                children.setdefault(link.before_payload_id, []).append(
                    Element(
                        id=link.child_entity_id,
                        kind="scene_telling"
                        if kinds[link.child_entity_id] == "scene_telling"
                        else "alternatives"
                        if kinds[link.child_entity_id] == "alternatives"
                        else "chapter",
                    )
                )
        for payload_id, source_id in payloads:
            if source_id == manuscript_sources[item.id]:
                elements.extend(children.get(payload_id, []))
                elements.append(Element(id=payload_id, kind="payload"))
        elements.extend(children.get(None, []))
        selected_contents = visible_contents(root, item.id, presentation, contents)
        entries.append(
            ExportEntry(
                id=item.id,
                name=item.name,
                kind=kinds[item.id],
                elements=elements,
                uses_scene_manuscript=manuscript_sources[item.id] != item.id,
                shows_title=item.id not in untitled,
                number=numbers.get(item.id),
                bylines=signed.get(item.id, []),
                slot=cast(Literal["lead", "box", "full"], slots[item.id])
                if item.id in slots
                else None,
                issue_number=editions[item.id].issue_number if item.id in editions else None,
                issue_date=dates.get(item.id),
                contents=[row.model_dump(mode="json") for row in selected_contents]
                if selected_contents is not None
                else None,
            )
        )
    return entries


async def describe_passages(
    session: AsyncSession, tenant: uuid.UUID, entries: list[ExportEntry], user: CurrentUser
) -> None:
    """The manifest names each passage the export holds, and, for an Author, its readers, so that
    an import can make it again (ADR 0546). Only passages the exporter reads are in `elements`."""
    ids = {el.id for entry in entries for el in entry.elements if el.kind == "passage"}
    if not ids:
        return
    infos = {
        info.id: info
        for info in await session.scalars(
            select(Information)
            .where(Information.tenant_id == tenant, Information.id.in_(ids))
            .options(selectinload(Information.knowledge_links))
        )
    }
    author = await is_tenant_author(session, tenant_id=tenant, user_id=user.id)
    for entry in entries:
        entry.passages = [
            ExportPassage(
                id=el.id,
                title=infos[el.id].title,
                readers=ExportPassageReaders(
                    everyone=infos[el.id].is_public,
                    entries=sorted(
                        {
                            k.knower_entity_id
                            for k in infos[el.id].knowledge_links
                            if k.knower_entity_id is not None
                        }
                    ),
                    players=sorted(
                        {
                            k.knower_player_id
                            for k in infos[el.id].knowledge_links
                            if k.knower_player_id is not None
                        }
                    ),
                )
                if author
                else None,
            )
            for el in entry.elements
            if el.kind == "passage" and el.id in infos
        ]


def check_occurrences(snapshot: ExportSnapshot) -> dict[uuid.UUID, int]:
    entries = {entry.id: entry for entry in snapshot.entries}
    path: set[uuid.UUID] = set()
    tasks: list[tuple[uuid.UUID, uuid.UUID | None, bool]] = [(snapshot.root_id, None, False)]
    count = 0
    payload_counts: dict[uuid.UUID, int] = {}
    while tasks:
        id, payload, leaving = tasks.pop()
        if leaving:
            path.remove(id)
            continue
        count += 1
        if count > MAX_OCCURRENCES:
            raise too_large()
        if id in path:
            raise ManuscriptExportError(
                detail="This writing contains a cycle and cannot be exported."
            )
        path.add(id)
        tasks.append((id, payload, True))
        for element in reversed(entries[id].elements):
            if payload is not None and element.id != payload:
                continue
            if element.kind == "payload":
                payload_counts[element.id] = payload_counts.get(element.id, 0) + 1
                count += 1
                if count > MAX_OCCURRENCES:
                    raise too_large()
            elif element.kind == "passage":
                for block in element.payloads:
                    payload_counts[block] = payload_counts.get(block, 0) + 1
                    count += 1
                    if count > MAX_OCCURRENCES:
                        raise too_large()
            elif element.kind == "coverage" and element.target_id:
                tasks.append((element.target_id, element.payload_id, False))
            elif element.kind in {"chapter", "scene_telling", "alternatives"}:
                tasks.append((element.id, None, False))

    return payload_counts


async def with_alternatives(
    session: AsyncSession,
    tenant: uuid.UUID,
    root: uuid.UUID,
    user: CurrentUser,
    entries: list[ExportEntry],
) -> list[ExportEntry]:
    """Slots of alternatives as the reader may have them (ADR 0566). Whoever may write the work
    gets each slot, its alternatives in order and the one used, so an import makes it again. For
    anyone else the chosen telling stands where the slot stood, an ordinary telling, and nothing
    says there was a slot."""
    ids = {entry.id for entry in entries}
    slots = {
        row.entity_id: row.chosen_entity_id
        for row in await session.scalars(
            select(ManuscriptAlternatives).where(
                ManuscriptAlternatives.tenant_id == tenant,
                ManuscriptAlternatives.entity_id.in_(ids),
            )
        )
    }
    if not slots:
        return entries
    by_id = {entry.id: entry for entry in entries}
    if await may_write_work(session, tenant_id=tenant, user_id=user.id, entry_id=root):
        for entry in entries:
            if entry.id in slots:
                entry.kind = "alternatives"
            for element in entry.elements:
                if element.kind == "alternatives" and element.id in slots:
                    element.chosen_id = slots[element.id]
                    held = by_id.get(element.id)
                    element.alternatives = [e.id for e in held.elements] if held else []
        return entries
    for entry in entries:
        entry.elements = [
            Element(id=slots[element.id], kind="scene_telling")
            if element.kind == "alternatives" and element.id in slots
            else element
            for element in entry.elements
        ]
        if entry.id == root and entry.id in slots:
            entry.kind = "chapter"
    return [entry for entry in entries if entry.id == root or entry.id not in slots]


async def assemble(
    session: AsyncSession, tenant: uuid.UUID, root: uuid.UUID, user: CurrentUser, *, review: bool
) -> ExportSnapshot:
    entries = await (review_entries if review else ordinary_entries)(session, tenant, root, user)
    entries = await with_alternatives(session, tenant, root, user, entries)
    snapshot = ExportSnapshot(root_id=root, entries=entries)
    occurrences = check_occurrences(snapshot)
    entry_ids = {entry.id for entry in entries}
    payload_ids = {el.id for entry in entries for el in entry.elements if el.kind == "payload"} | {
        block
        for entry in entries
        for el in entry.elements
        if el.kind == "passage"
        for block in el.payloads
    }
    await describe_passages(session, tenant, entries, user)
    looks = {
        row.entity_id: row.look
        for row in await session.execute(
            select(ManuscriptLook.entity_id, ManuscriptLook.look).where(
                ManuscriptLook.tenant_id == tenant, ManuscriptLook.entity_id.in_(entry_ids)
            )
        )
    }
    for entry in entries:
        entry.look = looks.get(entry.id)
    root_edition = None if review else await session.get(Edition, root)
    if root_edition is not None:
        book = await session.get(Entity, root_edition.book_entity_id)
        snapshot.book_name = book.name if book else None
    for model, field in (
        (ManuscriptNumbering, "numbering"),
        (ManuscriptContents, "contents_settings"),
    ):
        settings = {
            row.entity_id: row.settings
            for row in await session.execute(
                select(model.entity_id, model.settings).where(
                    model.tenant_id == tenant, model.entity_id.in_(entry_ids)
                )
            )
        }
        for entry in entries:
            setattr(entry, field, settings.get(entry.id))
    # Refuse oversized binary/text data before transferring it from PostgreSQL.
    sizes = await session.execute(
        select(
            Payload.id,
            func.coalesce(func.octet_length(PayloadDescription.content), 0)
            + func.coalesce(func.octet_length(PayloadPicture.data), 0),
        )
        .select_from(Payload)
        .outerjoin(PayloadDescription, PayloadDescription.payload_id == Payload.id)
        .outerjoin(PayloadPicture, PayloadPicture.payload_id == Payload.id)
        .where(Payload.tenant_id == tenant, Payload.id.in_(payload_ids))
    )
    if sum(size * occurrences[id] for id, size in sizes) > MAX_BYTES:
        raise too_large()
    size = 0
    rows = await session.execute(
        select(Payload, PayloadDescription, PayloadPicture)
        .join(Information, Information.id == Payload.information_id)
        .outerjoin(PayloadDescription, PayloadDescription.payload_id == Payload.id)
        .outerjoin(PayloadPicture, PayloadPicture.payload_id == Payload.id)
        .where(
            Payload.tenant_id == tenant,
            Information.tenant_id == tenant,
            Information.type.in_(("manuscript", PASSAGE)),
            Payload.id.in_(payload_ids),
        )
        .order_by(Payload.id)
    )
    for payload, description, picture in rows:
        if description is not None:
            raw = description.content.encode("utf-8")
            item = ExportPayload(
                id=payload.id,
                information_id=payload.information_id,
                kind="text",
                content=description.content,
                locale=description.locale,
                sha256=hashlib.sha256(raw).hexdigest(),
            )
        elif picture is not None:
            raw = picture.data
            item = ExportPayload(
                id=payload.id,
                information_id=payload.information_id,
                kind="picture",
                media_type=picture.file_type,
                data=base64.b64encode(raw).decode("ascii"),
                sha256=hashlib.sha256(raw).hexdigest(),
            )
        else:
            raise ManuscriptExportError(detail="This manuscript contains an unsupported element.")
        size += len(raw) * occurrences[payload.id]
        if size > MAX_BYTES:
            raise too_large()
        snapshot.payloads.append(item)
    found = {payload.id for payload in snapshot.payloads}
    if found != payload_ids:
        raise ManuscriptExportError(detail="This writing changed. Open the export preview again.")
    # A reviewer's export names no world reference outside the selected graph. An Author's keeps
    # a telling's Scene and viewpoint where the Author can read them, so that an import can
    # connect them again (ADR 0565).
    readable: set[uuid.UUID] = set()
    outside = {
        id
        for entry in entries
        for id in (entry.scene_id, entry.viewpoint_id)
        if id is not None and id not in entry_ids
    }
    if outside and not review:
        vis = await resolve_information_visibility(session, tenant_id=tenant, user_id=user.id)
        readable = set(
            await session.scalars(
                select(Entity.id).where(
                    Entity.tenant_id == tenant,
                    Entity.id.in_(outside),
                    visible_entry_clause(vis, Entity.id),
                )
            )
        )
    for entry in entries:
        if entry.scene_id not in entry_ids and entry.scene_id not in readable:
            entry.scene_id = None
        if entry.viewpoint_id not in entry_ids and entry.viewpoint_id not in readable:
            entry.viewpoint_id = None
    snapshot.version = (
        'W/"'
        + hashlib.sha256(snapshot.model_dump_json(exclude={"version"}).encode("utf-8")).hexdigest()
        + '"'
    )
    return snapshot


def source_archive(snapshot: ExportSnapshot) -> bytes:
    manifest = snapshot.model_dump(mode="json")
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for payload in manifest["payloads"]:
            content = payload.pop("content")
            data = payload.pop("data")
            if payload["kind"] == "text":
                path = f"text/{payload['id']}.lorenzoscript"
                raw = content.encode("utf-8")
            else:
                extension = {
                    "image/png": "png",
                    "image/jpeg": "jpg",
                    "image/webp": "webp",
                    "image/gif": "gif",
                    "image/svg+xml": "svg",
                }.get(payload["media_type"], "bin")
                path = f"pictures/{payload['id']}.{extension}"
                raw = base64.b64decode(data, validate=True)
            payload["path"] = path
            archive.writestr(path, raw)
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        archive.writestr(
            "README.txt",
            (
                "Lorenzo Writing source archive (lorenzo-writing/1.1)\n\n"
                "manifest.json records the selected, authorized saved composition and stable IDs.\n"
                "Text files are exact UTF-8 LorenzoScript; "
                "picture files retain their original bytes.\n"
                "Follow entry elements in order; "
                "coverage may repeat an entry or select one payload.\n"
                "A passage element holds its own payloads, in order; "
                "the entry's passages list names it.\n"
                "An alternatives element is a set of Scenes for one place: its entry holds\n"
                "them in order, and chosen_id is the one the work uses.\n"
                "Notes, private material you cannot read, "
                "history and unsent drafts are not included.\n"
                "This is manuscript source, not a library backup. Lorenzo Writing imports it\n"
                "back as a new work, or as a new Edition of a Book (ADR 0565).\n"
            ),
        )
    return output.getvalue()
