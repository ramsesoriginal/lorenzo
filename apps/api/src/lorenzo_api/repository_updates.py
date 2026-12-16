"""Repository updates and re-sync - ADR 0121, and the parents a repository added to
its copies, which travel the same way (ADR 0172).

Every copy link holds a snapshot of what was copied, in origin ids (ADR
0119). An update compares three versions of each copied row: that
snapshot (base), the repository's row now (upstream), and the tenant's
copy now (local). A field upstream changed is *clean* while the local copy
still matches the base, and a *conflict* once the tenant changed it too;
sets (prototypes, stat groups, enum values) merge element by element and
never conflict. Nothing is applied except row by row, on request, and a
conflict is never resolved without being named.
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api import dice
from lorenzo_api.activity_log import record_activity
from lorenzo_api.entity_kinds import (
    KIND_WORDS,
    MANUSCRIPT_KINDS,
    feature_is_held,
    has_manuscript_place,
    inventory_items_inherit,
)
from lorenzo_api.exceptions import (
    InvalidRepositoryUpdateError,
    RepositoryCopyNeedsChoicesError,
    RepositoryNotCopiedError,
    RepositoryNotFoundError,
    RepositoryUpdateNeedsChoicesError,
    UpdateNeedsConfirmationError,
)
from lorenzo_api.models import (
    Being,
    CalendarObservance,
    Character,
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
    Entity,
    EntityFrame,
    EntityLocation,
    EntityPrototype,
    EntitySlug,
    EntityStat,
    EntityStatGroup,
    Feature,
    FeaturePrerequisite,
    GrantRule,
    GrantRuleCondition,
    GrantRuleOption,
    Item,
    ItemInstance,
    Location,
    Map,
    MapPlacement,
    Relationship,
    RepositoryCopy,
    RepositoryCopyLinkAttachment,
    RepositoryCopyLinkEntity,
    RepositoryCopyLinkStatDefinition,
    RepositoryCopyLinkStatGroup,
    RepositoryCopyLinkSystem,
    RepositoryCopyLinkTemplate,
    RepositorySubscription,
    SocialWeb,
    StatDefinition,
    StatDefinitionEnumValue,
    StatGroup,
    StatValueType,
    System,
    Template,
    TemplateSlot,
    TemplateSlotExclusion,
    TemplateSlotStat,
    Tenant,
    TenantKind,
)
from lorenzo_api.models.calendar import Calendar
from lorenzo_api.models.calendar_period import CalendarPeriod, StoryEvent
from lorenzo_api.models.carrier import Carrier
from lorenzo_api.models.clock import Clock
from lorenzo_api.models.fact import EntityAudience, Fact
from lorenzo_api.models.manuscript import Book, Chapter, Edition, SceneTelling
from lorenzo_api.models.story_session import Scene, SceneAppearance
from lorenzo_api.repository_access import reading_repository_held
from lorenzo_api.repository_content import (
    PARENT_KEYS,
    Content,
    Namer,
    attachments_of,
    entity_snapshot,
    index_entities,
    load_content,
    origin_namer,
    stat_definition_snapshot,
    stat_group_snapshot,
    system_snapshot,
    template_snapshot,
)
from lorenzo_api.repository_copying import (
    LOOP_REASON,
    Collision,
    PlannedAttachment,
    Resolution,
    Step,
    _Planner,
    check_formula_cycles,
    write_attachments,
    write_rows,
)
from lorenzo_api.repository_digest import (
    KINDS as DIGEST_KINDS,
)
from lorenzo_api.repository_digest import (
    BreakingNote,
    Key,
    live_rows,
    notes_since,
    state_of,
    stored_rows,
)
from lorenzo_api.repository_digest import State as RowState
from lorenzo_api.repository_hiding import (
    HIDDEN_ENTRY,
    HiddenChanges,
    carries_of,
    hidden_label,
    hidden_sources,
    refresh_hidden,
    scrub_rows,
    unused_hidden_entries,
)
from lorenzo_api.repository_releases import ReleaseRef
from lorenzo_api.repository_upstream import load_upstream
from lorenzo_api.stat_enum_values import enum_value_uses, formulas_reading_as_number

RowKind = Literal["entity", "stat_group", "stat_definition", "system", "template"]
_ROW_KINDS: tuple[RowKind, ...] = (
    "entity",
    "stat_group",
    "stat_definition",
    "system",
    "template",
)
# Systems before groups before definitions before entities before templates: the order additions
# need (a template shows groups, stats and entries; ADR 0469).
_ADD_ORDER: tuple[RowKind, ...] = (
    "system",
    "stat_group",
    "stat_definition",
    "entity",
    "template",
)
State = Literal["clean", "conflict", "not_applicable"]

# `kinds` is a set like the others: an entry gaining or losing a kind is shown, and a kind is added
# or removed element by element (ADR 0217). Before, an entry's kinds were not compared.
_HINTS = ("max_hint", "min_hint", "resolved_hint")
_DISPLAY = ("unit", "adjustable_in_play", "pin", "signed", "min_value", "max_value")
_SETS = {"prototypes", "stat_groups", "enum_values", "kinds"}
_KEYED = {"stats", "formulas", "placements"}
# What a keyed field is keyed by: a stat, except the placements of a Map (an entry).
_KEY_KIND = {"stats": "stat_definition", "formulas": "stat_definition", "placements": "entity"}
# Shown when they change, never applied: converting every value is a
# person's job.
_NOT_APPLICABLE = {"value_type"}

# The markers an update may add or remove: an inventory item and a character are made in the
# library, not by an update. The kinds that need no data of their own (RFC 0059 slice S3) are here
# as the kind route adds and removes them.
_MARKER_MODELS: dict[str, Any] = {
    "item": Item,
    "connection": Connection,
    "relationship": Relationship,
    "being": Being,
    "fact": Fact,
    "location": Location,
    "map": Map,
    "feature": Feature,
    "event": StoryEvent,
    "clock": Clock,
    "scene": Scene,
    "book": Book,
    "carrier": Carrier,
    "chapter": Chapter,
    # Structural kinds whose snapshot carries what they rest on (ADR 0560).
    "calendar": Calendar,
    "social_web": SocialWeb,
    # And those whose snapshot carries the entry they rest on (the 2026-12-14 addenda of ADR 0560
    # and ADR 0563), translated to the library's own copy of it.
    "calendar_period": CalendarPeriod,
    "observance": CalendarObservance,
    "edition": Edition,
    "scene_telling": SceneTelling,
    "scene_appearance": SceneAppearance,
}
# Of those, the ones that carry the entry audience: an entry that gains one keeps its audience
# (ADR 0561), as the kind route has it, so one with no row gets an open one.
# The kinds that rest on another entry, which their snapshot names (`PARENT_KEYS`).
_RESTING_KINDS = frozenset(PARENT_KEYS.values())
_OPEN_AUDIENCE_KINDS = frozenset(
    {
        "fact",
        "event",
        "clock",
        "scene",
        "book",
        "carrier",
        "chapter",
        "connection",
        "relationship",
        "calendar",
        "social_web",
        "calendar_period",
        "observance",
        "edition",
        "scene_telling",
        "scene_appearance",
    }
)

_LINK_MODELS: dict[str, Any] = {
    "entity": (RepositoryCopyLinkEntity, RepositoryCopyLinkEntity.entity_id),
    "stat_group": (RepositoryCopyLinkStatGroup, RepositoryCopyLinkStatGroup.stat_group_id),
    "stat_definition": (
        RepositoryCopyLinkStatDefinition,
        RepositoryCopyLinkStatDefinition.stat_definition_id,
    ),
    "system": (RepositoryCopyLinkSystem, RepositoryCopyLinkSystem.system_id),
    "template": (RepositoryCopyLinkTemplate, RepositoryCopyLinkTemplate.template_id),
}
# What an added row of each kind can collide on (ADR 0119).
COLLISION_KIND: dict[str, Any] = {
    "entity": "slug",
    "stat_group": "stat_group",
    "stat_definition": "stat_definition",
    "system": "stat_group",
    "template": "template",
}


@dataclass
class FieldChange:
    field: str
    label: str | None
    state: State
    base: Any
    upstream: Any
    local: Any
    added: list[Any] | None = None
    removed: list[Any] | None = None


@dataclass
class RowChange:
    kind: RowKind
    source_id: uuid.UUID
    local_id: uuid.UUID
    name: str
    fields: list[FieldChange]
    base: dict[str, Any]
    upstream: dict[str, Any]
    # Released or edited since, and what releases since the last update called breaking (ADR 0208).
    state: RowState | None = None
    breaking: list[BreakingNote] = field(default_factory=list)


@dataclass
class RowRef:
    kind: RowKind
    source_id: uuid.UUID
    local_id: uuid.UUID | None
    name: str
    state: RowState | None = None
    breaking: list[BreakingNote] = field(default_factory=list)


@dataclass
class Added:
    kind: RowKind
    source_id: uuid.UUID
    name: str
    collision: Collision | None
    state: RowState | None = None
    breaking: list[BreakingNote] = field(default_factory=list)


@dataclass
class AttachmentRef:
    """A parent the repository added to one of its copies (ADR 0172), with both
    ends named by origin and by this tenant's own row for them. `reason` is why an
    added one can't be taken yet."""

    child_source_id: uuid.UUID
    child_local_id: uuid.UUID | None
    child_name: str
    parent_source_id: uuid.UUID
    parent_local_id: uuid.UUID | None
    parent_name: str
    reason: str | None = None
    state: RowState | None = None
    breaking: list[BreakingNote] = field(default_factory=list)
    warnings: list[BreakingNote] = field(default_factory=list)

    @property
    def applicable(self) -> bool:
        return self.reason is None

    @property
    def pair(self) -> tuple[uuid.UUID, uuid.UUID]:
        return (self.child_source_id, self.parent_source_id)


@dataclass
class Updates:
    repository_id: uuid.UUID
    changed: list[RowChange] = field(default_factory=list)
    removed: list[RowRef] = field(default_factory=list)
    deleted_locally: list[RowRef] = field(default_factory=list)
    added: list[Added] = field(default_factory=list)
    attachments_added: list[AttachmentRef] = field(default_factory=list)
    attachments_removed: list[AttachmentRef] = field(default_factory=list)
    attachments_deleted_locally: list[AttachmentRef] = field(default_factory=list)
    # Id -> name, for every id the changed fields mention (ADR 0197).
    names: dict[str, str] = field(default_factory=dict)
    # The repository's latest release, which a call to apply takes as the one the tenant has
    # now taken (ADR 0207); none before its first, or for one published before releases.
    release: ReleaseRef | None = None
    # The rows releases since the tenant last updated called breaking (ADR 0208).
    breaking: dict[Key, list[BreakingNote]] = field(default_factory=dict)
    # What they only warned about: the parents added to items the library holds.
    warnings: dict[Key, list[BreakingNote]] = field(default_factory=dict)
    upstream: Content | None = None
    local: Content | None = None
    # What the update does to the entries this library hides, as counts: the rows themselves are
    # not in `changed`, `removed` or `added` (ADR 0437). None where it hides nothing of them.
    hidden: HiddenChanges | None = None


# --- Finding updates -------------------------------------------------------------


def _scalar(name: str, label: str | None, base: Any, upstream: Any, local: Any) -> FieldChange:
    if name in _NOT_APPLICABLE:
        state: State = "not_applicable"
    elif local in (base, upstream):
        state = "clean"
    else:
        state = "conflict"
    return FieldChange(name, label, state, base, upstream, local)


def _unknown(base: dict[str, Any], key: str) -> bool:
    """Whether `key` is what a structural kind rests on, missing from a snapshot taken before it
    was carried while the entry already had the kind: unknown, so never a change."""
    return key in PARENT_KEYS and key not in base and PARENT_KEYS[key] in (base.get("kinds") or [])


def diff(
    base: dict[str, Any], upstream: dict[str, Any], local: dict[str, Any], labels: dict[str, str]
) -> list[FieldChange]:
    """Every field upstream changed since the base, with the local value
    beside it. Keyed fields (stats, formulas) are one scalar per stat,
    named `stats:<origin id>`."""
    changes: list[FieldChange] = []
    for key in sorted(set(base) | set(upstream)):
        if _unknown(base, key):
            continue
        b, u, loc = base.get(key), upstream.get(key), local.get(key)
        if key in _SETS:
            bs, us, ls = set(b or []), set(u or []), set(loc or [])
            # Nothing to do once the local copy already has upstream's change.
            if bs != us and not (us - bs <= ls and not (bs - us) & ls):
                changes.append(
                    FieldChange(
                        key,
                        None,
                        "clean",
                        sorted(bs),
                        sorted(us),
                        sorted(ls),
                        added=sorted(us - bs),
                        removed=sorted(bs - us),
                    )
                )
        elif key in _KEYED:
            bd, ud, ld = b or {}, u or {}, loc or {}
            for sub in sorted(set(bd) | set(ud)):
                if bd.get(sub) != ud.get(sub) and ld.get(sub) != ud.get(sub):
                    changes.append(
                        _scalar(
                            f"{key}:{sub}", labels.get(sub), bd.get(sub), ud.get(sub), ld.get(sub)
                        )
                    )
        elif b != u and loc != u:
            changes.append(_scalar(key, None, b, u, loc))
    return changes


def _local_namer(local: Content, repository_id: uuid.UUID) -> Namer:
    """Names the tenant's own rows the way the repository's snapshot does:
    a copied row by its origin, anything else by a marker no origin can
    equal."""

    def name(kind: str, local_id: uuid.UUID) -> str:
        origin = getattr(local.links, kind).get(local_id)
        return str(origin) if origin is not None else f"local:{local_id}"

    return name


def _snapshot(
    content: Content, kind: str, row_id: uuid.UUID, namer: Namer, index: Any
) -> dict[str, Any]:
    if kind == "entity":
        return entity_snapshot(content, index, row_id, namer)
    if kind == "stat_group":
        return stat_group_snapshot(content, row_id)
    if kind == "system":
        return system_snapshot(content, row_id, namer)
    if kind == "template":
        return template_snapshot(content, row_id, namer)
    return stat_definition_snapshot(content, row_id, namer)


def _rows(content: Content, kind: str) -> dict[uuid.UUID, Any]:
    rows: dict[str, dict[uuid.UUID, Any]] = {
        "entity": content.entities,
        "stat_group": content.groups,
        "stat_definition": content.definitions,
        "system": content.systems,
        "template": content.templates,
    }
    return rows[kind]


def _row_name(content: Content, kind: str, row_id: uuid.UUID) -> str:
    row = _rows(content, kind)[row_id]
    return str(row) if kind == "entity" else str(row["name"])


class Names:
    """The name of an id a diff mentions (ADR 0197): the repository's row as it is
    now, else the tenant's own row for it (its copy, or its own row the repository
    copied from it), else the snapshot taken when it was copied, which also names
    a row deleted here. An id nobody has a name for has none, and is never named
    by itself."""

    def __init__(self, upstream: Content, local: Content) -> None:
        self.upstream, self.local = upstream, local
        self._by_origin: dict[
            str, tuple[dict[uuid.UUID, uuid.UUID], dict[uuid.UUID, uuid.UUID]]
        ] = {
            kind: (upstream.links.local_of(kind), local.links.local_of(kind)) for kind in _ROW_KINDS
        }

    @staticmethod
    def _named(content: Content, kind: str, row_id: uuid.UUID | None) -> str | None:
        if row_id is None or row_id not in _rows(content, kind):
            return None
        return _row_name(content, kind, row_id) or None

    def name(self, kind: str, ref: str) -> str | None:
        """`ref` is an origin id, or `local:<id>` for the tenant's own row that
        no repository has."""
        try:
            if ref.startswith("local:"):
                return self._named(self.local, kind, uuid.UUID(ref.removeprefix("local:")))
            origin = uuid.UUID(ref)
        except ValueError:
            return None
        for content, by_origin in zip(
            (self.upstream, self.local), self._by_origin[kind], strict=True
        ):
            row = by_origin.get(origin)
            if row is None and content.own(kind, origin):
                row = origin
            found = self._named(content, kind, row)
            if found:
                return found
        snapshot = self.local.links.snapshots.get(origin)
        found = snapshot.get("name") if snapshot else None
        return found if isinstance(found, str) and found else None


_FORMULA_ROLES = ("source", "left", "right", "numerator", "denominator", "where", "count", "sides")


def _formula_inputs(formula: Any) -> list[str]:
    if not isinstance(formula, dict):
        return []
    inputs = [formula[role] for role in _FORMULA_ROLES if formula.get(role)]
    inputs += [term["source"] for term in formula.get("terms") or []]
    inputs += formula.get("factors") or []
    # A select's result stats (ADR 0446): in its steps and in `otherwise`.
    results = [step["result"] for step in formula.get("steps") or []]
    if formula.get("otherwise"):
        results.append(formula["otherwise"])
    inputs += [result["stat"] for result in results if result.get("stat")]
    return inputs + [
        operand["source"] for operand in formula.get("inputs") or [] if operand["source"]
    ]


def mentioned(change: FieldChange) -> list[tuple[str, str]]:
    """The (kind, id) of every row a field's values name: the stat a keyed field is
    about, the stats a formula reads, the entries and stat groups of a set, the
    stat group of a definition."""
    values = [change.base, change.upstream, change.local]
    found: list[tuple[str, str]] = []
    if change.field in ("prototypes", "stat_groups"):
        kind = "entity" if change.field == "prototypes" else "stat_group"
        found += [(kind, ref) for value in values for ref in value or []]
    elif change.field in _HINTS:
        found += [("stat_definition", value) for value in values if isinstance(value, str)]
    elif change.field == "stat_group":
        found += [("stat_group", value) for value in values if isinstance(value, str)]
    elif change.field in PARENT_KEYS:
        # What a structural kind rests on: an entry, or a period's calendar and parent.
        for value in values:
            refs = (
                [value.get("calendar"), value.get("parent")] if isinstance(value, dict) else [value]
            )
            found += [("entity", ref) for ref in refs if isinstance(ref, str)]
    elif change.field in ("root", "ancestor"):
        found += [("entity", value) for value in values if isinstance(value, str)]
    elif change.field.partition(":")[0] in _KEYED:
        prefix, _, definition = change.field.partition(":")
        found.append((_KEY_KIND[prefix], definition))
        if prefix == "formulas":
            found += [("stat_definition", ref) for v in values for ref in _formula_inputs(v)]
    return found


def _name_the_changes(updates: Updates) -> None:
    assert updates.upstream is not None and updates.local is not None
    book = Names(updates.upstream, updates.local)
    for row in updates.changed:
        for change in row.fields:
            for kind, ref in mentioned(change):
                if ref not in updates.names and (found := book.name(kind, ref)):
                    updates.names[ref] = found
            prefix, _, definition = change.field.partition(":")
            if change.label is None and prefix in _KEYED:
                change.label = updates.names.get(definition)


async def compute_updates(
    session: AsyncSession, *, tenant_id: uuid.UUID, repository_id: uuid.UUID
) -> Updates:
    copy = await session.get(RepositoryCopy, (tenant_id, repository_id))
    if copy is None:
        raise RepositoryNotCopiedError(detail=f"Copy repository {repository_id} first")
    async with reading_repository_held(session, repository_id) as allowed:
        if not allowed:
            raise RepositoryNotFoundError(
                detail=f"No published repository {repository_id} is granted to library or "
                f"repository {tenant_id}"
            )
        read = await load_upstream(session, repository_id)
        upstream, release = read.content, read.release
        # What the release read saw, for the marks, when it has a digest to say so.
        stored = await stored_rows(session, repository_id) if release and release.digest else None
        noted, warned = await notes_since(
            session, repository_id, copy.synced_release_id, upto=release.number if release else None
        )
    local = await load_content(session, tenant_id)
    links = local.links
    updates = Updates(repository_id=repository_id, release=release, upstream=upstream, local=local)
    up_namer, local_namer = origin_namer(upstream), _local_namer(local, repository_id)
    up_index, local_index = index_entities(upstream), index_entities(local)
    labels = {
        str(upstream.origin("stat_definition", d)): definition["name"]
        for d, definition in upstream.definitions.items()
    }

    for kind in _ROW_KINDS:
        for local_id, origin in getattr(links, kind).items():
            if links.origin_tenant.get(origin) != repository_id or origin in links.merged:
                continue
            if origin not in _rows(upstream, kind) or not upstream.own(kind, origin):
                updates.removed.append(
                    RowRef(kind, origin, local_id, _row_name(local, kind, local_id))
                )
                continue
            base = links.snapshots[origin]
            upstream_snapshot = _snapshot(upstream, kind, origin, up_namer, up_index)
            local_snapshot = _snapshot(local, kind, local_id, local_namer, local_index)
            changes = diff(base, upstream_snapshot, local_snapshot, labels)
            if changes:
                updates.changed.append(
                    RowChange(
                        kind,
                        origin,
                        local_id,
                        _row_name(local, kind, local_id),
                        changes,
                        base,
                        upstream_snapshot,
                    )
                )
        for origin in sorted(links.deleted.get(kind, ()), key=str):
            if links.origin_tenant.get(origin) == repository_id:
                updates.deleted_locally.append(
                    RowRef(kind, origin, None, str(links.snapshots[origin].get("name", "")))
                )

    # Added upstream: the repository's own rows this tenant has no link for.
    local_group_names = {g["name"] for g in local.groups.values()}
    local_def_names = {d["name"] for d in local.definitions.values()}
    local_slugs = set(local.slugs.values())
    local_template_names = {t["name"] for t in local.templates.values()}
    for kind in _ADD_ORDER:
        for row_id in _rows(upstream, kind):
            if not upstream.own(kind, row_id) or row_id in links.snapshots:
                continue
            name = _row_name(upstream, kind, row_id)
            collision = None
            if kind == "stat_group" and name in local_group_names:
                collision = Collision(
                    repository_id, "stat_group", row_id, name, None, ["rename", "merge", "skip"]
                )
            elif kind == "stat_definition" and name in local_def_names:
                collision = Collision(
                    repository_id,
                    "stat_definition",
                    row_id,
                    name,
                    None,
                    ["rename", "merge", "skip"],
                )
            elif kind == "template" and name in local_template_names:
                collision = Collision(
                    repository_id, "template", row_id, name, None, ["rename", "skip"]
                )
            elif kind == "entity" and upstream.slugs.get(row_id) in local_slugs:
                collision = Collision(
                    repository_id, "slug", row_id, upstream.slugs[row_id], None, ["rename", "skip"]
                )
            updates.added.append(Added(kind, row_id, name, collision))
    _find_attachment_updates(updates, tenant_id=tenant_id)
    _name_the_changes(updates)
    updates.breaking = noted
    updates.warnings = warned
    _mark(updates, stored)
    await _hide(session, updates, tenant_id)
    return updates


def _mark(updates: Updates, stored: dict[Key, Any] | None) -> None:
    """Says of each row and attachment whether the repository's is what its latest release saw,
    and what releases since the tenant last updated called breaking about it (ADR 0208). The
    state is null for a repository whose latest release has no digest."""
    assert updates.upstream is not None
    live = live_rows(updates.upstream) if stored is not None else {}

    def mark(item: Any, key: Key) -> None:
        # A game system and a template are not in the digest (ADR 0469): no state is said of them.
        known = stored is not None and key[0] in DIGEST_KINDS
        item.state = state_of(stored, live, key) if known and stored is not None else None
        item.breaking = updates.breaking.get(key, [])

    rows: list[Any] = [
        *updates.changed,
        *updates.removed,
        *updates.deleted_locally,
        *updates.added,
    ]
    for row in rows:
        mark(row, (row.kind, row.source_id, None))
    for a in (
        *updates.attachments_added,
        *updates.attachments_removed,
        *updates.attachments_deleted_locally,
    ):
        mark(a, ("attachment", a.child_source_id, a.parent_source_id))
        a.warnings = updates.warnings.get(("attachment", a.child_source_id, a.parent_source_id), [])


async def _hide(session: AsyncSession, updates: Updates, tenant_id: uuid.UUID) -> None:
    """Takes what an update does to the entries the library hides out of the lists a library reads
    and counts it (ADR 0437): the entries of a repository the library hides are not named, so their
    changes, additions and removals are `updates.hidden`, which `apply_updates` applies with the
    rest; and the name of a hidden entry that a visible row mentions (a parent it has, say) is
    "a hidden entry". Only a library hides."""
    assert updates.upstream is not None
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None or tenant.kind is TenantKind.REPOSITORY or not tenant.hides_entries:
        return
    hidden_repositories = hidden_sources(
        list(
            await session.scalars(
                select(RepositoryCopy.carries).where(RepositoryCopy.tenant_id == tenant_id)
            )
        )
    )
    held = set(
        await session.scalars(
            select(RepositoryCopyLinkEntity.source_id).where(
                RepositoryCopyLinkEntity.tenant_id == tenant_id,
                RepositoryCopyLinkEntity.hidden.is_(True),
            )
        )
    )
    origins = updates.upstream.links.origin_tenant

    def hidden_entry(ref: Any) -> bool:
        try:
            origin = uuid.UUID(str(ref))
        except ValueError:
            return False
        return origin in held or origins.get(origin) in hidden_repositories

    if updates.repository_id in hidden_repositories:
        if updates.release is not None:
            updates.release = replace(
                updates.release,
                breaking_rows=scrub_rows(updates.release.breaking_rows),
                warning_rows=scrub_rows(updates.release.warning_rows),
            )
        hidden = HiddenChanges()
        hidden.changed_rows = [r for r in updates.changed if r.kind == "entity"]
        hidden.removed_rows = [r for r in updates.removed if r.kind == "entity"]
        hidden.added_rows = [a for a in updates.added if a.kind == "entity"]
        updates.changed = [r for r in updates.changed if r.kind != "entity"]
        updates.removed = [r for r in updates.removed if r.kind != "entity"]
        updates.added = [a for a in updates.added if a.kind != "entity"]
        updates.hidden = hidden if hidden.total else None
    for row in updates.changed:
        for change in row.fields:
            for kind, ref in mentioned(change):
                if kind == "entity" and hidden_entry(ref):
                    updates.names[ref] = HIDDEN_ENTRY
    for attachments in (
        updates.attachments_added,
        updates.attachments_removed,
        updates.attachments_deleted_locally,
    ):
        for a in attachments:
            if hidden_entry(a.child_source_id):
                a.child_name = HIDDEN_ENTRY
            if hidden_entry(a.parent_source_id):
                a.parent_name = HIDDEN_ENTRY


def _local_entity(
    upstream: Content,
    local: Content,
    tenant_id: uuid.UUID,
    origin: uuid.UUID,
    by_origin: dict[uuid.UUID, uuid.UUID],
) -> uuid.UUID | None:
    """The tenant's own row for an entity named by origin: its copy, or the
    tenant's own row that the repository copied from it (ADR 0120). `by_origin` is
    `local.links.local_of("entity")`, inverted once by the caller: doing it here, for each end of
    each attachment, was the square of the content (ADR 0285, R2)."""
    row = by_origin.get(origin)
    if row is None and upstream.links.origin_tenant.get(origin) == tenant_id:
        return origin if origin in local.entities else None
    return row


def _find_attachment_updates(updates: Updates, *, tenant_id: uuid.UUID) -> None:
    """The attachments the repository has now against the ones this tenant took
    (ADR 0172). Added: it has one the tenant took no record of, which includes one
    a copy dropped for want of an end. Removed: the tenant took one it no longer
    has. Deleted locally: the tenant took one, and removed its edge, both rows
    still here. A removed one that is also gone from the tenant is only removed."""
    upstream, local = updates.upstream, updates.local
    assert upstream is not None and local is not None
    theirs = {a.pair: a for a in attachments_of(upstream)}
    taken = local.links.attachments.get(updates.repository_id, set())
    by_origin = local.links.local_of("entity")
    edges = set(local.prototypes)
    known = {upstream.origin("entity", e): name for e, name in upstream.entities.items()}

    def name(origin: uuid.UUID, row: uuid.UUID | None) -> str:
        if row is not None:
            return local.entities[row]
        snapshot = local.links.snapshots.get(origin)
        return str(snapshot.get("name", "")) if snapshot else known.get(origin, "")

    def ref(pair: tuple[uuid.UUID, uuid.UUID]) -> AttachmentRef:
        child_source, parent_source = pair
        child = _local_entity(upstream, local, tenant_id, child_source, by_origin)
        parent = _local_entity(upstream, local, tenant_id, parent_source, by_origin)
        return AttachmentRef(
            child_source,
            child,
            name(child_source, child),
            parent_source,
            parent,
            name(parent_source, parent),
        )

    def order(refs: list[AttachmentRef]) -> list[AttachmentRef]:
        return sorted(refs, key=lambda r: (r.child_name, r.parent_name, str(r.pair)))

    for pair in theirs.keys() - taken:
        added = ref(pair)
        if added.child_local_id is None:
            added.reason = "the item it attaches to isn't here"
        elif added.parent_local_id is None:
            added.reason = "the prototype it attaches isn't here"
        updates.attachments_added.append(added)
    for pair in taken - theirs.keys():
        updates.attachments_removed.append(ref(pair))
    for pair in taken & theirs.keys():
        both = ref(pair)
        if (
            both.child_local_id is not None
            and both.parent_local_id is not None
            and (both.child_local_id, both.parent_local_id) not in edges
        ):
            updates.attachments_deleted_locally.append(both)
    updates.attachments_added = order(updates.attachments_added)
    updates.attachments_removed = order(updates.attachments_removed)
    updates.attachments_deleted_locally = order(updates.attachments_deleted_locally)


# --- Applying ----------------------------------------------------------------------


@dataclass
class UpdateAction:
    kind: RowKind
    source_id: uuid.UUID
    action: Literal["apply", "add", "detach"]
    keep_local: list[str] = field(default_factory=list)
    take_upstream: list[str] = field(default_factory=list)
    resolution: Resolution | None = None
    confirm: bool = False


@dataclass
class NotApplied:
    kind: str
    source_id: uuid.UUID
    field: str
    reason: str
    # The row, and the stat or parent the field is about, in words (ADR 0197).
    name: str | None = None
    label: str | None = None


@dataclass
class AttachmentAction:
    child_source_id: uuid.UUID
    parent_source_id: uuid.UUID
    action: Literal["add", "detach"]

    @property
    def pair(self) -> tuple[uuid.UUID, uuid.UUID]:
        return (self.child_source_id, self.parent_source_id)


@dataclass
class ApplyResult:
    applied: int = 0
    added: int = 0
    detached: int = 0
    attachments_added: int = 0
    attachments_detached: int = 0
    not_applied: list[NotApplied] = field(default_factory=list)
    # What was taken of the entries the library hides, as counts (ADR 0437).
    hidden: HiddenChanges | None = None


class _Applier:
    """Writes the chosen fields of changed rows onto the tenant's copies."""

    def __init__(
        self, session: AsyncSession, tenant_id: uuid.UUID, local: Content, names: Names
    ) -> None:
        self.session = session
        self.tenant_id = tenant_id
        self.local = local
        self.names = names
        self.origin_to_local = {
            kind: local.links.local_of(kind) for kind in ("entity", "stat_group", "stat_definition")
        }
        self.value_types = {d: row["value_type"] for d, row in local.definitions.items()}
        self.result = ApplyResult()

    def resolve(self, kind: str, origin: str) -> uuid.UUID | None:
        if origin.startswith("local:"):
            return uuid.UUID(origin.removeprefix("local:"))
        origin_id = uuid.UUID(origin)
        local = self.origin_to_local[kind].get(origin_id)
        if local is not None:
            return local
        # The tenant's own row, which the repository copied from it (ADR 0120).
        return origin_id if origin_id in _rows(self.local, kind) else None

    def skip(self, row: RowChange, name: str, reason: str) -> None:
        prefix, _, stat = name.partition(":")
        label = self.names.name(_KEY_KIND[prefix], stat) if prefix in _KEYED else None
        self.result.not_applied.append(
            NotApplied(row.kind, row.source_id, name, reason, row.name, label)
        )

    async def apply(self, row: RowChange, chosen: list[FieldChange]) -> set[str]:
        """Applies `chosen`; returns the fields it couldn't apply."""
        failed: set[str] = set()
        # An entry's kinds first: a field of a kind the update adds (a clock's `ticking`, say) needs
        # the kind's marker row to be there.
        chosen = sorted(chosen, key=lambda c: c.field != "kinds")
        for change in chosen:
            ok = await getattr(self, f"_{row.kind}")(row, change)
            if not ok:
                failed.add(change.field)
        return failed

    # entity ---------------------------------------------------------------

    async def _entity(self, row: RowChange, change: FieldChange) -> bool:
        e, t, s = row.local_id, self.tenant_id, self.session
        name = change.field
        if name in (
            "calendar_period",
            "observance_calendar",
            "edition_book",
            "scene_telling_scene",
            "scene_appearance_scene",
        ):
            return await self._resting(row, change)
        if name == "observance_rule":
            from lorenzo_calendar import CalendarDefinition, RecurrenceRule, validate_recurrence

            observance = await s.get(CalendarObservance, e)
            if observance is None and change.upstream is None:
                # The kind went with this update.
                return True
            if observance is None:
                self.skip(row, name, "The local entry is no longer an observance")
                return False
            await s.execute(
                select(Entity.id)
                .where(Entity.tenant_id == t, Entity.id.in_([e, observance.calendar_entity_id]))
                .order_by(Entity.id)
                .with_for_update()
            )
            calendar = await s.scalar(
                select(Calendar)
                .where(Calendar.entity_id == observance.calendar_entity_id, Calendar.tenant_id == t)
                .with_for_update()
            )
            assert calendar is not None
            rule = RecurrenceRule.model_validate(change.upstream)
            try:
                validate_recurrence(CalendarDefinition.model_validate(calendar.definition), rule)
            except ValueError:
                self.skip(row, name, "This rule does not fit the local calendar definition")
                return False
            observance.rule = rule.model_dump(mode="json")
            await s.execute(
                update(Entity)
                .where(Entity.id == e, Entity.tenant_id == t)
                .values(updated_at=func.now())
            )
            return True
        if name == "clock_relationships":
            from lorenzo_api.clock_conversion import RelationDefinition, canonical
            from lorenzo_api.models import Clock, ClockRelationship
            from lorenzo_api.routers.clocks import mutation_lock

            await mutation_lock(s, t)
            relation_replacements = []
            for record in change.upstream or []:
                target = self.resolve("entity", record["clock"])
                clocks = list(
                    await s.scalars(
                        select(Clock).where(
                            Clock.tenant_id == t,
                            Clock.entity_id.in_([e, target]),
                            Clock.ticking.is_(True),
                        )
                    )
                )
                if len(clocks) != 2 or target is None:
                    self.skip(row, name, "Copy two ticking clocks before their relationship")
                    return False
                first, second, relation_definition = canonical(
                    e, target, RelationDefinition.model_validate(record["data"])
                )
                relation_replacements.append(
                    ClockRelationship(
                        tenant_id=t,
                        clock_entity_id=first,
                        reference_clock_entity_id=second,
                        data=relation_definition.model_dump(),
                        is_shared=record["is_shared"],
                    )
                )
            await s.execute(
                delete(ClockRelationship).where(
                    ClockRelationship.tenant_id == t,
                    (ClockRelationship.clock_entity_id == e)
                    | (ClockRelationship.reference_clock_entity_id == e),
                )
            )
            s.add_all(relation_replacements)
            await s.flush()
            return True
        if name in {"clock_readings", "calendar_reckonings"}:
            from lorenzo_api.clock_values import ReadingRange
            from lorenzo_api.models import (
                CalendarReckoning,
                Clock,
                ClockRelationship,
                EventClockReading,
            )
            from lorenzo_api.routers.clocks import ReckoningIn, mutation_lock

            await mutation_lock(s, t)
            clock_model: type[EventClockReading] | type[CalendarReckoning] = (
                EventClockReading if name == "clock_readings" else CalendarReckoning
            )
            source_column = (
                EventClockReading.event_entity_id
                if name == "clock_readings"
                else CalendarReckoning.calendar_entity_id
            )
            replacements = []
            for record in change.upstream or []:
                clock_id = self.resolve("entity", record["clock"])
                clock = await s.get(Clock, clock_id) if clock_id else None
                if clock is None or clock.tenant_id != t or not clock.ticking:
                    self.skip(row, name, "Copy a ticking Clock before its records")
                    return False
                try:
                    if name == "clock_readings":
                        data = ReadingRange.model_validate(record["data"]).model_dump()
                    else:
                        from lorenzo_calendar import CalendarDefinition, to_day

                        parsed = ReckoningIn.model_validate(record["data"])
                        definition = await s.scalar(
                            select(Calendar.definition)
                            .where(Calendar.entity_id == e, Calendar.tenant_id == t)
                            .with_for_update()
                        )
                        to_day(CalendarDefinition.model_validate(definition), parsed.date)
                        data = parsed.model_dump(mode="json", exclude={"is_shared"})
                except ValueError:
                    self.skip(row, name, "Review records against the local calendar and clocks")
                    return False
                replacements.append(
                    clock_model(
                        **{
                            source_column.key: e,
                            "clock_entity_id": clock_id,
                            "tenant_id": t,
                            "data": data,
                            "is_shared": record["is_shared"],
                        }
                    )
                )
            await s.execute(
                delete(clock_model).where(source_column == e, clock_model.tenant_id == t)
            )
            s.add_all(replacements)
            await s.flush()
            return True
        if (
            name.startswith(("map_", "placements:"))
            and change.upstream is None
            and await s.get(Map, e) is None
        ):
            # The Map went with its kind (in this update or an earlier one), and what it held
            # went with it.
            return True
        if name == "map_system":
            from lorenzo_map import MapDocumentError, validate_system

            map_row = await s.get(Map, e)
            if map_row is None or map_row.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a Map")
                return False
            try:
                map_row.system = validate_system(change.upstream)
            except MapDocumentError as error:
                self.skip(row, name, error.reason)
                return False
            return True
        if name == "map_theme":
            from lorenzo_map import keep_theme_hint

            map_row = await s.get(Map, e)
            if map_row is None or map_row.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a Map")
                return False
            map_row.theme_hint = keep_theme_hint(change.upstream)
            return True
        if name == "map_view":
            map_row = await s.get(Map, e)
            if map_row is None or map_row.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a Map")
                return False
            map_row.view = change.upstream
            return True
        if name == "map_subject":
            map_row = await s.get(Map, e)
            if map_row is None or map_row.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a Map")
                return False
            if change.upstream is None:
                map_row.subject_entity_id = None
                return True
            depicted = self.resolve("entity", change.upstream)
            if depicted is None or await s.get(Location, depicted) is None:
                self.skip(row, name, "Copy the Location it shows first")
                return False
            map_row.subject_entity_id = depicted
            return True
        if name.startswith("placements:"):
            from lorenzo_map import MapDocumentError, validate_placement

            placed_on = await s.get(Map, e)
            if placed_on is None:
                self.skip(row, name, "The local entry is no longer a Map")
                return False
            drawn = self.resolve("entity", name.partition(":")[2])
            if drawn is None or await s.get(Entity, drawn) is None:
                self.skip(row, name, "Copy the entry it draws first")
                return False
            placed = await s.get(MapPlacement, (e, drawn))
            if not change.upstream:
                if placed is not None:
                    await s.delete(placed)
                return True
            upstream_placement = change.upstream
            try:
                checked = validate_placement(
                    upstream_placement["geometry"],
                    upstream_placement["role"],
                    upstream_placement["style"],
                    upstream_placement["z"],
                    placed_on.system,
                )
            except MapDocumentError as error:
                self.skip(row, name, error.reason)
                return False
            placement_columns: dict[str, Any] = {
                "geometry": checked.geometry,
                "role": checked.role,
                "style": checked.style,
                "z": checked.z,
                "bytes": checked.bytes,
                "minx": checked.bbox[0],
                "miny": checked.bbox[1],
                "maxx": checked.bbox[2],
                "maxy": checked.bbox[3],
            }
            if placed is None:
                s.add(
                    MapPlacement(
                        map_entity_id=e, entry_entity_id=drawn, tenant_id=t, **placement_columns
                    )
                )
            else:
                for field_name, field_value in placement_columns.items():
                    setattr(placed, field_name, field_value)
            await s.flush()
            return True
        if name == "connection":
            joined = await s.get(Connection, e)
            if joined is None and change.upstream is None:
                # The kind went with this update (ADR 0559).
                return True
            if joined is None or joined.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a connection")
                return False
            end_a = self.resolve("entity", change.upstream["end_a"])
            end_b = self.resolve("entity", change.upstream["end_b"])
            if end_a is None or end_b is None or end_a == end_b:
                self.skip(row, name, "Copy the entries it joins first")
                return False
            joined.end_a = end_a
            joined.end_b = end_b
            joined.one_way = True if change.upstream["one_way"] else None
            await s.flush()
            return True
        if name == "relationship":
            tied = await s.get(Relationship, e)
            if tied is None and change.upstream is None:
                return True
            if tied is None or tied.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a relationship")
                return False
            end_a = self.resolve("entity", change.upstream["end_a"])
            end_b = self.resolve("entity", change.upstream["end_b"])
            if end_a is None or end_b is None or end_a == end_b:
                self.skip(row, name, "Copy the entries it ties first")
                return False
            tied.end_a = end_a
            tied.end_b = end_b
            tied.one_way = True if change.upstream["one_way"] else None
            # A limit in time follows when its Event is here; otherwise it is left unset (ADR 0405).
            tied.starts_at = (
                self.resolve("entity", change.upstream["starts_at"])
                if change.upstream.get("starts_at")
                else None
            )
            tied.ends_at = (
                self.resolve("entity", change.upstream["ends_at"])
                if change.upstream.get("ends_at")
                else None
            )
            if tied.starts_at is not None and tied.starts_at == tied.ends_at:
                tied.ends_at = None
            await s.flush()
            # The chain follows, by the steps' names; a step not copied here is left out and the
            # rest are renumbered from 1 (ADR 0402).
            from lorenzo_api.models import RelationshipThrough

            await s.execute(
                delete(RelationshipThrough).where(
                    RelationshipThrough.relationship_entity_id == e,
                    RelationshipThrough.tenant_id == t,
                )
            )
            steps = [self.resolve("entity", via) for via in change.upstream.get("through", [])]
            held = [via for via in steps if via is not None and via != e]
            held = [via for via in held if await s.get(Relationship, via) is not None]
            for step, via in enumerate(dict.fromkeys(held), start=1):
                s.add(
                    RelationshipThrough(
                        relationship_entity_id=e, step=step, via_entity_id=via, tenant_id=t
                    )
                )
            await s.flush()
            return True
        if name == "social_web":
            from lorenzo_api.models import SocialWebEntry, SocialWebType

            web = await s.get(SocialWeb, e)
            if web is None and change.upstream is None:
                # The kind went with this update (ADR 0560).
                return True
            if web is None or web.tenant_id != t:
                self.skip(row, name, "The local entry is no longer a social web")
                return False
            up = change.upstream
            web.layout = up["layout"]
            web.layout_seed = up["layout_seed"]
            web.theme_hint = up["theme_hint"]
            web.view = up["view"]
            web.standing_stat_id = (
                self.resolve("stat_definition", up["standing_stat"])
                if up["standing_stat"]
                else None
            )
            web.as_of_event = (
                self.resolve("entity", up["as_of_event"]) if up["as_of_event"] else None
            )
            # Members and types follow by name; one not copied here is left out (ADR 0406).
            await s.execute(
                delete(SocialWebEntry).where(
                    SocialWebEntry.web_entity_id == e, SocialWebEntry.tenant_id == t
                )
            )
            await s.execute(
                delete(SocialWebType).where(
                    SocialWebType.web_entity_id == e, SocialWebType.tenant_id == t
                )
            )
            for member in up["members"]:
                local_entry = self.resolve("entity", member["entry"])
                if local_entry is not None and local_entry != e:
                    s.add(
                        SocialWebEntry(
                            web_entity_id=e,
                            entry_entity_id=local_entry,
                            tenant_id=t,
                            x=member["x"],
                            y=member["y"],
                        )
                    )
            for kind_name in dict.fromkeys(up["types"]):
                local_kind = self.resolve("entity", kind_name)
                if local_kind is not None:
                    s.add(SocialWebType(web_entity_id=e, type_entity_id=local_kind, tenant_id=t))
            await s.flush()
            return True
        if name == "place":
            if await s.get(Entity, e) is None:
                self.skip(row, name, "The local entry is gone")
                return False
            existing = await s.get(EntityLocation, e)
            if not change.upstream:
                if existing is not None:
                    await s.delete(existing)
                return True
            target = self.resolve("entity", change.upstream["location"])
            if target is None or await s.get(Location, target) is None:
                self.skip(row, name, "Copy the Location it is at first")
                return False
            if await s.get(Containment, e) is not None:
                self.skip(row, name, "It is in a container here, which places it")
                return False
            if existing is None:
                s.add(EntityLocation(entity_id=e, location_entity_id=target, tenant_id=t))
            else:
                existing.location_entity_id = target
            await s.flush()
            return True
        if name == "frame_axes":
            from lorenzo_api.frames import AXES
            from lorenzo_api.models import Frame

            if await s.get(Entity, e) is None:
                self.skip(row, name, "The local entry is gone")
                return False
            wanted_axes = {axis for axis in (change.upstream or []) if axis in AXES}
            have = set(
                await s.scalars(
                    select(Frame.axis).where(Frame.tenant_id == t, Frame.entity_id == e)
                )
            )
            for axis in have - wanted_axes:
                await s.execute(
                    delete(Frame).where(
                        Frame.tenant_id == t, Frame.entity_id == e, Frame.axis == axis
                    )
                )
            for axis in sorted(wanted_axes - have):
                s.add(Frame(entity_id=e, axis=axis, tenant_id=t))
            await s.flush()
            return True
        if name == "frames":
            from lorenzo_api.exceptions import InvalidFrameError
            from lorenzo_api.frames import AXES, check_membership, lock_frames
            from lorenzo_api.models import Frame

            if await s.get(Entity, e) is None:
                self.skip(row, name, "The local entry is gone")
                return False
            wanted_frames: dict[str, uuid.UUID] = {}
            for axis, frame_name in (change.upstream or {}).items():
                target = self.resolve("entity", frame_name)
                if axis not in AXES or target is None or await s.get(Frame, (target, axis)) is None:
                    self.skip(row, name, "Copy the frame it is on first")
                    return False
                wanted_frames[axis] = target
            await lock_frames(s, t)
            try:
                for axis, target in wanted_frames.items():
                    await check_membership(s, tenant_id=t, entity_id=e, axis=axis, frame_id=target)
            except InvalidFrameError:
                self.skip(row, name, "That would make the frames here loop")
                return False
            await s.execute(
                delete(EntityFrame).where(EntityFrame.tenant_id == t, EntityFrame.entity_id == e)
            )
            for axis, target in wanted_frames.items():
                s.add(EntityFrame(entity_id=e, axis=axis, frame_entity_id=target, tenant_id=t))
            await s.flush()
            return True
        if name == "part_of":
            from lorenzo_api.exceptions import LocationTreeError
            from lorenzo_api.locations import clear_part_of, set_part_of

            if await s.get(Location, e) is None:
                self.skip(row, name, "The local entry is no longer a Location")
                return False
            if not change.upstream:
                await clear_part_of(s, tenant_id=t, child=e)
                return True
            parent = self.resolve("entity", change.upstream["parent"])
            if parent is None or await s.get(Location, parent) is None:
                self.skip(row, name, "Copy the Location it is part of first")
                return False
            ordinal = change.upstream["ordinal"]
            try:
                await set_part_of(
                    s,
                    tenant_id=t,
                    child=e,
                    parent=parent,
                    ordinal=None if ordinal is None else Decimal(ordinal),
                )
            except LocationTreeError:
                self.skip(row, name, "That would make the Locations here loop")
                return False
            return True
        if name == "clock_ticking":
            from lorenzo_api.models import (
                CalendarReckoning,
                Clock,
                ClockRelationship,
                EventClockReading,
            )
            from lorenzo_api.routers.clocks import mutation_lock

            await mutation_lock(s, t)
            clock = await s.scalar(
                select(Clock).where(Clock.entity_id == e, Clock.tenant_id == t).with_for_update()
            )
            if clock is None and change.upstream is None:
                # The clock kind went upstream too, and its value with it.
                return True
            if clock is None:
                self.skip(row, name, "The local entry is no longer a Clock")
                return False
            if not change.upstream and (
                await s.scalar(
                    select(EventClockReading.clock_entity_id)
                    .where(EventClockReading.clock_entity_id == e)
                    .limit(1)
                )
                or await s.scalar(
                    select(CalendarReckoning.clock_entity_id)
                    .where(CalendarReckoning.clock_entity_id == e)
                    .limit(1)
                )
            ):
                self.skip(row, name, "Resolve dependent clock records before changing Clock mode")
                return False
            if not change.upstream and await s.scalar(
                select(ClockRelationship.clock_entity_id)
                .where(
                    (ClockRelationship.clock_entity_id == e)
                    | (ClockRelationship.reference_clock_entity_id == e)
                )
                .limit(1)
            ):
                self.skip(row, name, "Resolve dependent clock records before changing Clock mode")
                return False
            clock.ticking = bool(change.upstream)
            clock.updated_at = datetime.now(UTC)
            return True
        if name == "calendar_definition":
            from lorenzo_calendar import CalendarDefinition

            if change.upstream is None and await s.get(Calendar, e) is None:
                # The kind went with this update (ADR 0560).
                return True
            calendar_definition = CalendarDefinition.model_validate(change.upstream).model_dump(
                mode="json"
            )
            # Match direct edits/materialization: lock the entry before its definition.
            await s.execute(
                select(Entity.id).where(Entity.id == e, Entity.tenant_id == t).with_for_update()
            )
            calendar = await s.scalar(
                select(Calendar)
                .where(Calendar.entity_id == e, Calendar.tenant_id == t)
                .with_for_update()
            )
            if calendar is None:
                self.skip(row, name, "The local entry is no longer a calendar")
                return False
            from lorenzo_api.calendar_periods import validate_materialized_periods

            await validate_materialized_periods(
                s, t, e, CalendarDefinition.model_validate(calendar_definition)
            )
            calendar.definition = calendar_definition
            await s.execute(
                update(Entity)
                .where(Entity.id == e, Entity.tenant_id == t)
                .values(updated_at=func.now())
            )
            return True
        if name == "name":
            await s.execute(
                update(Entity)
                .where(Entity.id == e, Entity.tenant_id == t)
                .values(name=change.upstream)
            )
            return True
        if name == "kinds":
            return await self._kinds(row, change)
        if name == "starts_inactive":
            await s.execute(
                update(Item)
                .where(Item.entity_id == e, Item.tenant_id == t)
                .values(starts_inactive=bool(change.upstream))
            )
            if "item" not in row.upstream.get("kinds", []):
                # A feature that is no item: the value is the feature's.
                await s.execute(
                    update(Feature)
                    .where(Feature.entity_id == e, Feature.tenant_id == t)
                    .values(starts_inactive=bool(change.upstream))
                )
            return True
        if name == "feature_starts_inactive":
            # An item that is also a feature: the feature's own value.
            await s.execute(
                update(Feature)
                .where(Feature.entity_id == e, Feature.tenant_id == t)
                .values(starts_inactive=bool(change.upstream))
            )
            return True
        if name == "repeatable":
            await s.execute(
                update(Feature)
                .where(Feature.entity_id == e, Feature.tenant_id == t)
                .values(repeatable=bool(change.upstream))
            )
            return True
        if name == "grant_rules":
            # The entry's rules are replaced by the repository's, in its order (ADR 0455); one
            # that needs an entry or a stat not copied here is left out and said.
            await s.execute(
                delete(GrantRule).where(GrantRule.entry_id == e, GrantRule.tenant_id == t)
            )
            complete = True
            for position, up in enumerate(change.upstream or []):
                complete = await self._make_rule(e, position, up) and complete
            if not complete:
                self.skip(row, name, "a rule needs an entry or a stat that isn't copied here")
            return complete
        if name == "prerequisites":
            if await s.get(Feature, e) is None:
                self.skip(row, name, "The local entry is no longer a feature")
                return False
            await s.execute(
                delete(FeaturePrerequisite).where(
                    FeaturePrerequisite.feature_id == e, FeaturePrerequisite.tenant_id == t
                )
            )
            complete = True
            position = 0
            for up in change.upstream or []:
                stat = self.resolve("stat_definition", up["stat"])
                right = (
                    self.resolve("stat_definition", up["right_stat"]) if up["right_stat"] else None
                )
                if stat is None or (up["right_stat"] and right is None):
                    complete = False
                    continue
                s.add(
                    FeaturePrerequisite(
                        tenant_id=t,
                        feature_id=e,
                        position=position,
                        stat_definition_id=stat,
                        comparator=up["comparator"],
                        right_constant=(
                            None if up["constant"] is None else Decimal(up["constant"])
                        ),
                        right_stat_definition_id=right,
                    )
                )
                position += 1
            await s.flush()
            if not complete:
                self.skip(row, name, "a prerequisite reads a stat that isn't copied here")
            return complete
        if name == "in_public_catalog":
            if change.upstream is None:
                # The entry stopped being an item upstream: the kind is what is removed, or
                # refused, and a refusal must not make the item private on the way.
                return True
            await s.execute(
                update(Item)
                .where(Item.entity_id == e, Item.tenant_id == t)
                .values(in_public_catalog=bool(change.upstream))
            )
            return True
        if name == "slug":
            await s.execute(
                delete(EntitySlug).where(EntitySlug.entity_id == e, EntitySlug.tenant_id == t)
            )
            if change.upstream is None:
                return True
            taken = await s.scalar(
                select(EntitySlug.entity_id).where(
                    EntitySlug.tenant_id == t, EntitySlug.slug == change.upstream
                )
            )
            if taken is not None:
                self.skip(row, name, f"the slug {change.upstream!r} is taken here")
                return False
            await s.execute(
                insert(EntitySlug).values(entity_id=e, tenant_id=t, slug=change.upstream)
            )
            return True
        if name in ("prototypes", "stat_groups"):
            kind = "entity" if name == "prototypes" else "stat_group"
            model, column = (
                (EntityPrototype, EntityPrototype.prototype_id)
                if name == "prototypes"
                else (EntityStatGroup, EntityStatGroup.stat_group_id)
            )
            ok = True
            for origin in change.removed or []:
                target = self.resolve(kind, origin)
                if target is not None:
                    await s.execute(
                        delete(model).where(
                            model.entity_id == e, column == target, model.tenant_id == t
                        )
                    )
            for origin in change.added or []:
                target = self.resolve(kind, origin)
                if target is None:
                    what = self.names.name(kind, origin) or "what it points at"
                    self.skip(row, name, f"{what} wasn't copied here")
                    ok = False
                    continue
                exists = await s.scalar(
                    select(func.count())
                    .select_from(model)
                    .where(model.entity_id == e, column == target, model.tenant_id == t)
                )
                if exists:
                    continue
                values = {"entity_id": e, "tenant_id": t, column.key: target}
                try:
                    # A savepoint: entity_prototype's own trigger (ADR 0015)
                    # refuses an edge that would close a loop with one the
                    # tenant added itself, and that mustn't sink the rest.
                    async with s.begin_nested():
                        await s.execute(insert(model).values(**values))
                except DBAPIError:
                    self.skip(row, name, "it would make a prototype loop here")
                    ok = False
            return ok
        prefix, _, key = name.partition(":")
        definition = self.resolve("stat_definition", key)
        if definition is None:
            self.skip(row, name, "its stat wasn't copied here")
            return False
        if prefix == "stats":
            await s.execute(
                delete(EntityStat).where(
                    EntityStat.entity_id == e,
                    EntityStat.stat_definition_id == definition,
                    EntityStat.tenant_id == t,
                )
            )
            if change.upstream is None:
                return True
            await s.execute(
                delete(ComputedStat).where(
                    ComputedStat.entity_id == e,
                    ComputedStat.stat_definition_id == definition,
                    ComputedStat.tenant_id == t,
                )
            )
            stored: dict[str, Any]
            if self.value_types.get(definition) is StatValueType.DICE:
                # The upstream value is the notation; the row holds its parts (RFC 0056).
                stored = dict(dice.columns(dice.parse(change.upstream)))
            else:
                stored = {_value_column(self.value_types.get(definition)): change.upstream}
            await s.execute(
                insert(EntityStat).values(
                    entity_id=e, stat_definition_id=definition, tenant_id=t, **stored
                )
            )
            return True
        # formulas
        formula = change.upstream
        inputs: dict[str, uuid.UUID | None] = {}
        # A sum's terms, in order: each term's local stat and coefficient (ADR 0126).
        terms: list[tuple[uuid.UUID | None, str]] = []
        operands: list[tuple[uuid.UUID | None, bool, str | None]] = []
        factors: list[uuid.UUID | None] = []
        select_stats: dict[str, uuid.UUID | None] = {}
        if formula is not None:
            for role in _FORMULA_ROLES:
                if formula.get(role):
                    inputs[role] = self.resolve("stat_definition", formula[role])
            # A product's factors, in order (ADR 0445).
            for factor in formula.get("factors") or []:
                factors.append(self.resolve("stat_definition", factor))
            # A select's result stats by name, each resolved to a local stat (ADR 0446).
            for result in [s["result"] for s in formula.get("steps") or []] + (
                [formula["otherwise"]] if formula.get("otherwise") else []
            ):
                if result.get("stat"):
                    select_stats[result["stat"]] = self.resolve("stat_definition", result["stat"])
            for term in formula.get("terms") or []:
                terms.append((self.resolve("stat_definition", term["source"]), term["coefficient"]))
            # A min or max's inputs, in order: a local stat or a constant (ADR 0444).
            for operand in formula.get("inputs") or []:
                operands.append(
                    (
                        None
                        if operand["source"] is None
                        else self.resolve("stat_definition", operand["source"]),
                        operand["source"] is None,
                        operand["constant"],
                    )
                )
            if (
                None in inputs.values()
                or any(source is None for source, _ in terms)
                or any(factor is None for factor in factors)
                or None in select_stats.values()
                or any(stat is None and not is_constant for stat, is_constant, _ in operands)
            ):
                self.skip(row, name, "a stat its formula uses wasn't copied here")
                return False
        await s.execute(
            delete(ComputedStat).where(
                ComputedStat.entity_id == e,
                ComputedStat.stat_definition_id == definition,
                ComputedStat.tenant_id == t,
            )
        )
        if formula is None:
            return True
        await s.execute(
            delete(EntityStat).where(
                EntityStat.entity_id == e,
                EntityStat.stat_definition_id == definition,
                EntityStat.tenant_id == t,
            )
        )
        keys = {"entity_id": e, "stat_definition_id": definition, "tenant_id": t}
        await s.execute(insert(ComputedStat).values(**keys))
        if formula["kind"] == "select":

            def result_columns(prefix: str, result: dict[str, Any] | None) -> dict[str, Any]:
                result = result or {}
                return {
                    f"{prefix}_number": result.get("number"),
                    f"{prefix}_text": result.get("text"),
                    f"{prefix}_bool": result.get("flag"),
                    f"{prefix}_stat_definition_id": select_stats.get(result.get("stat") or ""),
                }

            await s.execute(
                insert(ComputedStatSelect).values(
                    **keys,
                    source_stat_definition_id=inputs["source"],
                    mode=formula["mode"],
                    **result_columns("otherwise", formula.get("otherwise")),
                )
            )
            await s.execute(
                insert(ComputedStatSelectStep),
                [
                    {
                        **keys,
                        "position": position,
                        "threshold": step["from"],
                        "match_value": step["value"],
                        **result_columns("result", step["result"]),
                    }
                    for position, step in enumerate(formula["steps"])
                ],
            )
        elif formula["kind"] == "product":
            await s.execute(
                insert(ComputedStatProduct).values(
                    **keys,
                    multiplier=formula["multiplier"],
                    offset=formula["offset"],
                    round_mode=formula["round_mode"],
                )
            )
            await s.execute(
                insert(ComputedStatProductFactor),
                [
                    {**keys, "position": position, "source_stat_definition_id": factor}
                    for position, factor in enumerate(factors)
                ],
            )
        elif formula["kind"] == "ratio":
            await s.execute(
                insert(ComputedStatRatio).values(
                    **keys,
                    numerator_stat_definition_id=inputs["numerator"],
                    denominator_stat_definition_id=inputs.get("denominator"),
                    denominator_constant=formula["denominator_constant"],
                    multiplier=formula["multiplier"],
                    offset=formula["offset"],
                    round_mode=formula["round_mode"],
                )
            )
        elif formula["kind"] in ("min", "max"):
            await s.execute(
                insert(ComputedStatExtremum).values(
                    **keys, pick=formula["kind"], round_mode=formula["round_mode"]
                )
            )
            await s.execute(
                insert(ComputedStatExtremumInput),
                [
                    {
                        **keys,
                        "position": position,
                        "source_stat_definition_id": stat,
                        "constant": constant,
                    }
                    for position, (stat, _, constant) in enumerate(operands)
                ],
            )
        elif formula["kind"] == "dice":
            await s.execute(
                insert(ComputedStatDice).values(
                    **keys,
                    count_stat_definition_id=inputs.get("count"),
                    count_constant=formula.get("count_constant"),
                    sides_stat_definition_id=inputs.get("sides"),
                    sides_constant=formula.get("sides_constant"),
                )
            )
        elif formula["kind"] == "dice_value":
            await s.execute(
                insert(ComputedStatDiceValue).values(
                    **keys,
                    source_stat_definition_id=inputs["source"],
                    read_as=formula["as"],
                    round_mode=formula["round_mode"],
                )
            )
        elif formula["kind"] == "linear":
            await s.execute(
                insert(ComputedStatLinear).values(
                    **keys,
                    source_stat_definition_id=inputs["source"],
                    multiplier=formula["multiplier"],
                    offset=formula["offset"],
                    round_mode=formula["round_mode"],
                )
            )
        elif formula["kind"] == "contents":
            await s.execute(
                insert(ComputedStatContents).values(
                    **keys,
                    source_stat_definition_id=inputs.get("source"),
                    aggregate=formula.get("aggregate") or "sum",
                    only_active=bool(formula.get("only_active")),
                    only_kind=formula.get("only_kind"),
                    where_stat_definition_id=inputs.get("where"),
                    if_none=formula.get("if_none"),
                )
            )
        elif formula["kind"] == "sum":
            await s.execute(
                insert(ComputedStatSum).values(
                    **keys, offset=formula["offset"], round_mode=formula["round_mode"]
                )
            )
            await s.execute(
                insert(ComputedStatSumTerm),
                [
                    {
                        **keys,
                        "source_stat_definition_id": source,
                        "coefficient": coefficient,
                        "position": position,
                    }
                    for position, (source, coefficient) in enumerate(terms)
                ],
            )
        else:
            await s.execute(
                insert(ComputedStatComparison).values(
                    **keys,
                    left_stat_definition_id=inputs["left"],
                    comparator=formula["comparator"],
                    right_stat_definition_id=inputs.get("right"),
                    right_constant=formula["right_constant"],
                    true_value=formula["true_value"],
                    false_value=formula["false_value"],
                )
            )
        return True

    async def _make_rule(self, entry: uuid.UUID, position: int, up: dict[str, Any]) -> bool:
        """One of the repository's rules for a library entry, its references found among what is
        copied here; `False` (nothing written) when the category, a stat it reads, or every one
        of its options is not. An option that is not here is left out of a rule that has others."""
        t, s = self.tenant_id, self.session
        category = self.resolve("entity", up["category"]) if up["category"] else None
        count_stat = self.resolve("stat_definition", up["count_stat"]) if up["count_stat"] else None
        kept = list(
            dict.fromkeys(
                o for o in (self.resolve("entity", name) for name in up["options"]) if o is not None
            )
        )
        if (
            (up["category"] and category is None)
            or (up["count_stat"] and count_stat is None)
            or (not up["category"] and not kept)
        ):
            return False
        conditions: list[dict[str, Any]] = []
        for index, condition in enumerate(up["conditions"]):
            stat = self.resolve("stat_definition", condition["stat"])
            right = (
                self.resolve("stat_definition", condition["right_stat"])
                if condition["right_stat"]
                else None
            )
            if stat is None or (condition["right_stat"] and right is None):
                return False
            conditions.append(
                {
                    "position": index,
                    "subject": condition["subject"],
                    "stat_definition_id": stat,
                    "comparator": condition["comparator"],
                    "right_constant": (
                        None if condition["constant"] is None else Decimal(condition["constant"])
                    ),
                    "right_stat_definition_id": right,
                }
            )
        rule = GrantRule(
            tenant_id=t,
            entry_id=entry,
            label=up["label"],
            position=position,
            mode=up["mode"],
            min_count=up["min"],
            max_count=up["max"],
            count_stat_definition_id=count_stat,
            option_category_entry_id=category,
            lasts=up["lasts"],
            changeable=up["changeable"],
        )
        s.add(rule)
        await s.flush()
        for condition in conditions:
            s.add(GrantRuleCondition(tenant_id=t, rule_id=rule.id, **condition))
        for index, option in enumerate(kept):
            s.add(
                GrantRuleOption(
                    rule_id=rule.id, option_entry_id=option, tenant_id=t, position=index
                )
            )
        await s.flush()
        return True

    async def _kinds(self, row: RowChange, change: FieldChange) -> bool:
        """Adds and removes the markers of an entry's kinds (ADR 0217). A kind the library's copy
        does not allow to go is skipped with the reason and is offered again, as an enum value
        still in use is."""
        e, t, s = row.local_id, self.tenant_id, self.session
        ok = True
        for kind in change.removed or []:
            if kind not in _MARKER_MODELS:
                self.skip(
                    row, "kinds", f"a {kind.replace('_', ' ')} is changed in the library itself"
                )
                ok = False
            elif kind == "item" and await inventory_items_inherit(s, tenant_id=t, entity_id=e):
                self.skip(row, "kinds", "an inventory item still inherits from it here")
                ok = False
            elif kind == "being" and await s.get(Character, e) is not None:
                self.skip(row, "kinds", "it is a character here")
                ok = False
            elif kind == "feature" and await feature_is_held(s, tenant_id=t, feature_id=e):
                self.skip(row, "kinds", "a holder still has it here")
                ok = False
            elif kind in MANUSCRIPT_KINDS and await has_manuscript_place(s, t, e):
                self.skip(row, "kinds", "it still has a place in a manuscript here")
                ok = False
            else:
                marker = _MARKER_MODELS[kind]
                try:
                    async with s.begin_nested():
                        await s.execute(
                            delete(marker).where(marker.entity_id == e, marker.tenant_id == t)
                        )
                except IntegrityError:
                    # Something here still refers to the entry as this kind.
                    self.skip(row, "kinds", f"something here still uses it as a {kind}")
                    ok = False
        for kind in change.added or []:
            if kind not in _MARKER_MODELS:
                self.skip(row, "kinds", f"a {kind.replace('_', ' ')} is made in the library itself")
                ok = False
            elif kind == "item" and await s.get(ItemInstance, e) is not None:
                self.skip(row, "kinds", "it is an inventory item here, and never a catalog item")
                ok = False
            elif await s.get(_MARKER_MODELS[kind], e) is None:
                values: dict[str, Any] = {"entity_id": e, "tenant_id": t}
                if kind == "item":
                    values["in_public_catalog"] = bool(row.upstream.get("in_public_catalog"))
                    values["starts_inactive"] = bool(row.upstream.get("starts_inactive"))
                if kind == "feature":
                    values["repeatable"] = bool(row.upstream.get("repeatable"))
                    values["starts_inactive"] = bool(
                        row.upstream.get(
                            "feature_starts_inactive"
                            if "item" in row.upstream.get("kinds", [])
                            else "starts_inactive"
                        )
                    )
                if kind in ("connection", "relationship"):
                    ends = await self._ends(row, kind, e)
                    if ends is None:
                        ok = False
                        continue
                    values.update(ends)
                if kind == "calendar":
                    # A calendar has its definition (ADR 0560); its reckonings follow as their
                    # own field of the same update.
                    from lorenzo_calendar import CalendarDefinition
                    from pydantic import ValidationError

                    try:
                        values["definition"] = CalendarDefinition.model_validate(
                            row.upstream.get("calendar_definition")
                        ).model_dump(mode="json")
                    except ValidationError:
                        self.skip(row, "kinds", "The calendar's definition did not come with it")
                        ok = False
                        continue
                if kind == "social_web":
                    # A social web has its layout; its members, types and the rest follow as
                    # the `social_web` field of the same update.
                    web = row.upstream.get("social_web") or {}
                    if not web.get("layout"):
                        self.skip(row, "kinds", "The social web's layout did not come with it")
                        ok = False
                        continue
                    values["layout"] = web["layout"]
                    values["layout_seed"] = web.get("layout_seed") or 1
                if kind == "map":
                    # A Map has its system (ADR 0336); its look and subject follow as their own
                    # fields of the same update.
                    from lorenzo_map import MapDocumentError, validate_system

                    try:
                        values["system"] = validate_system(row.upstream.get("map_system"))
                    except MapDocumentError as error:
                        self.skip(row, "kinds", error.reason)
                        ok = False
                        continue
                if kind in _RESTING_KINDS:
                    rests_on = await self._rests_on(row, kind, e)
                    if rests_on is None:
                        ok = False
                        continue
                    values.update(rests_on)
                await s.execute(insert(_MARKER_MODELS[kind]).values(**values))
                if kind in _OPEN_AUDIENCE_KINDS and await s.get(EntityAudience, e) is None:
                    s.add(EntityAudience(entity_id=e, tenant_id=t, is_public=True))
        return ok

    async def _ends(self, row: RowChange, kind: str, e: uuid.UUID) -> dict[str, Any] | None:
        """The local ends of a connection or relationship an update adds to an entry (ADR 0559),
        or None, the skip said, when an end is not in the library yet or a relationship would rest
        on one (ADR 0399)."""
        upstream = row.upstream.get(kind) or {}
        end_a = self.resolve("entity", upstream["end_a"]) if upstream.get("end_a") else None
        end_b = self.resolve("entity", upstream["end_b"]) if upstream.get("end_b") else None
        if end_a is None or end_b is None or end_a == end_b:
            self.skip(row, "kinds", f"Copy the entries the {kind} joins first")
            return None
        if kind == "relationship" and (
            e in (end_a, end_b)
            or await self.session.scalar(
                select(func.count()).where(
                    Relationship.tenant_id == self.tenant_id,
                    (Relationship.entity_id.in_([end_a, end_b]))
                    | (Relationship.end_a == e)
                    | (Relationship.end_b == e),
                )
            )
        ):
            self.skip(row, "kinds", "An end of a relationship is never one here")
            return None
        return {
            "end_a": end_a,
            "end_b": end_b,
            "one_way": True if upstream.get("one_way") else None,
        }

    async def _resting(self, row: RowChange, change: FieldChange) -> bool:
        """What a structural kind rests on, changed upstream. Taken with the kind when the update
        adds it (`_rests_on`), so here it is done once the library's row says the same. An
        Edition's Book and a Scene telling's or appearance's Scene follow, as their own routes
        move them; a calendar period's date and an observance's calendar are the library's own
        to change."""
        e, s = row.local_id, self.session
        kind = PARENT_KEYS[change.field]
        marker = await s.get(_MARKER_MODELS[kind], e)
        words = KIND_WORDS[kind]
        if marker is None:
            if change.upstream is None:
                # The kind went with this update.
                return True
            self.skip(row, change.field, f"It is not a {words} here yet")
            return False
        if change.upstream is None:
            # The kind stays here, because the library kept it.
            self.skip(row, change.field, f"It is still a {words} here")
            return False
        if kind == "calendar_period":
            up = change.upstream
            wanted = (
                self.resolve("entity", up["calendar"]),
                up["year"],
                up["segment"],
                up["day"],
                self.resolve("entity", up["parent"]) if up["parent"] else None,
            )
            held = (
                marker.calendar_entity_id,
                marker.year,
                marker.segment,
                marker.day,
                marker.parent_entity_id,
            )
            if wanted != held:
                self.skip(row, change.field, "A calendar period's date is changed here itself")
                return False
            return True
        target = self.resolve("entity", change.upstream)
        if kind == "observance":
            if target != marker.calendar_entity_id:
                self.skip(row, change.field, "An observance's calendar is changed here itself")
                return False
            return True
        model, column = (
            (Book, "book_entity_id") if kind == "edition" else (Scene, "scene_entity_id")
        )
        if (
            target is None
            or (kind == "edition" and target == e)
            or await s.get(model, target) is None
        ):
            self.skip(row, change.field, f"Copy the {model.__name__} it rests on first")
            return False
        setattr(marker, column, target)
        await s.flush()
        return True

    async def _rests_on(self, row: RowChange, kind: str, e: uuid.UUID) -> dict[str, Any] | None:
        """The columns of a calendar period, observance, Edition, Scene telling or Scene
        appearance an update adds to an entry: what it rests on, translated to the library's own
        copy (the 2026-12-14 addenda of ADR 0560 and ADR 0563). None, the skip said, when that copy
        is not here yet or the library cannot hold the kind as the repository does."""
        s, t = self.session, self.tenant_id
        upstream = row.upstream

        def local(ref: Any) -> uuid.UUID | None:
            return self.resolve("entity", ref) if isinstance(ref, str) else None

        if kind in ("edition", "scene_telling", "scene_appearance"):
            model, words, key = {
                "edition": (Book, "Book", "edition_book"),
                "scene_telling": (Scene, "Scene", "scene_telling_scene"),
                "scene_appearance": (Scene, "Scene", "scene_appearance_scene"),
            }[kind]
            target = local(upstream.get(key))
            if target is None or (kind == "edition" and target == e):
                self.skip(row, "kinds", f"Copy the {words} it rests on first")
                return None
            if await s.get(model, target) is None:
                self.skip(row, "kinds", f"The entry it rests on is no {words} here")
                return None
            if kind == "edition":
                return {"book_entity_id": target}
            if kind == "scene_appearance":
                # No Session, as a copy carries it (ADR 0563).
                return {"scene_entity_id": target, "session_entity_id": None, "position": 0}
            return {"scene_entity_id": target}

        from lorenzo_calendar import (
            CalendarDate,
            CalendarDefinition,
            RecurrenceRule,
            segment_for,
            validate_recurrence,
        )
        from pydantic import ValidationError

        period = upstream.get("calendar_period") or {}
        calendar_ref = (
            period.get("calendar")
            if kind == "calendar_period"
            else upstream.get("observance_calendar")
        )
        calendar_id = local(calendar_ref)
        if calendar_id is None:
            self.skip(row, "kinds", "Copy the calendar it rests on first")
            return None
        # Locked as the calendar's own routes lock it.
        calendar = await s.scalar(
            select(Calendar)
            .where(Calendar.entity_id == calendar_id, Calendar.tenant_id == t)
            .with_for_update()
        )
        if calendar is None:
            self.skip(row, "kinds", "The entry it rests on is no calendar here")
            return None
        definition = CalendarDefinition.model_validate(calendar.definition)
        if kind == "observance":
            try:
                rule = RecurrenceRule.model_validate(upstream.get("observance_rule"))
                validate_recurrence(definition, rule)
            except ValidationError, ValueError:
                self.skip(row, "kinds", "This rule does not fit the local calendar definition")
                return None
            return {"calendar_entity_id": calendar_id, "rule": rule.model_dump(mode="json")}
        year, segment, day = period.get("year"), period.get("segment"), period.get("day")
        parent_id = None
        if period.get("parent"):
            parent_id = local(period["parent"])
            if parent_id is None or await s.get(CalendarPeriod, parent_id) is None:
                self.skip(row, "kinds", "Copy the calendar period it rests on first")
                return None
        if segment is not None:
            try:
                segment_for(definition, CalendarDate(year=year, segment=segment, day=day or 1))
            except ValueError:
                self.skip(row, "kinds", "This date does not exist in the local calendar")
                return None
        if await s.scalar(
            select(func.count()).where(
                CalendarPeriod.tenant_id == t,
                CalendarPeriod.calendar_entity_id == calendar_id,
                CalendarPeriod.year == year,
                CalendarPeriod.segment.is_not_distinct_from(segment),
                CalendarPeriod.day.is_not_distinct_from(day),
            )
        ):
            self.skip(row, "kinds", "This date already has its calendar period here")
            return None
        return {
            "calendar_entity_id": calendar_id,
            "year": year,
            "segment": segment,
            "day": day,
            "parent_entity_id": parent_id,
        }

    # stat group -------------------------------------------------------------

    async def _stat_group(self, row: RowChange, change: FieldChange) -> bool:
        g, t, s = row.local_id, self.tenant_id, self.session
        if change.field == "system":
            # The game system is named by its slug, which is the same in every library (ADR 0469).
            system = await self._system_by_slug(change.upstream)
            if change.upstream is not None and system is None:
                self.skip(row, "system", f"the library has no game system {change.upstream!r}")
                return False
            await s.execute(
                update(StatGroup)
                .where(StatGroup.id == g, StatGroup.tenant_id == t)
                .values(system_id=system)
            )
            return True
        if change.field == "name":
            taken = await s.scalar(
                select(StatGroup.id).where(
                    StatGroup.tenant_id == t, StatGroup.name == change.upstream, StatGroup.id != g
                )
            )
            if taken is not None:
                self.skip(row, "name", f"{change.upstream!r} is taken here")
                return False
        await s.execute(
            update(StatGroup)
            .where(StatGroup.id == g, StatGroup.tenant_id == t)
            .values(**{change.field: change.upstream})
        )
        return True

    async def _system_by_slug(self, slug: str | None) -> uuid.UUID | None:
        if slug is None:
            return None
        found: uuid.UUID | None = await self.session.scalar(
            select(System.id).where(System.tenant_id == self.tenant_id, System.slug == slug)
        )
        return found

    # game system ------------------------------------------------------------

    async def _system(self, row: RowChange, change: FieldChange) -> bool:
        system, t, s = row.local_id, self.tenant_id, self.session
        values: dict[str, Any]
        if change.field == "name":
            values = {"name": change.upstream}
        elif change.field == "root":
            root = None if change.upstream is None else self.resolve("entity", change.upstream)
            if change.upstream is not None and root is None:
                self.skip(row, "root", "that entry wasn't copied here")
                return False
            values = {"root_entry_id": root}
        else:
            return False
        await s.execute(
            update(System).where(System.id == system, System.tenant_id == t).values(**values)
        )
        return True

    # template ---------------------------------------------------------------

    async def _template(self, row: RowChange, change: FieldChange) -> bool:
        template, t, s = row.local_id, self.tenant_id, self.session
        values: dict[str, Any]
        if change.field == "name":
            taken = await s.scalar(
                select(Template.id).where(
                    Template.tenant_id == t,
                    Template.name == change.upstream,
                    Template.id != template,
                )
            )
            if taken is not None:
                self.skip(row, "name", f"{change.upstream!r} is taken here")
                return False
            values = {"name": change.upstream}
        elif change.field == "system":
            system = await self._system_by_slug(change.upstream)
            if change.upstream is not None and system is None:
                self.skip(row, "system", f"the library has no game system {change.upstream!r}")
                return False
            values = {"system_id": system}
        elif change.field == "kind":
            values = {"required_kind": change.upstream}
        elif change.field == "ancestor":
            ancestor = None if change.upstream is None else self.resolve("entity", change.upstream)
            if change.upstream is not None and ancestor is None:
                self.skip(row, "ancestor", "that entry wasn't copied here")
                return False
            values = {"required_ancestor_entry_id": ancestor}
        elif change.field == "slots":
            return await self._template_slots(row, change)
        else:
            return False
        await s.execute(
            update(Template)
            .where(Template.id == template, Template.tenant_id == t)
            .values(**values)
        )
        return True

    async def _template_slots(self, row: RowChange, change: FieldChange) -> bool:
        """Replaces a template's slots by the repository's, every group and stat re-pointed to the
        library's copy. A template that would show less than it says is not changed (ADR 0453)."""
        template, t, s = row.local_id, self.tenant_id, self.session
        planned: list[
            tuple[dict[str, Any], uuid.UUID | None, list[uuid.UUID], list[uuid.UUID]]
        ] = []
        for slot in change.upstream or []:
            group = None
            if slot["group"] is not None:
                group = self.resolve("stat_group", slot["group"])
                if group is None:
                    self.skip(row, "slots", "a stat group it shows wasn't copied here")
                    return False
            listed = [self.resolve("stat_definition", stat) for stat, _ in slot["stats"]]
            left_out = [self.resolve("stat_definition", stat) for stat in slot["exclude"]]
            if any(stat is None for stat in listed + left_out):
                self.skip(row, "slots", "a stat it lists wasn't copied here")
                return False
            planned.append(
                (
                    slot,
                    group,
                    [stat for stat in listed if stat is not None],
                    [stat for stat in left_out if stat is not None],
                )
            )
        await s.execute(
            delete(TemplateSlot).where(
                TemplateSlot.template_id == template, TemplateSlot.tenant_id == t
            )
        )
        for position, (slot, group, listed_ids, left_out_ids) in enumerate(planned):
            slot_id = uuid.uuid4()
            await s.execute(
                insert(TemplateSlot).values(
                    id=slot_id,
                    tenant_id=t,
                    template_id=template,
                    position=position,
                    kind=slot["kind"],
                    label=slot["label"],
                    stat_group_id=group,
                    information_type=slot["information_type"],
                    held_order=slot["held_order"],
                )
            )
            taken: set[uuid.UUID] = set()
            for stat, (_, label) in zip(listed_ids, slot["stats"], strict=True):
                if stat in taken:
                    continue
                taken.add(stat)
                await s.execute(
                    insert(TemplateSlotStat).values(
                        slot_id=slot_id,
                        position=len(taken) - 1,
                        tenant_id=t,
                        stat_definition_id=stat,
                        label=label,
                    )
                )
            for stat in dict.fromkeys(left_out_ids):
                await s.execute(
                    insert(TemplateSlotExclusion).values(
                        slot_id=slot_id, stat_definition_id=stat, tenant_id=t
                    )
                )
        return True

    # stat definition --------------------------------------------------------

    async def _stat_definition(self, row: RowChange, change: FieldChange) -> bool:
        d, t, s = row.local_id, self.tenant_id, self.session
        if change.field == "name":
            taken = await s.scalar(
                select(StatDefinition.id).where(
                    StatDefinition.tenant_id == t,
                    StatDefinition.name == change.upstream,
                    StatDefinition.id != d,
                )
            )
            if taken is not None:
                self.skip(row, "name", f"{change.upstream!r} is taken here")
                return False
            await s.execute(
                update(StatDefinition)
                .where(StatDefinition.id == d, StatDefinition.tenant_id == t)
                .values(name=change.upstream)
            )
            return True
        if change.field == "stat_group":
            group = self.resolve("stat_group", change.upstream)
            if group is None:
                self.skip(row, "stat_group", "that stat group wasn't copied here")
                return False
            await s.execute(
                update(StatDefinition)
                .where(StatDefinition.id == d, StatDefinition.tenant_id == t)
                .values(stat_group_id=group)
            )
            return True
        if change.field in _DISPLAY:
            await s.execute(
                update(StatDefinition)
                .where(StatDefinition.id == d, StatDefinition.tenant_id == t)
                .values({change.field: change.upstream})
            )
            return True
        if change.field in _HINTS:
            target = None
            if change.upstream is not None:
                target = self.resolve("stat_definition", change.upstream)
                if target is None:
                    self.skip(row, change.field, "that stat wasn't copied here")
                    return False
            await s.execute(
                update(StatDefinition)
                .where(StatDefinition.id == d, StatDefinition.tenant_id == t)
                .values({f"{change.field}_id": target})
            )
            return True
        # enum_values
        ok = True
        for value in change.removed or []:
            if await enum_value_uses(s, t, d, value):
                self.skip(row, "enum_values", f"{value!r} is still in use here")
                ok = False
                continue
            if await formulas_reading_as_number(s, t, d):
                self.skip(row, "enum_values", "a formula here reads its order as a number")
                ok = False
                continue
            await s.execute(
                delete(StatDefinitionEnumValue).where(
                    StatDefinitionEnumValue.stat_definition_id == d,
                    StatDefinitionEnumValue.tenant_id == t,
                    StatDefinitionEnumValue.value == value,
                )
            )
        existing = set(
            await s.scalars(
                select(StatDefinitionEnumValue.value).where(
                    StatDefinitionEnumValue.stat_definition_id == d,
                    StatDefinitionEnumValue.tenant_id == t,
                )
            )
        )
        for value in change.added or []:
            if value not in existing:
                await s.execute(
                    insert(StatDefinitionEnumValue).values(
                        tenant_id=t, stat_definition_id=d, value=value
                    )
                )
        return ok


def _value_column(value_type: StatValueType | None) -> str:
    return {
        StatValueType.INT: "value_int",
        StatValueType.FLOAT: "value_float",
        StatValueType.BOOL: "value_bool",
    }.get(value_type, "value_text")  # type: ignore[arg-type]


def _next_snapshot(row: RowChange, failed: set[str], kept: set[str]) -> dict[str, Any]:
    """The upstream version, except where a field couldn't be applied: that
    keeps its base, so it's still offered next time. A field kept local
    takes the upstream value too - the difference was seen and decided."""
    snapshot = {k: (dict(v) if isinstance(v, dict) else v) for k, v in row.upstream.items()}
    for name in failed - kept:
        key, _, sub = name.partition(":")
        if sub:
            base = row.base.get(key, {})
            if sub in base:
                snapshot[key][sub] = base[sub]
            else:
                snapshot[key].pop(sub, None)
        else:
            snapshot[key] = row.base.get(key)
    # A key an older snapshot lacks stays unknown, not taken: it was never offered.
    for key in PARENT_KEYS:
        if _unknown(row.base, key):
            snapshot.pop(key, None)
    return snapshot


def _unconfirmed(updates: Updates, actions: list[UpdateAction]) -> list[dict[str, Any]]:
    """The rows the actions would take that a release since the tenant last updated called
    breaking, and that the action does not confirm (ADR 0208). A `detach` changes nothing the
    tenant holds, so it is not asked about."""
    named: dict[Key, str] = {}
    changing: list[Any] = [*updates.changed, *updates.added]
    for row in changing:
        named[(row.kind, row.source_id, None)] = row.name
    found: list[dict[str, Any]] = []

    def ask(key: Key) -> None:
        for note in updates.breaking.get(key, []):
            found.append(
                {
                    "kind": key[0],
                    "source_id": str(key[1]),
                    "parent_source_id": str(key[2]) if key[2] else None,
                    "name": named.get(key, ""),
                    "reason": note.reason,
                    "detail": note.detail,
                    "release": note.release.label,
                }
            )

    for action in actions:
        if action.action != "detach" and not action.confirm:
            ask((action.kind, action.source_id, None))
    return found


async def apply_updates(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    repository_id: uuid.UUID,
    user_id: uuid.UUID,
    actions: list[UpdateAction],
    attachments: list[AttachmentAction] | None = None,
    acknowledge_hidden_breaking: bool = False,
) -> ApplyResult:
    """Applies the listed actions in one transaction (doesn't commit), then the
    listed attachments (ADR 0172), which can point at a row an action added."""
    updates = await compute_updates(session, tenant_id=tenant_id, repository_id=repository_id)
    assert updates.local is not None and updates.upstream is not None
    if updates.local.clocks or updates.upstream.clocks:
        from lorenzo_api.event_order_lock import lock_event_order
        from lorenzo_api.routers.clocks import mutation_lock

        await lock_event_order(session, tenant_id)
        await mutation_lock(session, tenant_id)
        # Recompute review state after acquiring the clock write lock.
        updates = await compute_updates(session, tenant_id=tenant_id, repository_id=repository_id)
        assert updates.local is not None and updates.upstream is not None

    assert updates.local is not None and updates.upstream is not None
    changed = {(c.kind, c.source_id): c for c in updates.changed}
    removed = {(r.kind, r.source_id): r for r in updates.removed}
    added = {(a.kind, a.source_id): a for a in updates.added}
    attachments = attachments or []
    attaching = {a.pair: a for a in updates.attachments_added}
    detaching = {a.pair: a for a in updates.attachments_removed}
    for attachment in attachments:
        if attachment.pair not in (attaching if attachment.action == "add" else detaching):
            raise InvalidRepositoryUpdateError(
                detail=f"The attachment of {attachment.parent_source_id} to "
                f"{attachment.child_source_id} has nothing to {attachment.action}"
            )

    unconfirmed = _unconfirmed(updates, actions)
    if unconfirmed:
        raise UpdateNeedsConfirmationError(
            detail="A release since this library last updated called these changes breaking. "
            "Look at why, then confirm each one you take.",
            unconfirmed=unconfirmed,
        )

    unnamed: list[dict[str, Any]] = []
    for action in actions:
        key = (action.kind, action.source_id)
        pools: dict[str, Mapping[tuple[RowKind, uuid.UUID], Any]] = {
            "apply": changed,
            "add": added,
            "detach": removed,
        }
        pool = pools[action.action]
        if key not in pool:
            raise InvalidRepositoryUpdateError(
                detail=f"{action.kind} {action.source_id} has nothing to {action.action}"
            )
        if action.action == "apply":
            named = set(action.keep_local) | set(action.take_upstream)
            unnamed += [
                {"kind": action.kind, "source_id": str(action.source_id), "field": f.field}
                for f in changed[key].fields
                if f.state == "conflict" and f.field not in named
            ]
    if unnamed:
        raise RepositoryUpdateNeedsChoicesError(
            detail="Name each conflicting field in keep_local or take_upstream", conflicts=unnamed
        )

    hidden = updates.hidden
    if hidden is not None:
        # What the library hides is taken with the rest, since it cannot be named to be chosen: a
        # conflict is the repository's, a collision of a slug leaves the entry without one, and a
        # breaking change among them is acknowledged as one line (ADR 0437).
        if hidden.breaking and not acknowledge_hidden_breaking:
            raise UpdateNeedsConfirmationError(
                detail="A release since this library last updated called some changes to hidden "
                "entries breaking. Acknowledge them as one line to take this update.",
                unconfirmed=[
                    {
                        "kind": "hidden",
                        "source_id": None,
                        "parent_source_id": None,
                        "name": hidden_label(hidden.breaking),
                        "reason": "hidden",
                        "detail": hidden_label(hidden.breaking),
                        "release": updates.release.label if updates.release else "",
                    }
                ],
            )
        for row in hidden.changed_rows:
            changed[(row.kind, row.source_id)] = row
            actions = [
                *actions,
                UpdateAction(
                    row.kind,
                    row.source_id,
                    "apply",
                    take_upstream=[f.field for f in row.fields if f.state == "conflict"],
                    confirm=True,
                ),
            ]
        for new in hidden.added_rows:
            added[(new.kind, new.source_id)] = new
            actions = [
                *actions,
                UpdateAction(
                    new.kind,
                    new.source_id,
                    "add",
                    resolution=(
                        Resolution("slug", new.source_id, "skip") if new.collision else None
                    ),
                    confirm=True,
                ),
            ]

    result = ApplyResult(hidden=hidden)
    # Additions first, so an applied change can point at a row added in the
    # same call; then the tenant's content again, with them in it.
    additions = [a for a in actions if a.action == "add"]
    local = updates.local
    if additions:
        await _add(session, updates, tenant_id, user_id, additions)
        result.added = len(additions)
        local = await load_content(session, tenant_id)

    applier = _Applier(session, tenant_id, local, Names(updates.upstream, local))
    applier.result = result
    for action in actions:
        key = (action.kind, action.source_id)
        model, _ = _LINK_MODELS[action.kind]
        if action.action == "detach":
            await session.execute(
                delete(model).where(
                    model.tenant_id == tenant_id, model.source_id == action.source_id
                )
            )
            result.detached += 1
        elif action.action == "apply":
            row = changed[key]
            kept = set(action.keep_local)
            chosen = [f for f in row.fields if f.state != "not_applicable" and f.field not in kept]
            failed = await applier.apply(row, chosen)
            # A field changed only by hand keeps its base, so it's shown
            # until the local copy matches.
            failed |= {f.field for f in row.fields if f.state == "not_applicable"}
            await session.execute(
                update(model)
                .where(model.tenant_id == tenant_id, model.source_id == row.source_id)
                .values(snapshot=_next_snapshot(row, failed, kept))
            )
            result.applied += 1

    await _attach(session, updates, tenant_id, local, attachments, result)
    if hidden is not None and hidden.removed_rows:
        await _drop_hidden(session, tenant_id, hidden)

    # A repository held only through another is not named in anything the library reads, so its
    # name is left as the copy recorded it (ADR 0434).
    held = await session.get(RepositorySubscription, (repository_id, tenant_id))
    taken = await session.get(RepositoryCopy, (tenant_id, repository_id))
    values: dict[str, Any] = {
        "synced_at": datetime.now(UTC),
        "synced_release_id": updates.release.id if updates.release else None,
        # What the release just taken brings separate and hidden (ADR 0437), kept beside the
        # mark of a repository the library copied for itself.
        "carries": carries_of(
            updates.upstream,
            repository_id,
            for_itself=bool(taken and str(repository_id) in (taken.carries or {})),
        ),
    }
    if held is None or held.source != "protected":
        values["repository_name"] = (await session.get_one(Tenant, repository_id)).name
    await session.execute(
        update(RepositoryCopy)
        .where(
            RepositoryCopy.tenant_id == tenant_id,
            RepositoryCopy.repository_tenant_id == repository_id,
        )
        .values(**values)
    )
    await check_formula_cycles(session, tenant_id)
    await refresh_hidden(session, tenant_id)
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user_id,
        action="repository.synced",
        target_type="tenant",
        target_id=repository_id,
        detail=(
            f"applied={result.applied},added={result.added},detached={result.detached},"
            f"attachments_added={result.attachments_added},"
            f"attachments_detached={result.attachments_detached},"
            f"not_applied={len(result.not_applied)}"
        ),
    )
    return result


async def _attach(
    session: AsyncSession,
    updates: Updates,
    tenant_id: uuid.UUID,
    local: Content,
    attachments: list[AttachmentAction],
    result: ApplyResult,
) -> None:
    """Takes and detaches the listed attachments (ADR 0172). `local` is the
    tenant's content with the rows this call added in it. An attachment whose end
    isn't here, or that would make a prototype loop, is `not_applied` and keeps
    being offered."""
    assert updates.upstream is not None
    book = Names(updates.upstream, local)
    step = Step(
        repository_id=updates.repository_id,
        name="",
        granted=True,
        published=True,
        already_copied=True,
    )
    by_origin = local.links.local_of("entity")
    planned: list[PlannedAttachment] = []
    for attachment in attachments:
        child_source, parent_source = attachment.pair
        if attachment.action == "detach":
            await session.execute(
                delete(RepositoryCopyLinkAttachment).where(
                    RepositoryCopyLinkAttachment.tenant_id == tenant_id,
                    RepositoryCopyLinkAttachment.source_tenant_id == updates.repository_id,
                    RepositoryCopyLinkAttachment.child_source_id == child_source,
                    RepositoryCopyLinkAttachment.parent_source_id == parent_source,
                )
            )
            result.attachments_detached += 1
            continue
        child = _local_entity(updates.upstream, local, tenant_id, child_source, by_origin)
        parent = _local_entity(updates.upstream, local, tenant_id, parent_source, by_origin)
        if child is None or parent is None:
            reason = (
                "the item it attaches to isn't here"
                if child is None
                else "the prototype it attaches isn't here"
            )
            result.not_applied.append(
                NotApplied(
                    "attachment",
                    child_source,
                    "prototypes",
                    reason,
                    book.name("entity", str(child_source)),
                    book.name("entity", str(parent_source)),
                )
            )
            continue
        edge = not await session.scalar(
            select(func.count())
            .select_from(EntityPrototype)
            .where(
                EntityPrototype.tenant_id == tenant_id,
                EntityPrototype.entity_id == child,
                EntityPrototype.prototype_id == parent,
            )
        )
        planned.append(PlannedAttachment(step, child, parent, child_source, parent_source, edge))
    refused = {
        (a.child_source_id, a.parent_source_id)
        for a in await write_attachments(session, tenant_id, planned)
    }
    for a in planned:
        if (a.child_source_id, a.parent_source_id) in refused:
            result.not_applied.append(
                NotApplied(
                    "attachment",
                    a.child_source_id,
                    "prototypes",
                    LOOP_REASON,
                    book.name("entity", str(a.child_source_id)),
                    book.name("entity", str(a.parent_source_id)),
                )
            )
        else:
            result.attachments_added += 1


async def _add(
    session: AsyncSession,
    updates: Updates,
    tenant_id: uuid.UUID,
    user_id: uuid.UUID,
    additions: list[UpdateAction],
) -> None:
    """Copies rows added upstream exactly as a first copy would (ADR 0119),
    everything else resolving through the tenant's links."""
    assert updates.local is not None and updates.upstream is not None
    resolutions = {
        (COLLISION_KIND[a.kind], a.source_id): Resolution(
            kind=COLLISION_KIND[a.kind],
            source_id=a.source_id,
            action=a.resolution.action,
            name=a.resolution.name,
        )
        for a in additions
        if a.resolution is not None
    }
    planner = _Planner(tenant_id, user_id, updates.local.links, resolutions)
    await planner.load_local_names(session)
    only: dict[str, set[uuid.UUID]] = {
        "entity": set(),
        "stat_group": set(),
        "stat_definition": set(),
        "system": set(),
        "template": set(),
    }
    for a in additions:
        only[a.kind].add(a.source_id)
    step = Step(
        repository_id=updates.repository_id,
        name="",
        granted=True,
        published=True,
        already_copied=True,
        content=updates.upstream,
    )
    planner.plan_step(step, only=only, record_copy=False)
    if planner.collisions:
        raise RepositoryCopyNeedsChoicesError(
            detail="Choose rename, merge, or skip for each one, as the addition's resolution",
            collisions=[c.as_json() for c in planner.collisions],
        )
    for definition_id, values in planner.enum_additions.items():
        for value in sorted(values):
            planner.rows["stat_definition_enum_value"].append(
                {"tenant_id": tenant_id, "stat_definition_id": definition_id, "value": value}
            )
    await write_rows(session, planner.rows)


async def _drop_hidden(session: AsyncSession, tenant_id: uuid.UUID, hidden: HiddenChanges) -> None:
    """Removes the hidden entries the repository no longer brings, when nothing visible uses them
    (ADR 0437, RFC 0051 default 4): a library cannot delete a hidden entry, and one nobody can see
    must not stay for ever. One something visible still uses stays, hidden, until that lets go.
    Each is removed on its own, in a savepoint, and one the database refuses to remove (a manuscript
    or a telling that hangs on it) stays."""
    candidates = {row.local_id for row in hidden.removed_rows if row.local_id is not None}
    for local_id in sorted(await unused_hidden_entries(session, tenant_id, candidates), key=str):
        try:
            async with session.begin_nested():
                await session.execute(
                    delete(RepositoryCopyLinkEntity).where(
                        RepositoryCopyLinkEntity.tenant_id == tenant_id,
                        RepositoryCopyLinkEntity.entity_id == local_id,
                    )
                )
                await session.execute(
                    delete(Entity).where(Entity.tenant_id == tenant_id, Entity.id == local_id)
                )
        except DBAPIError:
            continue
