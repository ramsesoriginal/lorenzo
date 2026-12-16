"""A library's system, or its neutral vocabulary, written back as a document (ADR 0498).

A system's document holds its row, its groups and their stats, and the entries under its root that
are vocabulary: features and what others inherit from, not the leaf items imported under it. The
neutral document holds the groups of no system, their stats, and the vocabulary entries under no
system's root. Applying an export to an empty library and exporting again gives the same document.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import ValidationError

from lorenzo_cli.client.models import StatDefinitionOut, StatGroupOut
from lorenzo_cli.library import grants, templates
from lorenzo_cli.library.document import (
    ENTRY_KINDS,
    KIND_DATA,
    Document,
    EntryRow,
    FormulaRow,
    GroupRow,
    StatRow,
    SystemRow,
)
from lorenzo_cli.library.formulas import from_api, stats_named
from lorenzo_cli.library.planner import is_vocabulary_entry
from lorenzo_cli.library.state import (
    EntryState,
    LibraryState,
    description_payloads,
    description_text,
)

NEUTRAL = "neutral"


class ExportError(Exception):
    """What was asked for is not in the library."""


def _value(current: Any) -> Any:
    return current.value if hasattr(current, "value") else current


def _group_row(group: StatGroupOut, *, of_system: bool) -> GroupRow:
    return GroupRow(
        name=group.name,
        system=of_system,
        role=_value(group.role),
        priority=group.priority or None,
        mandatory=group.mandatory or None,
        position=group.position,
    )


def _stat_row(stat: StatDefinitionOut, group: StatGroupOut, state: LibraryState) -> StatRow:
    def hint(stat_id: UUID | None) -> str | None:
        found = state.stat_by_id(stat_id) if stat_id else None
        return found.name if found else None

    return StatRow(
        name=stat.name,
        group=group.name,
        type=stat.value_type.value,
        values=list(stat.enum_values) or None,
        unit=stat.unit,
        role=_value(stat.role),
        min=stat.min_value,
        max=stat.max_value,
        max_hint=hint(stat.max_hint_id),
        min_hint=hint(stat.min_hint_id),
        resolved_hint=hint(stat.resolved_hint_id),
        adjustable_in_play=stat.adjustable_in_play or None,
        pin=stat.pin or None,
        signed=stat.signed or None,
        position=stat.position,
    )


def _kinds_and_data(entry: EntryState, state: LibraryState) -> dict[str, Any]:
    """Its kinds a document carries, and each one's data with slugs for ids. A kind whose data
    cannot be read or names an entry with no slug is left out, with a note saying so."""
    kinds: list[str] = []
    fields: dict[str, Any] = {}
    for kind in entry.kinds:
        if kind not in ENTRY_KINDS:
            continue
        if kind not in KIND_DATA:
            kinds.append(kind)
            continue
        held = {
            name: state.slug_of(value) if isinstance(value, UUID) else value
            for name, value in state.kind_data.get(entry.id, {}).get(kind, {}).items()
        }
        try:
            fields[kind] = KIND_DATA[kind].model_validate(held)
        except ValidationError:
            state.notes.append(
                f"{entry.slug or entry.id}: its {kind} is left out; what it rests on could not be "
                "read, or has no slug."
            )
            continue
        kinds.append(kind)
    return {"kinds": kinds, **fields}


def _entry_row(entry: EntryState, state: LibraryState) -> EntryRow:
    stats: dict[str, Any] = {}
    tags: list[str] = []
    for stat_id, value in entry.values.items():
        stat = state.stat_by_id(stat_id)
        if stat is None:
            continue
        group = state.group_by_id(stat.stat_group_id)
        if value is True and group is not None and _value(group.role) == "tags":
            tags.append(stat.name)
        else:
            stats[stat.name] = value
    held = entry.description()
    if held is not None and (others := len(held.payloads) - len(description_payloads(held))):
        state.notes.append(
            f"{entry.slug or entry.id}: {others} more part{'s' if others > 1 else ''} of its "
            "description left out (another language, or no text)."
        )
    columns = state.feature_columns.get(entry.id, {}) if "feature" in entry.kinds else {}
    prerequisites = state.prerequisites.get(entry.id) if "feature" in entry.kinds else None
    return EntryRow(
        slug=entry.slug or str(entry.id),
        name=entry.name,
        **_kinds_and_data(entry, state),
        parents=[slug for p in entry.parent_ids if (slug := state.slug_of(p)) is not None],
        stats=dict(sorted(stats.items())),
        tags=sorted(tags),
        public="item" in entry.kinds and state.public.get(entry.id, False),
        repeatable=columns.get("repeatable") or None,
        starts_inactive=columns.get("starts_inactive") or None,
        description=description_text(held) if held is not None else None,
        prerequisites=prerequisites or None,
    )


def _ordered(entries: list[EntryState], state: LibraryState) -> list[EntryState]:
    """Parents before children, then by slug, so the document reads top down and is stable."""
    chosen = {e.id for e in entries}
    placed: list[EntryState] = []
    done: set[UUID] = set()

    def place(entry: EntryState) -> None:
        if entry.id in done:
            return
        done.add(entry.id)
        for parent in entry.parent_ids:
            if parent in chosen:
                place(state.entries[parent])
        placed.append(entry)

    for entry in sorted(entries, key=lambda e: e.slug or str(e.id)):
        place(entry)
    return placed


def chosen(state: LibraryState, system_slug: str | None) -> list[EntryState]:
    """The entries the document of `system_slug` (or the neutral one) holds."""
    return _choice(state, system_slug)[1]


def _choice(
    state: LibraryState, system_slug: str | None
) -> tuple[list[StatGroupOut], list[EntryState], SystemRow | None, str]:
    children = state.children()
    roots = {s.root_entry_id for s in state.systems.values() if s.root_entry_id is not None}
    under_systems: set[UUID] = set()
    for root in roots:
        under_systems |= state.descendants(root)

    if system_slug is None:
        groups = [g for g in state.groups.values() if g.system_id is None]
        entries = [
            e
            for e in state.entries.values()
            if e.id not in under_systems and is_vocabulary_entry(e, children)
        ]
        system_row = None
        name = NEUTRAL
    else:
        system = state.systems.get(system_slug)
        if system is None:
            known = ", ".join(sorted(state.systems)) or "none"
            raise ExportError(f"No system {system_slug} in this library (it has: {known}).")
        groups = [g for g in state.groups.values() if g.system_id == system.id]
        under = state.descendants(system.root_entry_id) if system.root_entry_id else set()
        entries = [
            state.entries[e]
            for e in under
            if e in state.entries
            and (e == system.root_entry_id or is_vocabulary_entry(state.entries[e], children))
        ]
        root_entry = state.entries.get(system.root_entry_id) if system.root_entry_id else None
        system_row = SystemRow(
            slug=system.slug, name=system.name, root=root_entry.slug if root_entry else None
        )
        name = system.slug
    return groups, entries, system_row, name


def export(state: LibraryState, system_slug: str | None) -> Document:
    """The document of `system_slug`, or of the neutral vocabulary when it is None. The formulas
    of its entries are those `state.read_formulas` read."""
    groups, entries, system_row, name = _choice(state, system_slug)
    group_ids = {g.id for g in groups}
    groups.sort(key=lambda g: (g.position, g.name))
    stats = sorted(
        (s for s in state.stats.values() if s.stat_group_id in group_ids),
        key=lambda s: (s.position, s.name),
    )
    by_group = {g.id: g for g in groups}
    ordered = _ordered(entries, state)

    # Play is not library content: an entry that is only play is left out (RFC 0059).
    def only_play(entry: EntryState) -> bool:
        return bool(entry.kinds) and not any(k in ENTRY_KINDS for k in entry.kinds)

    for entry in ordered:
        if only_play(entry):
            state.notes.append(
                f"{entry.slug or entry.id}: is only play ({', '.join(entry.kinds)}), left out."
            )
    ordered = [e for e in ordered if not only_play(e)]
    doc_entries = [_entry_row(e, state) for e in ordered]
    exported = {e.id for e in ordered}
    names = {s.id: s.name for s in state.stats.values()}
    doc_formulas = [
        FormulaRow(
            on=entry.slug or str(entry.id),
            stat=names[stat_id],
            kind=body["kind"],
            **from_api(
                {k: v for k, v in body.items() if k != "kind"}, lambda i: names[i], body["kind"]
            ),
        )
        for entry in ordered
        for (entry_id, stat_id), body in sorted(state.formulas.items(), key=str)
        if entry_id == entry.id and stat_id in names
    ]

    # What the document refers to and does not hold comes from another document.
    named_stats = {s.name for s in stats}
    named_entries = {e.slug for e in doc_entries}
    groups_by_id = {g.id: g.name for g in state.groups.values()}
    doc_system = system_row.slug if system_row else None
    doc_templates = [
        templates.from_out(
            held,
            doc_system=doc_system,
            group_name=lambda i: groups_by_id.get(i, str(i)),
            stat_name=lambda i: names.get(i, str(i)),
            entry_slug=lambda i: state.slug_of(i) or str(i),
        )
        for _, held in sorted(state.templates.items())
        if held.system == doc_system
    ]
    read = [n for f in doc_formulas for n in (f.stat, *stats_named(f.fields()))]
    outside = (
        any(n not in named_stats for e in doc_entries for n in (*e.stats, *e.tags))
        or any(p not in named_entries for e in doc_entries for p in e.parents)
        or any(n not in named_stats for n in read)
    )
    requires = [NEUTRAL] if system_slug is not None and outside else []

    return Document(
        format=2 if any(e.needs_format_2() for e in doc_entries) else 1,
        name=name,
        requires=requires,
        system=system_row,
        group=[_group_row(g, of_system=system_slug is not None) for g in groups],
        stat=[_stat_row(s, by_group[s.stat_group_id], state) for s in stats],
        entry=doc_entries,
        formula=doc_formulas,
        template=doc_templates,
        grant_rule=[
            grants.rule_from_out(rule, lambda i: state.slug_of(i) or str(i))
            for rule in state.grant_rules
            if rule.entry_id in exported
        ],
    )


def to_toml(doc: Document) -> str:
    """The document as TOML: only the fields that say something, in the document's order."""
    import tomli_w

    data = doc.model_dump(mode="json", exclude_none=True, exclude_defaults=True)
    data = {"format": doc.format, "name": doc.name, **data}
    for entry in data.get("entry", []):
        if entry.get("kinds") == ["item"]:
            entry.pop("kinds")
    return str(tomli_w.dumps(data, multiline_strings=True))
