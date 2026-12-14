"""A tenant's content as plain data, for copying (ADR 0119) and diffing
(ADR 0121) repositories.

`load_content` reads everything a repository can hold for one tenant,
with an explicit `tenant_id` filter on every query: for a repository it
runs inside `reading_repository`, for the copying tenant as is. The
snapshot functions describe a row the way a copy link records it - every
id translated to its origin - so the same functions describe a
repository's row now, a snapshot taken at copy time, and a tenant's local
copy, and the three can be compared.
"""

import uuid
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api import dice
from lorenzo_api.models import (
    Being,
    Book,
    Calendar,
    CalendarObservance,
    CalendarPeriod,
    CalendarReckoning,
    Carrier,
    CarrierCoverage,
    Chapter,
    Character,
    Clock,
    ClockRelationship,
    ComputedStat,
    ComputedStatComparison,
    ComputedStatContents,
    ComputedStatDice,
    ComputedStatDiceValue,
    ComputedStatExtremum,
    ComputedStatExtremumInput,
    ComputedStatLinear,
    ComputedStatProduct,
    ComputedStatProductFactor,
    ComputedStatRatio,
    ComputedStatSelect,
    ComputedStatSelectStep,
    ComputedStatSum,
    ComputedStatSumTerm,
    Connection,
    Containment,
    Edition,
    Entity,
    EntityAudience,
    EntityFrame,
    EntityKnowledge,
    EntityLocation,
    EntityPrototype,
    EntitySlug,
    EntityStat,
    EntityStatGroup,
    EntryCalendarPeriod,
    EventClockReading,
    EventLearning,
    EventParticipant,
    EventRelationship,
    Fact,
    FactAbout,
    Feature,
    FeatureInstance,
    FeaturePrerequisite,
    Frame,
    GrantRecord,
    GrantRule,
    GrantRuleCondition,
    GrantRuleOption,
    GroupMember,
    Information,
    InformationDerivation,
    InformationVerdict,
    Item,
    ItemInstance,
    Knowledge,
    LivedBefore,
    Location,
    LocationPart,
    ManuscriptAlternatives,
    ManuscriptByline,
    ManuscriptContents,
    ManuscriptLook,
    ManuscriptNumbering,
    ManuscriptPassage,
    ManuscriptPlacement,
    ManuscriptRedirect,
    ManuscriptSlot,
    Map,
    MapLayer,
    MapPlacement,
    Ownership,
    Payload,
    PayloadDescription,
    PayloadDocument,
    PayloadNumber,
    PayloadPicture,
    Relationship,
    RelationshipThrough,
    RepositoryCopy,
    RepositoryCopyLinkAttachment,
    RepositoryCopyLinkEntity,
    RepositoryCopyLinkStatDefinition,
    RepositoryCopyLinkStatGroup,
    RepositoryCopyLinkSystem,
    RepositoryCopyLinkTemplate,
    SceneTelling,
    SocialWeb,
    SocialWebEntry,
    SocialWebType,
    StatDefinition,
    StatDefinitionEnumValue,
    StatGroup,
    StoryEvent,
    System,
    Template,
    TemplateSlot,
    TemplateSlotExclusion,
    TemplateSlotStat,
    WritingBiography,
)
from lorenzo_api.models.story_context import SceneBeing, SceneEvent, SceneFact
from lorenzo_api.models.story_session import Scene, SceneAppearance, StorySession

KINDS = (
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
)


@dataclass
class StatValue:
    value_int: int | None
    value_text: str | None
    value_float: float | None
    value_bool: bool | None
    # A dice value as its parts (RFC 0056), all None for any other.
    dice_count: int | None = None
    dice_sides: int | None = None
    dice_drop_mode: str | None = None
    dice_drop_count: int | None = None

    def as_json(self) -> Any:
        for value in (self.value_int, self.value_text, self.value_float, self.value_bool):
            if value is not None:
                return value
        held = dice.of_row(self)
        return None if held is None else held.notation


@dataclass
class SelectResultData:
    """What a select gives (ADR 0446): a number, a text, a flag or a stat, exactly one."""

    number: Decimal | None = None
    text: str | None = None
    flag: bool | None = None
    stat: uuid.UUID | None = None


@dataclass
class SelectStepData:
    """One step of a select (ADR 0446): a `from` value or a value to match, and its result."""

    threshold: Decimal | None
    match_value: str | None
    result: SelectResultData


@dataclass
class Formula:
    """A computed stat's formula (ADR 0104), with its input definitions."""

    kind: str
    source: uuid.UUID | None = None
    multiplier: Decimal | None = None
    offset: Decimal | None = None
    round_mode: str | None = None
    left: uuid.UUID | None = None
    comparator: str | None = None
    right: uuid.UUID | None = None
    right_constant: Decimal | None = None
    true_value: str | None = None
    false_value: str | None = None
    # A sum's (source, coefficient) terms, in order (ADR 0126).
    terms: list[tuple[uuid.UUID, Decimal]] | None = None
    # A `min` or `max`'s (stat, constant) operands, in order, one of the two each (ADR 0444); the
    # kind is `min` or `max`.
    operands: list[tuple[uuid.UUID | None, Decimal | None]] | None = None
    # A contents formula (ADR 0447): its aggregate, options and the stat it filters by.
    aggregate: str | None = None
    only_active: bool | None = None
    only_kind: str | None = None
    where: uuid.UUID | None = None
    if_none: Decimal | None = None
    # A select (ADR 0446): `source` is its source stat; the mode, the steps and `otherwise`.
    select_mode: str | None = None
    steps: list[SelectStepData] | None = None
    otherwise: SelectResultData | None = None
    # A `dice_value` (ADR 0463): `source` is its dice stat, and this is what it reads of it, `min`,
    # `max` or `average`.
    read_as: str | None = None
    # A `dice` (ADR 0464): the stat or the constant each of its count and its sides comes from, one
    # of the two for each.
    count: uuid.UUID | None = None
    count_constant: int | None = None
    sides: uuid.UUID | None = None
    sides_constant: int | None = None

    def inputs(self) -> list[uuid.UUID]:
        own = [
            i
            for i in (self.source, self.left, self.right, self.where, self.count, self.sides)
            if i is not None
        ]
        results = [step.result for step in self.steps or []]
        if self.otherwise is not None:
            results.append(self.otherwise)
        return (
            own
            + [source for source, _ in self.terms or []]
            + [stat for stat, _ in self.operands or [] if stat is not None]
            + [r.stat for r in results if r.stat is not None]
        )


@dataclass
class PayloadData:
    information_id: uuid.UUID
    order: int
    kind: str  # description, number, picture, document
    fields: dict[str, Any]


@dataclass
class VerdictData:
    """One verdict between two information rows (ADR 0549, ADR 0550)."""

    claim_information_id: uuid.UUID
    evidence_information_id: uuid.UUID
    verdict: str
    supersedes_verdict_id: uuid.UUID | None = None


def verdicts_without(
    verdicts: dict[uuid.UUID, VerdictData], information: set[uuid.UUID]
) -> dict[uuid.UUID, VerdictData]:
    """The verdicts left when these information rows are gone: a verdict on or by one of them
    goes, and so does every verdict that supersedes one that went (the keys cascade)."""
    gone = {
        v
        for v, d in verdicts.items()
        if d.claim_information_id in information or d.evidence_information_id in information
    }
    changed = True
    while changed:
        changed = False
        for v, d in verdicts.items():
            if v not in gone and d.supersedes_verdict_id in gone:
                gone.add(v)
                changed = True
    return {v: d for v, d in verdicts.items() if v not in gone}


@dataclass
class InformationData:
    entity_id: uuid.UUID
    title: str
    type: str
    is_public: bool
    order: int
    # ADR 0547: what kind of claim it is; none in documents before format 51.
    epistemic_kind: str | None = None


@dataclass
class Links:
    """One tenant's copy links: local id -> origin id, per kind, plus which
    tenant each origin belongs to and whether a group or definition was
    merged. Deleted local rows (a null local id) are in `deleted`."""

    entity: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    stat_group: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    stat_definition: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # A game system and a template are copied and tracked as a stat group is (ADR 0469).
    system: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    template: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    origin_tenant: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    merged: set[uuid.UUID] = field(default_factory=set)
    deleted: dict[str, set[uuid.UUID]] = field(default_factory=lambda: defaultdict(set))
    snapshots: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    copies: set[uuid.UUID] = field(default_factory=set)
    # The attachments taken from each repository (ADR 0172), as (child origin
    # id, parent origin id) pairs, by the repository's tenant id.
    attachments: dict[uuid.UUID, set[tuple[uuid.UUID, uuid.UUID]]] = field(
        default_factory=lambda: defaultdict(set)
    )

    def local_of(self, kind: str) -> dict[uuid.UUID, uuid.UUID]:
        """Origin id -> local id, for one kind."""
        return {origin: local for local, origin in getattr(self, kind).items()}


@dataclass
class Content:
    tenant_id: uuid.UUID
    entities: dict[uuid.UUID, str] = field(default_factory=dict)
    kinds: dict[uuid.UUID, set[str]] = field(default_factory=lambda: defaultdict(set))
    in_public_catalog: dict[uuid.UUID, bool] = field(default_factory=dict)
    # An item or a feature whose instances start with the `active` switch off (ADR 0447, 0454):
    # the Item row's value, or the Feature row's for a feature that is no item.
    starts_inactive: dict[uuid.UUID, bool] = field(default_factory=dict)
    # The Feature row's value for an entry that is also an item, which has its own above.
    feature_starts_inactive: dict[uuid.UUID, bool] = field(default_factory=dict)
    # A feature a holder may have twice (ADR 0454).
    repeatable: dict[uuid.UUID, bool] = field(default_factory=dict)
    slugs: dict[uuid.UUID, str] = field(default_factory=dict)
    prototypes: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    groups: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # The game systems a stat group may belong to: id -> {slug, name, root} (ADR 0453); `root` is an
    # entry id or none. A group says its own with `system`.
    systems: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # Templates (ADR 0451, 0453): id -> {name, system, kind, ancestor, slots}, each slot {kind,
    # label, group, information_type, held_order, stats: [(stat, label)], exclude: [stat]}, in
    # order.
    templates: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # Grant rules (ADR 0455): id -> {entry, label, position, mode, min, max, count_stat, category,
    # lasts, changeable, conditions: [{subject, stat, comparator, constant, right_stat}], options:
    # [entry]}, and the prerequisites of a feature (its id -> [{stat, comparator, constant,
    # right_stat}], in order).
    grant_rules: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    prerequisites: dict[uuid.UUID, list[dict[str, Any]]] = field(default_factory=dict)
    # How the holders have what they have (ADR 0456): the active records, id -> {holder, rule,
    # source, feature, instance}. `rule` and `source` are empty for an award.
    grant_records: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    definitions: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    enum_values: dict[uuid.UUID, list[tuple[str, int]]] = field(
        default_factory=lambda: defaultdict(list)
    )
    entity_groups: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    stats: dict[tuple[uuid.UUID, uuid.UUID], StatValue] = field(default_factory=dict)
    formulas: dict[tuple[uuid.UUID, uuid.UUID], Formula] = field(default_factory=dict)
    containment: dict[uuid.UUID, tuple[uuid.UUID, int]] = field(default_factory=dict)
    ownership: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    group_members: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    information: dict[uuid.UUID, InformationData] = field(default_factory=dict)
    payloads: dict[uuid.UUID, PayloadData] = field(default_factory=dict)
    knowledge: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    # ADR 0548: (information, knower) -> how sure that knower is; only stated confidences.
    knowledge_confidence: dict[tuple[uuid.UUID, uuid.UUID], int] = field(default_factory=dict)
    # ADR 0549/0550: verdicts by their id, and derivations as (retelling, source).
    information_verdicts: dict[uuid.UUID, VerdictData] = field(default_factory=dict)
    information_derivations: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    calendar_periods: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    entry_dates: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    event_relationships: list[tuple[uuid.UUID, uuid.UUID, str]] = field(default_factory=list)
    event_participants: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    event_learning: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID]] = field(default_factory=list)
    lived_before: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID, bool]] = field(default_factory=list)
    shared_event_relationships: list[tuple[uuid.UUID, uuid.UUID, str]] = field(default_factory=list)
    scene_facts: dict[tuple[uuid.UUID, uuid.UUID], bool] = field(default_factory=dict)
    scene_events: dict[tuple[uuid.UUID, uuid.UUID], bool] = field(default_factory=dict)
    scene_beings: dict[tuple[uuid.UUID, uuid.UUID], bool] = field(default_factory=dict)
    scenes: dict[uuid.UUID, uuid.UUID | None] = field(default_factory=dict)
    tellings: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    writing_biographies: set[uuid.UUID] = field(default_factory=set)
    manuscript_contents: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    manuscript_numbering: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # entry -> its look, where it isn't Plain (ADR 0553).
    manuscript_looks: dict[uuid.UUID, str] = field(default_factory=dict)
    # part -> its bylines in order, each {"entity": the entry it names, "name": a typed name},
    # one of the two set (ADR 0564).
    manuscript_bylines: dict[uuid.UUID, list[dict[str, Any]]] = field(default_factory=dict)
    # Each newspaper piece's slot that isn't Column (ADR 0544).
    manuscript_slots: dict[uuid.UUID, str] = field(default_factory=dict)
    # A slot of alternatives -> the telling that is used (ADR 0566).
    manuscript_alternatives: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # An Edition's issue number, where it has one (ADR 0545).
    edition_numbers: dict[uuid.UUID, int] = field(default_factory=dict)
    carrier_coverage: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    editions: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # A scene appearance without a Session -> its Scene (ADR 0563); one in a Session is play.
    scene_appearances: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    manuscript_redirects: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    manuscript_placements: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # A restricted passage's Information -> {before, position}: its place (ADR 0546).
    manuscript_passages: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    observances: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    calendars: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    clocks: dict[uuid.UUID, bool] = field(default_factory=dict)
    # child -> {parent, ordinal}: the part-of tree (ADR 0330). The ordinal is a string.
    location_parts: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # entry -> the Location it is at (ADR 0333).
    entity_locations: dict[uuid.UUID, uuid.UUID] = field(default_factory=dict)
    # entry -> the axes it is a frame on, and entry -> {axis: the frame it is on} (ADR 0369).
    frames: dict[uuid.UUID, list[str]] = field(default_factory=dict)
    entity_frames: dict[uuid.UUID, dict[str, uuid.UUID]] = field(default_factory=dict)
    # map -> {system, subject}, and (map, entry) -> {geometry, role, style, z} (ADR 0336).
    maps: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    map_placements: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = field(default_factory=dict)
    # connection -> {end_a, end_b, one_way}: the entries it joins, and one way or not (ADR 0363).
    connections: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # relationship -> {end_a, end_b, one_way}: the entries it ties, and one way or not (ADR 0399).
    relationships: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    # relationship -> the relationships it is stated to hold through, in order (ADR 0402).
    relationship_through: dict[uuid.UUID, list[uuid.UUID]] = field(default_factory=dict)
    # social web -> {layout, layout_seed, theme_hint, view, standing_stat, as_of_event} (ADR 0406);
    # (web, entry) -> {x, y}; and the (web, type) pairs it limits its edges to.
    social_webs: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    social_web_entries: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = field(
        default_factory=dict
    )
    social_web_types: set[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=set)
    # map -> its layers in order, each {information, calibration, opacity, reviewed}: `information`
    # an id as text, `reviewed` a hex fingerprint or none (ADR 0361).
    map_layers: dict[uuid.UUID, list[dict[str, Any]]] = field(default_factory=dict)
    clock_readings: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = field(default_factory=dict)
    clock_relationships: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = field(
        default_factory=dict
    )
    calendar_reckonings: dict[tuple[uuid.UUID, uuid.UUID], dict[str, Any]] = field(
        default_factory=dict
    )
    participant_entry_audiences: list[uuid.UUID] = field(default_factory=list)
    participant_information_audiences: list[uuid.UUID] = field(default_factory=list)
    entry_audiences: dict[uuid.UUID, bool] = field(default_factory=dict)
    entry_knowledge: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    fact_about: list[tuple[uuid.UUID, uuid.UUID]] = field(default_factory=list)
    # How a release of a public repository carries each repository it is built on (ADR 0431):
    # origin repository -> {inclusion, name, licence}, where `licence` is `{label, url}` or none.
    # Written only by the release builder, from the repository's copy records; a `Content` loaded
    # for any other purpose has none.
    sources: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)
    links: Links = field(default_factory=Links)

    def origin(self, kind: str, local_id: uuid.UUID) -> uuid.UUID:
        """A row's origin: where its copy link says it came from, or the row
        itself if it's this tenant's own."""
        origin: uuid.UUID = getattr(self.links, kind).get(local_id, local_id)
        return origin

    def own(self, kind: str, local_id: uuid.UUID) -> bool:
        """Whether a row is this tenant's own - not a copy, and not merged
        into from a copy (RFC 0024 amendment A8)."""
        return local_id not in getattr(self.links, kind)

    def feature_inactive(self, entity_id: uuid.UUID) -> bool:
        """Whether instances of the entry's Feature start switched off (ADR 0454)."""
        return self.feature_starts_inactive.get(
            entity_id, self.starts_inactive.get(entity_id, False)
        )


async def load_links(session: AsyncSession, tenant_id: uuid.UUID) -> Links:
    links = Links()
    for kind, model, local in (
        ("entity", RepositoryCopyLinkEntity, RepositoryCopyLinkEntity.entity_id),
        ("stat_group", RepositoryCopyLinkStatGroup, RepositoryCopyLinkStatGroup.stat_group_id),
        (
            "stat_definition",
            RepositoryCopyLinkStatDefinition,
            RepositoryCopyLinkStatDefinition.stat_definition_id,
        ),
        ("system", RepositoryCopyLinkSystem, RepositoryCopyLinkSystem.system_id),
        ("template", RepositoryCopyLinkTemplate, RepositoryCopyLinkTemplate.template_id),
    ):
        mode_col = getattr(model, "mode", None)
        columns = [local, model.source_id, model.source_tenant_id, model.snapshot]
        if mode_col is not None:
            columns.append(mode_col)
        # In the order of the source: the maps are read twice (a document and the rows) and are
        # compared in order (ADR 0214), which a scan of the table does not promise.
        stmt = select(*columns).where(model.tenant_id == tenant_id).order_by(model.source_id)
        for row in await session.execute(stmt):
            local_id, source_id, source_tenant, snapshot = row[0], row[1], row[2], row[3]
            links.origin_tenant[source_id] = source_tenant
            links.snapshots[source_id] = snapshot
            if local_id is None:
                links.deleted[kind].add(source_id)
                continue
            getattr(links, kind)[local_id] = source_id
            if mode_col is not None and row[4] == "merged":
                links.merged.add(source_id)
    links.copies = set(
        await session.scalars(
            select(RepositoryCopy.repository_tenant_id).where(RepositoryCopy.tenant_id == tenant_id)
        )
    )
    for source_tenant, child, parent in await session.execute(
        select(
            RepositoryCopyLinkAttachment.source_tenant_id,
            RepositoryCopyLinkAttachment.child_source_id,
            RepositoryCopyLinkAttachment.parent_source_id,
        ).where(RepositoryCopyLinkAttachment.tenant_id == tenant_id)
    ):
        links.attachments[source_tenant].add((child, parent))
    return links


async def _load_templates(session: AsyncSession, c: Content, t: uuid.UUID) -> None:
    """The tenant's templates with their slots, in the order written (ADR 0451)."""
    listed: dict[uuid.UUID, list[tuple[uuid.UUID, str | None]]] = defaultdict(list)
    for slot_id, stat_id, label in await session.execute(
        select(
            TemplateSlotStat.slot_id, TemplateSlotStat.stat_definition_id, TemplateSlotStat.label
        )
        .where(TemplateSlotStat.tenant_id == t)
        .order_by(TemplateSlotStat.slot_id, TemplateSlotStat.position)
    ):
        listed[slot_id].append((stat_id, label))
    left_out: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for slot_id, stat_id in await session.execute(
        select(TemplateSlotExclusion.slot_id, TemplateSlotExclusion.stat_definition_id)
        .where(TemplateSlotExclusion.tenant_id == t)
        .order_by(TemplateSlotExclusion.slot_id, TemplateSlotExclusion.stat_definition_id)
    ):
        left_out[slot_id].append(stat_id)
    slots: dict[uuid.UUID, list[dict[str, Any]]] = defaultdict(list)
    for slot in await session.scalars(
        select(TemplateSlot)
        .where(TemplateSlot.tenant_id == t)
        .order_by(TemplateSlot.template_id, TemplateSlot.position)
    ):
        slots[slot.template_id].append(
            {
                "kind": slot.kind,
                "label": slot.label,
                "group": slot.stat_group_id,
                "information_type": slot.information_type,
                "held_order": slot.held_order,
                "stats": listed[slot.id],
                "exclude": left_out[slot.id],
            }
        )
    for template in await session.scalars(
        select(Template).where(Template.tenant_id == t).order_by(Template.name, Template.id)
    ):
        c.templates[template.id] = {
            "name": template.name,
            "system": template.system_id,
            "kind": template.required_kind,
            "ancestor": template.required_ancestor_entry_id,
            "slots": slots[template.id],
        }


async def _load_grant_rules(session: AsyncSession, c: Content, t: uuid.UUID) -> None:
    """The tenant's grant rules with their conditions and options, and the prerequisites of its
    features, each in the order written (ADR 0455)."""
    conditions: dict[uuid.UUID, list[dict[str, Any]]] = defaultdict(list)
    for condition in await session.scalars(
        select(GrantRuleCondition)
        .where(GrantRuleCondition.tenant_id == t)
        .order_by(GrantRuleCondition.rule_id, GrantRuleCondition.position)
    ):
        conditions[condition.rule_id].append(
            {
                "subject": condition.subject,
                "stat": condition.stat_definition_id,
                "comparator": condition.comparator,
                "constant": condition.right_constant,
                "right_stat": condition.right_stat_definition_id,
            }
        )
    options: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for rule_id, option_id in await session.execute(
        select(GrantRuleOption.rule_id, GrantRuleOption.option_entry_id)
        .where(GrantRuleOption.tenant_id == t)
        .order_by(GrantRuleOption.rule_id, GrantRuleOption.position)
    ):
        options[rule_id].append(option_id)
    for rule in await session.scalars(
        select(GrantRule)
        .where(GrantRule.tenant_id == t)
        .order_by(GrantRule.entry_id, GrantRule.position, GrantRule.id)
    ):
        c.grant_rules[rule.id] = {
            "entry": rule.entry_id,
            "label": rule.label,
            "position": rule.position,
            "mode": rule.mode,
            "min": rule.min_count,
            "max": rule.max_count,
            "count_stat": rule.count_stat_definition_id,
            "category": rule.option_category_entry_id,
            "lasts": rule.lasts,
            "changeable": rule.changeable,
            "conditions": conditions[rule.id],
            "options": options[rule.id],
        }
    for prerequisite in await session.scalars(
        select(FeaturePrerequisite)
        .where(FeaturePrerequisite.tenant_id == t)
        .order_by(FeaturePrerequisite.feature_id, FeaturePrerequisite.position)
    ):
        c.prerequisites.setdefault(prerequisite.feature_id, []).append(
            {
                "stat": prerequisite.stat_definition_id,
                "comparator": prerequisite.comparator,
                "constant": prerequisite.right_constant,
                "right_stat": prerequisite.right_stat_definition_id,
            }
        )
    for record in await session.scalars(
        select(GrantRecord)
        .where(GrantRecord.tenant_id == t, GrantRecord.state == "active")
        .order_by(GrantRecord.created_at, GrantRecord.id)
    ):
        assert record.feature_instance_id is not None
        c.grant_records[record.id] = {
            "holder": record.holder_id,
            "rule": record.rule_id,
            "source": record.source_ref_id,
            "feature": record.feature_id,
            "instance": record.feature_instance_id,
        }


async def load_content(session: AsyncSession, tenant_id: uuid.UUID) -> Content:
    """Everything a repository can hold, for one tenant."""
    c = Content(tenant_id=tenant_id)
    t = tenant_id

    async def rows(*columns: Any, where: Any, order_by: tuple[Any, ...] = ()) -> Any:
        return (await session.execute(select(*columns).where(where).order_by(*order_by))).all()

    # By id: a load is the same whenever it is made (the heap order of a table moves when rows are
    # updated), so a release document and a later read of the same content agree on their order.
    for entity_id, name in await rows(
        Entity.id, Entity.name, where=Entity.tenant_id == t, order_by=(Entity.id,)
    ):
        c.entities[entity_id] = name
    # A scene appearance in a Session is play, like the Session; one without is content (ADR 0563).
    appearances = await rows(
        SceneAppearance.entity_id,
        SceneAppearance.scene_entity_id,
        SceneAppearance.session_entity_id,
        where=SceneAppearance.tenant_id == t,
        order_by=(SceneAppearance.entity_id,),
    )
    c.scene_appearances = {e: scene for e, scene, played_in in appearances if played_in is None}
    excluded = set(
        await session.scalars(select(StorySession.entity_id).where(StorySession.tenant_id == t))
    ) | {e for e, _, played_in in appearances if played_in is not None}
    for entity_id in excluded:
        c.entities.pop(entity_id, None)
    for field_name, source_column, target, sharing_column, tenant_column in [
        (
            "scene_facts",
            SceneFact.scene_entity_id,
            SceneFact.fact_entity_id,
            SceneFact.is_shared,
            SceneFact.tenant_id,
        ),
        (
            "scene_events",
            SceneEvent.scene_entity_id,
            SceneEvent.event_entity_id,
            SceneEvent.is_shared,
            SceneEvent.tenant_id,
        ),
        (
            "scene_beings",
            SceneBeing.scene_entity_id,
            SceneBeing.being_entity_id,
            SceneBeing.is_shared,
            SceneBeing.tenant_id,
        ),
    ]:
        setattr(
            c,
            field_name,
            {
                (source, dest): shared
                for source, dest, shared in await rows(
                    source_column, target, sharing_column, where=tenant_column == t
                )
            },
        )
    c.tellings = {
        e: {"scene": scene, "viewpoint": viewpoint, "shared": shared, "titled": titled}
        for e, scene, viewpoint, shared, titled in await rows(
            SceneTelling.entity_id,
            SceneTelling.scene_entity_id,
            SceneTelling.viewpoint_entity_id,
            SceneTelling.uses_scene_manuscript,
            SceneTelling.shows_title,
            where=SceneTelling.tenant_id == t,
        )
    }
    c.writing_biographies = {
        e for (e,) in await rows(WritingBiography.entity_id, where=WritingBiography.tenant_id == t)
    }
    # One read for the Editions and their numbers (ADR 0545).
    edition_rows = await rows(
        Edition.entity_id,
        Edition.book_entity_id,
        Edition.issue_number,
        where=Edition.tenant_id == t,
    )
    c.editions = {e: book for e, book, _ in edition_rows}
    c.edition_numbers = {e: number for e, _, number in edition_rows if number is not None}
    for entity_id in c.scene_appearances:
        c.kinds[entity_id].add("scene_appearance")
    c.manuscript_redirects = {
        source: {"destination": destination, "payload": payload, "child": child}
        for source, destination, payload, child in await rows(
            ManuscriptRedirect.source_id,
            ManuscriptRedirect.destination_id,
            ManuscriptRedirect.payload_id,
            ManuscriptRedirect.child_id,
            where=ManuscriptRedirect.tenant_id == t,
        )
    }
    c.manuscript_placements = {
        child: {"parent": parent, "before": before, "position": position}
        for child, parent, before, position in await rows(
            ManuscriptPlacement.child_entity_id,
            ManuscriptPlacement.parent_entity_id,
            ManuscriptPlacement.before_payload_id,
            ManuscriptPlacement.position,
            where=ManuscriptPlacement.tenant_id == t,
        )
    }
    c.manuscript_passages = {
        info: {"before": before, "position": position}
        for info, before, position in await rows(
            ManuscriptPassage.information_id,
            ManuscriptPassage.before_payload_id,
            ManuscriptPassage.position,
            where=ManuscriptPassage.tenant_id == t,
        )
    }
    c.manuscript_contents = {
        row.entity_id: row.settings
        for row in await session.scalars(
            select(ManuscriptContents).where(ManuscriptContents.tenant_id == tenant_id)
        )
    }
    c.manuscript_looks = dict(
        await rows(
            ManuscriptLook.entity_id, ManuscriptLook.look, where=ManuscriptLook.tenant_id == t
        )
    )
    for part, named, typed in await rows(
        ManuscriptByline.entity_id,
        ManuscriptByline.named_entity_id,
        ManuscriptByline.name,
        where=ManuscriptByline.tenant_id == t,
        order_by=(ManuscriptByline.entity_id, ManuscriptByline.position),
    ):
        c.manuscript_bylines.setdefault(part, []).append({"entity": named, "name": typed})
    c.manuscript_slots = dict(
        await rows(
            ManuscriptSlot.entity_id, ManuscriptSlot.slot, where=ManuscriptSlot.tenant_id == t
        )
    )
    c.manuscript_alternatives = dict(
        await rows(
            ManuscriptAlternatives.entity_id,
            ManuscriptAlternatives.chosen_entity_id,
            where=ManuscriptAlternatives.tenant_id == t,
        )
    )
    c.manuscript_numbering = dict(
        (row.entity_id, row.settings)
        for row in await session.scalars(
            select(ManuscriptNumbering).where(ManuscriptNumbering.tenant_id == tenant_id)
        )
    )
    c.carrier_coverage = {
        row_id: {
            "carrier": carrier,
            "entry": entry,
            "payload": payload,
            "before": before,
            "position": position,
        }
        for row_id, carrier, entry, payload, before, position in await rows(
            CarrierCoverage.id,
            CarrierCoverage.carrier_id,
            CarrierCoverage.target_entity_id,
            CarrierCoverage.target_payload_id,
            CarrierCoverage.before_payload_id,
            CarrierCoverage.position,
            where=CarrierCoverage.tenant_id == t,
        )
    }
    c.scenes = dict(await rows(Scene.entity_id, Scene.period_entity_id, where=Scene.tenant_id == t))
    for entity_id in c.scenes:
        c.kinds[entity_id].add("scene")
    for entity_id, public, inactive in await rows(
        Item.entity_id, Item.in_public_catalog, Item.starts_inactive, where=Item.tenant_id == t
    ):
        c.kinds[entity_id].add("item")
        c.in_public_catalog[entity_id] = public
        c.starts_inactive[entity_id] = inactive
    for entity_id, repeatable, inactive in await rows(
        Feature.entity_id,
        Feature.repeatable,
        Feature.starts_inactive,
        where=Feature.tenant_id == t,
    ):
        c.kinds[entity_id].add("feature")
        c.repeatable[entity_id] = repeatable
        if "item" in c.kinds[entity_id]:
            c.feature_starts_inactive[entity_id] = inactive
        else:
            c.starts_inactive[entity_id] = inactive
    for kind, model in (
        ("feature_instance", FeatureInstance),
        ("book", Book),
        ("carrier", Carrier),
        ("edition", Edition),
        ("chapter", Chapter),
        ("scene_telling", SceneTelling),
        ("item_instance", ItemInstance),
        ("being", Being),
        ("character", Character),
        ("fact", Fact),
        ("calendar", Calendar),
        ("clock", Clock),
        ("location", Location),
        ("map", Map),
        ("connection", Connection),
        ("relationship", Relationship),
        ("social_web", SocialWeb),
        ("calendar_period", CalendarPeriod),
        ("event", StoryEvent),
        ("observance", CalendarObservance),
    ):
        for (entity_id,) in await rows(model.entity_id, where=model.tenant_id == t):
            c.kinds[entity_id].add(kind)
    for entity_id, slug in await rows(
        EntitySlug.entity_id, EntitySlug.slug, where=EntitySlug.tenant_id == t
    ):
        c.slugs[entity_id] = slug
    # In each entry's own order (ADR 0266): a copy gives the parents the same places.
    c.prototypes = [
        (e, p)
        for e, p in (
            await session.execute(
                select(EntityPrototype.entity_id, EntityPrototype.prototype_id)
                .where(EntityPrototype.tenant_id == t)
                .order_by(
                    EntityPrototype.entity_id,
                    EntityPrototype.position,
                    EntityPrototype.prototype_id,
                )
            )
        ).all()
    ]
    for system_id, slug, system_name, root in await rows(
        System.id,
        System.slug,
        System.name,
        System.root_entry_id,
        where=System.tenant_id == t,
        order_by=(System.slug,),
    ):
        c.systems[system_id] = {"slug": slug, "name": system_name, "root": root}
    for group_id, name, priority, mandatory, group_role, group_system in await rows(
        StatGroup.id,
        StatGroup.name,
        StatGroup.priority,
        StatGroup.mandatory,
        StatGroup.role,
        StatGroup.system_id,
        where=StatGroup.tenant_id == t,
    ):
        c.groups[group_id] = {
            "name": name,
            "priority": priority,
            "mandatory": mandatory,
            "role": group_role,
            "system": group_system,
        }
    await _load_templates(session, c, t)
    await _load_grant_rules(session, c, t)
    for (
        def_id,
        name,
        value_type,
        group_id,
        unit,
        adjustable,
        pin,
        signed,
        position,
        max_hint,
        min_hint,
        resolved_hint,
        min_value,
        max_value,
        definition_role,
    ) in await rows(
        StatDefinition.id,
        StatDefinition.name,
        StatDefinition.value_type,
        StatDefinition.stat_group_id,
        StatDefinition.unit,
        StatDefinition.adjustable_in_play,
        StatDefinition.pin,
        StatDefinition.signed,
        StatDefinition.position,
        StatDefinition.max_hint_id,
        StatDefinition.min_hint_id,
        StatDefinition.resolved_hint_id,
        StatDefinition.min_value,
        StatDefinition.max_value,
        StatDefinition.role,
        where=StatDefinition.tenant_id == t,
    ):
        c.definitions[def_id] = {
            "name": name,
            "value_type": value_type,
            "group": group_id,
            "role": definition_role,
            "unit": unit,
            "adjustable_in_play": adjustable,
            "pin": pin,
            "signed": signed,
            "position": position,
            "min_value": min_value,
            "max_value": max_value,
            "hints": {
                "max_hint": max_hint,
                "min_hint": min_hint,
                "resolved_hint": resolved_hint,
            },
        }
    for def_id, value, sort_order in await rows(
        StatDefinitionEnumValue.stat_definition_id,
        StatDefinitionEnumValue.value,
        StatDefinitionEnumValue.sort_order,
        where=StatDefinitionEnumValue.tenant_id == t,
    ):
        c.enum_values[def_id].append((value, sort_order))
    c.entity_groups = [
        (e, g)
        for e, g in await rows(
            EntityStatGroup.entity_id,
            EntityStatGroup.stat_group_id,
            where=EntityStatGroup.tenant_id == t,
        )
    ]
    for e, d, vi, vt, vf, vb, dc, ds, dm, dn in await rows(
        EntityStat.entity_id,
        EntityStat.stat_definition_id,
        EntityStat.value_int,
        EntityStat.value_text,
        EntityStat.value_float,
        EntityStat.value_bool,
        EntityStat.dice_count,
        EntityStat.dice_sides,
        EntityStat.dice_drop_mode,
        EntityStat.dice_drop_count,
        where=EntityStat.tenant_id == t,
    ):
        c.stats[(e, d)] = StatValue(vi, vt, vf, vb, dc, ds, dm, dn)
    linear = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatLinear).where(ComputedStatLinear.tenant_id == t)
            )
        )
    }
    comparison = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatComparison).where(ComputedStatComparison.tenant_id == t)
            )
        )
    }
    sums = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(select(ComputedStatSum).where(ComputedStatSum.tenant_id == t))
        )
    }
    terms: dict[tuple[uuid.UUID, uuid.UUID], list[tuple[uuid.UUID, Decimal]]] = defaultdict(list)
    for term in await session.scalars(
        select(ComputedStatSumTerm)
        .where(ComputedStatSumTerm.tenant_id == t)
        .order_by(ComputedStatSumTerm.position)
    ):
        terms[(term.entity_id, term.stat_definition_id)].append(
            (term.source_stat_definition_id, term.coefficient)
        )
    contained = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatContents).where(ComputedStatContents.tenant_id == t)
            )
        )
    }
    built_dice = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(select(ComputedStatDice).where(ComputedStatDice.tenant_id == t))
        )
    }
    dice_values = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatDiceValue).where(ComputedStatDiceValue.tenant_id == t)
            )
        )
    }
    extrema = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatExtremum).where(ComputedStatExtremum.tenant_id == t)
            )
        )
    }
    operands: dict[tuple[uuid.UUID, uuid.UUID], list[tuple[uuid.UUID | None, Decimal | None]]] = (
        defaultdict(list)
    )
    for operand in await session.scalars(
        select(ComputedStatExtremumInput)
        .where(ComputedStatExtremumInput.tenant_id == t)
        .order_by(ComputedStatExtremumInput.position)
    ):
        operands[(operand.entity_id, operand.stat_definition_id)].append(
            (operand.source_stat_definition_id, operand.constant)
        )
    products = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatProduct).where(ComputedStatProduct.tenant_id == t)
            )
        )
    }
    factors: dict[tuple[uuid.UUID, uuid.UUID], list[tuple[uuid.UUID | None, Decimal | None]]] = (
        defaultdict(list)
    )
    for factor in await session.scalars(
        select(ComputedStatProductFactor)
        .where(ComputedStatProductFactor.tenant_id == t)
        .order_by(ComputedStatProductFactor.position)
    ):
        factors[(factor.entity_id, factor.stat_definition_id)].append(
            (factor.source_stat_definition_id, None)
        )
    ratios = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(select(ComputedStatRatio).where(ComputedStatRatio.tenant_id == t))
        )
    }
    selects = {
        (row.entity_id, row.stat_definition_id): row
        for row in (
            await session.scalars(
                select(ComputedStatSelect).where(ComputedStatSelect.tenant_id == t)
            )
        )
    }
    select_steps: dict[tuple[uuid.UUID, uuid.UUID], list[SelectStepData]] = defaultdict(list)
    for step in await session.scalars(
        select(ComputedStatSelectStep)
        .where(ComputedStatSelectStep.tenant_id == t)
        .order_by(ComputedStatSelectStep.position)
    ):
        select_steps[(step.entity_id, step.stat_definition_id)].append(
            SelectStepData(
                threshold=step.threshold,
                match_value=step.match_value,
                result=SelectResultData(
                    number=step.result_number,
                    text=step.result_text,
                    flag=step.result_bool,
                    stat=step.result_stat_definition_id,
                ),
            )
        )
    for e, d in await rows(
        ComputedStat.entity_id, ComputedStat.stat_definition_id, where=ComputedStat.tenant_id == t
    ):
        if (e, d) in selects:
            chosen = selects[(e, d)]
            otherwise = SelectResultData(
                number=chosen.otherwise_number,
                text=chosen.otherwise_text,
                flag=chosen.otherwise_bool,
                stat=chosen.otherwise_stat_definition_id,
            )
            c.formulas[(e, d)] = Formula(
                kind="select",
                source=chosen.source_stat_definition_id,
                select_mode=chosen.mode,
                steps=select_steps[(e, d)],
                otherwise=otherwise
                if any(
                    v is not None
                    for v in (otherwise.number, otherwise.text, otherwise.flag, otherwise.stat)
                )
                else None,
            )
        elif (e, d) in products:
            product = products[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="product",
                multiplier=product.multiplier,
                offset=product.offset,
                round_mode=product.round_mode,
                operands=factors[(e, d)],
            )
        elif (e, d) in ratios:
            ratio = ratios[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="ratio",
                left=ratio.numerator_stat_definition_id,
                right=ratio.denominator_stat_definition_id,
                right_constant=ratio.denominator_constant,
                multiplier=ratio.multiplier,
                offset=ratio.offset,
                round_mode=ratio.round_mode,
            )
        elif (e, d) in extrema:
            c.formulas[(e, d)] = Formula(
                kind=extrema[(e, d)].pick,
                round_mode=extrema[(e, d)].round_mode,
                operands=operands[(e, d)],
            )
        elif (e, d) in built_dice:
            built = built_dice[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="dice",
                count=built.count_stat_definition_id,
                count_constant=built.count_constant,
                sides=built.sides_stat_definition_id,
                sides_constant=built.sides_constant,
            )
        elif (e, d) in dice_values:
            reading = dice_values[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="dice_value",
                source=reading.source_stat_definition_id,
                read_as=reading.read_as,
                round_mode=reading.round_mode,
            )
        elif (e, d) in linear:
            lin = linear[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="linear",
                source=lin.source_stat_definition_id,
                multiplier=lin.multiplier,
                offset=lin.offset,
                round_mode=lin.round_mode,
            )
        elif (e, d) in comparison:
            cmp = comparison[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="comparison",
                left=cmp.left_stat_definition_id,
                comparator=cmp.comparator,
                right=cmp.right_stat_definition_id,
                right_constant=cmp.right_constant,
                true_value=cmp.true_value,
                false_value=cmp.false_value,
            )
        elif (e, d) in contained:
            held = contained[(e, d)]
            c.formulas[(e, d)] = Formula(
                kind="contents",
                source=held.source_stat_definition_id,
                aggregate=held.aggregate,
                only_active=held.only_active,
                only_kind=held.only_kind,
                where=held.where_stat_definition_id,
                if_none=held.if_none,
            )
        elif (e, d) in sums:
            c.formulas[(e, d)] = Formula(
                kind="sum",
                offset=sums[(e, d)].offset,
                round_mode=sums[(e, d)].round_mode,
                terms=terms[(e, d)],
            )
    for child, parent, quantity in await rows(
        Containment.child_entity_id,
        Containment.parent_entity_id,
        Containment.quantity,
        where=Containment.tenant_id == t,
    ):
        c.containment[child] = (parent, quantity)
    for owned, owner in await rows(
        Ownership.owned_entity_id, Ownership.owner_character_id, where=Ownership.tenant_id == t
    ):
        c.ownership[owned] = owner
    c.group_members = [
        (g, m)
        for g, m in await rows(
            GroupMember.group_entity_id,
            GroupMember.character_entity_id,
            where=GroupMember.tenant_id == t,
        )
    ]
    for info_id, entity_id, title, type_, is_public, order, epistemic_kind in await rows(
        Information.id,
        Information.entity_id,
        Information.title,
        Information.type,
        Information.is_public,
        Information.order,
        Information.epistemic_kind,
        where=Information.tenant_id == t,
    ):
        c.information[info_id] = InformationData(
            entity_id, title, type_, is_public, order, epistemic_kind
        )
    payload_rows = await rows(
        Payload.id, Payload.information_id, Payload.order, where=Payload.tenant_id == t
    )
    kinds_by_payload: dict[uuid.UUID, tuple[str, dict[str, Any]]] = {}
    for pid, locale, content in await rows(
        PayloadDescription.payload_id,
        PayloadDescription.locale,
        PayloadDescription.content,
        where=PayloadDescription.tenant_id == t,
    ):
        kinds_by_payload[pid] = ("description", {"locale": locale, "content": content})
    for pid, value in await rows(
        PayloadNumber.payload_id, PayloadNumber.value, where=PayloadNumber.tenant_id == t
    ):
        kinds_by_payload[pid] = ("number", {"value": value})
    for pid, data, file_type in await rows(
        PayloadPicture.payload_id,
        PayloadPicture.data,
        PayloadPicture.file_type,
        where=PayloadPicture.tenant_id == t,
    ):
        kinds_by_payload[pid] = ("picture", {"data": data, "file_type": file_type})
    for pid, data, filename, file_type in await rows(
        PayloadDocument.payload_id,
        PayloadDocument.data,
        PayloadDocument.filename,
        PayloadDocument.file_type,
        where=PayloadDocument.tenant_id == t,
    ):
        kinds_by_payload[pid] = (
            "document",
            {"data": data, "filename": filename, "file_type": file_type},
        )
    for pid, info_id, order in payload_rows:
        if pid in kinds_by_payload:
            kind, fields = kinds_by_payload[pid]
            c.payloads[pid] = PayloadData(info_id, order, kind, fields)
    c.calendar_periods = {
        p.entity_id: {
            "calendar": p.calendar_entity_id,
            "year": p.year,
            "segment": p.segment,
            "day": p.day,
            "parent": p.parent_entity_id,
        }
        for p in await session.scalars(select(CalendarPeriod).where(CalendarPeriod.tenant_id == t))
    }
    c.event_learning = [
        (e, b, i)
        for e, b, i in await rows(
            EventLearning.event_entity_id,
            EventLearning.being_entity_id,
            EventLearning.information_id,
            where=EventLearning.tenant_id == t,
        )
    ]
    c.event_participants = [
        (e, b)
        for e, b in await rows(
            EventParticipant.event_entity_id,
            EventParticipant.being_entity_id,
            where=EventParticipant.tenant_id == t,
        )
    ]
    c.lived_before = [
        (b, a, z, shared)
        for b, a, z, shared in await rows(
            LivedBefore.being_entity_id,
            LivedBefore.from_event_id,
            LivedBefore.to_event_id,
            LivedBefore.is_shared,
            where=LivedBefore.tenant_id == t,
        )
    ]
    c.shared_event_relationships = [
        (source, target, kind)
        for source, target, kind in await rows(
            EventRelationship.from_event_id,
            EventRelationship.to_event_id,
            EventRelationship.kind,
            where=(EventRelationship.tenant_id == t) & EventRelationship.is_shared.is_(True),
        )
    ]
    c.event_relationships = [
        (source, target, kind)
        for source, target, kind in await rows(
            EventRelationship.from_event_id,
            EventRelationship.to_event_id,
            EventRelationship.kind,
            where=EventRelationship.tenant_id == t,
        )
    ]
    c.entry_dates = [
        (entity_id, period_id)
        for entity_id, period_id in await rows(
            EntryCalendarPeriod.entity_id,
            EntryCalendarPeriod.period_entity_id,
            where=EntryCalendarPeriod.tenant_id == t,
        )
    ]
    c.observances = {
        entity_id: {"calendar": calendar_id, "rule": rule}
        for entity_id, calendar_id, rule in await rows(
            CalendarObservance.entity_id,
            CalendarObservance.calendar_entity_id,
            CalendarObservance.rule,
            where=CalendarObservance.tenant_id == t,
        )
    }
    c.calendars = dict(
        await rows(Calendar.entity_id, Calendar.definition, where=Calendar.tenant_id == t)
    )
    c.clocks = dict(await rows(Clock.entity_id, Clock.ticking, where=Clock.tenant_id == t))
    c.maps = {
        entity: {"system": system, "subject": subject, "theme": theme, "view": view}
        for entity, system, subject, theme, view in await rows(
            Map.entity_id,
            Map.system,
            Map.subject_entity_id,
            Map.theme_hint,
            Map.view,
            where=Map.tenant_id == t,
        )
    }
    c.map_placements = {
        (drawn_on, entry): {"geometry": geometry, "role": role, "style": style, "z": z}
        for drawn_on, entry, geometry, role, style, z in await rows(
            MapPlacement.map_entity_id,
            MapPlacement.entry_entity_id,
            MapPlacement.geometry,
            MapPlacement.role,
            MapPlacement.style,
            MapPlacement.z,
            where=MapPlacement.tenant_id == t,
        )
    }
    c.connections = {
        entity: {"end_a": end_a, "end_b": end_b, "one_way": one_way}
        for entity, end_a, end_b, one_way in await rows(
            Connection.entity_id,
            Connection.end_a,
            Connection.end_b,
            Connection.one_way,
            where=Connection.tenant_id == t,
        )
    }
    c.relationships = {
        entity: {
            "end_a": end_a,
            "end_b": end_b,
            "one_way": one_way,
            "starts_at": starts_at,
            "ends_at": ends_at,
        }
        for entity, end_a, end_b, one_way, starts_at, ends_at in await rows(
            Relationship.entity_id,
            Relationship.end_a,
            Relationship.end_b,
            Relationship.one_way,
            Relationship.starts_at,
            Relationship.ends_at,
            where=Relationship.tenant_id == t,
        )
    }
    c.social_webs = {
        entity: {
            "layout": layout,
            "layout_seed": seed,
            "theme_hint": theme_hint,
            "view": view,
            "standing_stat": standing_stat,
            "as_of_event": as_of_event,
        }
        for entity, layout, seed, theme_hint, view, standing_stat, as_of_event in await rows(
            SocialWeb.entity_id,
            SocialWeb.layout,
            SocialWeb.layout_seed,
            SocialWeb.theme_hint,
            SocialWeb.view,
            SocialWeb.standing_stat_id,
            SocialWeb.as_of_event,
            where=SocialWeb.tenant_id == t,
        )
    }
    c.social_web_entries = {
        (web, entry): {"x": x, "y": y}
        for web, entry, x, y in await rows(
            SocialWebEntry.web_entity_id,
            SocialWebEntry.entry_entity_id,
            SocialWebEntry.x,
            SocialWebEntry.y,
            where=SocialWebEntry.tenant_id == t,
        )
    }
    c.social_web_types = {
        (web, kind)
        for web, kind in await rows(
            SocialWebType.web_entity_id,
            SocialWebType.type_entity_id,
            where=SocialWebType.tenant_id == t,
        )
    }
    for held, via in await rows(
        RelationshipThrough.relationship_entity_id,
        RelationshipThrough.via_entity_id,
        where=RelationshipThrough.tenant_id == t,
        order_by=(RelationshipThrough.relationship_entity_id, RelationshipThrough.step),
    ):
        c.relationship_through.setdefault(held, []).append(via)
    for drawn_on, _position, info, calibration, opacity, reviewed in await rows(
        MapLayer.map_entity_id,
        MapLayer.position,
        MapLayer.information_id,
        MapLayer.calibration,
        MapLayer.opacity,
        MapLayer.reviewed_sha256,
        where=MapLayer.tenant_id == t,
        order_by=(MapLayer.map_entity_id, MapLayer.position),
    ):
        c.map_layers.setdefault(drawn_on, []).append(
            {
                "information": str(info),
                "calibration": calibration,
                "opacity": opacity,
                "reviewed": None if reviewed is None else bytes(reviewed).hex(),
            }
        )
    c.entity_locations = dict(
        await rows(
            EntityLocation.entity_id,
            EntityLocation.location_entity_id,
            where=EntityLocation.tenant_id == t,
        )
    )
    for entry, axis in await rows(Frame.entity_id, Frame.axis, where=Frame.tenant_id == t):
        c.frames.setdefault(entry, []).append(axis)
    for axes in c.frames.values():
        axes.sort()
    for entry, axis, frame in await rows(
        EntityFrame.entity_id,
        EntityFrame.axis,
        EntityFrame.frame_entity_id,
        where=EntityFrame.tenant_id == t,
    ):
        c.entity_frames.setdefault(entry, {})[axis] = frame
    c.location_parts = {
        child: {"parent": parent, "ordinal": None if ordinal is None else str(ordinal)}
        for child, parent, ordinal in await rows(
            LocationPart.child_entity_id,
            LocationPart.parent_entity_id,
            LocationPart.level_ordinal,
            where=LocationPart.tenant_id == t,
        )
    }
    clock_sources: list[tuple[type[EventClockReading] | type[CalendarReckoning], str, Any]] = [
        (EventClockReading, "clock_readings", EventClockReading.event_entity_id),
        (CalendarReckoning, "calendar_reckonings", CalendarReckoning.calendar_entity_id),
    ]
    for clock_model, field_name, source in clock_sources:
        setattr(
            c,
            field_name,
            {
                (e, k): {"data": data, "is_shared": shared}
                for e, k, data, shared in await rows(
                    source,
                    clock_model.clock_entity_id,
                    clock_model.data,
                    clock_model.is_shared,
                    where=clock_model.tenant_id == t,
                )
            },
        )
    c.clock_relationships = {
        (first, second): {"data": data, "is_shared": shared}
        for first, second, data, shared in await rows(
            ClockRelationship.clock_entity_id,
            ClockRelationship.reference_clock_entity_id,
            ClockRelationship.data,
            ClockRelationship.is_shared,
            where=ClockRelationship.tenant_id == t,
        )
    }
    c.entry_audiences = dict(
        await rows(
            EntityAudience.entity_id, EntityAudience.is_public, where=EntityAudience.tenant_id == t
        )
    )
    c.participant_entry_audiences = [
        e
        for (e,) in await rows(
            EntityAudience.entity_id,
            where=(EntityAudience.tenant_id == t)
            & EntityAudience.shared_with_participants.is_(True),
        )
    ]
    c.participant_information_audiences = [
        i
        for (i,) in await rows(
            Information.id,
            where=(Information.tenant_id == t) & Information.shared_with_participants.is_(True),
        )
    ]
    c.entry_knowledge = [
        (e, k)
        for e, k in await rows(
            EntityKnowledge.entity_id,
            EntityKnowledge.knower_entity_id,
            where=(EntityKnowledge.tenant_id == t) & EntityKnowledge.knower_entity_id.is_not(None),
        )
    ]
    c.fact_about = [
        (f, subject)
        for f, subject in await rows(
            FactAbout.fact_entity_id, FactAbout.subject_entity_id, where=FactAbout.tenant_id == t
        )
    ]
    knowledge_rows = await rows(
        Knowledge.information_id,
        Knowledge.knower_entity_id,
        Knowledge.confidence,
        where=(Knowledge.tenant_id == t) & Knowledge.knower_entity_id.is_not(None),
    )
    c.knowledge = [(info_id, knower) for info_id, knower, _ in knowledge_rows]
    c.knowledge_confidence = {
        (info_id, knower): confidence
        for info_id, knower, confidence in knowledge_rows
        if confidence is not None
    }
    c.information_verdicts = {
        v: VerdictData(claim, evidence, verdict, supersedes)
        for v, claim, evidence, verdict, supersedes in await rows(
            InformationVerdict.id,
            InformationVerdict.claim_information_id,
            InformationVerdict.evidence_information_id,
            InformationVerdict.verdict,
            InformationVerdict.supersedes_verdict_id,
            where=InformationVerdict.tenant_id == t,
            order_by=(InformationVerdict.id,),
        )
    }
    c.information_derivations = [
        (a, b)
        for a, b in await rows(
            InformationDerivation.from_information_id,
            InformationDerivation.to_information_id,
            where=InformationDerivation.tenant_id == t,
            order_by=(InformationDerivation.id,),
        )
    ]
    c.links = await load_links(session, t)
    excluded_information = {i for i, info in c.information.items() if info.entity_id in excluded}
    for i in excluded_information:
        del c.information[i]
    c.payloads = {
        i: p for i, p in c.payloads.items() if p.information_id not in excluded_information
    }
    c.knowledge = [
        (i, k) for i, k in c.knowledge if i not in excluded_information and k not in excluded
    ]
    c.knowledge_confidence = {
        (i, k): v
        for (i, k), v in c.knowledge_confidence.items()
        if i not in excluded_information and k not in excluded
    }
    c.information_verdicts = verdicts_without(c.information_verdicts, excluded_information)
    c.information_derivations = [
        (a, b)
        for a, b in c.information_derivations
        if a not in excluded_information and b not in excluded_information
    ]
    c.slugs = {e: slug for e, slug in c.slugs.items() if e not in excluded}
    c.entry_audiences = {e: public for e, public in c.entry_audiences.items() if e not in excluded}
    c.entry_knowledge = [
        (e, k) for e, k in c.entry_knowledge if e not in excluded and k not in excluded
    ]
    c.entry_dates = [(e, p) for e, p in c.entry_dates if e not in excluded]
    c.prototypes = [(e, p) for e, p in c.prototypes if e not in excluded and p not in excluded]
    c.entity_groups = [(e, g) for e, g in c.entity_groups if e not in excluded]
    c.stats = {(e, d): value for (e, d), value in c.stats.items() if e not in excluded}
    c.formulas = {(e, d): value for (e, d), value in c.formulas.items() if e not in excluded}
    c.fact_about = [(f, e) for f, e in c.fact_about if e not in excluded]
    c.event_learning = [(e, b, i) for e, b, i in c.event_learning if i not in excluded_information]
    c.participant_information_audiences = [
        i for i in c.participant_information_audiences if i not in excluded_information
    ]
    c.participant_entry_audiences = [e for e in c.participant_entry_audiences if e not in excluded]
    return c


# --- Attachments (ADR 0172) --------------------------------------------------


@dataclass(frozen=True)
class Attachment:
    """A parent a repository added to an entity it holds a copy of. `child` and
    `parent` are the repository's own ids for the two entities; the `_source_id`s
    are their origins, which is how any tenant that copies the repository finds its
    own rows for them (ADR 0120)."""

    child: uuid.UUID
    parent: uuid.UUID
    child_source_id: uuid.UUID
    parent_source_id: uuid.UUID

    @property
    def pair(self) -> tuple[uuid.UUID, uuid.UUID]:
        return (self.child_source_id, self.parent_source_id)


def attachments_of(content: Content) -> list[Attachment]:
    """The attachments of a tenant that holds copies: every parent one of its
    copied entities has now that the copy link's snapshot, taken when it was
    copied or last synced, does not list. The snapshot names parents by origin, so
    whose edge it is needs no guessing: what arrived with the copy is in it, and
    what is beyond it was added here. A parent removed from a copy is no
    attachment, and an entity of the tenant's own has parents, not attachments."""
    found: list[Attachment] = []
    for child, parent in content.prototypes:
        if content.own("entity", child):
            continue
        child_source = content.origin("entity", child)
        parent_source = content.origin("entity", parent)
        listed = content.links.snapshots.get(child_source, {}).get("prototypes", [])
        if str(parent_source) not in listed:
            found.append(Attachment(child, parent, child_source, parent_source))
    return sorted(found, key=lambda a: (str(a.child_source_id), str(a.parent_source_id)))


async def load_attachment_content(session: AsyncSession, tenant_id: uuid.UUID) -> Content:
    """The part of a tenant's content `attachments_of` reads - entity names, prototype
    edges and copy links - without the stats and payloads `load_content` would bring."""
    c = Content(tenant_id=tenant_id)
    for entity_id, name in await session.execute(
        select(Entity.id, Entity.name).where(Entity.tenant_id == tenant_id)
    ):
        c.entities[entity_id] = name
    for entity_id, prototype_id in await session.execute(
        select(EntityPrototype.entity_id, EntityPrototype.prototype_id).where(
            EntityPrototype.tenant_id == tenant_id
        )
    ):
        c.prototypes.append((entity_id, prototype_id))
    c.links = await load_links(session, tenant_id)
    return c


# --- Snapshots ---------------------------------------------------------------

# Maps one of a tenant's ids to how a snapshot names it: its origin id, or
# for a row with no origin elsewhere (the tenant's own, uncopied), a marker
# that can never equal an origin.
Namer = Callable[[str, uuid.UUID], str]


def origin_namer(content: Content) -> Namer:
    """For a repository's own content: every row is named by its origin."""
    return lambda kind, local_id: str(content.origin(kind, local_id))


def _formula_json(formula: Formula, name: Namer) -> dict[str, Any]:
    if formula.kind == "linear":
        assert formula.source is not None
        return {
            "kind": "linear",
            "source": name("stat_definition", formula.source),
            "multiplier": str(formula.multiplier),
            "offset": str(formula.offset),
            "round_mode": formula.round_mode,
        }
    if formula.kind == "dice":
        return {
            "kind": "dice",
            "count": None if formula.count is None else name("stat_definition", formula.count),
            "count_constant": formula.count_constant,
            "sides": None if formula.sides is None else name("stat_definition", formula.sides),
            "sides_constant": formula.sides_constant,
        }
    if formula.kind == "dice_value":
        assert formula.source is not None
        return {
            "kind": "dice_value",
            "source": name("stat_definition", formula.source),
            "as": formula.read_as,
            "round_mode": formula.round_mode,
        }
    if formula.kind == "select":
        assert formula.source is not None and formula.steps is not None

        def result_json(result: SelectResultData) -> dict[str, Any]:
            return {
                "number": None if result.number is None else str(result.number),
                "text": result.text,
                "flag": result.flag,
                "stat": None if result.stat is None else name("stat_definition", result.stat),
            }

        return {
            "kind": "select",
            "source": name("stat_definition", formula.source),
            "mode": formula.select_mode,
            "steps": [
                {
                    "from": None if step.threshold is None else str(step.threshold),
                    "value": step.match_value,
                    "result": result_json(step.result),
                }
                for step in formula.steps
            ],
            "otherwise": None if formula.otherwise is None else result_json(formula.otherwise),
        }
    if formula.kind == "product":
        assert formula.operands is not None
        return {
            "kind": "product",
            "factors": [name("stat_definition", stat) for stat, _ in formula.operands if stat],
            "multiplier": str(formula.multiplier),
            "offset": str(formula.offset),
            "round_mode": formula.round_mode,
        }
    if formula.kind == "ratio":
        assert formula.left is not None
        return {
            "kind": "ratio",
            "numerator": name("stat_definition", formula.left),
            "denominator": name("stat_definition", formula.right) if formula.right else None,
            "denominator_constant": (
                str(formula.right_constant) if formula.right_constant is not None else None
            ),
            "multiplier": str(formula.multiplier),
            "offset": str(formula.offset),
            "round_mode": formula.round_mode,
        }
    if formula.kind in ("min", "max"):
        assert formula.operands is not None
        return {
            "kind": formula.kind,
            "inputs": [
                {
                    "source": None if stat is None else name("stat_definition", stat),
                    "constant": None if constant is None else str(constant),
                }
                for stat, constant in formula.operands
            ],
            "round_mode": formula.round_mode,
        }
    if formula.kind == "contents":
        # Only what is not the default is said, so the snapshot of a contents formula that sums
        # everything is what it was before ADR 0447 and no update is proposed for it.
        contents: dict[str, Any] = {
            "kind": "contents",
            "source": None if formula.source is None else name("stat_definition", formula.source),
        }
        if formula.aggregate not in (None, "sum"):
            contents["aggregate"] = formula.aggregate
        if formula.only_active:
            contents["only_active"] = True
        if formula.only_kind is not None:
            contents["only_kind"] = formula.only_kind
        if formula.where is not None:
            contents["where"] = name("stat_definition", formula.where)
        if formula.if_none is not None:
            contents["if_none"] = str(formula.if_none)
        return contents
    if formula.kind == "sum":
        assert formula.terms is not None
        return {
            "kind": "sum",
            "terms": [
                {"source": name("stat_definition", source), "coefficient": str(coefficient)}
                for source, coefficient in formula.terms
            ],
            "offset": str(formula.offset),
            "round_mode": formula.round_mode,
        }
    assert formula.left is not None
    return {
        "kind": "comparison",
        "left": name("stat_definition", formula.left),
        "comparator": formula.comparator,
        "right": name("stat_definition", formula.right) if formula.right else None,
        "right_constant": (
            str(formula.right_constant) if formula.right_constant is not None else None
        ),
        "true_value": formula.true_value,
        "false_value": formula.false_value,
    }


@dataclass
class EntityIndex:
    """Per-entity lookups over a Content, built once for many snapshots."""

    prototypes: dict[uuid.UUID, list[uuid.UUID]]
    groups: dict[uuid.UUID, list[uuid.UUID]]
    stats: dict[uuid.UUID, dict[uuid.UUID, StatValue]]
    formulas: dict[uuid.UUID, dict[uuid.UUID, Formula]]
    clock_records: dict[uuid.UUID, list[tuple[str, uuid.UUID, dict[str, Any]]]]
    # The grant rules of each source entry, in their order (ADR 0455).
    rules: dict[uuid.UUID, list[dict[str, Any]]]


def index_entities(content: Content) -> EntityIndex:
    index = EntityIndex(
        defaultdict(list),
        defaultdict(list),
        defaultdict(dict),
        defaultdict(dict),
        defaultdict(list),
        defaultdict(list),
    )
    for rule in sorted(
        content.grant_rules.values(), key=lambda r: (str(r["entry"]), r["position"])
    ):
        index.rules[rule["entry"]].append(rule)
    for e, p in content.prototypes:
        index.prototypes[e].append(p)
    for e, g in content.entity_groups:
        index.groups[e].append(g)
    for (e, d), value in content.stats.items():
        index.stats[e][d] = value
    for (e, d), formula in content.formulas.items():
        index.formulas[e][d] = formula
    for field_name in ("clock_readings", "calendar_reckonings"):
        for (source, clock), clock_value in getattr(content, field_name).items():
            index.clock_records[source].append((field_name, clock, clock_value))
    from lorenzo_api.clock_conversion import RelationDefinition

    for (first, second), clock_value in content.clock_relationships.items():
        definition = RelationDefinition.model_validate(clock_value["data"])
        index.clock_records[first].append(("clock_relationships", second, clock_value))
        index.clock_records[second].append(
            (
                "clock_relationships",
                first,
                {"data": definition.inverse().model_dump(), "is_shared": clock_value["is_shared"]},
            )
        )
    return index


def _comparison_json(record: dict[str, Any], name: Namer) -> dict[str, Any]:
    """A comparison of a rule or a prerequisite as a snapshot says it: its stats by name, its
    constant as the text of the number."""
    return {
        "stat": name("stat_definition", record["stat"]),
        "comparator": record["comparator"],
        "constant": None if record["constant"] is None else str(record["constant"]),
        "right_stat": (
            None if record["right_stat"] is None else name("stat_definition", record["right_stat"])
        ),
    }


def _rule_json(rule: dict[str, Any], name: Namer) -> dict[str, Any]:
    """A grant rule as a snapshot says it, in the order its conditions and options were written
    (ADR 0455): by name, so the source's copy and the repository's compare."""
    return {
        "label": rule["label"],
        "mode": rule["mode"],
        "min": rule["min"],
        "max": rule["max"],
        "count_stat": (
            None if rule["count_stat"] is None else name("stat_definition", rule["count_stat"])
        ),
        "category": None if rule["category"] is None else name("entity", rule["category"]),
        "lasts": rule["lasts"],
        "changeable": rule["changeable"],
        "conditions": [
            {**_comparison_json(c, name), "subject": c["subject"]} for c in rule["conditions"]
        ],
        "options": [name("entity", option) for option in rule["options"]],
    }


# What each structural kind rests on, as its snapshot key (the 2026-12-14 addenda of ADR 0560 and
# ADR 0563). Snapshots and released rows made before these keys lack them: an update reads a missing
# one, on an entry that already had the kind, as unknown and offers no change, and a released row
# hashed without them is still released (`repository_digest.Row.legacy`).
PARENT_KEYS: dict[str, str] = {
    "calendar_period": "calendar_period",
    "observance_calendar": "observance",
    "edition_book": "edition",
    "scene_telling_scene": "scene_telling",
    "scene_appearance_scene": "scene_appearance",
}


def entity_snapshot(
    content: Content, index: EntityIndex, entity_id: uuid.UUID, name: Namer
) -> dict[str, Any]:
    """What a copy link records for an entity (ADR 0119/0121)."""
    clock_fields: dict[str, Any] = {}
    for field_name, clock_id, value in index.clock_records.get(entity_id, []):
        clock_fields.setdefault(field_name, []).append({"clock": name("entity", clock_id), **value})
    for records in clock_fields.values():
        records.sort(key=lambda record: record["clock"])
    return {
        **clock_fields,
        **({"clock_ticking": content.clocks[entity_id]} if entity_id in content.clocks else {}),
        **(
            {
                "map_system": content.maps[entity_id]["system"],
                "map_theme": content.maps[entity_id]["theme"],
                "map_view": content.maps[entity_id]["view"],
                "map_subject": None
                if content.maps[entity_id]["subject"] is None
                else name("entity", content.maps[entity_id]["subject"]),
                "placements": {
                    name("entity", entry): record
                    for (drawn_on, entry), record in sorted(
                        content.map_placements.items(), key=lambda item: str(item[0])
                    )
                    if drawn_on == entity_id
                },
            }
            if entity_id in content.maps
            else {}
        ),
        **(
            {
                "connection": {
                    "end_a": name("entity", content.connections[entity_id]["end_a"]),
                    "end_b": name("entity", content.connections[entity_id]["end_b"]),
                    "one_way": bool(content.connections[entity_id]["one_way"]),
                }
            }
            if entity_id in content.connections
            else {}
        ),
        **(
            {
                "relationship": {
                    "end_a": name("entity", content.relationships[entity_id]["end_a"]),
                    "end_b": name("entity", content.relationships[entity_id]["end_b"]),
                    "one_way": bool(content.relationships[entity_id]["one_way"]),
                    "starts_at": (
                        name("entity", content.relationships[entity_id]["starts_at"])
                        if content.relationships[entity_id]["starts_at"]
                        else None
                    ),
                    "ends_at": (
                        name("entity", content.relationships[entity_id]["ends_at"])
                        if content.relationships[entity_id]["ends_at"]
                        else None
                    ),
                    "through": [
                        name("entity", via)
                        for via in content.relationship_through.get(entity_id, [])
                    ],
                }
            }
            if entity_id in content.relationships
            else {}
        ),
        **(
            {
                "social_web": {
                    "layout": content.social_webs[entity_id]["layout"],
                    "layout_seed": content.social_webs[entity_id]["layout_seed"],
                    "theme_hint": content.social_webs[entity_id]["theme_hint"],
                    "view": content.social_webs[entity_id]["view"],
                    "standing_stat": (
                        name("stat_definition", content.social_webs[entity_id]["standing_stat"])
                        if content.social_webs[entity_id]["standing_stat"]
                        else None
                    ),
                    "as_of_event": (
                        name("entity", content.social_webs[entity_id]["as_of_event"])
                        if content.social_webs[entity_id]["as_of_event"]
                        else None
                    ),
                    "members": sorted(
                        (
                            {
                                "entry": name("entity", entry),
                                "x": placed["x"],
                                "y": placed["y"],
                            }
                            for (web, entry), placed in content.social_web_entries.items()
                            if web == entity_id
                        ),
                        key=lambda m: m["entry"],
                    ),
                    "types": sorted(
                        name("entity", kind)
                        for web, kind in content.social_web_types
                        if web == entity_id
                    ),
                }
            }
            if entity_id in content.social_webs
            else {}
        ),
        **(
            {"place": {"location": name("entity", content.entity_locations[entity_id])}}
            if entity_id in content.entity_locations
            else {}
        ),
        **(
            {"grant_rules": [_rule_json(rule, name) for rule in index.rules[entity_id]]}
            if entity_id in index.rules
            else {}
        ),
        **(
            {
                "prerequisites": [
                    _comparison_json(prerequisite, name)
                    for prerequisite in content.prerequisites[entity_id]
                ]
            }
            if entity_id in content.prerequisites
            else {}
        ),
        **({"frame_axes": list(content.frames[entity_id])} if entity_id in content.frames else {}),
        **(
            {
                "frames": {
                    axis: name("entity", frame)
                    for axis, frame in sorted(content.entity_frames[entity_id].items())
                }
            }
            if entity_id in content.entity_frames
            else {}
        ),
        **(
            {
                "part_of": {
                    "parent": name("entity", content.location_parts[entity_id]["parent"]),
                    "ordinal": content.location_parts[entity_id]["ordinal"],
                }
            }
            if entity_id in content.location_parts
            else {}
        ),
        **(
            {"calendar_definition": content.calendars[entity_id]}
            if entity_id in content.calendars
            else {}
        ),
        **(
            {"observance_rule": content.observances[entity_id]["rule"]}
            if entity_id in content.observances
            else {}
        ),
        # What a structural kind rests on, named as the ends of a connection are, so an update
        # that adds the kind after a copy can translate it (the 2026-12-14 addenda of ADR 0560
        # and ADR 0563). A snapshot taken before these keys has none of them: see
        # `PARENT_KEYS`.
        **(
            {
                "calendar_period": {
                    "calendar": name("entity", content.calendar_periods[entity_id]["calendar"]),
                    "year": content.calendar_periods[entity_id]["year"],
                    "segment": content.calendar_periods[entity_id]["segment"],
                    "day": content.calendar_periods[entity_id]["day"],
                    "parent": (
                        name("entity", content.calendar_periods[entity_id]["parent"])
                        if content.calendar_periods[entity_id]["parent"]
                        else None
                    ),
                }
            }
            if entity_id in content.calendar_periods
            else {}
        ),
        **(
            {"observance_calendar": name("entity", content.observances[entity_id]["calendar"])}
            if entity_id in content.observances
            else {}
        ),
        **(
            {"edition_book": name("entity", content.editions[entity_id])}
            if entity_id in content.editions
            else {}
        ),
        **(
            {"scene_telling_scene": name("entity", content.tellings[entity_id]["scene"])}
            if entity_id in content.tellings
            else {}
        ),
        **(
            {"scene_appearance_scene": name("entity", content.scene_appearances[entity_id])}
            if entity_id in content.scene_appearances
            else {}
        ),
        "name": content.entities[entity_id],
        "kinds": sorted(content.kinds.get(entity_id, ())),
        "in_public_catalog": content.in_public_catalog.get(entity_id),
        # Said only when true, so the snapshot of an item that starts active is what it was
        # before ADR 0447 (no update is proposed for it).
        "starts_inactive": content.starts_inactive.get(entity_id) or None,
        # An item that is also a feature keeps the feature's own value apart, said only when true,
        # so the snapshot of an entry with one of the two markers is what it was.
        **(
            {"feature_starts_inactive": True}
            if content.feature_starts_inactive.get(entity_id)
            else {}
        ),
        # Likewise said only when true (ADR 0454): an entry that is no feature has none.
        "repeatable": content.repeatable.get(entity_id) or None,
        "slug": content.slugs.get(entity_id),
        "prototypes": sorted(name("entity", p) for p in index.prototypes.get(entity_id, [])),
        "stat_groups": sorted(name("stat_group", g) for g in index.groups.get(entity_id, [])),
        "stats": {
            name("stat_definition", d): v.as_json()
            for d, v in index.stats.get(entity_id, {}).items()
        },
        "formulas": {
            name("stat_definition", d): _formula_json(f, name)
            for d, f in index.formulas.get(entity_id, {}).items()
        },
    }


def assert_acyclic(parts: dict[uuid.UUID, dict[str, Any]]) -> None:
    """The part-of tree holds no cycle. The route guards it on write; a tree that arrives
    another way is refused where it would be copied or published (ADR 0330)."""
    from lorenzo_api.exceptions import LocationTreeError

    for start in parts:
        seen = {start}
        node = parts[start]["parent"]
        while node in parts:
            if node in seen:
                raise LocationTreeError()
            seen.add(node)
            node = parts[node]["parent"]


def stat_group_snapshot(
    content: Content, group_id: uuid.UUID, *, system: bool = True
) -> dict[str, Any]:
    """What a copy of a stat group records. `system` adds the slug of the game system the group
    belongs to when it belongs to one (ADR 0469); a release digest hashes it without."""
    group = content.groups[group_id]
    snapshot: dict[str, Any] = {
        "name": group["name"],
        "priority": group["priority"],
        "mandatory": group["mandatory"],
    }
    belongs = group.get("system")
    if system and belongs is not None and belongs in content.systems:
        snapshot["system"] = content.systems[belongs]["slug"]
    return snapshot


def system_snapshot(content: Content, system_id: uuid.UUID, name: Namer) -> dict[str, Any]:
    """What a copy of a game system records (ADR 0469): its name, and its root entry by origin.
    The slug is the identity a copy joins by, so it is not a field."""
    system = content.systems[system_id]
    root = system["root"]
    return {"name": system["name"], "root": name("entity", root) if root is not None else None}


def template_snapshot(content: Content, template_id: uuid.UUID, name: Namer) -> dict[str, Any]:
    """What a copy of a template records (ADR 0469): its name, the slug of its game system, its
    filter, and its slots in order with every group, stat and entry by origin."""
    template = content.templates[template_id]
    belongs = template["system"]
    ancestor = template["ancestor"]
    return {
        "name": template["name"],
        "system": content.systems[belongs]["slug"] if belongs in content.systems else None,
        "kind": template["kind"],
        "ancestor": name("entity", ancestor) if ancestor is not None else None,
        "slots": [
            {
                "kind": slot["kind"],
                "label": slot["label"],
                "group": name("stat_group", slot["group"]) if slot["group"] is not None else None,
                "information_type": slot["information_type"],
                "held_order": slot["held_order"],
                "stats": [[name("stat_definition", stat), label] for stat, label in slot["stats"]],
                "exclude": sorted(name("stat_definition", stat) for stat in slot["exclude"]),
            }
            for slot in template["slots"]
        ],
    }


def stat_definition_snapshot(
    content: Content, definition_id: uuid.UUID, name: Namer
) -> dict[str, Any]:
    definition = content.definitions[definition_id]
    return {
        "name": definition["name"],
        "value_type": definition["value_type"].value,
        "stat_group": name("stat_group", definition["group"]),
        "enum_values": sorted(v for v, _ in content.enum_values.get(definition_id, [])),
        "unit": definition["unit"],
        "adjustable_in_play": definition["adjustable_in_play"],
        "pin": definition["pin"],
        "signed": definition["signed"],
        "min_value": definition["min_value"],
        "max_value": definition["max_value"],
        **{
            key: name("stat_definition", hinted) if hinted is not None else None
            for key, hinted in definition["hints"].items()
        },
    }


def hidden_by_source(content: Content, entity_id: uuid.UUID) -> bool:
    """Whether the document carries the entry hidden (ADR 0437): it is a copy of a row of a
    repository the release carries `hide`. A document of a repository that hides nothing, and
    content loaded live, record no sources, so no entry of them is."""
    origin = content.links.entity.get(entity_id)
    if origin is None or not content.sources:
        return False
    tenant = content.links.origin_tenant.get(origin)
    source = content.sources.get(tenant) if tenant is not None else None
    return source is not None and source["inclusion"] == "hide"


def public_entry(content: Content, entity_id: uuid.UUID) -> bool:
    """Whether a visitor of the repository may be shown the entry at all: its audience is Everyone
    and the release does not carry it hidden (ADR 0437), so what a repository hides from the
    libraries that copy it is not on its storefront, its preview or its counts either."""
    if hidden_by_source(content, entity_id) or not content.entry_audiences.get(entity_id, True):
        return False
    period = content.calendar_periods.get(entity_id) or content.observances.get(entity_id)
    return period is None or content.entry_audiences.get(period["calendar"], True)
