"""What a library holds that a document can name, read in a few paged requests: its systems, stat
groups and stats, and every entry with its slug, kinds, parents, own values and information (the
entry export of ADR 0262)."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from lorenzo_cli.client import ops
from lorenzo_cli.client.etags import etag_for
from lorenzo_cli.client.models import (
    EntityExportPage,
    GrantRuleOut,
    InformationOut,
    ItemOut,
    PayloadDescriptionOut,
    StatDefinitionOut,
    StatGroupOut,
    SystemOut,
    TemplateOut,
    TemplateSummaryOut,
    TenantOut,
)
from lorenzo_cli.client.paging import all_items
from lorenzo_cli.client.transport import LorenzoClient
from lorenzo_cli.library.document import Comparison

EXPORT_PAGE = 500
# How many requests run at a time (ADR 0497), reading and writing.
CONCURRENCY = 4
LIST_PAGE = 100
# The language the document's texts are written in.
LOCALE = "en-US"


def side_by_side[T](run: Callable[[T], None], over: Iterable[T]) -> None:
    """`run` on each, `CONCURRENCY` at a time; the first failure is raised, and what has not begun
    by then (or by a Ctrl-C) does not begin."""
    pool = ThreadPoolExecutor(max_workers=CONCURRENCY)
    try:
        for _ in pool.map(run, over):
            pass
    finally:
        pool.shutdown(cancel_futures=True)


@dataclass
class EntryState:
    id: UUID
    slug: str | None
    name: str
    kinds: list[str]
    parent_ids: list[UUID]
    # Own values by stat id; a dice value is its notation.
    values: dict[UUID, Any]
    information: list[InformationOut]
    # The versions a write carries (ADR 0573): the entry's own, and each of its values'.
    version: str | None = None
    value_versions: dict[UUID, str] = field(default_factory=dict)

    def description(self) -> InformationOut | None:
        return next((i for i in self.information if i.type == "description"), None)


@dataclass
class LibraryState:
    tenant: TenantOut
    systems: dict[str, SystemOut] = field(default_factory=dict)
    groups: dict[str, StatGroupOut] = field(default_factory=dict)
    stats: dict[str, StatDefinitionOut] = field(default_factory=dict)
    entries: dict[UUID, EntryState] = field(default_factory=dict)
    # Formulas by (entry, stat), as the API writes them; read only for the entries asked for.
    formulas: dict[tuple[UUID, UUID], dict[str, Any]] = field(default_factory=dict)
    formulas_read: set[UUID] = field(default_factory=set)
    formula_versions: dict[tuple[UUID, UUID], str] = field(default_factory=dict)
    templates: dict[str, TemplateOut] = field(default_factory=dict)
    grant_rules: list[GrantRuleOut] = field(default_factory=list)
    # A feature's prerequisites, read only for the features asked for.
    prerequisites: dict[UUID, list[Comparison]] = field(default_factory=dict)
    # Each kind's own data by entry and kind, the document's fields with ids where it has slugs;
    # read only for the entries asked for.
    kind_data: dict[UUID, dict[str, dict[str, Any]]] = field(default_factory=dict)
    # What the API gave for it, with its version, where a write replaces more than the document
    # names (a map's view beside its system).
    kind_held: dict[tuple[UUID, str], tuple[Any, str | None]] = field(default_factory=dict)
    # An item's `public` flag and a feature's two columns, read only for the entries asked for.
    public: dict[UUID, bool] = field(default_factory=dict)
    feature_columns: dict[UUID, dict[str, bool]] = field(default_factory=dict)
    # What an export left out, and why.
    notes: list[str] = field(default_factory=list)

    def system_of(self, group: StatGroupOut) -> SystemOut | None:
        return next((s for s in self.systems.values() if s.id == group.system_id), None)

    def entry(self, slug: str) -> EntryState | None:
        return next((e for e in self.entries.values() if e.slug == slug), None)

    def slug_of(self, entry_id: UUID) -> str | None:
        found = self.entries.get(entry_id)
        return found.slug if found else None

    def stat_by_id(self, stat_id: UUID) -> StatDefinitionOut | None:
        return next((s for s in self.stats.values() if s.id == stat_id), None)

    def group_by_id(self, group_id: UUID) -> StatGroupOut | None:
        return next((g for g in self.groups.values() if g.id == group_id), None)

    def children(self) -> dict[UUID, list[UUID]]:
        found: dict[UUID, list[UUID]] = {}
        for entry in self.entries.values():
            for parent in entry.parent_ids:
                found.setdefault(parent, []).append(entry.id)
        return found

    def descendants(self, root: UUID) -> set[UUID]:
        """`root` and everything that inherits from it, however far down."""
        below = self.children()
        seen = {root}
        todo = [root]
        while todo:
            for child in below.get(todo.pop(), []):
                if child not in seen:
                    seen.add(child)
                    todo.append(child)
        return seen


def read(
    client: LorenzoClient, tenant: TenantOut, *, say: Callable[[str], None] | None = None
) -> LibraryState:
    """The library. `say` is told how far it is, which costs one request for the number of
    entries."""
    path = {"tenant_id": tenant.id}
    state = LibraryState(tenant=tenant)
    for system in all_items(client, ops.LIST_SYSTEMS, path=path, of=SystemOut):
        state.systems[system.slug] = system
    for group in all_items(client, ops.LIST_STAT_GROUPS, path=path, of=StatGroupOut):
        state.groups[group.name] = group
    for stat in all_items(client, ops.LIST_STAT_DEFINITIONS, path=path, of=StatDefinitionOut):
        state.stats[stat.name] = stat
    state.grant_rules = list(all_items(client, ops.LIST_GRANT_RULES, path=path, of=GrantRuleOut))
    for summary in all_items(client, ops.LIST_TEMPLATES, path=path, of=TemplateSummaryOut):
        state.templates[summary.name] = client.call(
            ops.GET_TEMPLATE, path={**path, "template_id": summary.id}
        ).value
    cursor: str | None = None
    entries = ""
    if say is not None:
        count = client.call(ops.LIST_ENTITIES, path=path, query={"page": 1, "size": 1}).value.total
        entries = f"of {count:,} entries"
    while True:
        if say is not None:
            say(f"Reading the library · {len(state.entries):,} {entries}")
        page: EntityExportPage = client.call(
            ops.EXPORT_ENTITIES, path=path, query={"cursor": cursor, "limit": EXPORT_PAGE}
        ).value
        for row in page.items:
            state.entries[row.id] = EntryState(
                id=row.id,
                slug=row.slug,
                name=row.name,
                kinds=[k.value for k in row.kinds],
                parent_ids=list(row.parent_ids),
                values={s.stat_definition_id: s.value for s in row.stats},
                information=list(row.information),
                version=etag_for(row.updated_at),
                value_versions={s.stat_definition_id: etag_for(s.updated_at) for s in row.stats},
            )
        cursor = page.next_cursor
        if cursor is None:
            return state


def read_formulas(client: LorenzoClient, state: LibraryState, entry_ids: set[UUID]) -> None:
    """The formulas held by these entries, one request each: only the entries a document or an
    export names, never the whole library."""

    def one(entry_id: UUID) -> None:
        rows = client.call(
            ops.LIST_ENTITY_COMPUTED_STATS,
            path={"tenant_id": state.tenant.id, "entity_id": entry_id},
        ).value
        for row in rows:
            state.formulas[(entry_id, row.stat_definition_id)] = row.formula.model_dump(
                mode="json", by_alias=True
            )
            state.formula_versions[(entry_id, row.stat_definition_id)] = etag_for(row.updated_at)
        state.formulas_read.add(entry_id)

    side_by_side(one, sorted(entry_ids - state.formulas_read))


def description_payloads(information: InformationOut) -> list[PayloadDescriptionOut]:
    """The texts of a description in the document's language, in order; in the language of its first
    text when it has none in that one. A text in another language beside them is not the document's
    to say (ADR 0573)."""
    texts = [p.root for p in information.payloads if isinstance(p.root, PayloadDescriptionOut)]
    locales = [p.locale for p in texts]
    if not texts:
        return []
    locale = LOCALE if LOCALE in locales else locales[0]
    return [p for p in texts if p.locale == locale]


def description_text(information: InformationOut) -> str:
    """The text of a description, as the document says it."""
    return "\n\n".join(p.content for p in description_payloads(information))


def read_prerequisites(client: LorenzoClient, state: LibraryState, feature_ids: set[UUID]) -> None:
    """The prerequisites of these features, one request each."""
    from lorenzo_cli.library.grants import comparison_from_api

    def one(feature_id: UUID) -> None:
        found = client.call(
            ops.GET_PREREQUISITES,
            path={"tenant_id": state.tenant.id, "feature_id": feature_id},
        ).value
        state.prerequisites[feature_id] = [comparison_from_api(p) for p in found.prerequisites]

    side_by_side(one, sorted(feature_ids - set(state.prerequisites)))


def read_public(client: LorenzoClient, state: LibraryState, item_ids: set[UUID]) -> None:
    """Whether these items are in the public catalog, which the entry export does not say: one
    request each, or the pages of the item list where those are fewer."""
    path = {"tenant_id": state.tenant.id}
    items = sum(1 for e in state.entries.values() if "item" in e.kinds)
    if len(item_ids) > 1 + items // LIST_PAGE:
        for item in all_items(client, ops.LIST_ITEMS, path=path, of=ItemOut):
            state.public[item.entity_id] = item.in_public_catalog
        return

    def one(item_id: UUID) -> None:
        found = client.call(ops.GET_ITEM, path={**path, "entity_id": item_id}).value
        state.public[item_id] = found.in_public_catalog

    side_by_side(one, sorted(item_ids))


def read_feature_columns(client: LorenzoClient, state: LibraryState, ids: set[UUID]) -> None:
    """`repeatable` and `starts_inactive` of these features, one request each."""

    def one(feature_id: UUID) -> None:
        found = client.call(
            ops.GET_FEATURE_COLUMNS, path={"tenant_id": state.tenant.id, "feature_id": feature_id}
        ).value
        state.feature_columns[feature_id] = {
            "repeatable": found.repeatable,
            "starts_inactive": found.starts_inactive,
        }

    side_by_side(one, sorted(ids))


# Where a kind's data is changed by replacing more than the document names, the read it comes from:
# the operation and its path parameter.
_REPLACED_WHOLE: dict[str, tuple[ops.Op[Any], str]] = {
    "map": (ops.GET_MAP, "map_id"),
    "calendar": (ops.GET_CALENDAR, "entity_id"),
    "social_web": (ops.GET_SOCIAL_WEB, "web_id"),
}


def _whole_data(kind: str, held: Any) -> dict[str, Any]:
    if kind == "map":
        return {"system": held.system}
    if kind == "calendar":
        return {"definition": held.definition.model_dump(mode="json", exclude_none=True)}
    return {"layout": str(getattr(held.layout, "value", held.layout))}


def _kind_data(client: LorenzoClient, tenant: UUID, entry_id: UUID, kind: str) -> dict[str, Any]:
    """One kind's own data, as the document names it: None values left out, ids for slugs."""
    path = {"tenant_id": tenant}
    if kind in ("connection", "relationship"):
        if kind == "connection":
            ends: Any = client.call(
                ops.GET_CONNECTION, path={**path, "connection_id": entry_id}
            ).value
        else:
            ends = client.call(
                ops.GET_RELATIONSHIP, path={**path, "relationship_id": entry_id}
            ).value
        return {"end_a": ends.end_a.id, "end_b": ends.end_b.id, "one_way": ends.one_way}
    if kind == "calendar_period":
        page = client.call(
            ops.LIST_CALENDAR_PERIODS, path=path, query={"id": [str(entry_id)]}
        ).value
        period = page.items[0]
        return {
            "calendar": period.calendar_entity_id,
            "year": period.year,
            "segment": period.segment,
            "day": period.day,
            "parent_period": period.parent_entity_id,
        }
    if kind == "observance":
        held = client.call(ops.GET_OBSERVANCE, path={**path, "entity_id": entry_id}).value
        return {
            "calendar": held.calendar_entity_id,
            "rule": held.rule.model_dump(mode="json", exclude_none=True),
        }
    if kind in ("edition", "scene_appearance"):
        detail = client.call(ops.GET_ENTITY, path={**path, "entity_id": entry_id}).value
        if kind == "edition":
            return {"book": detail.edition_book_id}
        return {"scene": detail.appearance_scene_id}
    if kind == "scene_telling":
        written = client.call(ops.READ_WRITING_ENTRY, path={**path, "id": entry_id}).value
        return {"scene": written.scene_id}
    raise ValueError(f"{kind} has no data of its own")


def read_kind_data(
    client: LorenzoClient,
    state: LibraryState,
    entry_ids: set[UUID],
    *,
    only: Callable[[UUID, str], bool] = lambda entry_id, kind: True,
) -> None:
    """The own data of each kind of these entries that has some, one request a kind; `only` says
    which of them."""
    from lorenzo_cli.library.document import KIND_DATA

    def one(wanted: tuple[UUID, str]) -> None:
        entry_id, kind = wanted
        if kind in _REPLACED_WHOLE:
            op, parameter = _REPLACED_WHOLE[kind]
            reply = client.call(op, path={"tenant_id": state.tenant.id, parameter: entry_id})
            state.kind_held[wanted] = (reply.value, reply.etag)
            data = _whole_data(kind, reply.value)
        else:
            data = _kind_data(client, state.tenant.id, entry_id, kind)
        # Each entry's table is made before the requests start, so no two threads make one.
        state.kind_data[entry_id][kind] = {k: v for k, v in data.items() if v is not None}

    wanted = [
        (entry_id, kind)
        for entry_id in sorted(entry_ids)
        for kind in state.entries[entry_id].kinds
        if kind in KIND_DATA
        and kind not in state.kind_data.setdefault(entry_id, {})
        and only(entry_id, kind)
    ]
    side_by_side(one, wanted)
