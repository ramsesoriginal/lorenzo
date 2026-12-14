import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import Request
from lorenzo_calendar import CalendarDefinition, RecurrenceRule
from pydantic import (
    BaseModel,
    BeforeValidator,
    Field,
    StringConstraints,
    model_validator,
)

from lorenzo_api.information_visibility import InformationReader
from lorenzo_api.models import Entity, Information, VEffectiveStat
from lorenzo_api.schemas.common import EntitySummary, Slug
from lorenzo_api.schemas.dice import DiceOut, dice_out
from lorenzo_api.schemas.payloads import PayloadOut, payload_to_schema
from lorenzo_api.schemas.vocabulary_check import FindingOut
from lorenzo_api.social_webs import Layout
from lorenzo_api.stat_evaluation import evaluate


class FactUpdate(BaseModel):
    """The name of a canonical fact; information and audiences have their own writes."""

    name: str = Field(min_length=1)


class EntryKnowerOut(BaseModel):
    """An explicit outer recipient, without inventing a grant date."""

    kind: Literal["entity", "player"]
    knower_entity_id: uuid.UUID | None = None
    player_id: uuid.UUID | None = None
    name: str | None


class EntitySlugUpdate(BaseModel):
    """PUT /tenants/{tenant_id}/entities/{entity_id}/slug - see ADR 0107."""

    slug: Slug


class EntitySlugOut(BaseModel):
    entity_id: uuid.UUID
    slug: str


EntityKind = Literal[
    "item",
    "item_instance",
    "being",
    "character",
    "fact",
    "calendar",
    "clock",
    "location",
    "map",
    "connection",
    "relationship",
    "social_web",
    "feature",
    "feature_instance",
    "calendar_period",
    "event",
    "observance",
    "book",
    "carrier",
    "edition",
    "chapter",
    "scene_telling",
    "scene",
    "scene_appearance",
    "session",
]

# The one order `kinds` is returned in (ADR 0563): the order of `_KINDS` in `routers/entities.py`.
# A new kind is appended; the order of the others stays.
KIND_ORDER: tuple[EntityKind, ...] = (
    "item",
    "item_instance",
    "being",
    "character",
    "fact",
    "calendar",
    "clock",
    "calendar_period",
    "event",
    "observance",
    "book",
    "carrier",
    "edition",
    "chapter",
    "scene_telling",
    "scene",
    "scene_appearance",
    "session",
    "location",
    "map",
    "connection",
    "relationship",
    "social_web",
    "feature",
    "feature_instance",
)


class ResolvedSlugOut(BaseModel):
    """One entry of GET .../entities/resolve - see ADR 0107. `kinds` says
    what the entity is, so a client can honour a LorenzoScript view hint
    (`being/ashfang`) and choose where the link leads.
    """

    slug: str
    entity_id: uuid.UUID
    name: str
    kinds: list[EntityKind]


class StructureFields(BaseModel):
    """What a structural kind needs (ADR 0560), the same in the kind route and in
    `POST /entities`: each field belongs to the kinds `STRUCTURE_FIELDS` names, and is refused
    (422) beside none of them."""

    # A calendar's definition.
    definition: CalendarDefinition | None = None
    # The calendar of a calendar period or an observance.
    calendar_id: uuid.UUID | None = None
    # A calendar period's date: its year, and for a month or day its segment and day, with the
    # period one level up (the year of a month, the month of a day) as its parent.
    year: int | None = Field(default=None, strict=True, ge=-1000000, le=1000000)
    segment: str | None = Field(default=None, pattern=r"^[a-z][a-z0-9-]{0,63}$")
    day: int | None = Field(default=None, strict=True, ge=1, le=1000)
    parent_period_id: uuid.UUID | None = None
    # An observance's rule.
    rule: RecurrenceRule | None = None
    # The Book of an Edition, and the Scene of a Scene telling or of a scene appearance without a
    # Session (ADR 0563).
    book_id: uuid.UUID | None = None
    scene_id: uuid.UUID | None = None
    # A social web's layout.
    layout: Layout | None = None

    def structure(self) -> dict[str, Any]:
        """The structural fields that were sent, as the columns take them."""
        return {
            name: (value.model_dump(mode="json") if isinstance(value, BaseModel) else value)
            for name in STRUCTURE_FIELDS
            if (value := getattr(self, name)) is not None
        }


# The kinds each structural field belongs to (ADR 0560).
STRUCTURE_FIELDS: dict[str, frozenset[str]] = {
    "definition": frozenset({"calendar"}),
    "calendar_id": frozenset({"calendar_period", "observance"}),
    "year": frozenset({"calendar_period"}),
    "segment": frozenset({"calendar_period"}),
    "day": frozenset({"calendar_period"}),
    "parent_period_id": frozenset({"calendar_period"}),
    "rule": frozenset({"observance"}),
    "book_id": frozenset({"edition"}),
    "scene_id": frozenset({"scene_telling", "scene_appearance"}),
    "layout": frozenset({"social_web"}),
}


def stray_structure(sent: dict[str, Any], kinds: set[str]) -> list[str]:
    """The structural fields sent that belong to none of the kinds."""
    return [name for name in sent if not STRUCTURE_FIELDS[name] & kinds]


class EntityCreate(StructureFields):
    """POST /tenants/{tenant_id}/entities - see ADR 0217. The entry, its link name, its kinds
    and its parents, in one transaction. `kinds` is `item` and/or `being`; empty makes a bare
    entry, which is what a group is. `in_public_catalog` is only for an `item`.
    """

    id: uuid.UUID | None = None
    name: str
    slug: Slug | None = None
    # Every kind the kind route gives (RFC 0059 slices S3, S5, S6 and S7), so an entry is all its
    # kinds from the start, with what each structural kind needs (ADR 0560, ADR 0563).
    kinds: list[
        Literal[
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
    ] = []
    # A Map's system (ADR 0336), required with `map` and only with it.
    system: dict[str, Any] | None = None
    parents: list[uuid.UUID] = []
    # The two ends of a `connection` or `relationship` (ADR 0559), required with either and only
    # with them; `one_way` runs from `end_a` to `end_b`.
    end_a: uuid.UUID | None = None
    end_b: uuid.UUID | None = None
    one_way: bool | None = None
    in_public_catalog: bool | None = None
    # The columns of a `feature` (ADR 0454): a holder may hold it twice; its instances begin
    # with `active` off.
    repeatable: bool | None = None
    starts_inactive: bool | None = None
    visibility: Literal["restricted", "participants", "library"] | None = None

    @model_validator(mode="after")
    def _catalog_needs_item(self) -> EntityCreate:
        if self.in_public_catalog is not None and "item" not in self.kinds:
            raise ValueError("in_public_catalog is only for an entry of the kind item")
        if self.system is not None and "map" not in self.kinds:
            raise ValueError("system is only for an entry of the kind map")
        if (self.end_a is not None or self.end_b is not None or self.one_way is not None) and not {
            "connection",
            "relationship",
        } & set(self.kinds):
            raise ValueError("end_a, end_b and one_way are for a connection or a relationship")
        if stray := stray_structure(self.structure(), set(self.kinds)):
            raise ValueError(f"{', '.join(stray)} belong to none of the kinds given")
        if (
            self.repeatable is not None or self.starts_inactive is not None
        ) and "feature" not in self.kinds:
            raise ValueError(
                "repeatable and starts_inactive are only for an entry of the kind feature"
            )
        if self.visibility is not None:
            if not {"event", "fact"} & set(self.kinds):
                raise ValueError("Creation visibility is for Events and Facts")
            if self.visibility == "participants" and "event" not in self.kinds:
                raise ValueError("Facts have no participants")
        return self


class EntityKindPut(StructureFields):
    """PUT /tenants/{tenant_id}/entities/{entity_id}/kinds/{kind} - the kind's own columns. Only
    `item` has one, `in_public_catalog`, `map` its `system` (ADR 0336, required for a Map),
    `connection` and `relationship` their `end_a`, `end_b` and `one_way` (ADR 0559, both ends
    required), and the structural kinds what they need (ADR 0560): a `calendar` its
    `definition`, a `calendar_period` its `calendar_id`, `year` and, below a year, `segment`,
    `day` and `parent_period_id`, an `observance` its `calendar_id` and `rule`, an `edition` its
    `book_id`, a `scene_telling` its `scene_id`, a `scene_appearance` its `scene_id` (and no
    Session, ADR 0563) and a `social_web` its `layout`; the body may be left out for the others."""

    in_public_catalog: bool | None = None
    system: dict[str, Any] | None = None
    # The columns of a `feature` (ADR 0454); a column left out stays as it is.
    repeatable: bool | None = None
    starts_inactive: bool | None = None
    # The two ends of a `connection` or `relationship` (ADR 0559), required when the entry gains
    # either; ends that differ from the ones it has replace them.
    end_a: uuid.UUID | None = None
    end_b: uuid.UUID | None = None
    one_way: bool | None = None


class EntityParentsRequest(BaseModel):
    """PUT /tenants/{tenant_id}/entities/{entity_id}/parents - see ADR 0216. The complete new set
    of the entry's direct parents; empty clears it. Same shape as SetPrototypesRequest, which
    names the same thing as the item route does."""

    parent_ids: list[uuid.UUID] = []


class InformationOrderRequest(BaseModel):
    """PUT /tenants/{tenant_id}/entities/{entity_id}/information/order - see ADR 0237. Every
    piece of information the caller can see on the entry, each once, in the order it should
    have. Information the caller cannot see keeps its own position."""

    information_ids: list[uuid.UUID]


class EntityListOut(EntitySummary):
    """One row of GET .../entities - an EntitySummary and what the entry is (ADR 0215):
    `kinds`, in the order of `EntityKind`, empty for a bare entry (a group, or a category node).
    `parent_ids` (ADR 0229) are the entry's direct parents, in their order (ADR 0266), so a client
    can draw the whole tree from the list without reading every entry.
    """

    kinds: list[EntityKind]
    parent_ids: list[uuid.UUID]
    # When the entry was last changed (ADR 0519): the shelf of Writing shows it.
    updated_at: datetime


class BacklinkOut(BaseModel):
    """One entry of GET .../entities/{id}/backlinks - see ADR 0110: a piece
    of information, visible to the caller, whose description links to the
    entity or shows its picture. `entity_id`, `name` and `kinds` are the
    entity that information is about, so a client can link to it.
    """

    entity_id: uuid.UUID
    name: str
    kinds: list[EntityKind]
    information_id: uuid.UUID
    title: str
    type: str


def _epistemic_kind(value: object) -> object:
    """Trims a kind and turns a blank one into null (ADR 0547)."""
    if isinstance(value, str):
        return value.strip() or None
    return value


# What kind of claim a row is (ADR 0547): trimmed, at most 64 characters, null when blank.
EpistemicKind = Annotated[
    Annotated[str, StringConstraints(max_length=64)] | None, BeforeValidator(_epistemic_kind)
]


class InformationCreate(BaseModel):
    """POST /tenants/{tenant_id}/entities/{entity_id}/information - see ADR
    0038/RFC 0011. One call creates the Information row plus exactly one
    PayloadDescription - mirroring RFC 0005's "one transaction, one
    coherent unit" precedent (instantiate creating Entity+ItemInstance+
    EntityPrototype together), not two separate calls that could leave an
    Information row with no Payload yet.

    Deliberately description-only - payload_number/picture/document
    creation is still out of scope (RFC 0015 sub-slice 4's binary upload
    question). `type` is Information's own free-text narrative category
    (RFC 0001: "a rumor, an official record, a GM note, ..."), not the
    payload's kind. Only singleton types (information_type.is_singleton:
    `description`, `main_picture`) are one per entity; every other type can
    repeat (ADR 0101). `order` is the row's position among the entity's
    information; omitted, the server appends it after the last one.
    """

    id: uuid.UUID | None = None
    title: str
    type: str
    is_public: bool = False
    content: str
    locale: str = "en-US"
    order: int | None = None
    # ADR 0547: what kind of claim this is, in the author's words. Optional; blank means none.
    epistemic_kind: EpistemicKind = None


class InformationUpdate(BaseModel):
    """PATCH /tenants/{tenant_id}/information/{information_id} - see ADR
    0101. Merge-patch semantics (`exclude_unset`), like every other PATCH
    in this API: an omitted field is left alone. Payload text is edited on
    the payload itself (PATCH .../payloads/{id}), not here.
    """

    title: str | None = None
    type: str | None = None
    is_public: bool | None = None
    order: int | None = None
    # ADR 0547: omitted leaves it, null or blank clears it.
    epistemic_kind: EpistemicKind = None


class EntityStatValueOut(BaseModel):
    """A resolved stat value, keyed by its definition's name - see ADR 0020.
    Always the *effective* value (ADR 0039), prototype-inherited or
    computed (ADR 0104) - built by _stats_out below from
    stat_evaluation.evaluate, which picks the value_* column matching
    StatDefinition.value_type for a stored winner and evaluates a formula
    for a computed one.
    """

    # ADR 0448: which stat this is, the group it is in and the slug of that group's game system
    # (null for a neutral one), so a client need not join to the definitions by name.
    stat_definition_id: uuid.UUID
    group_id: uuid.UUID
    system: str | None = None
    name: str
    value: int | str | float | bool
    # RFC 0056: the parts of a dice stat's `value` (its notation); absent for any other type.
    dice: DiceOut | None = Field(default=None, exclude_if=lambda value: value is None)
    # ADR 0111: the entity holds the winning value itself, stored or
    # computed; false when it's inherited.
    own: bool
    # ADR 0276: where the winning row is held, when it is not this entity: the
    # prototype the value (or its formula) comes from. Null when `own`.
    from_entity: EntitySummary | None = None
    # Inherited from an entry the caller may not see (a hidden entry, ADR 0437): `from_entity` is
    # null and this says why: true there, null otherwise.
    from_hidden: bool | None = None
    # ADR 0276: a formula produced the value, held by this entity or inherited.
    computed: bool = False


class InformationOut(BaseModel):
    """A titled, categorized piece of information about an entity, with its
    payloads already resolved to their concrete kind - see ADR 0020. A
    single Information row's payloads can be of heterogeneous kinds, so
    each is resolved independently via payload_to_schema rather than
    assuming one kind per row. Needs `author` loaded (ADR 0277).
    """

    id: uuid.UUID
    title: str
    type: str
    is_public: bool
    order: int
    # ETag/If-Match source for PATCH/DELETE .../information/{id} (ADR
    # 0042/0101). Each payload carries its own, separately.
    updated_at: datetime
    payloads: list[PayloadOut]
    # ADR 0277: who wrote it, shown wherever the row is. Null for a row written
    # before attribution existed or by an account since deleted; the name is
    # the author's display name, else their nickname, else null.
    created_by: uuid.UUID | None = None
    created_by_name: str | None = None
    # ADR 0547: what kind of claim this is, or null when unclassified.
    epistemic_kind: str | None = None

    @classmethod
    def from_information(cls, information: Information, request: Request) -> InformationOut:
        author = information.author
        return cls(
            id=information.id,
            title=information.title,
            type=information.type,
            is_public=information.is_public,
            epistemic_kind=information.epistemic_kind,
            order=information.order,
            updated_at=information.updated_at,
            payloads=[payload_to_schema(payload, request) for payload in information.payloads],
            created_by=information.created_by,
            created_by_name=(author.display_name or author.nickname) if author else None,
        )


def stat_display_key(stat: VEffectiveStat) -> tuple[int, str, int, str]:
    """Where a stat comes in an entity's list (ADR 0278): its group's
    position and name, then its own position and name. Needs the stat's
    definition and its group loaded."""
    definition = stat.stat_definition
    return (
        definition.stat_group.position,
        definition.stat_group.name,
        definition.position,
        definition.name,
    )


def _stats_out(entity: Entity, visibility: InformationReader) -> list[EntityStatValueOut]:
    """Every effective stat with a value, computed ones evaluated (ADR
    0104). A computed stat whose inputs don't resolve is left out, like an
    unset stat. Needs each stat's `source_entity` loaded: the view names the
    holder of every winner (ADR 0276), so `own` is "the holder is this entity"
    and an inherited value says which prototype it comes from. A contents
    formula needs stat_contents.attach_contents first (ADR 0127)."""
    values = evaluate(entity.effective_stats, entity_id=entity.id, contents=entity.stat_contents)
    return [
        EntityStatValueOut(
            stat_definition_id=stat.stat_definition_id,
            group_id=stat.stat_definition.stat_group_id,
            system=stat.system_slug(),
            name=stat.stat_definition.name,
            value=values[stat.stat_definition_id],
            dice=dice_out(stat.stat_definition.value_type, values[stat.stat_definition_id]),
            own=stat.source_entity_id == entity.id,
            from_entity=(
                None
                if stat.source_entity_id == entity.id
                or not visibility.can_see_entry(stat.source_entity_id)
                else EntitySummary.from_entity(stat.source_entity)
            ),
            from_hidden=(
                True
                if stat.source_entity_id != entity.id
                and not visibility.can_see_entry(stat.source_entity_id)
                else None
            ),
            computed=stat.computed_entity_id is not None,
        )
        for stat in sorted(entity.effective_stats, key=stat_display_key)
        if stat.stat_definition_id in values
    ]


class KnowerOut(BaseModel):
    """One knower of an Information row - see ADR 0109. `kind` says which
    id is set: `entity` (a character or group, knower_entity_id) or
    `player` (player_id). `name` is the entity's name, or the player's
    user display name falling back to their nickname; either can be null.
    `confidence` is how sure that knower is (ADR 0548), null when not
    stated.
    """

    kind: Literal["entity", "player"]
    knower_entity_id: uuid.UUID | None = None
    player_id: uuid.UUID | None = None
    name: str | None
    granted_at: datetime
    # ADR 0548: how sure this knower is, 0 to 100, or null when not stated.
    confidence: int | None = None


def _kinds_out(entity: Entity) -> list[EntityKind]:
    """Needs entity.item, item_instance and being loaded, and being.character."""
    kinds: list[EntityKind] = []
    if entity.__dict__.get("clock") is not None:
        kinds.append("clock")
    if entity.__dict__.get("carrier") is not None:
        kinds.append("carrier")
    if entity.__dict__.get("book") is not None:
        kinds.append("book")
    if entity.__dict__.get("edition") is not None:
        kinds.append("edition")
    if entity.__dict__.get("scene_telling") is not None:
        kinds.append("scene_telling")
    if entity.__dict__.get("chapter") is not None:
        kinds.append("chapter")
    if entity.__dict__.get("scene") is not None:
        kinds.append("scene")
    if entity.__dict__.get("scene_appearance") is not None:
        kinds.append("scene_appearance")
    if entity.__dict__.get("story_session") is not None:
        kinds.append("session")
    if entity.calendar_observance is not None:
        kinds.append("observance")
    if entity.calendar_period is not None:
        kinds.append("calendar_period")
    if entity.story_event is not None:
        kinds.append("event")
    if entity.calendar is not None:
        kinds.append("calendar")
    if entity.fact is not None:
        kinds.append("fact")
    if entity.item is not None:
        kinds.append("item")
    if entity.item_instance is not None:
        kinds.append("item_instance")
    if entity.being is not None:
        kinds.append("being")
        if entity.being.character is not None:
            kinds.append("character")
    if entity.__dict__.get("location") is not None:
        kinds.append("location")
    if entity.__dict__.get("map") is not None:
        kinds.append("map")
    if entity.__dict__.get("connection") is not None:
        kinds.append("connection")
    if entity.__dict__.get("relationship_marker") is not None:
        kinds.append("relationship")
    if entity.__dict__.get("social_web_marker") is not None:
        kinds.append("social_web")
    if entity.__dict__.get("feature_marker") is not None:
        kinds.append("feature")
    if entity.__dict__.get("feature_instance_marker") is not None:
        kinds.append("feature_instance")
    return sorted(kinds, key=KIND_ORDER.index)


def _seen(entity_id: uuid.UUID | None, visibility: InformationReader) -> uuid.UUID | None:
    """`entity_id` if the reader sees that entry, else none."""
    return entity_id if entity_id is not None and visibility.can_see_entry(entity_id) else None


class EntityDetailOut(BaseModel):
    """The full shape of a single entity - every relationship resolved and
    inlined. See ADR 0020. Deliberately not reused for the list endpoint,
    which returns EntitySummary instead to avoid an N+1-heavy response
    when listing many entities.
    """

    id: uuid.UUID
    name: str
    # ADR 0107: how LorenzoScript text links to this entity, if it can.
    slug: str | None
    created_at: datetime
    updated_at: datetime
    stats: list[EntityStatValueOut]
    stat_groups: list[EntitySummary]
    information: list[InformationOut]
    # What the entry is (ADR 0217): the marker rows it has, in KIND_ORDER (ADR 0563).
    kinds: list[EntityKind]
    prototypes: list[EntitySummary]
    instances: list[EntitySummary]
    parent: EntitySummary | None
    quantity: int | None
    children: list[EntitySummary]
    # What the entry rests on as a Scene appearance or an Edition (RFC 0059): the Scene it shows
    # and the Book it is of, null when it is not that kind or the reader does not see that entry.
    appearance_scene_id: uuid.UUID | None = None
    edition_book_id: uuid.UUID | None = None

    @classmethod
    def from_entity(
        cls, entity: Entity, request: Request, *, visibility: InformationReader
    ) -> EntityDetailOut:
        return cls(
            id=entity.id,
            name=entity.name,
            slug=entity.slug.slug if entity.slug is not None else None,
            created_at=entity.created_at,
            updated_at=entity.updated_at,
            kinds=_kinds_out(entity),
            stats=_stats_out(entity, visibility),
            appearance_scene_id=_seen(
                getattr(entity.__dict__.get("scene_appearance"), "scene_entity_id", None),
                visibility,
            ),
            edition_book_id=_seen(
                getattr(entity.__dict__.get("edition"), "book_entity_id", None), visibility
            ),
            # entity.stat_groups is list[StatGroup], not list[Entity] - built
            # directly rather than through EntitySummary.from_entity (which
            # is typed for Entity specifically), reusing EntitySummary only
            # for its identical {id, name} shape.
            stat_groups=[
                EntitySummary(id=group.id, name=group.name) for group in entity.stat_groups
            ],
            # Filtered by the caller's resolved information_visibility
            # (ADR 0028's addendum) - required, no default, so a caller
            # that forgets to pass it fails loudly rather than silently
            # defaulting toward showing everything.
            information=[
                InformationOut.from_information(info, request)
                for info in entity.information
                if visibility.can_see(info)
            ],
            # quantity stays unset (None) for prototypes/instances/
            # stat_groups below - those aren't containment edges at all, so
            # "how many" doesn't apply; defaulting it to 1 there would
            # assert a fact about a relationship that has no such concept,
            # not correctly describe one that happens to be singular.
            prototypes=[
                EntitySummary.from_entity(e)
                for e in entity.prototypes
                if visibility.can_see_entry(e.id)
            ],
            instances=[
                EntitySummary.from_entity(e)
                for e in entity.instances
                if visibility.can_see_entry(e.id)
            ],
            # ADR 0041: entity.containment (the scalar Containment row for
            # this entity's own edge), not entity.parent - only the former
            # carries quantity alongside the parent entity. parent/quantity
            # are always both None or both set together (no containment
            # row at all vs. exactly one). parent.quantity mirrors the
            # top-level quantity field below - both describe the identical
            # edge ("how many of this entity sit in that parent"), just
            # attached to the parent reference too, for the same reason
            # each children[] entry already carries its own quantity rather
            # than leaving it to the reader to cross-reference by id.
            parent=(
                EntitySummary.from_entity(
                    entity.containment.parent, quantity=entity.containment.quantity
                )
                if entity.containment is not None
                and visibility.can_see_entry(entity.containment.parent_entity_id)
                else None
            ),
            quantity=entity.containment.quantity
            if entity.containment is not None
            and visibility.can_see_entry(entity.containment.parent_entity_id)
            else None,
            # entity.contained_links (the Containment association-object
            # list), not entity.children (the bare Entity list) - only the
            # former carries each child's own quantity within this entity.
            children=[
                EntitySummary.from_entity(link.child, quantity=link.quantity)
                for link in entity.contained_links
                if visibility.can_see_entry(link.child_entity_id)
            ],
        )


class PreviousOwnStat(BaseModel):
    """What an entry's own direct value for a stat was before a write (ADR 0225, RFC 0039 W1).
    `had_own_value` false means the entry had none and inherited, so `value` is null and
    undoing the write is clearing the value; true means `value` is what to put back."""

    had_own_value: bool
    value: int | str | float | bool | None = None


class EntityStatWriteOut(EntityDetailOut):
    """The entry as the routes that write one of its stats return it, plus `previous`: what the
    write replaced. Everything an `EntityDetailOut` has, so a caller of these routes before
    `previous` existed is unaffected (ADR 0225)."""

    previous: PreviousOwnStat
    # What the vocabulary check says of the stat just written, when the request carried
    # `warnings=true` (ADR 0461); left out of the answer otherwise.
    warnings: list[FindingOut] | None = Field(default=None, exclude_if=lambda value: value is None)
