"""What an entry is: making one with kinds, adding and removing a kind, deleting one, and which
combinations of kinds a repository may publish (ADR 0217, RFC 0041 section 2).

An entry's kinds are the marker rows it has (`item`, `item_instance`, `being`, `character`): the
entity table says nothing about kind (ADR 0012). These functions are the one write path to the
markers the kind route adds and removes (`item`, `being`, `feature`, `location`, `map`, the
kinds that need no data, ADR 0557, `connection` and `relationship` with their ends,
ADR 0559, and the structural kinds with what they rest on, ADR 0560, a scene appearance
without a Session among them, ADR 0563); `item_instance` and
`character` have their own routes (an inventory item is made from a catalog item, a being becomes
a character by promotion).
"""

from __future__ import annotations

import uuid
from collections.abc import Collection, Iterable, Mapping, Sequence
from typing import Any, Literal

from lorenzo_map import MapDocumentError, validate_system
from sqlalchemy import delete, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.client_ids import insert_with_client_id
from lorenzo_api.connections import require_connection_room
from lorenzo_api.entry_visibility import require_visible_entry
from lorenzo_api.exceptions import (
    CalendarPeriodTakenError,
    EntityKindInUseError,
    EntityNotFoundError,
    EntitySlugConflictError,
    InvalidCalendarDateError,
    InvalidConnectionError,
    InvalidKindRequestError,
    InvalidPrototypeError,
    InvalidRelationshipError,
    InventoryItemKindError,
    ItemPrototypeInUseError,
)
from lorenzo_api.learning import require_no_learning
from lorenzo_api.maps import require_map_room
from lorenzo_api.models import (
    Being,
    Calendar,
    CalendarObservance,
    CalendarPeriod,
    Campaign,
    Carrier,
    Character,
    Clock,
    Connection,
    Entity,
    EntityAudience,
    EntityPrototype,
    EntitySlug,
    EntryCalendarPeriod,
    EventParticipant,
    Fact,
    Feature,
    FeatureInstance,
    Item,
    ItemInstance,
    Location,
    Map,
    Relationship,
    SocialWeb,
    StoryEvent,
)
from lorenzo_api.models.manuscript import (
    Book,
    Chapter,
    Edition,
    ManuscriptPlacement,
    SceneTelling,
)
from lorenzo_api.models.story_session import Scene, SceneAppearance, StorySession
from lorenzo_api.relationships import require_relationship_room

# The kinds a route may add or remove.
Kind = Literal[
    "item",
    "being",
    "fact",
    "event",
    "location",
    "map",
    "connection",
    "relationship",
    "social_web",
    "feature",
    "clock",
    "scene",
    "book",
    "carrier",
    "chapter",
    "calendar",
    "calendar_period",
    "observance",
    "edition",
    "scene_telling",
    "scene_appearance",
]

# The kinds that need no data of their own beyond their marker (RFC 0059 slice S3): any entry may
# take or lose one through the kind route. Each also carries the entry audience (ADR 0561).
_FREE_MARKERS: dict[str, Any] = {
    "fact": Fact,
    "event": StoryEvent,
    "clock": Clock,
    "scene": Scene,
    "book": Book,
    "carrier": Carrier,
    "chapter": Chapter,
}

# The kinds that need data naming another entry or a definition (ADR 0560): the kind route and
# `POST /entities` take it in the body. Each carries the entry audience (ADR 0561).
_STRUCTURAL_MARKERS: dict[str, Any] = {
    "calendar": Calendar,
    "calendar_period": CalendarPeriod,
    "observance": CalendarObservance,
    "edition": Edition,
    "scene_telling": SceneTelling,
    "social_web": SocialWeb,
    # Without a Session (ADR 0563); one in a Session is made in its outline.
    "scene_appearance": SceneAppearance,
}

# The combinations of kinds a repository may be published with, each as its kinds in the order
# `entity_snapshot` writes them (alphabetical). A draft repository may hold any combination the
# routes allow; publishing is gated by this list (RFC 0041 section 2), and the round-trip matrix
# (tests/test_kind_matrix.py) holds it complete: a combination is added here together with its
# row in the matrix, and a row in the matrix is not a combination until it is added here.
# `item_instance` and `being` + `character` are what repositories held before kinds could be
# combined, and the matrix covers them.
PUBLISHABLE_KIND_COMBINATIONS: frozenset[tuple[str, ...]] = frozenset(
    {
        (),
        ("item",),
        ("fact",),
        ("calendar",),
        ("clock",),
        ("calendar_period",),
        ("event",),
        ("observance",),
        ("book",),
        ("carrier",),
        ("edition",),
        ("chapter",),
        ("scene_telling",),
        ("scene",),
        ("being",),
        ("being", "item"),
        ("item_instance",),
        ("being", "character"),
        # ADR 0331: a Location beside every other kind. Pairs only; a triple is not published
        # until it is proven.
        ("location",),
        ("being", "location"),
        ("calendar", "location"),
        ("calendar_period", "location"),
        ("clock", "location"),
        ("event", "location"),
        ("fact", "location"),
        ("item", "location"),
        ("item_instance", "location"),
        ("location", "observance"),
        ("location", "scene"),
        # ADR 0336: a Map beside every other kind, pairs only.
        ("map",),
        ("being", "map"),
        ("calendar", "map"),
        ("calendar_period", "map"),
        ("clock", "map"),
        ("event", "map"),
        ("fact", "map"),
        ("item", "map"),
        ("item_instance", "map"),
        ("location", "map"),
        ("map", "observance"),
        ("map", "scene"),
        # ADR 0363: a connection is its own kind and combines with none.
        ("connection",),
        # ADR 0399: a relationship is its own kind and combines with none.
        ("relationship",),
        # ADR 0406: a SocialWeb is its own kind in this slice, as a relationship is.
        ("social_web",),
        # ADR 0454: a feature and a feature instance are each their own kind and combine with none.
        ("feature",),
        ("feature_instance",),
    }
)


# The kinds an outer audience row belongs to (the ones PUT ./audience takes, routers/entities.py):
# removing one of them deletes the row only when none of these is left on the entry.
_AUDIENCE_KINDS = frozenset(
    {
        "fact",
        "calendar",
        "clock",
        "location",
        "map",
        "connection",
        "relationship",
        "social_web",
        "calendar_period",
        "event",
        "observance",
        "scene",
        "session",
        "scene_appearance",
        "book",
        "carrier",
        "edition",
        "chapter",
        "scene_telling",
        "being",
    }
)


async def create_entry(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    name: str,
    slug: str | None,
    kinds: Collection[Kind],
    parents: Sequence[uuid.UUID],
    in_public_catalog: bool,
    entity_id: uuid.UUID | None = None,
    system: dict[str, Any] | None = None,
    repeatable: bool = False,
    starts_inactive: bool = False,
    end_a: uuid.UUID | None = None,
    end_b: uuid.UUID | None = None,
    one_way: bool | None = None,
    structure: Mapping[str, Any] | None = None,
) -> Entity:
    """The entry, its link name, its marker rows and its parent edges, flushed in the caller's
    transaction. A taken link name is a 409 and a parent that is not an entry of the tenant a
    422, before anything is written."""
    if slug is not None:
        taken = await session.scalar(
            select(EntitySlug.entity_id).where(
                EntitySlug.tenant_id == tenant_id, EntitySlug.slug == slug
            )
        )
        if taken is not None:
            raise EntitySlugConflictError(
                detail=f"Slug {slug!r} is already in use in tenant {tenant_id}"
            )
    for kind in ("connection", "relationship"):
        if kind in kinds:
            await _check_ends(
                session,
                tenant_id=tenant_id,
                user_id=user_id,
                kind=kind,
                entity_id=entity_id,
                end_a=end_a,
                end_b=end_b,
            )
    structural = {
        kind: await _structure_columns(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            kind=kind,
            entity_id=entity_id,
            data=structure or {},
        )
        for kind in _STRUCTURAL_MARKERS
        if kind in kinds
    }
    if "feature_instance" in kinds:
        raise InvalidKindRequestError(
            detail="A feature instance is what a holder has: award it with "
            "POST /entities/{holder}/features."
        )
    stored_system: dict[str, Any] | None = None
    if "map" in kinds:
        if system is None:
            raise InvalidKindRequestError(
                detail="A Map needs its system: use POST /maps or add the kind to an entry."
            )
        try:
            stored_system = validate_system(system)
        except MapDocumentError as error:
            raise InvalidKindRequestError(detail=error.reason) from None
        await require_map_room(session, tenant_id=tenant_id)
    wanted = set(parents)
    if wanted:
        found = set(
            await session.scalars(
                select(Entity.id).where(Entity.id.in_(wanted), Entity.tenant_id == tenant_id)
            )
        )
        if missing := wanted - found:
            raise InvalidPrototypeError(
                detail=(
                    f"Parent id(s) {sorted(str(i) for i in missing)} do not exist "
                    f"in tenant {tenant_id}"
                )
            )
    entity = Entity(tenant_id=tenant_id, name=name, created_by=user_id, updated_by=user_id)
    if entity_id is None:
        session.add(entity)
        await session.flush()
    else:
        # The client made the id (ADR 0222): a clash on it is the generic 409.
        entity.id = entity_id
        await insert_with_client_id(session, entity)
    if slug is not None:
        session.add(EntitySlug(entity_id=entity.id, tenant_id=tenant_id, slug=slug))
    if "item" in kinds:
        session.add(
            Item(entity_id=entity.id, tenant_id=tenant_id, in_public_catalog=in_public_catalog)
        )
    if "being" in kinds:
        session.add(Being(entity_id=entity.id, tenant_id=tenant_id))
    if "feature" in kinds:
        session.add(
            Feature(
                entity_id=entity.id,
                tenant_id=tenant_id,
                repeatable=repeatable,
                starts_inactive=starts_inactive,
            )
        )
    if "fact" in kinds:
        session.add(Fact(entity_id=entity.id, tenant_id=tenant_id))
    if "event" in kinds:
        session.add(StoryEvent(entity_id=entity.id, tenant_id=tenant_id))
    if "location" in kinds:
        session.add(Location(entity_id=entity.id, tenant_id=tenant_id))
    if stored_system is not None:
        session.add(Map(entity_id=entity.id, tenant_id=tenant_id, system=stored_system))
    for kind in ("clock", "scene", "book", "carrier", "chapter"):
        if kind in kinds:
            session.add(_FREE_MARKERS[kind](entity_id=entity.id, tenant_id=tenant_id))
    for kind, model in (("connection", Connection), ("relationship", Relationship)):
        if kind in kinds:
            assert end_a is not None and end_b is not None
            session.add(
                model(
                    entity_id=entity.id,
                    tenant_id=tenant_id,
                    end_a=end_a,
                    end_b=end_b,
                    one_way=True if one_way else None,
                )
            )
    for kind, columns in structural.items():
        session.add(_STRUCTURAL_MARKERS[kind](entity_id=entity.id, tenant_id=tenant_id, **columns))
    # A new fact or Event starts restricted (ADR 0305), and so does a new Location, Map, connection,
    # relationship or structural kind alone until its audience is opened (ADR 0330, ADR 0363,
    # ADR 0404, and each structural kind's own route); one of those beside another kind leaves that
    # kind's own audience rules alone. One row, whichever of them asks for it.
    if {"fact", "event"} & set(kinds) or set(kinds) in (
        {"location"},
        {"map"},
        {"connection"},
        {"relationship"},
        *({kind} for kind in _STRUCTURAL_MARKERS),
    ):
        session.add(EntityAudience(entity_id=entity.id, tenant_id=tenant_id, is_public=False))
    for position, parent_id in enumerate(dict.fromkeys(parents)):
        session.add(
            EntityPrototype(
                entity_id=entity.id, prototype_id=parent_id, tenant_id=tenant_id, position=position
            )
        )
    await session.flush()
    return entity


async def add_kind(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    entity: Entity,
    kind: Kind,
    user_id: uuid.UUID,
    in_public_catalog: bool | None = None,
    system: dict[str, Any] | None = None,
    repeatable: bool | None = None,
    starts_inactive: bool | None = None,
    end_a: uuid.UUID | None = None,
    end_b: uuid.UUID | None = None,
    one_way: bool | None = None,
    structure: Mapping[str, Any] | None = None,
) -> Literal["created", "changed", "unchanged"]:
    """Gives the entry the kind, and says what happened: `created` the marker row, `changed` an
    `item`'s `in_public_catalog`, a `feature`'s columns or a connection's or relationship's ends
    set to another value, or `unchanged`.
    Touches the entry
    (`updated_by`, and `updated_at`, so its ETag moves) only then. An inventory item never takes
    `item`; it may take `being`."""
    entity_id = entity.id
    existing_kinds = await kinds_of_entry(session, entity_id)
    # Any kind on any entry (ADR 0557): what is refused here is only what would be unsound.
    if "session" in existing_kinds or await in_session(session, entity_id):
        # A session and a scene appearance in one are a campaign's play, never in a repository; an
        # appearance without a Session is content (ADR 0563).
        raise InvalidKindRequestError(
            detail="A session or a scene appearance is part of play and takes no other kind."
        )
    if kind == "feature" and "feature_instance" in existing_kinds:
        raise InvalidKindRequestError(
            detail="A feature a holder has is an instance of a feature, never one itself."
        )
    result: Literal["created", "changed", "unchanged"] = "unchanged"
    if kind == "item":
        if await session.get(ItemInstance, entity_id) is not None:
            raise InventoryItemKindError(
                detail=f"Entry {entity_id} is an inventory item, which is made from a catalog "
                "item and is never one itself"
            )
        item = await session.get(Item, entity_id)
        if item is None:
            session.add(
                Item(
                    entity_id=entity_id,
                    tenant_id=tenant_id,
                    in_public_catalog=bool(in_public_catalog),
                )
            )
            result = "created"
        elif in_public_catalog is not None and item.in_public_catalog != in_public_catalog:
            item.in_public_catalog = in_public_catalog
            result = "changed"
    elif kind in _FREE_MARKERS:
        model = _FREE_MARKERS[kind]
        if await session.get(model, entity_id) is None:
            session.add(model(entity_id=entity_id, tenant_id=tenant_id))
            # The entry keeps the audience it already has (ADR 0561): one without an audience
            # row was readable by everyone, and its new row says so.
            if await session.get(EntityAudience, entity_id) is None:
                session.add(
                    EntityAudience(entity_id=entity_id, tenant_id=tenant_id, is_public=True)
                )
            result = "created"
    elif kind == "feature":
        feature = await session.get(Feature, entity_id)
        if feature is None:
            session.add(
                Feature(
                    entity_id=entity_id,
                    tenant_id=tenant_id,
                    repeatable=bool(repeatable),
                    starts_inactive=bool(starts_inactive),
                )
            )
            result = "created"
        else:
            if repeatable is not None and feature.repeatable != repeatable:
                feature.repeatable = repeatable
                result = "changed"
            if starts_inactive is not None and feature.starts_inactive != starts_inactive:
                feature.starts_inactive = starts_inactive
                result = "changed"
    elif kind == "location":
        if await session.get(Location, entity_id) is None:
            session.add(Location(entity_id=entity_id, tenant_id=tenant_id))
            result = "created"
    elif kind == "map":
        if await session.get(Map, entity_id) is None:
            if system is None:
                raise InvalidKindRequestError(detail="A Map needs its system.")
            try:
                stored = validate_system(system)
            except MapDocumentError as error:
                raise InvalidKindRequestError(detail=error.reason) from None
            await require_map_room(session, tenant_id=tenant_id)
            session.add(Map(entity_id=entity_id, tenant_id=tenant_id, system=stored))
            result = "created"
    elif kind == "being":
        if await session.get(Being, entity_id) is None:
            session.add(Being(entity_id=entity_id, tenant_id=tenant_id))
            result = "created"
    elif kind in ("connection", "relationship"):
        result = await _add_ends(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            kind=kind,
            entity_id=entity_id,
            end_a=end_a,
            end_b=end_b,
            one_way=one_way,
        )
    elif kind in _STRUCTURAL_MARKERS:
        # One it has stays as it is: its own routes change what it rests on (ADR 0560).
        model = _STRUCTURAL_MARKERS[kind]
        if await session.get(model, entity_id) is None:
            columns = await _structure_columns(
                session,
                tenant_id=tenant_id,
                user_id=user_id,
                kind=kind,
                entity_id=entity_id,
                data=structure or {},
            )
            session.add(model(entity_id=entity_id, tenant_id=tenant_id, **columns))
            if await session.get(EntityAudience, entity_id) is None:
                session.add(
                    EntityAudience(entity_id=entity_id, tenant_id=tenant_id, is_public=True)
                )
            result = "created"
    else:
        raise InvalidKindRequestError(detail=f"A {kind} is not given to an entry here.")
    if result != "unchanged":
        session.info.pop("visible_entry_checks", None)
        _touch(entity, user_id)
        await session.flush()
    return result


async def _check_ends(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    kind: str,
    entity_id: uuid.UUID | None,
    end_a: uuid.UUID | None,
    end_b: uuid.UUID | None,
) -> None:
    """The two ends a connection or relationship needs (ADR 0559): both given, different, entries
    the writer sees (else the generic 404), and for a relationship no end that is one, itself
    included, nor an entry that is already an end of one (ADR 0399: the visibility rule would
    recurse)."""
    if end_a is None or end_b is None:
        raise InvalidKindRequestError(
            detail=f"A {KIND_WORDS[kind]} needs its two ends: send end_a and end_b."
        )
    error = InvalidConnectionError if kind == "connection" else InvalidRelationshipError
    if end_a == end_b:
        raise error(detail=f"A {KIND_WORDS[kind]} joins two different entries.")
    for end in (end_a, end_b):
        await require_visible_entry(session, tenant_id=tenant_id, entity_id=end, user_id=user_id)
    found = set(
        await session.scalars(
            select(Entity.id).where(Entity.tenant_id == tenant_id, Entity.id.in_([end_a, end_b]))
        )
    )
    if found != {end_a, end_b}:
        raise EntityNotFoundError(detail="No such entry in this library")
    if kind != "relationship":
        return
    if entity_id in (end_a, end_b) or await session.scalar(
        select(exists().where(Relationship.entity_id.in_([end_a, end_b])))
    ):
        raise error(detail="An end of a relationship is not itself one.")
    if entity_id is not None and await session.scalar(
        select(
            exists().where(
                Relationship.tenant_id == tenant_id,
                (Relationship.end_a == entity_id) | (Relationship.end_b == entity_id),
            )
        )
    ):
        raise error(detail="This entry is an end of a relationship, so it is not one itself.")


async def _add_ends(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    kind: str,
    entity_id: uuid.UUID,
    end_a: uuid.UUID | None,
    end_b: uuid.UUID | None,
    one_way: bool | None,
) -> Literal["created", "changed", "unchanged"]:
    """Gives the entry a connection or relationship marker with its ends, or replaces the ends of
    the one it has when others are sent. A gained one keeps the entry's audience (ADR 0561)."""
    model: Any = Connection if kind == "connection" else Relationship
    marker = await session.get(model, entity_id)
    if marker is not None:
        if end_a is None and end_b is None and one_way is None:
            return "unchanged"
        wanted_a = marker.end_a if end_a is None else end_a
        wanted_b = marker.end_b if end_b is None else end_b
        wanted_way = marker.one_way if one_way is None else (True if one_way else None)
        if (wanted_a, wanted_b, wanted_way) == (marker.end_a, marker.end_b, marker.one_way):
            return "unchanged"
        await _check_ends(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            kind=kind,
            entity_id=entity_id,
            end_a=wanted_a,
            end_b=wanted_b,
        )
        marker.end_a, marker.end_b, marker.one_way = wanted_a, wanted_b, wanted_way
        return "changed"
    await _check_ends(
        session,
        tenant_id=tenant_id,
        user_id=user_id,
        kind=kind,
        entity_id=entity_id,
        end_a=end_a,
        end_b=end_b,
    )
    if kind == "connection":
        await require_connection_room(session, tenant_id=tenant_id)
    else:
        await require_relationship_room(session, tenant_id=tenant_id)
    session.add(
        model(
            entity_id=entity_id,
            tenant_id=tenant_id,
            end_a=end_a,
            end_b=end_b,
            one_way=True if one_way else None,
        )
    )
    if await session.get(EntityAudience, entity_id) is None:
        session.add(EntityAudience(entity_id=entity_id, tenant_id=tenant_id, is_public=True))
    return "created"


async def _referenced(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    model: Any,
    entity_id: uuid.UUID,
    words: str,
) -> Any:
    """The marker row of an entry a structural kind names: an entry the writer sees, of the
    kind, else the generic 404."""
    await require_visible_entry(session, tenant_id=tenant_id, entity_id=entity_id, user_id=user_id)
    row = await session.get(model, entity_id)
    if row is None or row.tenant_id != tenant_id:
        raise EntityNotFoundError(detail=f"No {words} with that id in this library")
    return row


async def _structure_columns(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    kind: str,
    entity_id: uuid.UUID | None,
    data: Mapping[str, Any],
) -> dict[str, Any]:
    """The columns of a structural kind's marker (ADR 0560) from what was sent: 422 when what the
    kind needs is missing or unsound, 404 when an entry it names is not one the writer sees, and
    409 for a calendar period whose date already has one. Uses the checks of the kind's own route,
    not its standing: adding a kind takes the same check as adding any kind."""
    from lorenzo_calendar import (
        CalendarDate,
        CalendarDefinition,
        RecurrenceRule,
        segment_for,
        validate_recurrence,
    )

    def need(*names: str) -> None:
        if missing := [n for n in names if data.get(n) is None]:
            raise InvalidKindRequestError(
                detail=f"A {KIND_WORDS[kind]} needs its {' and '.join(missing)}."
            )

    if kind == "calendar":
        need("definition")
        return {
            "definition": CalendarDefinition.model_validate(data["definition"]).model_dump(
                mode="json"
            )
        }
    if kind == "social_web":
        need("layout")
        return {"layout": data["layout"], "layout_seed": 1}
    if kind == "edition":
        need("book_id")
        if data["book_id"] == entity_id:
            raise InvalidKindRequestError(detail="An Edition is not an Edition of itself.")
        await _referenced(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            model=Book,
            entity_id=data["book_id"],
            words="Book",
        )
        return {"book_entity_id": data["book_id"]}
    if kind in ("scene_telling", "scene_appearance"):
        need("scene_id")
        await _referenced(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            model=Scene,
            entity_id=data["scene_id"],
            words="Scene",
        )
        if kind == "scene_appearance":
            # No Session (ADR 0563): its place and play state are a Session's, so they rest.
            return {"scene_entity_id": data["scene_id"], "session_entity_id": None, "position": 0}
        return {"scene_entity_id": data["scene_id"]}
    # A calendar period or an observance: of a calendar, locked as its own routes lock it.
    need("calendar_id", "year" if kind == "calendar_period" else "rule")
    calendar_id = data["calendar_id"]
    await require_visible_entry(
        session, tenant_id=tenant_id, entity_id=calendar_id, user_id=user_id
    )
    calendar = await session.scalar(
        select(Calendar)
        .where(Calendar.entity_id == calendar_id, Calendar.tenant_id == tenant_id)
        .with_for_update()
    )
    if calendar is None:
        raise EntityNotFoundError(detail="No calendar with that id in this library")
    definition = CalendarDefinition.model_validate(calendar.definition)
    if kind == "observance":
        rule = RecurrenceRule.model_validate(data["rule"])
        try:
            validate_recurrence(definition, rule)
        except ValueError:
            raise InvalidCalendarDateError(
                detail="Choose a segment and day in this calendar"
            ) from None
        return {"calendar_entity_id": calendar_id, "rule": rule.model_dump(mode="json")}
    year, segment, day = data["year"], data.get("segment"), data.get("day")
    parent_id = data.get("parent_period_id")
    if day is not None and segment is None:
        raise InvalidKindRequestError(detail="A day needs its segment.")
    if segment is None and parent_id is not None:
        raise InvalidKindRequestError(detail="A year has no parent period.")
    if segment is not None:
        need("parent_period_id")
        try:
            segment_for(definition, CalendarDate(year=year, segment=segment, day=day or 1))
        except ValueError:
            raise InvalidCalendarDateError(
                detail="This date does not exist in the calendar"
            ) from None
        parent = await _referenced(
            session,
            tenant_id=tenant_id,
            user_id=user_id,
            model=CalendarPeriod,
            entity_id=data["parent_period_id"],
            words="calendar period",
        )
        # The parent is the period one level up: the year of a month, the month of a day.
        wanted = (calendar_id, year, None if day is None else segment, None)
        if (parent.calendar_entity_id, parent.year, parent.segment, parent.day) != wanted:
            raise InvalidKindRequestError(
                detail="The parent period is the year of a month or the month of a day, "
                "in the same calendar."
            )
    if await session.scalar(
        select(
            exists().where(
                CalendarPeriod.tenant_id == tenant_id,
                CalendarPeriod.calendar_entity_id == calendar_id,
                CalendarPeriod.year == year,
                CalendarPeriod.segment.is_not_distinct_from(segment),
                CalendarPeriod.day.is_not_distinct_from(day),
            )
        )
    ):
        raise CalendarPeriodTakenError(detail="This date already has its calendar period.")
    return {
        "calendar_entity_id": calendar_id,
        "year": year,
        "segment": segment,
        "day": day,
        "parent_entity_id": parent_id,
    }


async def require_no_participations(
    session: AsyncSession, tenant_id: uuid.UUID, entity_id: uuid.UUID
) -> None:
    await session.execute(
        select(Entity.id)
        .where(Entity.tenant_id == tenant_id, Entity.id == entity_id)
        .with_for_update()
    )
    if await session.scalar(
        select(
            exists().where(
                EventParticipant.tenant_id == tenant_id,
                (EventParticipant.event_entity_id == entity_id)
                | (EventParticipant.being_entity_id == entity_id),
            )
        )
    ):
        raise EntityKindInUseError(
            detail="This entry has references that prevent deletion or kind removal."
        )


async def remove_kind(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    entity: Entity,
    kind: Kind,
    user_id: uuid.UUID,
) -> bool:
    """Takes the kind away, and says whether the entry had it. Removing a kind is allowed whenever
    the data that remains is sound (ADR 0557). `item` is refused while an inventory item inherits
    from the entry directly, which is the guard `DELETE /items/{id}` has (ADR 0032), `being` while
    the entry is a character, whose key would cascade away with it: demote it first (ADR 0036),
    and any kind while something still refers to the entry as that kind (an Event's participants,
    a clock's readings, a book's editions, a scene's appearances, a manuscript's placements). The
    entry's audience row stays while any kind remains."""
    entity_id = entity.id
    from lorenzo_api.story_context import require_no_context_references

    if kind in ("being", "fact", "event", "scene"):
        await require_no_context_references(session, tenant_id, entity_id)
    if kind == "being":
        await require_no_participations(session, tenant_id, entity_id)
    marker: Any
    if kind == "item":
        if await inventory_items_inherit(session, tenant_id=tenant_id, entity_id=entity_id):
            raise ItemPrototypeInUseError(
                detail=f"Entry {entity_id} is still a direct prototype of at least one "
                "inventory item"
            )
        marker = Item
    elif kind == "feature":
        if await feature_is_held(session, tenant_id=tenant_id, feature_id=entity_id):
            raise EntityKindInUseError(
                detail=f"Entry {entity_id} is held as a feature: remove the instances first."
            )
        marker = Feature
    elif kind == "location":
        marker = Location
    elif kind == "map":
        marker = Map
    elif kind == "connection":
        marker = Connection
    elif kind == "relationship":
        marker = Relationship
    elif kind in _STRUCTURAL_MARKERS:
        # What rests on it (a calendar's periods and observances, a period's own periods, dated
        # entries, Scenes and Sessions) holds it by a key with no cascade: a 409 below.
        marker = _STRUCTURAL_MARKERS[kind]
    elif kind in _FREE_MARKERS:
        marker = _FREE_MARKERS[kind]
    else:
        if await session.get(Character, entity_id) is not None:
            raise EntityKindInUseError(
                detail=f"Entry {entity_id} is a character: demote it with "
                f"DELETE /tenants/{tenant_id}/characters/{entity_id} before it stops being a being"
            )
        marker = Being
    if await session.get(marker, entity_id) is None:
        return False
    if kind == "scene_appearance" and await in_session(session, entity_id):
        raise EntityKindInUseError(
            detail="This Scene appearance is in a Session: remove it through its preparation page."
        )
    if kind == "event":
        # The participant key is deferred, so it is checked here rather than by the delete.
        if await session.scalar(
            select(
                exists().where(
                    EventParticipant.tenant_id == tenant_id,
                    EventParticipant.event_entity_id == entity_id,
                )
            )
        ):
            raise EntityKindInUseError(
                detail="This entry has references that prevent deletion or kind removal."
            )
        from lorenzo_api.relationship_time import note_deleted_event

        # A relationship this Event bounded keeps a staff note of it, as when the entry is
        # deleted (ADR 0405).
        await note_deleted_event(
            session,
            tenant_id=tenant_id,
            event_id=entity_id,
            event_name=entity.name,
            user_id=user_id,
        )
    if kind in ("book", "chapter", "edition", "scene_telling") and await session.scalar(
        select(
            exists().where(
                ManuscriptPlacement.tenant_id == tenant_id,
                (ManuscriptPlacement.parent_entity_id == entity_id)
                | (ManuscriptPlacement.child_entity_id == entity_id),
            )
        )
    ):
        raise EntityKindInUseError(
            detail=f"This {KIND_WORDS[kind]} has a place in a manuscript: take it out of the "
            "outline first."
        )
    remaining = (await kinds_of_entry(session, entity_id)) - {kind}
    if kind in _AUDIENCE_KINDS - {"being"} and not remaining:
        audience = await session.get(EntityAudience, entity_id)
        if audience is not None:
            if not audience.is_public:
                raise InvalidKindRequestError(
                    detail=f"Make the entry audience public before removing its {kind} kind."
                )
            # The row goes only with the entry's last kind (ADR 0557).
            await session.delete(audience)
    try:
        async with session.begin_nested():
            await session.execute(
                delete(marker).where(marker.entity_id == entity_id, marker.tenant_id == tenant_id)
            )
    except IntegrityError:
        # Something still refers to the entry as this kind (a key with no cascade).
        raise EntityKindInUseError(
            detail="This entry has references that prevent deletion or kind removal."
        ) from None
    session.info.pop("visible_entry_checks", None)
    _touch(entity, user_id)
    await session.flush()
    return True


async def inventory_items_inherit(
    session: AsyncSession, *, tenant_id: uuid.UUID, entity_id: uuid.UUID
) -> bool:
    """Whether an inventory item has this entry as a direct prototype."""
    return bool(
        await session.scalar(
            select(
                exists().where(
                    EntityPrototype.prototype_id == entity_id,
                    EntityPrototype.tenant_id == tenant_id,
                    EntityPrototype.entity_id == ItemInstance.entity_id,
                )
            )
        )
    )


async def feature_is_held(
    session: AsyncSession, *, tenant_id: uuid.UUID, feature_id: uuid.UUID
) -> bool:
    """Whether some holder has an instance of this feature (its direct prototype), ADR 0454."""
    return bool(
        await session.scalar(
            select(
                exists().where(
                    EntityPrototype.prototype_id == feature_id,
                    EntityPrototype.tenant_id == tenant_id,
                    EntityPrototype.entity_id == FeatureInstance.entity_id,
                )
            )
        )
    )


async def in_session(session: AsyncSession, entity_id: uuid.UUID) -> bool:
    """Whether the entry is a scene appearance in a Session, which is play (ADR 0317); one without
    a Session is content (ADR 0563)."""
    appearance = await session.get(SceneAppearance, entity_id)
    return appearance is not None and appearance.session_entity_id is not None


async def kinds_of_entry(session: AsyncSession, entity_id: uuid.UUID) -> set[str]:
    """The entry's kinds."""
    return {
        kind
        for kind, model in (
            ("item", Item),
            ("book", Book),
            ("carrier", Carrier),
            ("edition", Edition),
            ("chapter", Chapter),
            ("scene_telling", SceneTelling),
            ("scene", Scene),
            ("scene_appearance", SceneAppearance),
            ("session", StorySession),
            ("fact", Fact),
            ("calendar", Calendar),
            ("clock", Clock),
            ("location", Location),
            ("map", Map),
            ("connection", Connection),
            ("relationship", Relationship),
            ("social_web", SocialWeb),
            ("feature", Feature),
            ("feature_instance", FeatureInstance),
            ("calendar_period", CalendarPeriod),
            ("observance", CalendarObservance),
            ("event", StoryEvent),
            ("item_instance", ItemInstance),
            ("being", Being),
            ("character", Character),
        )
        if await session.get(model, entity_id) is not None
    }


async def require_deletable(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    allow_character: bool = False,
) -> set[str]:
    """The guards of every kind the entry has, composed (RFC 0041 section 2), and the kinds it
    has, so a delete can say what went with it. An inventory item is deleted through its own
    route (it moves what it holds back out, ADR 0128), a character is demoted before its entry
    goes, a catalog item is not deleted while an inventory item inherits from it, and a
    campaign's own entry stays with the campaign. A being that is no character, an item and a
    bare entry go. The permanent being-deletion route explicitly allows a character here."""
    kinds = await kinds_of_entry(session, entity_id)
    from lorenzo_api.story_context import require_no_context_references

    await require_no_context_references(session, tenant_id, entity_id)
    if await session.scalar(
        select(SceneTelling.entity_id)
        .where(
            (SceneTelling.scene_entity_id == entity_id)
            | (SceneTelling.viewpoint_entity_id == entity_id)
        )
        .limit(1)
    ):
        raise EntityKindInUseError(detail="Remove this entry's Scene telling references first.")
    if await session.scalar(
        select(Edition.entity_id).where(Edition.book_entity_id == entity_id).limit(1)
    ) or await session.scalar(
        select(ManuscriptPlacement.child_entity_id)
        .where(ManuscriptPlacement.parent_entity_id == entity_id)
        .limit(1)
    ):
        raise EntityKindInUseError(
            detail="Remove this manuscript's Editions or Chapters before deleting it."
        )
    if "session" in kinds or await in_session(session, entity_id):
        raise EntityKindInUseError(
            detail="Remove this Session or Scene appearance through its preparation page"
        )
    if (
        "scene" in kinds
        and await session.scalar(
            select(SceneAppearance.entity_id)
            .where(SceneAppearance.scene_entity_id == entity_id)
            .limit(1)
        )
        is not None
    ):
        raise EntityKindInUseError(detail="This Scene still appears, in a Session or on its own")
    if "event" in kinds:
        from lorenzo_api.event_order_lock import lock_event_order
        from lorenzo_api.models import EventRelationship

        await lock_event_order(session, tenant_id)
        if await session.scalar(
            select(
                exists().where(
                    EventRelationship.tenant_id == tenant_id,
                    (EventRelationship.from_event_id == entity_id)
                    | (EventRelationship.to_event_id == entity_id),
                )
            )
        ):
            raise EntityKindInUseError(detail="This entry has references that prevent deletion.")
    if "event" in kinds or "being" in kinds:
        await require_no_participations(session, tenant_id, entity_id)
    if "calendar" in kinds or "calendar_period" in kinds or "observance" in kinds:
        await session.execute(
            select(Entity.id)
            .where(Entity.id == entity_id, Entity.tenant_id == tenant_id)
            .with_for_update()
        )
    if "calendar" in kinds and (
        await session.scalar(select(exists().where(CalendarPeriod.calendar_entity_id == entity_id)))
        or await session.scalar(
            select(exists().where(CalendarObservance.calendar_entity_id == entity_id))
        )
    ):
        raise EntityKindInUseError(
            detail="This calendar has recorded periods. Resolve them before deleting it."
        )
    if "calendar_period" in kinds and (
        await session.scalar(select(exists().where(CalendarPeriod.parent_entity_id == entity_id)))
        or await session.scalar(
            select(exists().where(EntryCalendarPeriod.period_entity_id == entity_id))
        )
        or await session.scalar(select(exists().where(Scene.period_entity_id == entity_id)))
        or await session.scalar(select(exists().where(StorySession.start_period_id == entity_id)))
    ):
        raise EntityKindInUseError(
            detail="This period has references. Resolve them before deleting it."
        )
    if "item_instance" in kinds:
        raise InventoryItemKindError(
            detail=f"Entry {entity_id} is an inventory item: delete it with "
            f"DELETE /tenants/{tenant_id}/item-instances/{entity_id}"
        )
    if "feature_instance" in kinds:
        raise InventoryItemKindError(
            detail=f"Entry {entity_id} is a feature a holder has: remove it with "
            f"DELETE /tenants/{tenant_id}/features/{entity_id}"
        )
    if "feature" in kinds and await feature_is_held(
        session, tenant_id=tenant_id, feature_id=entity_id
    ):
        raise EntityKindInUseError(
            detail=f"Entry {entity_id} is held as a feature: remove the instances first."
        )
    if "character" in kinds and not allow_character:
        raise EntityKindInUseError(
            detail=f"Entry {entity_id} is a character: demote it with "
            f"DELETE /tenants/{tenant_id}/characters/{entity_id} before deleting the entry"
        )
    if await session.scalar(select(func.count()).where(Campaign.entity_id == entity_id)):
        raise EntityKindInUseError(
            detail=f"Entry {entity_id} belongs to a campaign, which is deleted with its campaign"
        )
    if "item" in kinds and await inventory_items_inherit(
        session, tenant_id=tenant_id, entity_id=entity_id
    ):
        raise ItemPrototypeInUseError(
            detail=f"Entry {entity_id} is still a direct prototype of at least one inventory item"
        )
    from lorenzo_api.models import CalendarReckoning, ClockRelationship, EventClockReading

    if await session.scalar(
        select(EventClockReading.clock_entity_id)
        .where(
            (EventClockReading.clock_entity_id == entity_id)
            | (EventClockReading.event_entity_id == entity_id)
        )
        .limit(1)
    ) or await session.scalar(
        select(CalendarReckoning.clock_entity_id)
        .where(
            (CalendarReckoning.clock_entity_id == entity_id)
            | (CalendarReckoning.calendar_entity_id == entity_id)
        )
        .limit(1)
    ):
        raise EntityKindInUseError(
            detail="Resolve dependent clock records before deleting this entry"
        )
    if await session.scalar(
        select(ClockRelationship.clock_entity_id)
        .where(
            (ClockRelationship.clock_entity_id == entity_id)
            | (ClockRelationship.reference_clock_entity_id == entity_id)
        )
        .limit(1)
    ):
        raise EntityKindInUseError(
            detail="Resolve dependent clock records before deleting this entry"
        )
    await require_no_learning(session, tenant_id, entity_id=entity_id)
    return kinds


KIND_WORDS = {
    "book": "book",
    "carrier": "carrier",
    "edition": "edition",
    "chapter": "chapter",
    "scene_telling": "scene telling",
    "scene": "scene",
    "session": "session",
    "scene_appearance": "scene appearance",
    "fact": "fact",
    "calendar": "calendar",
    "clock": "clock",
    "location": "location",
    "map": "map",
    "connection": "connection",
    "relationship": "relationship",
    "social_web": "social web",
    "calendar_period": "calendar period",
    "event": "event",
    "observance": "observance",
    "item": "item",
    "feature": "feature",
    "feature_instance": "feature a holder has",
    "item_instance": "inventory item",
    "being": "being",
    "character": "character",
}


def unpublishable_entries(
    rows: Iterable[tuple[uuid.UUID, str, Sequence[str]]],
) -> list[dict[str, Any]]:
    """The entries (id, name, kinds) whose combination of kinds is not in
    PUBLISHABLE_KIND_COMBINATIONS, ordered by name."""
    return [
        {"id": entity_id, "name": name, "kinds": list(kinds)}
        for entity_id, name, kinds in sorted(rows, key=lambda r: (r[1], str(r[0])))
        if tuple(kinds) not in PUBLISHABLE_KIND_COMBINATIONS
    ]


def unpublishable_sentence(entries: Sequence[dict[str, Any]]) -> str:
    """The refusal in words (ADR 0194): who they are, the first ten by name."""
    shown = [
        f"“{e['name']}” ({' and '.join(KIND_WORDS[k] for k in e['kinds'])})" for e in entries[:10]
    ]
    more = f", and {len(entries) - 10} more" if len(entries) > 10 else ""
    return (
        f"{len(entries)} of the entries here have a combination of kinds that copying and "
        f"updating have not been proven to carry yet: {', '.join(shown)}{more}. "
        "Take a kind away from each, or keep this repository a draft."
    )


def _touch(entity: Entity, user_id: uuid.UUID) -> None:
    entity.updated_by = user_id
    # Also when updated_by is already this user, so the ETag moves whoever writes.
    entity.updated_at = func.now()
