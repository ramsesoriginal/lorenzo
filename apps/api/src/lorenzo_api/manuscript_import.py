"""A Writing archive read back in, as a new work or a new Edition of a Book (ADR 0565).

The archive is the source download of ADR 0478 (`lorenzo-writing/1`). It is read and checked
whole before anything is made, then made in the caller's transaction with new ids throughout:
an import is always a copy. What it names outside the work is linked again where an entry with
that id exists in this library and the Author can read it; otherwise it is kept as a name,
left out, or narrowed to Authors, and the summary says so.
"""

from __future__ import annotations

import hashlib
import io
import json
import uuid
import zipfile
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.chapter_numbering import NumberingSettings
from lorenzo_api.config import get_settings
from lorenzo_api.dependencies import CurrentUser
from lorenzo_api.description_payloads import write_description
from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.exceptions import ManuscriptImportError
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.lorenzoscript import rename_parts
from lorenzo_api.manuscript_bylines import CARRY_BYLINES
from lorenzo_api.manuscript_contents import ContentsSettings
from lorenzo_api.manuscript_export import (
    MAX_BYTES,
    MAX_ENTRIES,
    MAX_OCCURRENCES,
    ExportEntry,
    ExportPassage,
)
from lorenzo_api.manuscript_passages import PASSAGE
from lorenzo_api.models import (
    Being,
    Book,
    CalendarPeriod,
    Carrier,
    CarrierCoverage,
    Chapter,
    Edition,
    Entity,
    EntityAudience,
    EntryCalendarPeriod,
    Information,
    Knowledge,
    ManuscriptAlternatives,
    ManuscriptByline,
    ManuscriptContents,
    ManuscriptLook,
    ManuscriptNumbering,
    ManuscriptPassage,
    ManuscriptPlacement,
    ManuscriptSlot,
    Payload,
    PayloadPicture,
    Player,
    Scene,
    SceneTelling,
    WritingBiography,
)
from lorenzo_api.models.manuscript_look import LOOKS
from lorenzo_api.picture_payloads import PICTURE_PAYLOAD_CONTENT_TYPES, SVG_CONTENT_TYPE
from lorenzo_api.svg_lint import SvgRefused, check_svg

FORMAT = "lorenzo-writing/1.1"
# What this Lorenzo reads: 1.1 adds slots of alternatives (ADR 0566); a 1 archive has none.
FORMATS = {"lorenzo-writing/1", FORMAT}
# The upload itself; what it inflates to is bounded by the export's own limit (MAX_BYTES).
MAX_ARCHIVE_BYTES = 50 * 1024 * 1024
MAX_MANIFEST_BYTES = 32 * 1024 * 1024
MAX_NAME = 300

# The parts an archive can hold, and how each is named to a person.
KIND_WORDS = {
    "edition": "an Edition",
    "chapter": "a Chapter",
    "alternatives": "a set of alternatives",
    "scene": "a Scene",
    "scene_telling": "a Scene",
    "biography": "a character's account",
    "carrier": "a Carrier",
}


class ArchivePayload(BaseModel):
    """A text or picture of the archive: its bytes are the file at `path`."""

    id: uuid.UUID
    kind: Literal["text", "picture"]
    information_id: uuid.UUID
    locale: str | None = None
    media_type: str | None = None
    sha256: str
    path: str


class ArchiveManifest(BaseModel):
    format: str
    root_id: uuid.UUID
    book_name: str | None = None
    entries: list[ExportEntry] = Field(max_length=MAX_ENTRIES)
    payloads: list[ArchivePayload]


class ImportSummary(BaseModel):
    """What was made, and what was not found or left out, for the toast and its Details."""

    parts: int = 0
    chapters: int = 0
    pictures: int = 0
    # Scenes the archive named but this library doesn't have: new ones were made.
    new_scenes: list[str] = Field(default_factory=list)
    # The parts whose viewpoint wasn't found.
    viewpoints_left_out: list[str] = Field(default_factory=list)
    # Byline names kept as typed names, because their entry wasn't found.
    bylines_as_names: list[str] = Field(default_factory=list)
    # The parts holding a passage that is now readable by Authors only.
    passages_narrowed: list[str] = Field(default_factory=list)
    # The Editions whose in-world date wasn't found.
    dates_left_out: list[str] = Field(default_factory=list)
    # Joined parts, whose text lives in their destination.
    joined_left_out: list[str] = Field(default_factory=list)
    pictures_left_out: int = 0


class ImportResult(BaseModel):
    """`id` is what was made: the new Book, or the part (an imported Edition, into a Book, is the
    Edition). `open_id` is the page to open."""

    id: uuid.UUID
    open_id: uuid.UUID
    name: str
    summary: ImportSummary


def refuse(detail: str) -> ManuscriptImportError:
    return ManuscriptImportError(detail=detail)


def not_an_archive() -> ManuscriptImportError:
    return refuse("This isn't a Writing archive.")


def too_large() -> ManuscriptImportError:
    return refuse("This archive is too large to import together.")


def damaged(what: str) -> ManuscriptImportError:
    return refuse(f"This archive is damaged: {what}.")


def read_member(archive: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes:
    """A file's bytes, never more than it declares: a file that inflates past its declared size
    is damaged, so a small archive can't unpack into something huge."""
    try:
        with archive.open(info) as handle:
            body = handle.read(info.file_size + 1)
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, OSError, EOFError) as error:
        raise damaged(f"{info.filename} can't be read") from error
    if len(body) != info.file_size:
        raise damaged(f"{info.filename} isn't the size it says")
    return body


def read_archive(data: bytes) -> tuple[ArchiveManifest, dict[str, bytes]]:
    """The manifest and every file it names, each matched against its checksum."""
    if len(data) > MAX_ARCHIVE_BYTES:
        raise too_large()
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except (zipfile.BadZipFile, OSError) as error:
        raise not_an_archive() from error
    with archive:
        members = {info.filename: info for info in archive.infolist() if not info.is_dir()}
        head = members.get("manifest.json")
        if head is None:
            raise not_an_archive()
        if head.file_size > MAX_MANIFEST_BYTES:
            raise too_large()
        try:
            raw = json.loads(read_member(archive, head))
        except ValueError as error:
            raise not_an_archive() from error
        written = raw.get("format") if isinstance(raw, dict) else None
        if not isinstance(written, str) or not written.startswith("lorenzo-writing/"):
            raise not_an_archive()
        if written not in FORMATS:
            raise refuse("This archive was made by a newer Lorenzo.")
        try:
            manifest = ArchiveManifest.model_validate(raw)
        except ValidationError as error:
            if any(e["type"] == "too_long" for e in error.errors()):
                raise too_large() from error
            raise damaged("its manifest can't be read") from error
        paths = [payload.path for payload in manifest.payloads]
        if len(set(paths)) != len(paths):
            raise damaged("two of its texts share one file")
        for path in paths:
            if path not in members:
                raise damaged(f"{path} is missing")
        if sum(members[path].file_size for path in paths) > MAX_BYTES:
            raise too_large()
        files: dict[str, bytes] = {}
        for payload in manifest.payloads:
            body = read_member(archive, members[payload.path])
            if hashlib.sha256(body).hexdigest() != payload.sha256:
                raise damaged(f"{payload.path} doesn't match its checksum")
            if payload.kind == "text":
                try:
                    body.decode("utf-8")
                except UnicodeDecodeError as error:
                    raise damaged(f"{payload.path} isn't UTF-8 text") from error
            files[payload.path] = body
    return manifest, files


@dataclass
class Plan:
    """The archive's work, checked: the parts to make, from the root down, and where each is
    placed."""

    root: ExportEntry
    entries: dict[uuid.UUID, ExportEntry]
    payloads: dict[uuid.UUID, ArchivePayload]
    order: list[uuid.UUID]
    parent: dict[uuid.UUID, uuid.UUID]
    joined: list[uuid.UUID] = field(default_factory=list)
    # Each slot of alternatives and the telling it uses (ADR 0566).
    chosen: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)


def check(manifest: ArchiveManifest) -> Plan:
    """Every reference resolves inside the archive, each part is placed once and never inside
    itself, and the reading stays within the export's bounds."""
    entries: dict[uuid.UUID, ExportEntry] = {}
    for item in manifest.entries:
        if item.id in entries:
            raise damaged("two parts share one id")
        if item.kind not in KIND_WORDS:
            raise damaged(f"it holds a part of a kind Lorenzo can't make ({item.kind})")
        if not item.name.strip() or len(item.name.strip()) > MAX_NAME:
            raise damaged("a part's name is empty or too long")
        entries[item.id] = item
    payloads: dict[uuid.UUID, ArchivePayload] = {}
    for payload in manifest.payloads:
        if payload.id in payloads:
            raise damaged("two texts share one id")
        payloads[payload.id] = payload
    root = entries.get(manifest.root_id)
    if root is None:
        raise damaged("its work isn't in it")
    if root.kind == "alternatives":
        # A set of alternatives exported on its own names no telling it uses: it comes back as
        # a Chapter holding them.
        root.kind = "chapter"
    chosen: dict[uuid.UUID, uuid.UUID] = {}
    if sum(len(item.elements) for item in entries.values()) > MAX_OCCURRENCES:
        raise too_large()
    parent: dict[uuid.UUID, uuid.UUID] = {}
    for item in entries.values():
        if item.kind == "edition" and item.id != root.id:
            raise damaged("it holds an Edition inside its work")
        for element in item.elements:
            if item.kind == "alternatives" and element.kind != "scene_telling":
                raise damaged("a set of alternatives holds something other than Scenes")
            if element.kind == "payload":
                if element.id not in payloads:
                    raise damaged("a part names a text that isn't in it")
            elif element.kind == "passage":
                if any(block not in payloads for block in element.payloads):
                    raise damaged("a passage names a text that isn't in it")
            elif element.kind == "coverage":
                if item.kind != "carrier" or element.target_id not in entries:
                    raise damaged("a Carrier covers a part that isn't in it")
                if element.payload_id is not None and element.payload_id not in payloads:
                    raise damaged("a Carrier covers a text that isn't in it")
            else:
                child = entries.get(element.id)
                if child is None or child.kind != element.kind:
                    raise damaged("a part places a part that isn't in it")
                if item.kind not in {"edition", "chapter", "alternatives"}:
                    raise damaged("a part that holds no parts places one")
                if item.kind == "alternatives" and element.kind != "scene_telling":
                    raise damaged("a set of alternatives holds something other than Scenes")
                if element.kind == "alternatives":
                    told = [e.id for e in child.elements if e.kind == "scene_telling"]
                    if element.chosen_id is None or element.chosen_id not in told:
                        raise damaged("a set of alternatives doesn't use one of its Scenes")
                    chosen[element.id] = element.chosen_id
                if element.id in parent or element.id == root.id:
                    raise damaged("a part is placed twice")
                parent[element.id] = item.id
    for start in parent:
        seen = {start}
        above = parent.get(start)
        while above is not None:
            if above in seen:
                raise damaged("a part is placed inside itself")
            seen.add(above)
            above = parent.get(above)
    # The parts reached from the root, by placement or coverage, in reading order.
    order: list[uuid.UUID] = []
    joined: list[uuid.UUID] = []
    reached = {root.id}
    pending = [root.id]
    while pending:
        id = pending.pop(0)
        item = entries[id]
        if item.joined:
            joined.append(id)
            continue
        order.append(id)
        for element in item.elements:
            target = (
                element.target_id
                if element.kind == "coverage"
                else element.id
                if element.kind in {"chapter", "scene_telling", "alternatives"}
                else None
            )
            if target is not None and target not in reached:
                reached.add(target)
                pending.append(target)
    if root.joined:
        raise refuse("This archive holds a joined chapter, whose text lives elsewhere.")
    return Plan(root, entries, payloads, order, parent, joined, chosen)


async def readable(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    ids: Iterable[uuid.UUID],
    vis: Any,
    marker: Any = None,
) -> set[uuid.UUID]:
    """The ids that name an entry of this library the Author can read (and, with `marker`, one
    of that kind)."""
    wanted = set(ids)
    if not wanted:
        return set()
    stmt = select(Entity.id).where(
        Entity.tenant_id == tenant_id,
        Entity.id.in_(wanted),
        visible_entry_clause(vis, Entity.id),
    )
    if marker is not None:
        stmt = stmt.join(marker, marker.entity_id == Entity.id)
    return set(await session.scalars(stmt))


def picture_fits(media_type: str | None, data: bytes) -> bool:
    """The checks of a picture upload: an allowed type, within the size limit, and for an SVG a
    document the lint accepts."""
    if media_type not in PICTURE_PAYLOAD_CONTENT_TYPES:
        return False
    if len(data) > get_settings().picture_max_bytes:
        return False
    if media_type == SVG_CONTENT_TYPE:
        try:
            check_svg(data)
        except SvgRefused:
            return False
    return True


async def make(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    manifest: ArchiveManifest,
    files: dict[str, bytes],
    into_book_id: uuid.UUID | None = None,
) -> ImportResult:
    """Make the archive's work in the caller's transaction, with new ids."""
    plan = check(manifest)
    root = plan.root
    if into_book_id is not None and root.kind != "edition":
        raise refuse(
            f"This archive holds {KIND_WORDS[root.kind]}, not an Edition. Import it from Home."
        )
    summary = ImportSummary()
    vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user.id)
    parts = [plan.entries[id] for id in plan.order]

    # What the archive names outside the work, found in this library or not.
    scenes = await readable(
        session, tenant_id, (p.scene_id for p in parts if p.scene_id), vis, Scene
    )
    beings = await readable(
        session, tenant_id, (p.viewpoint_id for p in parts if p.viewpoint_id), vis, Being
    )
    signed = await readable(
        session,
        tenant_id,
        (b.entity_id for p in parts for b in p.bylines if b.entity_id),
        vis,
    )
    periods = await readable(
        session,
        tenant_id,
        (p.issue_date.entity_id for p in parts if p.issue_date),
        vis,
        CalendarPeriod,
    )
    knowers = await readable(
        session,
        tenant_id,
        (k for p in parts for x in p.passages if x.readers for k in x.readers.entries),
        vis,
    )
    wanted_players = {k for p in parts for x in p.passages if x.readers for k in x.readers.players}
    players = (
        set(
            await session.scalars(
                select(Player.id).where(
                    Player.tenant_id == tenant_id, Player.id.in_(wanted_players)
                )
            )
        )
        if wanted_players
        else set()
    )

    def new_entry(id: uuid.UUID, name: str) -> None:
        session.add(
            Entity(id=id, tenant_id=tenant_id, name=name, created_by=user.id, updated_by=user.id)
        )
        session.add(EntityAudience(entity_id=id, tenant_id=tenant_id, is_public=False))

    # The Book: the one named, or a new one for an Edition's archive.
    book_id = into_book_id
    made_id: uuid.UUID
    if root.kind == "edition" and book_id is None:
        book_id = uuid.uuid4()
        book_name = (manifest.book_name or root.name).strip()[:MAX_NAME] or root.name.strip()
        new_entry(book_id, book_name)
        await session.flush()
        session.add(Book(entity_id=book_id, tenant_id=tenant_id))
        made_name = book_name
        made_id = book_id
    ids = {id: uuid.uuid4() for id in plan.order}
    if root.kind != "edition" or into_book_id is not None:
        made_id = ids[root.id]
        made_name = root.name.strip()
    for part in parts:
        new_entry(ids[part.id], part.name.strip())

    # A telling's Scene: the one found, or a new one, shared by the tellings that shared a text.
    def scene_key(part: ExportEntry) -> object:
        if part.scene_id is not None:
            return part.scene_id
        if part.uses_scene_manuscript:
            first = next((el.id for el in part.elements if el.kind == "payload"), None)
            info = plan.payloads[first].information_id if first else part.id
            return ("text", info)
        return ("telling", part.id)

    scene_of: dict[object, uuid.UUID] = {}
    made_scenes: dict[object, uuid.UUID] = {}
    for part in parts:
        if part.kind != "scene_telling":
            continue
        key = scene_key(part)
        if key in scene_of:
            continue
        if part.scene_id is not None and part.scene_id in scenes:
            scene_of[key] = part.scene_id
            continue
        scene_id = uuid.uuid4()
        new_entry(scene_id, part.name.strip())
        scene_of[key] = made_scenes[key] = scene_id
        summary.new_scenes.append(part.name.strip())
    await session.flush()
    for scene_id in made_scenes.values():
        session.add(Scene(entity_id=scene_id, tenant_id=tenant_id, period_entity_id=None))

    for part in parts:
        new = ids[part.id]
        if part.kind == "edition":
            session.add(
                Edition(
                    entity_id=new,
                    tenant_id=tenant_id,
                    book_entity_id=book_id,
                    issue_number=part.issue_number
                    if part.issue_number and part.issue_number > 0
                    else None,
                )
            )
        elif part.kind == "chapter":
            session.add(Chapter(entity_id=new, tenant_id=tenant_id))
            summary.chapters += 1
        elif part.kind == "alternatives":
            session.add(Chapter(entity_id=new, tenant_id=tenant_id))
        elif part.kind == "scene":
            session.add(Scene(entity_id=new, tenant_id=tenant_id, period_entity_id=None))
        elif part.kind == "biography":
            session.add(Being(entity_id=new, tenant_id=tenant_id))
        elif part.kind == "carrier":
            session.add(Carrier(entity_id=new, tenant_id=tenant_id))
        summary.parts += 1
    await session.flush()

    payload_map: dict[uuid.UUID, uuid.UUID] = {}

    def bundle(
        entity_id: uuid.UUID, title: str, type_: str, blocks: list[uuid.UUID], public: bool = False
    ) -> uuid.UUID:
        info = Information(
            id=uuid.uuid4(),
            entity_id=entity_id,
            tenant_id=tenant_id,
            title=title,
            type=type_,
            is_public=public,
            created_by=user.id,
        )
        session.add(info)
        order = 0
        for block in blocks:
            source = plan.payloads[block]
            data = files[source.path]
            if source.kind == "picture" and not picture_fits(source.media_type, data):
                summary.pictures_left_out += 1
                continue
            new_id = uuid.uuid4()
            payload_map.setdefault(block, new_id)
            payload = Payload(id=new_id, information_id=info.id, tenant_id=tenant_id, order=order)
            session.add(payload)
            order += 1
            if source.kind == "text":
                texts.append((payload, data.decode("utf-8"), source.locale or "en"))
            else:
                pending_contents.append(
                    PayloadPicture(
                        payload_id=new_id,
                        tenant_id=tenant_id,
                        data=data,
                        file_type=source.media_type,
                    )
                )
                summary.pictures += 1
        return info.id

    pending_contents: list[object] = []
    pending_rows: list[object] = []
    texts: list[tuple[Payload, str, str]] = []
    shared_texts: set[object] = set()
    passages: dict[tuple[uuid.UUID, uuid.UUID], uuid.UUID] = {}
    for part in parts:
        new = ids[part.id]
        own = [el.id for el in part.elements if el.kind == "payload"]
        if part.kind == "biography":
            pending_rows.append(WritingBiography(entity_id=new, tenant_id=tenant_id))
        if part.kind == "scene_telling":
            key = scene_key(part)
            shares = part.uses_scene_manuscript and key in made_scenes
            if part.viewpoint_id is not None and part.viewpoint_id not in beings:
                summary.viewpoints_left_out.append(part.name.strip())
            pending_rows.append(
                SceneTelling(
                    entity_id=new,
                    tenant_id=tenant_id,
                    scene_entity_id=scene_of[key],
                    viewpoint_entity_id=part.viewpoint_id if part.viewpoint_id in beings else None,
                    # A Scene found keeps its own text: the telling brings its own (ADR 0565).
                    uses_scene_manuscript=shares,
                    shows_title=part.shows_title,
                )
            )
            if shares:
                if key not in shared_texts:
                    shared_texts.add(key)
                    bundle(made_scenes[key], "Manuscript", "manuscript", own)
            elif own:
                bundle(new, "Manuscript", "manuscript", own)
        elif own:
            bundle(new, "Manuscript", "manuscript", own)

        described = {x.id: x for x in part.passages}
        for element in part.elements:
            if element.kind != "passage":
                continue
            about: ExportPassage | None = described.get(element.id)
            readers = about.readers if about else None
            kept_entries = [k for k in readers.entries if k in knowers] if readers else []
            kept_players = [k for k in readers.players if k in players] if readers else []
            everyone = bool(readers and readers.everyone)
            # Readers named but none found, or none given (a reviewer's archive): Authors only.
            if (
                not everyone
                and not kept_entries
                and not kept_players
                and (readers is None or readers.entries or readers.players)
            ):
                summary.passages_narrowed.append(part.name.strip())
            passage = bundle(
                new, about.title if about else "Passage", PASSAGE, element.payloads, everyone
            )
            passages[(part.id, element.id)] = passage
            for knower in kept_entries:
                pending_rows.append(
                    Knowledge(tenant_id=tenant_id, information_id=passage, knower_entity_id=knower)
                )
            for player in kept_players:
                pending_rows.append(
                    Knowledge(tenant_id=tenant_id, information_id=passage, knower_player_id=player)
                )
    # A cross-reference names the part's new id (ADR 0568): the parts made here, and the Scenes
    # of tellings, found or made. One to a part the archive doesn't hold is kept as written.
    renamed: dict[uuid.UUID, uuid.UUID] = dict(ids)
    for part in parts:
        if part.kind == "scene_telling" and part.scene_id is not None:
            renamed.setdefault(part.scene_id, scene_of[scene_key(part)])
    # Every text through the one write of a description, which also records its links (ADR 0101).
    for payload, content, locale in texts:
        content = rename_parts(content, renamed)
        await write_description(session, payload=payload, content=content, locale=locale)
    await session.flush()
    session.add_all(pending_contents)
    session.add_all(pending_rows)
    await session.flush()

    # Places in the reading: each part, passage and coverage before the next own block.
    for part in parts:
        new = ids[part.id]
        anchor: uuid.UUID | None = None
        for n, element in reversed(list(enumerate(part.elements))):
            if element.kind == "payload":
                if part.kind != "scene_telling" and element.id in payload_map:
                    anchor = payload_map[element.id]
            elif element.kind == "passage":
                session.add(
                    ManuscriptPassage(
                        information_id=passages[(part.id, element.id)],
                        tenant_id=tenant_id,
                        before_payload_id=anchor,
                        position=n,
                    )
                )
            elif element.kind == "coverage":
                target_payload = payload_map.get(element.payload_id) if element.payload_id else None
                if element.payload_id is not None and target_payload is None:
                    continue
                if element.target_id not in ids:
                    continue
                session.add(
                    CarrierCoverage(
                        tenant_id=tenant_id,
                        carrier_id=new,
                        target_entity_id=None if target_payload else ids[element.target_id],
                        target_payload_id=target_payload,
                        before_payload_id=anchor,
                        position=n,
                    )
                )
            elif element.id in ids:
                session.add(
                    ManuscriptPlacement(
                        child_entity_id=ids[element.id],
                        parent_entity_id=new,
                        tenant_id=tenant_id,
                        before_payload_id=anchor,
                        position=n,
                    )
                )

    # A slot of alternatives uses the telling it used (ADR 0566).
    await session.flush()
    for slot, used in plan.chosen.items():
        if slot in ids and used in ids:
            session.add(
                ManuscriptAlternatives(
                    entity_id=ids[slot], tenant_id=tenant_id, chosen_entity_id=ids[used]
                )
            )

    # What each part says about itself: settings, look, slot, bylines, date.
    for part in parts:
        new = ids[part.id]
        name = part.name.strip()
        try:
            if part.numbering is not None:
                numbering = NumberingSettings.model_validate(part.numbering)
                session.add(
                    ManuscriptNumbering(
                        entity_id=new, tenant_id=tenant_id, settings=numbering.model_dump()
                    )
                )
            if part.contents_settings is not None:
                contents = ContentsSettings.model_validate(part.contents_settings)
                session.add(
                    ManuscriptContents(
                        entity_id=new, tenant_id=tenant_id, settings=contents.model_dump()
                    )
                )
        except ValidationError as error:
            raise damaged(f"the numbering or contents of {name} can't be read") from error
        # A look this Lorenzo doesn't know is read as Plain.
        if part.look in LOOKS:
            session.add(ManuscriptLook(entity_id=new, tenant_id=tenant_id, look=part.look))
        above = plan.parent.get(part.id)
        if part.slot is not None and above is not None and plan.entries[above].kind == "edition":
            session.add(ManuscriptSlot(entity_id=new, tenant_id=tenant_id, slot=part.slot))
        if part.kind in CARRY_BYLINES:
            position = 0
            for byline in part.bylines:
                if byline.entity_id is not None and byline.entity_id in signed:
                    named, typed = byline.entity_id, None
                else:
                    named, typed = None, byline.name.strip()[:200]
                    if not typed:
                        continue
                    if byline.entity_id is not None:
                        summary.bylines_as_names.append(typed)
                session.add(
                    ManuscriptByline(
                        tenant_id=tenant_id,
                        entity_id=new,
                        position=position,
                        named_entity_id=named,
                        name=typed,
                    )
                )
                position += 1
        if part.kind == "edition" and part.issue_date is not None:
            if part.issue_date.entity_id in periods:
                session.add(
                    EntryCalendarPeriod(
                        entity_id=new,
                        period_entity_id=part.issue_date.entity_id,
                        tenant_id=tenant_id,
                    )
                )
            else:
                summary.dates_left_out.append(name)
    summary.joined_left_out = [plan.entries[id].name.strip() for id in plan.joined]
    await session.flush()
    return ImportResult(id=made_id, open_id=ids[root.id], name=made_name, summary=summary)
