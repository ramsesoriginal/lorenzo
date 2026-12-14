"""Every tenant table, once, with what a copy of a repository needs to know about it (ADR 0218).

A table that holds tenant data is listed here, in the order a copy inserts it. From this one list
come the two sets of `repository_access` (the tables carrying the `repository_read` policy and the
rest, ADR 0118), the tables `repository_copying` writes (`write_rows`) and the copy links it keeps
and drops (`forget_copy`), and the tests that say a table has been classified, has a place in a
copy, and is carried by one.

It is deliberately thin. It lists; it does not generate. Which ids a copy re-targets, what
collides, and which fields the update diff shows or applies stay hand-written in
`repository_copying` and `repository_updates` (RFC 0041 section 1), since they differ for every
table. What the registry adds is that a table missing from it, or listed as copied without a step
in the planner that writes it, fails a test instead of being left out of a copy without a word.

A new tenant table is a migration, a model, and one line here. A kind is added by a migration and a
line here, never by a tenant (RFC 0041 section 2). Each line names the kind that owns the table, or
`entity` or `tenant` (ADR 0558); what a kind writes into an entry's snapshot is in `kind_footprint`,
and `tests/test_kind_footprint.py` proves no two kinds share a table or a field undeclared.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

from lorenzo_api.db import Base
from lorenzo_api.models import (
    AuditLog,
    Being,
    Book,
    Calendar,
    CalendarImport,
    CalendarObservance,
    CalendarPeriod,
    CalendarReckoning,
    Campaign,
    CampaignGm,
    CampaignProfilePicture,
    Carrier,
    CarrierCoverage,
    Chapter,
    Character,
    CharacterPlayer,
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
    ContentReference,
    Edition,
    Entity,
    EntityAudience,
    EntityChange,
    EntityFrame,
    EntityKnowledge,
    EntityLocation,
    EntityPrototype,
    EntitySlug,
    EntityStat,
    EntityStatChange,
    EntityStatGroup,
    EntryCalendarPeriod,
    EventClockReading,
    EventGroupCreation,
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
    Invite,
    Item,
    ItemInstance,
    Knowledge,
    Location,
    LocationPart,
    ManuscriptAlternatives,
    ManuscriptAlternativesKeep,
    ManuscriptByline,
    ManuscriptContents,
    ManuscriptExtraction,
    ManuscriptGoal,
    ManuscriptJoin,
    ManuscriptLook,
    ManuscriptMove,
    ManuscriptNumbering,
    ManuscriptPassage,
    ManuscriptPassageChange,
    ManuscriptPlacement,
    ManuscriptRedirect,
    ManuscriptRepositoryUpdate,
    ManuscriptRevision,
    ManuscriptSceneExtraction,
    ManuscriptSlot,
    ManuscriptSplit,
    Map,
    MapLayer,
    MapPlacement,
    Membership,
    Notification,
    Ownership,
    Payload,
    PayloadDescription,
    PayloadDocument,
    PayloadNumber,
    PayloadPicture,
    Player,
    Relationship,
    RelationshipThrough,
    ReleaseFanout,
    RepositoryCopy,
    RepositoryCopyLinkAttachment,
    RepositoryCopyLinkEntity,
    RepositoryCopyLinkStatDefinition,
    RepositoryCopyLinkStatGroup,
    RepositoryCopyLinkSystem,
    RepositoryCopyLinkTemplate,
    RepositoryProfile,
    RepositoryRelease,
    RepositoryReleaseBlob,
    RepositoryReleaseDocument,
    RepositoryReleasedRow,
    RepositoryShowcase,
    SavedView,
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
    TenantAdminCampaignOptOut,
    TenantProfilePicture,
    WritingBiography,
    WritingReviewGrant,
    WritingReviewNote,
)
from lorenzo_api.models.lived_order import LivedBefore
from lorenzo_api.models.session_play import EventPresentation, SessionSequence
from lorenzo_api.models.story_context import (
    SceneBeing,
    SceneEvent,
    SceneFact,
    SessionEvent,
    SessionFact,
)
from lorenzo_api.models.story_session import (
    Scene,
    SceneAppearance,
    SessionCharacter,
    SessionGm,
    SessionPlayer,
    StorySession,
)

# What a copy does with a table's rows:
#   rows            the planner writes them under the key of the table's name, and `write_rows`
#                   inserts them in the order of REGISTRY;
#   link            a copy link (ADR 0119): the planner writes it under `link_<of>`, and
#                   `write_rows` inserts it after every `rows` table, its `<of>_id` column
#                   holding the copy's id;
#   attachment_link the link of an attachment (ADR 0172), written by `write_attachments`;
#   none            not copied: what a repository publishes for its libraries to read, or what
#                   belongs to a play tenant, a campaign or administration.
Copy = Literal["rows", "link", "attachment_link", "none"]
LinkOf = Literal["entity", "stat_group", "stat_definition", "system", "template"]


@dataclass(frozen=True)
class CopyableTable:
    name: str
    model: type[Base]
    # Can a repository hold it, so that a library may read it through the gated read (ADR 0118)?
    content: bool
    copy: Copy
    # The kind whose marker the table belongs to, `entity` for a table every entry may have
    # whatever its kinds, or `tenant` for one that belongs to no entry (ADR 0558): a footprint
    # test proves that two kinds own nothing in common.
    owner: str
    # The table whose planner step writes these rows along with its own, when the table has no
    # step of its own: a `payload_description` rides with its `payload`.
    carried_by: str | None = None
    # A `link` table's kind of row: `entity` for `repository_copy_link_entity`.
    link_of: LinkOf | None = None
    # A purge of a copy counts the tenant's own rows of this table that go with it (the queries
    # are hand-written in `forget_copy`).
    counted_on_purge: bool = False


def _rows(
    model: type[Base],
    name: str,
    owner: str,
    *,
    carried_by: str | None = None,
    counted_on_purge: bool = False,
) -> CopyableTable:
    return CopyableTable(
        name,
        model,
        True,
        "rows",
        owner,
        carried_by=carried_by,
        counted_on_purge=counted_on_purge,
    )


def _link(model: type[Base], name: str, of: LinkOf) -> CopyableTable:
    return CopyableTable(name, model, True, "link", "tenant", link_of=of)


# The order is the order a copy inserts its rows in: a table comes after every table it points to.
REGISTRY: tuple[CopyableTable, ...] = (
    _rows(Entity, "entity", "entity"),
    # A system's root is an entry, and a stat group belongs to a system (ADR 0453): the entries come
    # first, then the systems, the groups and stats they hold, and the templates that show them.
    _rows(System, "system", "entity"),
    _rows(StatGroup, "stat_group", "entity"),
    _rows(StatDefinition, "stat_definition", "entity", counted_on_purge=True),
    _rows(
        StatDefinitionEnumValue,
        "stat_definition_enum_value",
        "entity",
        carried_by="stat_definition",
    ),
    _rows(Template, "template", "entity", counted_on_purge=True),
    _rows(TemplateSlot, "template_slot", "entity", carried_by="template"),
    _rows(TemplateSlotStat, "template_slot_stat", "entity", carried_by="template_slot"),
    _rows(TemplateSlotExclusion, "template_slot_exclusion", "entity", carried_by="template_slot"),
    _rows(Fact, "fact", "fact", carried_by="entity"),
    _rows(Calendar, "calendar", "calendar", carried_by="entity"),
    _rows(Clock, "clock", "clock", carried_by="entity"),
    _rows(Location, "location", "location", carried_by="entity"),
    _rows(LocationPart, "location_part", "location", counted_on_purge=True),
    _rows(EntityLocation, "entity_location", "entity", counted_on_purge=True),
    # A designation and a membership of the axes of ADR 0369; both come after every entry.
    _rows(Frame, "frame", "entity", carried_by="entity"),
    _rows(EntityFrame, "entity_frame", "entity", counted_on_purge=True),
    _rows(Map, "map", "map", carried_by="entity"),
    _rows(MapPlacement, "map_placement", "map", counted_on_purge=True),
    # Joins two entries, so it comes after every entry (ADR 0363).
    _rows(Connection, "connection", "connection"),
    _rows(ClockRelationship, "clock_relationship", "clock", counted_on_purge=True),
    _rows(StoryEvent, "story_event", "event", carried_by="entity"),
    # A tie between two entries, so it comes after every entry, and after the Events that may
    # bound it in time (ADR 0399, 0405).
    _rows(Relationship, "relationship", "relationship"),
    # The relationships one holds through, so after every relationship (ADR 0402).
    _rows(RelationshipThrough, "relationship_through", "relationship", counted_on_purge=True),
    # A saved view of relationships, after every entry and Event it may name (ADR 0406).
    _rows(SocialWeb, "social_web", "social_web"),
    _rows(SocialWebEntry, "social_web_entry", "social_web", counted_on_purge=True),
    _rows(SocialWebType, "social_web_type", "social_web", counted_on_purge=True),
    _rows(EventClockReading, "event_clock_reading", "event", counted_on_purge=True),
    _rows(CalendarReckoning, "calendar_reckoning", "calendar", counted_on_purge=True),
    _rows(CalendarPeriod, "calendar_period", "calendar_period"),
    _rows(CalendarObservance, "calendar_observance", "observance"),
    _rows(EntryCalendarPeriod, "entry_calendar_period", "entity"),
    _rows(EventRelationship, "event_relationship", "event", counted_on_purge=True),
    _rows(EntityAudience, "entity_audience", "entity", carried_by="entity"),
    _rows(EntityKnowledge, "entity_knowledge", "entity", counted_on_purge=True),
    _rows(FactAbout, "fact_about", "fact", counted_on_purge=True),
    _rows(Item, "item", "item", carried_by="entity"),
    _rows(ItemInstance, "item_instance", "item_instance", carried_by="entity"),
    # A feature and what a holder has of one (ADR 0454): markers of an entry, like an item.
    _rows(Feature, "feature", "feature", carried_by="entity"),
    _rows(FeatureInstance, "feature_instance", "feature_instance", carried_by="entity"),
    _rows(Being, "being", "being", carried_by="entity"),
    _rows(EventParticipant, "event_participant", "event", counted_on_purge=True),
    _rows(Character, "character", "character", carried_by="entity"),
    _rows(EntitySlug, "entity_slug", "entity", carried_by="entity"),
    _rows(EntityPrototype, "entity_prototype", "entity", counted_on_purge=True),
    # What a source entitles a holder to, and what a feature needs (ADR 0455): after the entries
    # and stats they name.
    _rows(GrantRule, "grant_rule", "entity", counted_on_purge=True),
    _rows(GrantRuleCondition, "grant_rule_condition", "entity", carried_by="grant_rule"),
    _rows(GrantRuleOption, "grant_rule_option", "entity", carried_by="grant_rule"),
    _rows(FeaturePrerequisite, "feature_prerequisite", "feature", counted_on_purge=True),
    # How a holder came to have a feature (ADR 0456): after the instance, the rule and the source.
    _rows(GrantRecord, "grant_record", "feature_instance"),
    _rows(EntityStatGroup, "entity_stat_group", "entity", counted_on_purge=True),
    _rows(EntityStat, "entity_stat", "entity", counted_on_purge=True),
    _rows(ComputedStat, "computed_stat", "entity", counted_on_purge=True),
    _rows(ComputedStatLinear, "computed_stat_linear", "entity", carried_by="computed_stat"),
    _rows(ComputedStatComparison, "computed_stat_comparison", "entity", carried_by="computed_stat"),
    _rows(ComputedStatSum, "computed_stat_sum", "entity", carried_by="computed_stat"),
    _rows(ComputedStatSumTerm, "computed_stat_sum_term", "entity", carried_by="computed_stat_sum"),
    _rows(ComputedStatContents, "computed_stat_contents", "entity", carried_by="computed_stat"),
    _rows(ComputedStatExtremum, "computed_stat_extremum", "entity", carried_by="computed_stat"),
    _rows(
        ComputedStatExtremumInput,
        "computed_stat_extremum_input",
        "entity",
        carried_by="computed_stat_extremum",
    ),
    _rows(ComputedStatProduct, "computed_stat_product", "entity", carried_by="computed_stat"),
    _rows(
        ComputedStatProductFactor,
        "computed_stat_product_factor",
        "entity",
        carried_by="computed_stat_product",
    ),
    _rows(ComputedStatRatio, "computed_stat_ratio", "entity", carried_by="computed_stat"),
    _rows(ComputedStatDiceValue, "computed_stat_dice_value", "entity", carried_by="computed_stat"),
    _rows(ComputedStatDice, "computed_stat_dice", "entity", carried_by="computed_stat"),
    _rows(ComputedStatSelect, "computed_stat_select", "entity", carried_by="computed_stat"),
    _rows(
        ComputedStatSelectStep,
        "computed_stat_select_step",
        "entity",
        carried_by="computed_stat_select",
    ),
    _rows(Containment, "containment", "entity", counted_on_purge=True),
    _rows(Ownership, "ownership", "entity", counted_on_purge=True),
    _rows(GroupMember, "group_member", "being", counted_on_purge=True),
    _rows(Book, "book", "book", carried_by="entity"),
    _rows(ManuscriptContents, "manuscript_contents", "entity", carried_by="entity"),
    _rows(ManuscriptLook, "manuscript_look", "entity", carried_by="entity"),
    _rows(ManuscriptSlot, "manuscript_slot", "entity", carried_by="entity"),
    _rows(ManuscriptByline, "manuscript_byline", "entity", carried_by="entity"),
    _rows(ManuscriptNumbering, "manuscript_numbering", "entity", carried_by="entity"),
    _rows(Carrier, "carrier", "carrier", carried_by="entity"),
    _rows(Chapter, "chapter", "chapter", carried_by="entity"),
    _rows(WritingBiography, "writing_biography", "being", carried_by="entity"),
    _rows(Edition, "edition", "edition", carried_by="entity"),
    _rows(Scene, "scene", "scene", carried_by="entity"),
    _rows(SceneTelling, "scene_telling", "scene_telling", carried_by="entity"),
    # A Scene appearing without a Session (ADR 0563); one in a Session is play, and the content
    # read leaves it out.
    _rows(SceneAppearance, "scene_appearance", "scene_appearance", carried_by="entity"),
    _rows(SceneFact, "scene_fact", "scene", counted_on_purge=True),
    _rows(SceneEvent, "scene_event", "scene", counted_on_purge=True),
    _rows(SceneBeing, "scene_being", "scene", counted_on_purge=True),
    _rows(Information, "information", "entity"),
    # A layer points at the Information that holds its picture, so it comes after it (ADR 0361).
    _rows(MapLayer, "map_layer", "map"),
    _rows(LivedBefore, "lived_before", "being", counted_on_purge=True),
    _rows(EventLearning, "event_learning", "event", counted_on_purge=True),
    _rows(Payload, "payload", "entity"),
    _rows(PayloadDescription, "payload_description", "entity", carried_by="payload"),
    _rows(PayloadNumber, "payload_number", "entity", carried_by="payload"),
    _rows(PayloadPicture, "payload_picture", "entity", carried_by="payload"),
    _rows(PayloadDocument, "payload_document", "entity", carried_by="payload"),
    _rows(ManuscriptRedirect, "manuscript_redirect", "entity", carried_by="entity"),
    _rows(ManuscriptPlacement, "manuscript_placement", "entity", counted_on_purge=True),
    # A slot's used alternative refers to its placement (ADR 0566).
    _rows(ManuscriptAlternatives, "manuscript_alternatives", "entity", carried_by="entity"),
    # A restricted passage's place, carried by its Information (ADR 0546).
    _rows(ManuscriptPassage, "manuscript_passage", "entity", carried_by="information"),
    _rows(CarrierCoverage, "carrier_coverage", "carrier", counted_on_purge=True),
    _rows(Knowledge, "knowledge", "entity", counted_on_purge=True),
    # ADR 0550: links between two information rows, after both.
    _rows(InformationVerdict, "information_verdict", "entity", counted_on_purge=True),
    _rows(InformationDerivation, "information_derivation", "entity", counted_on_purge=True),
    _rows(ContentReference, "content_reference", "entity", carried_by="payload_description"),
    _rows(RepositoryCopy, "repository_copy", "tenant"),
    _link(RepositoryCopyLinkEntity, "repository_copy_link_entity", "entity"),
    _link(RepositoryCopyLinkStatGroup, "repository_copy_link_stat_group", "stat_group"),
    _link(
        RepositoryCopyLinkStatDefinition, "repository_copy_link_stat_definition", "stat_definition"
    ),
    _link(RepositoryCopyLinkSystem, "repository_copy_link_system", "system"),
    _link(RepositoryCopyLinkTemplate, "repository_copy_link_template", "template"),
    # What a repository published (ADR 0207) and the hashes of it (ADR 0208): read by the
    # libraries it is granted to, never copied.
    CopyableTable("repository_release", RepositoryRelease, True, "none", "tenant"),
    CopyableTable("repository_released_row", RepositoryReleasedRow, True, "none", "tenant"),
    # What the repository says about itself (ADR 0213): a copy never carries it, but the libraries
    # it is granted to read it.
    CopyableTable("repository_profile", RepositoryProfile, True, "none", "tenant"),
    # The entries an Owner features in the preview (ADR 0293): read by whoever looks at the preview
    # through the gated read, never copied.
    CopyableTable("repository_showcase", RepositoryShowcase, True, "none", "tenant"),
    # The release document of a repository and the files it points at (ADR 0214): written once
    # for a release, read by the libraries the repository is granted to, never copied.
    CopyableTable("repository_release_document", RepositoryReleaseDocument, True, "none", "tenant"),
    CopyableTable("repository_release_blob", RepositoryReleaseBlob, True, "none", "tenant"),
    # Copy bookkeeping of the tenant that copied (ADR 0172), not content a repository holds: what
    # a bridge attached is read from its entities.
    CopyableTable(
        "repository_copy_link_attachment",
        RepositoryCopyLinkAttachment,
        False,
        "attachment_link",
        "tenant",
    ),
    # Relative to a player, a campaign or tenant administration, none of which a repository has
    # (RFC 0024 section 4).
    CopyableTable("manuscript_goal", ManuscriptGoal, False, "none", "tenant"),
    CopyableTable("writing_review_grant", WritingReviewGrant, False, "none", "tenant"),
    CopyableTable("writing_review_note", WritingReviewNote, False, "none", "tenant"),
    CopyableTable("audit_log", AuditLog, False, "none", "tenant"),
    CopyableTable("campaign", Campaign, False, "none", "tenant"),
    CopyableTable("campaign_gm", CampaignGm, False, "none", "tenant"),
    CopyableTable("calendar_import", CalendarImport, False, "none", "calendar"),
    CopyableTable("event_group_creation", EventGroupCreation, False, "none", "event"),
    CopyableTable("session_sequence", SessionSequence, False, "none", "session"),
    CopyableTable("event_presentation", EventPresentation, False, "none", "event"),
    CopyableTable("story_session", StorySession, False, "none", "session"),
    CopyableTable("session_gm", SessionGm, False, "none", "session"),
    CopyableTable("session_player", SessionPlayer, False, "none", "session"),
    CopyableTable("session_character", SessionCharacter, False, "none", "session"),
    CopyableTable("session_fact", SessionFact, False, "none", "session"),
    CopyableTable("session_event", SessionEvent, False, "none", "session"),
    CopyableTable("invite", Invite, False, "none", "tenant"),
    CopyableTable("campaign_profile_picture", CampaignProfilePicture, False, "none", "tenant"),
    CopyableTable("character_player", CharacterPlayer, False, "none", "character"),
    CopyableTable("entity_change", EntityChange, False, "none", "entity"),
    CopyableTable("entity_stat_change", EntityStatChange, False, "none", "entity"),
    CopyableTable("saved_view", SavedView, False, "none", "tenant"),
    CopyableTable("manuscript_join", ManuscriptJoin, False, "none", "entity"),
    CopyableTable("manuscript_move", ManuscriptMove, False, "none", "entity"),
    CopyableTable(
        "manuscript_alternatives_keep", ManuscriptAlternativesKeep, False, "none", "entity"
    ),
    CopyableTable(
        "manuscript_repository_update", ManuscriptRepositoryUpdate, False, "none", "tenant"
    ),
    CopyableTable("manuscript_split", ManuscriptSplit, False, "none", "entity"),
    CopyableTable("manuscript_passage_change", ManuscriptPassageChange, False, "none", "entity"),
    CopyableTable("manuscript_extraction", ManuscriptExtraction, False, "none", "entity"),
    CopyableTable(
        "manuscript_scene_extraction", ManuscriptSceneExtraction, False, "none", "entity"
    ),
    CopyableTable("manuscript_revision", ManuscriptRevision, False, "none", "entity"),
    CopyableTable("membership", Membership, False, "none", "tenant"),
    CopyableTable("notification", Notification, False, "none", "tenant"),
    # The announcements a repository owes the libraries that hold it (ADR 0301): who copied it,
    # drained by a process that finishes them across repositories; never content, never copied.
    CopyableTable("release_fanout", ReleaseFanout, False, "none", "tenant"),
    CopyableTable("player", Player, False, "none", "tenant"),
    CopyableTable(
        "tenant_admin_campaign_opt_out", TenantAdminCampaignOptOut, False, "none", "tenant"
    ),
    CopyableTable("tenant_profile_picture", TenantProfilePicture, False, "none", "tenant"),
)

CONTENT_TABLES: frozenset[str] = frozenset(t.name for t in REGISTRY if t.content)
EXCLUDED_TABLES: frozenset[str] = frozenset(t.name for t in REGISTRY if not t.content)

# `write_rows`: the tables a plan's rows are inserted into, in order, by the key of the table.
COPIED_TABLES: tuple[tuple[str, type[Base]], ...] = tuple(
    (t.name, t.model) for t in REGISTRY if t.copy == "rows"
)

# `write_rows`, after those: each copy link as (planner key, model, the column of the copy's id).
COPY_LINKS: tuple[tuple[str, type[Base], str], ...] = tuple(
    (f"link_{t.link_of}", t.model, f"{t.link_of}_id") for t in REGISTRY if t.copy == "link"
)

# `forget_copy` drops the links of a repository, those of attachments included.
# Typed loosely: each has `tenant_id` and `source_tenant_id` columns, which `type[Base]` lacks.
LINK_MODELS: tuple[Any, ...] = tuple(
    t.model for t in REGISTRY if t.copy in ("link", "attachment_link")
)

# What a purge of a copy reports as the tenant's own rows that went with it (`also_removed`): the
# tables flagged, and an attachment, which is a prototype edge counted apart.
PURGE_COUNTED: frozenset[str] = frozenset(
    {t.name for t in REGISTRY if t.counted_on_purge} | {"attachment"}
)


def content_kinds() -> frozenset[str]:
    """The kinds a repository can publish (ADR 0558): those that own a content table, which a copy
    carries. A kind that owns none, a Session's, is play, and a new kind is not published until a
    line here gives it an owner. Read from the registry each time, so a test can take one away."""
    return frozenset(t.owner for t in REGISTRY if t.content) - {"entity", "tenant"}
