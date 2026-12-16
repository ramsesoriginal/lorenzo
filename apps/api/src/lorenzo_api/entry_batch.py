"""The bulk write of new entries with their values and notes (ADR 0578).

Three steps, each of which costs the same number of statements for ten entries as for two hundred:
read in sets what the checks ask about, check every row with the functions the single routes use,
write each table's rows as one set. Nothing is written when one row is at fault."""

from __future__ import annotations

import uuid
from collections import defaultdict
from collections.abc import Collection, Iterable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from lorenzo_calendar import CalendarDefinition
from rfc9457 import Problem
from sqlalchemy import insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.activity_log import record_activities
from lorenzo_api.description_payloads import reference_values
from lorenzo_api.entity_kinds import ENTRY_TABLES, NewEntry, check_new_entry, entry_rows
from lorenzo_api.entry_names import about, require_room
from lorenzo_api.exceptions import (
    ClientIdUnavailableError,
    EntityBatchRefusedError,
    EntityNotFoundError,
    EntityPrototypeCycleError,
    StatDefinitionNotFoundError,
)
from lorenzo_api.information_visibility import InformationVisibility
from lorenzo_api.manuscript_redirects import joined_chapter
from lorenzo_api.models import (
    Book,
    Calendar,
    CalendarPeriod,
    ContentReference,
    Entity,
    EntitySlug,
    EntityStat,
    EntityStatChange,
    EntityStatGroup,
    Information,
    InformationType,
    Knowledge,
    ManuscriptRedirect,
    Payload,
    PayloadDescription,
    Relationship,
    Scene,
    SceneTelling,
    StatDefinition,
    StatDefinitionEnumValue,
)
from lorenzo_api.routers.entities import (
    order_taken,
    refuse_passage,
    telling_shares_manuscript,
    type_taken,
)
from lorenzo_api.routers.entity_stats import apply_stat_value, checked_value
from lorenzo_api.schemas.entity_batch import (
    MAX_REFUSALS,
    BatchEntry,
    BatchInformation,
    BatchStat,
    EntityBatchRefusal,
    EntityBatchRow,
)

type _Value = int | str | float | bool

_VALUE_COLUMNS = (
    "value_int",
    "value_text",
    "value_float",
    "value_bool",
    "dice_count",
    "dice_sides",
    "dice_drop_mode",
    "dice_drop_count",
)


class _Refusals:
    """The rows at fault, gathered instead of raised one at a time."""

    def __init__(self) -> None:
        self.rows: list[EntityBatchRefusal] = []

    @contextmanager
    def of(self, index: int, entry: BatchEntry, field: str) -> Iterator[None]:
        """A refusal raised in here is the entry's, about the field the check named (`about`), or
        about `field`. With a `field` that ends in a dot, what the check named is inside it."""
        try:
            yield
        except Problem as problem:
            named = getattr(problem, "about_field", "")
            self.rows.append(
                EntityBatchRefusal(
                    index=index,
                    id=entry.id,
                    field=field + named if field.endswith(".") else named or field,
                    type=problem.type,
                    title=problem.title,
                    status=problem.status,
                    detail=problem.detail,
                )
            )

    def raise_any(self) -> None:
        if self.rows:
            rows = sorted(self.rows, key=lambda row: row.index)
            raise EntityBatchRefusedError(
                detail="Nothing was written.",
                refused=[row.model_dump(mode="json") for row in rows[:MAX_REFUSALS]],
                refused_count=len(rows),
            )


class _InRequest:
    """`entry_names.Names` of the library with the request's own entries in it, all read before.
    A slug or a date that is free is the asking row's from then on, so the next row that asks for
    it is refused, as it is when the rows are sent one after the other."""

    def __init__(
        self,
        *,
        tenant_id: uuid.UUID,
        new: Sequence[BatchEntry],
        hidden: Collection[uuid.UUID],
        known: Collection[uuid.UUID],
        relationships: Collection[uuid.UUID],
        markers: dict[Any, dict[uuid.UUID, Any]],
        calendars: dict[uuid.UUID, CalendarDefinition],
        slugs: Iterable[str],
        dates: Iterable[tuple[Any, ...]],
        full: dict[str, Problem],
    ) -> None:
        self.tenant_id = tenant_id
        self.hidden = hidden
        self.known = set(known) | {entry.id for entry in new}
        self.relationships = set(relationships) | {e.id for e in new if "relationship" in e.kinds}
        self.ends = {end for e in new if "relationship" in e.kinds for end in (e.end_a, e.end_b)}
        self.markers = markers
        self.calendars = calendars
        self.slugs = set(slugs)
        self.dates = set(dates)
        self.full = full
        for entry in new:
            its = {"entity_id": entry.id, "tenant_id": tenant_id}
            if "book" in entry.kinds:
                markers[Book][entry.id] = Book(**its)
            if "scene" in entry.kinds:
                markers[Scene][entry.id] = Scene(**its)
            if "calendar" in entry.kinds and entry.definition is not None:
                calendars[entry.id] = entry.definition
            if "calendar_period" in entry.kinds:
                markers[CalendarPeriod][entry.id] = CalendarPeriod(
                    **its,
                    calendar_entity_id=entry.calendar_id,
                    year=entry.year,
                    segment=entry.segment,
                    day=entry.day,
                )

    async def slug_taken(self, slug: str) -> bool:
        taken = slug in self.slugs
        self.slugs.add(slug)
        return taken

    async def require_visible(self, entity_id: uuid.UUID) -> None:
        if entity_id in self.hidden:
            self._missing(entity_id)

    async def existing(self, ids: Collection[uuid.UUID]) -> set[uuid.UUID]:
        return set(ids) & self.known

    async def any_relationship(self, ids: Collection[uuid.UUID]) -> bool:
        return bool(set(ids) & self.relationships)

    async def is_an_end(self, entity_id: uuid.UUID) -> bool:
        # In the library a new entry is an end of nothing yet.
        return entity_id in self.ends

    async def marker(self, model: Any, entity_id: uuid.UUID) -> Any | None:
        return self.markers[model].get(entity_id)

    async def locked_calendar(self, calendar_id: uuid.UUID) -> Any | None:
        return self.calendars.get(calendar_id)

    async def date_taken(
        self, calendar_id: uuid.UUID, year: int, segment: str | None, day: int | None
    ) -> bool:
        date = (calendar_id, year, segment, day)
        taken = date in self.dates
        self.dates.add(date)
        return taken

    async def require_room(self, kind: str) -> None:
        if kind in self.full:
            raise self.full[kind]

    def require_entry(self, entity_id: uuid.UUID) -> None:
        if entity_id in self.hidden or entity_id not in self.known:
            self._missing(entity_id)

    def _missing(self, entity_id: uuid.UUID) -> None:
        raise EntityNotFoundError(
            detail=f"No entity with id {entity_id} in tenant {self.tenant_id}"
        )


@dataclass
class _Batch:
    """The request, sorted into what is there and what is new."""

    existing: dict[uuid.UUID, datetime]
    new: list[tuple[int, BatchEntry]]
    # The notes to write, each with its entry and its place in the entry's list.
    notes: list[tuple[int, BatchEntry, int, BatchInformation]]


async def write_batch(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    visibility: InformationVisibility,
    entries: Sequence[BatchEntry],
) -> tuple[list[EntityBatchRow], bool]:
    """The answer's rows, and whether anything was written. The caller has checked that the writer
    may write the whole library, gives what they see, and commits."""
    refusals = _Refusals()
    hidden = visibility.hidden_entry_ids
    batch = await _sort(session, tenant_id, entries, hidden, refusals)
    names = await _names(session, tenant_id, batch, hidden)
    made: list[NewEntry] = []
    columns: dict[uuid.UUID, dict[str, dict[str, Any]]] = {}
    for index, entry in batch.new:
        new = _new_entry(entry)
        made.append(new)
        with refusals.of(index, entry, "id"):
            columns[entry.id] = await check_new_entry(names, new)
    for index, entry in _in_a_circle(batch.new):
        with refusals.of(index, entry, "parents"):
            raise EntityPrototypeCycleError(
                detail=f"The parents of entry {entry.id} would create an inheritance cycle"
            )
    values = await _checked_values(session, tenant_id, batch.new, refusals)
    orders = await _checked_notes(session, tenant_id, batch, names, refusals)
    refusals.raise_any()

    versions = dict(batch.existing)
    if batch.new:
        versions |= await _write_entries(session, tenant_id, user_id, batch.new, refusals)
        await _write_markers(session, tenant_id, made, columns)
    if values:
        await _write_values(session, tenant_id, user_id, values)
    if batch.notes:
        await _write_notes(session, tenant_id, user_id, batch.notes, orders, refusals)
    written = bool(batch.new or batch.notes)
    if written:
        await _record(session, tenant_id, user_id, batch)
    return [
        EntityBatchRow(
            id=entry.id,
            status="existing" if entry.id in batch.existing else "created",
            updated_at=versions[entry.id],
        )
        for entry in entries
    ], written


def _new_entry(entry: BatchEntry) -> NewEntry:
    return NewEntry(
        name=entry.name,
        slug=entry.slug,
        kinds=sorted(set(entry.kinds)),
        parents=entry.parents,
        in_public_catalog=bool(entry.in_public_catalog),
        entity_id=entry.id,
        system=entry.system,
        repeatable=bool(entry.repeatable),
        starts_inactive=bool(entry.starts_inactive),
        end_a=entry.end_a,
        end_b=entry.end_b,
        one_way=entry.one_way,
        structure=entry.structure(),
        visibility=entry.visibility,
    )


def _unavailable() -> ClientIdUnavailableError:
    return ClientIdUnavailableError(detail="That id is not available.")


async def _sort(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    entries: Sequence[BatchEntry],
    hidden: Collection[uuid.UUID],
    refusals: _Refusals,
) -> _Batch:
    """Which entries and notes are there already. Those entries get their row lock (ADR 0101),
    always in the same order, since a note may be added to them."""
    existing: dict[uuid.UUID, datetime] = {
        row.id: row.updated_at
        for row in await session.execute(
            select(Entity.id, Entity.updated_at)
            .where(Entity.tenant_id == tenant_id, Entity.id.in_([e.id for e in entries]))
            .order_by(Entity.id)
            .with_for_update()
        )
    }
    noted: dict[uuid.UUID, uuid.UUID] = {}
    if wanted := [note.id for entry in entries for note in entry.information]:
        noted = {
            row.id: row.entity_id
            for row in await session.execute(
                select(Information.id, Information.entity_id).where(
                    Information.tenant_id == tenant_id, Information.id.in_(wanted)
                )
            )
        }
    batch = _Batch(existing=existing, new=[], notes=[])
    for index, entry in enumerate(entries):
        if entry.id not in existing:
            batch.new.append((index, entry))
        elif entry.id in hidden:
            with refusals.of(index, entry, "id"):
                raise _unavailable()
            continue
        for at, note in enumerate(entry.information):
            if note.id not in noted:
                batch.notes.append((index, entry, at, note))
            elif noted[note.id] != entry.id:
                with refusals.of(index, entry, f"information[{at}].id"):
                    raise _unavailable()
    return batch


async def _names(
    session: AsyncSession, tenant_id: uuid.UUID, batch: _Batch, hidden: Collection[uuid.UUID]
) -> _InRequest:
    """Everything the checks ask about, read in sets."""
    new = [entry for _, entry in batch.new]
    ends = {end for e in new for end in (e.end_a, e.end_b) if end is not None}
    knowers = {knower.entity_id for *_, note in batch.notes for knower in note.knowers}
    named = ends.union(knowers, *(e.parents for e in new))

    async def ids(column: Any, tenant: Any, wanted: Collection[Any]) -> set[Any]:
        if not wanted:
            return set()
        return set(
            await session.scalars(select(column).where(tenant == tenant_id, column.in_(wanted)))
        )

    known = set(batch.existing) | await ids(Entity.id, Entity.tenant_id, named)
    relationships = await ids(Relationship.entity_id, Relationship.tenant_id, ends)
    slugs = await ids(
        EntitySlug.slug, EntitySlug.tenant_id, [e.slug for e in new if e.slug is not None]
    )
    markers: dict[Any, dict[uuid.UUID, Any]] = {}
    for model, wanted in (
        (Book, {e.book_id for e in new if e.book_id is not None}),
        (Scene, {e.scene_id for e in new if e.scene_id is not None}),
        (CalendarPeriod, {e.parent_period_id for e in new if e.parent_period_id is not None}),
    ):
        rows: Iterable[Any] = ()
        if wanted:
            rows = await session.scalars(
                select(model).where(model.tenant_id == tenant_id, model.entity_id.in_(wanted))
            )
        markers[model] = {row.entity_id: row for row in rows}

    calendars: dict[uuid.UUID, CalendarDefinition] = {}
    dates: list[tuple[Any, ...]] = []
    if calendar_ids := {e.calendar_id for e in new if e.calendar_id is not None}:
        calendars = {
            calendar.entity_id: CalendarDefinition.model_validate(calendar.definition)
            for calendar in await session.scalars(
                select(Calendar)
                .where(Calendar.tenant_id == tenant_id, Calendar.entity_id.in_(calendar_ids))
                .order_by(Calendar.entity_id)
                .with_for_update()
            )
        }
        dates = [
            tuple(row)
            for row in await session.execute(
                select(
                    CalendarPeriod.calendar_entity_id,
                    CalendarPeriod.year,
                    CalendarPeriod.segment,
                    CalendarPeriod.day,
                ).where(
                    CalendarPeriod.tenant_id == tenant_id,
                    CalendarPeriod.calendar_entity_id.in_(calendar_ids),
                    CalendarPeriod.year.in_({e.year for e in new if e.year is not None}),
                )
            )
        ]
    full: dict[str, Problem] = {}
    for kind in ("map", "connection", "relationship"):
        if adding := sum(kind in e.kinds for e in new):
            try:
                await require_room(session, tenant_id=tenant_id, kind=kind, adding=adding)
            except Problem as problem:
                full[kind] = problem
    return _InRequest(
        tenant_id=tenant_id,
        new=new,
        hidden=hidden,
        known=known,
        relationships=relationships,
        markers=markers,
        calendars=calendars,
        slugs=slugs,
        dates=dates,
        full=full,
    )


def _in_a_circle(new: Sequence[tuple[int, BatchEntry]]) -> list[tuple[int, BatchEntry]]:
    """The new entries that inherit from themselves through one another, or stand between two that
    do. No entry that was there has a new parent, so a circle never leaves the request."""
    ids = {entry.id for _, entry in new}
    edges = {entry.id: ids.intersection(entry.parents) for _, entry in new}
    while True:
        inherited = set[uuid.UUID]().union(*edges.values())
        loose = {child for child, parents in edges.items() if not parents or child not in inherited}
        if not loose:
            return [(index, entry) for index, entry in new if entry.id in edges]
        edges = {child: parents - loose for child, parents in edges.items() if child not in loose}


async def _checked_values(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    new: Sequence[tuple[int, BatchEntry]],
    refusals: _Refusals,
) -> list[tuple[uuid.UUID, StatDefinition, _Value]]:
    """The own values of the new entries, checked as the route for one value checks them."""
    asked: list[tuple[int, BatchEntry, int, BatchStat]] = [
        (index, entry, at, stat) for index, entry in new for at, stat in enumerate(entry.stats)
    ]
    if not asked:
        return []
    definitions = {
        definition.id: definition
        for definition in await session.scalars(
            select(StatDefinition).where(
                StatDefinition.tenant_id == tenant_id,
                StatDefinition.id.in_({stat.stat_definition_id for *_, stat in asked}),
            )
        )
    }
    allowed: dict[uuid.UUID, set[str]] = defaultdict(set)
    for row in await session.execute(
        select(StatDefinitionEnumValue.stat_definition_id, StatDefinitionEnumValue.value).where(
            StatDefinitionEnumValue.stat_definition_id.in_(definitions)
        )
    ):
        allowed[row.stat_definition_id].add(row.value)
    values: list[tuple[uuid.UUID, StatDefinition, _Value]] = []
    for index, entry, at, stat in asked:
        with refusals.of(index, entry, f"stats[{at}]."):
            definition = definitions.get(stat.stat_definition_id)
            if definition is None:
                with about("stat_definition_id"):
                    raise StatDefinitionNotFoundError(
                        detail=f"No stat definition with id {stat.stat_definition_id} "
                        f"in tenant {tenant_id}"
                    )
            with about("value"):
                value = checked_value(stat.value, definition, allowed[definition.id])
            values.append((entry.id, definition, value))
    return values


async def _checked_notes(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    batch: _Batch,
    names: _InRequest,
    refusals: _Refusals,
) -> dict[uuid.UUID, int]:
    """Each note's place among its entry's, after what the route for one note checks: a type the
    entry may have once, a free place, knowers who are there. Without a place it goes last."""
    if not batch.notes:
        return {}
    once = set(
        await session.scalars(select(InformationType.name).where(InformationType.is_singleton))
    )
    types: dict[uuid.UUID, set[str]] = defaultdict(set)
    places: dict[uuid.UUID, set[int]] = defaultdict(set)
    joined: set[uuid.UUID] = set()
    sharing = {entry.id for _, entry in batch.new if "scene_telling" in entry.kinds}
    if held := {entry.id for _, entry, _, _ in batch.notes if entry.id in batch.existing}:
        for row in await session.execute(
            select(Information.entity_id, Information.type, Information.order).where(
                Information.tenant_id == tenant_id, Information.entity_id.in_(held)
            )
        ):
            types[row.entity_id].add(row.type)
            places[row.entity_id].add(row.order)
        joined = set(
            await session.scalars(
                select(ManuscriptRedirect.source_id).where(ManuscriptRedirect.source_id.in_(held))
            )
        )
        sharing |= set(
            await session.scalars(
                select(SceneTelling.entity_id).where(
                    SceneTelling.entity_id.in_(held), SceneTelling.uses_scene_manuscript
                )
            )
        )
    orders: dict[uuid.UUID, int] = {}
    for index, entry, at, note in batch.notes:
        with refusals.of(index, entry, f"information[{at}]."):
            with about("type"):
                refuse_passage(note.type)
                if note.type == "manuscript" and entry.id in joined:
                    raise joined_chapter()
                if note.type == "manuscript" and entry.id in sharing:
                    raise telling_shares_manuscript()
                if note.type in once and note.type in types[entry.id]:
                    raise type_taken(entry.id, note.type)
            types[entry.id].add(note.type)
            taken = places[entry.id]
            order = note.order if note.order is not None else max(taken, default=-1) + 1
            if order in taken:
                with about("order"):
                    raise order_taken(entry.id, order)
            taken.add(order)
            orders[note.id] = order
        for number, knower in enumerate(note.knowers):
            with refusals.of(index, entry, f"information[{at}].knowers[{number}].entity_id"):
                names.require_entry(knower.entity_id)
    return orders


async def _insert(session: AsyncSession, model: Any, rows: list[dict[str, Any]]) -> None:
    """The rows as one set. Into the table and not through the mapped class, which would leave out
    what is null and so split the rows by what each of them has."""
    await session.execute(insert(model.__table__), rows)


async def _insert_new(
    session: AsyncSession, model: Any, rows: list[dict[str, Any]]
) -> dict[uuid.UUID, datetime]:
    """The versions of the rows that were inserted. One whose id something has that the caller
    cannot see is skipped, which is how those are known: the generic 409 (ADR 0222)."""
    table = model.__table__
    made = await session.execute(
        pg_insert(table)
        .on_conflict_do_nothing(index_elements=[table.c.id])
        .returning(table.c.id, table.c.updated_at),
        rows,
    )
    return {row.id: row.updated_at for row in made}


async def _write_entries(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    new: Sequence[tuple[int, BatchEntry]],
    refusals: _Refusals,
) -> dict[uuid.UUID, datetime]:
    """The entries' own rows, and their versions."""
    versions = await _insert_new(
        session,
        Entity,
        [
            {
                "id": entry.id,
                "tenant_id": tenant_id,
                "name": entry.name,
                "created_by": user_id,
                "updated_by": user_id,
            }
            for _, entry in new
        ],
    )
    for index, entry in new:
        if entry.id not in versions:
            with refusals.of(index, entry, "id"):
                raise _unavailable()
    refusals.raise_any()
    return versions


async def _write_markers(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    made: Sequence[NewEntry],
    columns: dict[uuid.UUID, dict[str, dict[str, Any]]],
) -> None:
    """What the entries are: each table's rows as one set."""
    tables: dict[Any, list[dict[str, Any]]] = defaultdict(list)
    for new in made:
        assert new.entity_id is not None
        for model, values in entry_rows(
            new, tenant_id=tenant_id, entity_id=new.entity_id, columns=columns[new.entity_id]
        ):
            tables[model].append(values)
    # A month names its year and a day its month.
    tables[CalendarPeriod].sort(
        key=lambda row: (row["segment"] is not None) + (row["day"] is not None)
    )
    for model in ENTRY_TABLES:
        if tables[model]:
            await _insert(session, model, tables[model])


async def _write_values(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    values: Sequence[tuple[uuid.UUID, StatDefinition, _Value]],
) -> None:
    """The values, the groups they are in, and the latest steps of each entry's History."""
    stats: list[dict[str, Any]] = []
    groups: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = {}
    steps: dict[uuid.UUID, list[dict[str, Any]]] = defaultdict(list)
    for entity_id, definition, value in values:
        its = {"entity_id": entity_id, "tenant_id": tenant_id}
        of = {**its, "stat_definition_id": definition.id}
        stat = EntityStat()
        apply_stat_value(stat, value=value, value_type=definition.value_type)
        stats.append({**of, **{column: getattr(stat, column) for column in _VALUE_COLUMNS}})
        group = definition.stat_group_id
        groups[entity_id, group] = {**its, "stat_group_id": group}
        steps[entity_id].append({**of, "new_value": value, "actor_id": user_id})
    await _insert(session, EntityStat, stats)
    await _insert(session, EntityStatGroup, list(groups.values()))
    await _insert(
        session,
        EntityStatChange,
        [step for own in steps.values() for step in own[-EntityStatChange.KEEP :]],
    )


async def _write_notes(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    notes: Sequence[tuple[int, BatchEntry, int, BatchInformation]],
    orders: dict[uuid.UUID, int],
    refusals: _Refusals,
) -> None:
    written = await _insert_new(
        session,
        Information,
        [
            {
                "id": note.id,
                "tenant_id": tenant_id,
                "entity_id": entry.id,
                "title": note.title,
                "type": note.type,
                "is_public": note.is_public,
                "epistemic_kind": note.epistemic_kind,
                "order": orders[note.id],
                "created_by": user_id,
            }
            for _, entry, _, note in notes
        ],
    )
    for index, entry, at, note in notes:
        if note.id not in written:
            with refusals.of(index, entry, f"information[{at}].id"):
                raise _unavailable()
    refusals.raise_any()

    payloads: list[dict[str, Any]] = []
    texts: list[dict[str, Any]] = []
    references: list[dict[str, Any]] = []
    knowers: list[dict[str, Any]] = []
    for *_, note in notes:
        payload_id = uuid.uuid4()
        its = {"payload_id": payload_id, "tenant_id": tenant_id}
        payloads.append(
            {"id": payload_id, "tenant_id": tenant_id, "information_id": note.id, "order": 0}
        )
        texts.append({**its, "locale": note.locale, "content": note.content})
        references += [
            {**its, "position": position, "kind": kind, "hint": hint, "target": target}
            for position, (kind, hint, target) in enumerate(reference_values(note.content))
        ]
        knowers += [
            {
                "tenant_id": tenant_id,
                "information_id": note.id,
                "knower_entity_id": knower.entity_id,
                "confidence": knower.confidence,
            }
            for knower in note.knowers
        ]
    await _insert(session, Payload, payloads)
    await _insert(session, PayloadDescription, texts)
    if references:
        await _insert(session, ContentReference, references)
    if knowers:
        await _insert(session, Knowledge, knowers)


async def _record(
    session: AsyncSession, tenant_id: uuid.UUID, user_id: uuid.UUID, batch: _Batch
) -> None:
    """One row for each new entry (ADR 0084), which counts what came with it, and one for each
    note added to an entry that was there, as its own route writes."""
    created = [
        {
            "action": "entity.created",
            "target_type": "entity",
            "target_id": entry.id,
            "detail": f"kinds={'+'.join(sorted(set(entry.kinds))) or 'none'},"
            f"parents={len(set(entry.parents))},information={len(entry.information)}",
        }
        for _, entry in batch.new
    ]
    added = [
        {
            "action": "information.created",
            "target_type": "information",
            "target_id": note.id,
            "detail": f"entity={entry.id}, "
            f"visibility={'public' if note.is_public else 'restricted'}",
        }
        for _, entry, _, note in batch.notes
        if entry.id in batch.existing
    ]
    await record_activities(
        session, tenant_id=tenant_id, actor_id=user_id, activities=created + added
    )
