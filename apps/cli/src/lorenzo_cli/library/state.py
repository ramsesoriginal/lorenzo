"""What a library holds that a document can name, read in a few paged requests: its systems, stat
groups and stats, and every entry with its slug, kinds, parents, own values and information (the
entry export of ADR 0262)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from lorenzo_cli.client import ops
from lorenzo_cli.client.models import (
    EntityExportPage,
    GrantRuleOut,
    InformationOut,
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
    templates: dict[str, TemplateOut] = field(default_factory=dict)
    grant_rules: list[GrantRuleOut] = field(default_factory=list)
    # A feature's prerequisites, read only for the features asked for.
    prerequisites: dict[UUID, list[Comparison]] = field(default_factory=dict)
    # Each kind's own data by entry and kind, the document's fields with ids where it has slugs;
    # read only for the entries asked for.
    kind_data: dict[UUID, dict[str, dict[str, Any]]] = field(default_factory=dict)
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


def read(client: LorenzoClient, tenant: TenantOut) -> LibraryState:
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
    while True:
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
            )
        cursor = page.next_cursor
        if cursor is None:
            return state


def read_formulas(client: LorenzoClient, state: LibraryState, entry_ids: set[UUID]) -> None:
    """The formulas held by these entries, one request each: only the entries a document or an
    export names, never the whole library."""
    for entry_id in sorted(entry_ids):
        if entry_id in state.formulas_read:
            continue
        rows = client.call(
            ops.LIST_ENTITY_COMPUTED_STATS,
            path={"tenant_id": state.tenant.id, "entity_id": entry_id},
        ).value
        for row in rows:
            state.formulas[(entry_id, row.stat_definition_id)] = row.formula.model_dump(
                mode="json", by_alias=True
            )
        state.formulas_read.add(entry_id)


def description_text(information: InformationOut) -> str:
    """The text of a description: its description payloads, in order."""
    parts = []
    for payload in information.payloads:
        dumped = payload.model_dump()
        if dumped.get("kind") == "description":
            parts.append(str(dumped.get("content", "")))
    return "\n\n".join(parts)


def read_prerequisites(client: LorenzoClient, state: LibraryState, feature_ids: set[UUID]) -> None:
    """The prerequisites of these features, one request each."""
    from lorenzo_cli.library.grants import comparison_from_api

    for feature_id in sorted(feature_ids):
        if feature_id in state.prerequisites:
            continue
        found = client.call(
            ops.GET_PREREQUISITES,
            path={"tenant_id": state.tenant.id, "feature_id": feature_id},
        ).value
        state.prerequisites[feature_id] = [comparison_from_api(p) for p in found.prerequisites]


def _kind_data(client: LorenzoClient, tenant: UUID, entry_id: UUID, kind: str) -> dict[str, Any]:
    """One kind's own data, as the document names it: None values left out, ids for slugs."""
    path = {"tenant_id": tenant}
    if kind == "map":
        return {"system": client.call(ops.GET_MAP, path={**path, "map_id": entry_id}).value.system}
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
    if kind == "calendar":
        found = client.call(ops.GET_CALENDAR, path={**path, "entity_id": entry_id}).value
        return {"definition": found.definition.model_dump(mode="json", exclude_none=True)}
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
    if kind in ("edition", "scene_telling"):
        written = client.call(ops.READ_WRITING_ENTRY, path={**path, "id": entry_id}).value
        if kind == "edition":
            # An entry that is a Book too reads as its own Book: its Edition's Book is not there.
            book = written.book_id if written.book_id != entry_id else None
            return {"book": book}
        return {"scene": written.scene_id}
    if kind == "social_web":
        web = client.call(ops.GET_SOCIAL_WEB, path={**path, "web_id": entry_id}).value
        return {"layout": str(getattr(web.layout, "value", web.layout))}
    # A Scene appearance's Scene has no read of its own yet (ADR 0563).
    return {}


def read_kind_data(client: LorenzoClient, state: LibraryState, entry_ids: set[UUID]) -> None:
    """The own data of each kind of these entries that has some, one request a kind."""
    from lorenzo_cli.library.document import KIND_DATA

    for entry_id in sorted(entry_ids):
        entry = state.entries[entry_id]
        for kind in entry.kinds:
            if kind in KIND_DATA and kind not in state.kind_data.get(entry_id, {}):
                data = _kind_data(client, state.tenant.id, entry_id, kind)
                state.kind_data.setdefault(entry_id, {})[kind] = {
                    k: v for k, v in data.items() if v is not None
                }
