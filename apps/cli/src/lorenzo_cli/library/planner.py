"""What applying a document to a library would do (ADR 0498): what it creates, changes and, with
`--prune`, removes, in the order the writes depend on one another, and what it cannot do.

A field the document names is set to its value; a field it leaves out is left as the library has
it, and one the API cannot change is refused (ADR 0573). With `--keep` nothing the library says is
overwritten. Nothing is removed unless pruning, and then only rows of the document's own system, or,
for a document without one, what a list it names has beyond it.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ValidationError

from lorenzo_cli.client.models import (
    CalendarDefinitionInput,
    GrantRuleOut,
    RecurrenceRule,
    TenantOut,
)
from lorenzo_cli.library import grants, templates
from lorenzo_cli.library.compare import alike, from_to, lines_changed, same
from lorenzo_cli.library.document import (
    ENTRY_KINDS,
    Document,
    EntryRow,
    FormulaRow,
    GrantRuleRow,
    GroupRow,
    StatRow,
    TemplateRow,
    references,
)
from lorenzo_cli.library.formulas import canonical, from_api, stats_named
from lorenzo_cli.library.state import (
    EntryState,
    LibraryState,
    description_payloads,
    description_text,
)

Verb = Literal["create", "change", "remove"]

# The order writes run in: a level waits for every level before it. Entries are created level by
# level of their depth below what already exists, so a parent is always there first.
SYSTEM, GROUP, STAT, STAT_HINTS, ENTRY = 0, 1, 2, 3, 10
# What an entry already says changes before anything new is made (a new period can need a month its
# calendar gains), or after it where the change names something new.
CHANGE, CHANGE_LATER = 5, 900
AFTER_ENTRIES, ROOT, REMOVE = 1000, 1001, 2000
# A kind whose entries lead back to its own entry is added once they all exist, before the rest.
KIND_LATER = 500

GROUP_FIELDS = ("role", "priority", "mandatory", "position")
STAT_FIELDS = (
    "unit",
    "role",
    "min",
    "max",
    "adjustable_in_play",
    "pin",
    "signed",
    "position",
)
HINTS = ("max_hint", "min_hint", "resolved_hint")
# An entry of one of these kinds is renamed as the entry it is, an item as an item; the API renames
# no other (a bare entry, a feature).
RENAMED = frozenset(ENTRY_KINDS) - {"item", "feature"}
# What the API changes of a kind's data once the entry has the kind.
CHANGEABLE: dict[str, tuple[str, ...]] = {
    "map": ("system",),
    "connection": ("end_a", "end_b", "one_way"),
    "relationship": ("end_a", "end_b", "one_way"),
    "calendar": ("definition",),
    "observance": ("rule",),
    "social_web": ("layout",),
}
# The data that is a table of the API's own, read through its model where the CLI has one, so that
# what the API fills in is not a difference.
TABLES: dict[str, type[BaseModel] | None] = {
    "system": None,
    "definition": CalendarDefinitionInput,
    "rule": RecurrenceRule,
}


@dataclass(frozen=True)
class Action:
    verb: Verb
    kind: str
    key: str
    detail: str = ""
    level: int = 0
    # For a change: the fields to send, as the document names them.
    fields: tuple[tuple[str, Any], ...] = ()
    # For a change to what an entry says: both sides, whole, for `--json`.
    sides: tuple[Any, Any] | None = None

    def as_json(self) -> dict[str, Any]:
        said = {"verb": self.verb, "kind": self.kind, "key": self.key, "detail": self.detail}
        if self.sides is not None:
            said["from"], said["to"] = self.sides
        return said


@dataclass
class Plan:
    document: Document
    tenant: TenantOut
    prune: bool = False
    keep: bool = False
    actions: list[Action] = field(default_factory=list)
    # With `--keep`: the changes not planned, since they overwrite what the library says.
    kept: list[Action] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def counts(self) -> dict[str, int]:
        found = Counter(a.verb for a in self.actions)
        return {verb: found.get(verb, 0) for verb in ("create", "change", "remove")}

    def levels(self) -> list[list[Action]]:
        by_level: dict[int, list[Action]] = {}
        for action in self.actions:
            by_level.setdefault(action.level, []).append(action)
        return [by_level[level] for level in sorted(by_level)]

    def exit_code(self) -> int:
        """0 nothing to do, 2 changes pending, 1 something it cannot do (ADR 0496)."""
        if self.problems:
            return 1
        return 2 if self.actions else 0


def is_vocabulary_entry(entry: EntryState, children: dict[UUID, list[UUID]]) -> bool:
    """An entry a document describes: a feature, or one that others inherit from. A leaf item
    (an imported sword, a player's thing) is content, not vocabulary, and is never exported or
    pruned (ADR 0498)."""
    return "feature" in entry.kinds or bool(children.get(entry.id))


class _Planner:
    def __init__(self, doc: Document, state: LibraryState, prune: bool, keep: bool) -> None:
        self.doc = doc
        self.state = state
        self.plan = Plan(document=doc, tenant=state.tenant, prune=prune, keep=keep)
        self._held = {e.slug: e for e in state.entries.values() if e.slug is not None}
        self.attached = {(a.entry, a.parent) for a in doc.attach}
        self.doc_groups = {g.name: g for g in doc.group}
        self.doc_stats = {s.name: s for s in doc.stat}
        self.doc_entries = {e.slug: e for e in doc.entry}

    def add(
        self, verb: Verb, kind: str, key: str, level: int, detail: str = "", **fields: Any
    ) -> None:
        self.plan.actions.append(Action(verb, kind, key, detail, level, tuple(fields.items())))

    def overwrite(
        self,
        kind: str,
        key: str,
        level: int,
        detail: str,
        *,
        sides: tuple[Any, Any] | None = None,
        **fields: Any,
    ) -> None:
        """A change that replaces what the library says: planned, or with `--keep` only listed."""
        action = Action("change", kind, key, detail, level, tuple(fields.items()), sides)
        (self.plan.kept if self.plan.keep else self.plan.actions).append(action)

    def change_fields(
        self, kind: str, key: str, level: int, changes: dict[str, tuple[Any, Any]]
    ) -> None:
        """Fields of a vocabulary row, each as (what it is, what the document says). With `--keep`
        those the library says nothing of are still set."""
        new: dict[str, Any] = {}
        other: dict[str, Any] = {}
        for name, (before, after) in changes.items():
            (other if self.plan.keep and before is not None else new)[name] = after
        if new:
            self.add("change", kind, key, level, ", ".join(new), **new)
        if other:
            self.overwrite(kind, key, level, ", ".join(other), **other)

    def problem(self, text: str) -> None:
        self.plan.problems.append(text)

    def cannot(self, kind: str, key: str, where: str, reason: str) -> None:
        """A difference the API has no way to write: refused, or with `--keep` one more kept row."""
        if self.plan.keep:
            self.plan.kept.append(Action("change", kind, key, reason))
        else:
            self.problem(f"{where}: {reason}")

    def held(self, slug: str) -> EntryState | None:
        return self._held.get(slug)

    # --- references -------------------------------------------------------------------------

    def has_group(self, name: str) -> bool:
        return name in self.doc_groups or name in self.state.groups

    def has_stat(self, name: str) -> bool:
        return name in self.doc_stats or name in self.state.stats

    def has_entry(self, slug: str) -> bool:
        return slug in self.doc_entries or self.held(slug) is not None

    def stat_type(self, name: str) -> str | None:
        if name in self.doc_stats:
            return self.doc_stats[name].type
        found = self.state.stats.get(name)
        return found.value_type.value if found else None

    def group_system_slug(self, name: str) -> str | None:
        """The slug of the system a group belongs to, from the document or the library."""
        if name in self.doc_groups:
            row = self.doc_groups[name]
            if row.system and self.doc.system is not None:
                return self.doc.system.slug
            existing = self.state.groups.get(name)
            if existing is not None and existing.system_id is not None:
                found = self.state.system_of(existing)
                return found.slug if found else None
            return None
        existing = self.state.groups.get(name)
        if existing is None or existing.system_id is None:
            return None
        found = self.state.system_of(existing)
        return found.slug if found else None

    def missing(self, what: str, name: str, where: str) -> None:
        hint = (
            f" (the document requires {', '.join(self.doc.requires)}: apply that first)"
            if self.doc.requires
            else ""
        )
        self.problem(f"{where}: no {what} {name} in this document or the library{hint}.")

    # --- the rows -----------------------------------------------------------------------------

    def system(self) -> None:
        row = self.doc.system
        if row is None:
            return
        existing = self.state.systems.get(row.slug)
        if existing is None:
            self.add("create", "system", row.slug, SYSTEM, row.name)
        elif existing.name != row.name:
            self.overwrite("system", row.slug, SYSTEM, "name", name=row.name)
        if row.root is None:
            return
        if not self.has_entry(row.root):
            self.missing("entry", row.root, f"system {row.slug}'s root")
            return
        root = self.held(row.root)
        if existing is None or root is None or existing.root_entry_id != root.id:
            detail = f"root {row.root}"
            if existing is None or existing.root_entry_id is None:
                self.add("change", "root", row.slug, ROOT, detail, root=row.root)
            else:
                self.overwrite("root", row.slug, ROOT, detail, root=row.root)

    def roles_held(self) -> None:
        stat_roles = Counter(s.role for s in self.doc.stat if s.role)
        group_roles = Counter(g.role for g in self.doc.group if g.role)
        for stat_role in [r for r, n in stat_roles.items() if n > 1]:
            self.problem(
                f"role {stat_role}: held by more than one stat of the document (ADR 0449)."
            )
        for group_role in [r for r, n in group_roles.items() if n > 1]:
            self.problem(
                f"role {group_role}: held by more than one group of the document (ADR 0449)."
            )

    def group(self, row: GroupRow) -> None:
        existing = self.state.groups.get(row.name)
        if row.role is not None:
            holder = next(
                (
                    g
                    for g in self.state.groups.values()
                    if g.role == row.role and g.name != row.name
                ),
                None,
            )
            if holder is not None:
                self.problem(f"group {row.name}: the role {row.role} is held by {holder.name}.")
        if existing is None:
            detail = f"system {self.doc.system.slug}" if row.system and self.doc.system else ""
            self.add("create", "group", row.name, GROUP, detail)
            return
        changes = {
            f: (_value(getattr(existing, f)), getattr(row, f))
            for f in GROUP_FIELDS
            if getattr(row, f) is not None and _value(getattr(existing, f)) != getattr(row, f)
        }
        if row.system and self.doc.system is not None:
            current = self.state.system_of(existing)
            if current is None or current.slug != self.doc.system.slug:
                changes["system"] = (current.slug if current else None, self.doc.system.slug)
        self.change_fields("group", row.name, GROUP, changes)

    def stat(self, row: StatRow) -> None:
        where = f"stat {row.name}"
        if not self.has_group(row.group):
            self.missing("stat group", row.group, where)
            return
        system = self.group_system_slug(row.group)
        if system is not None and not row.name.startswith(f"{system}_"):
            self.problem(f"{where}: a stat of {row.group} ({system}) is named {system}_something.")
        if system is not None and row.role is not None:
            self.problem(f"{where}: a role is held by a stat of no system (ADR 0449).")
        for hint in HINTS:
            target = getattr(row, hint)
            if target is not None and not self.has_stat(target):
                self.missing("stat", target, f"{where}'s {hint.replace('_', ' ')}")
        if row.role is not None:
            holder = next(
                (s for s in self.state.stats.values() if s.role == row.role and s.name != row.name),
                None,
            )
            if holder is not None:
                self.problem(f"{where}: the role {row.role} is held by {holder.name}.")
        existing = self.state.stats.get(row.name)
        hints = {h: getattr(row, h) for h in HINTS if getattr(row, h) is not None}
        if existing is None:
            self.add("create", "stat", row.name, STAT, f"{row.type} in {row.group}")
            if hints:
                self.add("change", "stat", row.name, STAT_HINTS, ", ".join(hints), **hints)
            return
        if existing.value_type.value != row.type:
            self.cannot(
                "stat",
                row.name,
                where,
                f"it is {existing.value_type.value} here, and a stat's type can't change.",
            )
        group = self.state.group_by_id(existing.stat_group_id)
        if group is not None and group.name != row.group:
            self.cannot(
                "stat", row.name, where, f"it is in {group.name} here, and a stat can't move group."
            )
        changes: dict[str, tuple[Any, Any]] = {}
        for name in STAT_FIELDS:
            wanted = getattr(row, name)
            current = getattr(existing, {"min": "min_value", "max": "max_value"}.get(name, name))
            if wanted is not None and not same(_value(current), wanted, "text"):
                changes[name] = (_value(current), wanted)
        for hint, target in hints.items():
            current_id = getattr(existing, f"{hint}_id")
            current = self.state.stat_by_id(current_id) if current_id else None
            if current is None or current.name != target:
                changes[hint] = (current.name if current else None, target)
        if row.values and row.type == existing.value_type.value:
            self.enum_values(row, list(existing.enum_values))
        self.change_fields("stat", row.name, STAT_HINTS, changes)

    def enum_values(self, row: StatRow, held: list[str]) -> None:
        """An enum's values are an order, which formulas read (ADR 0444): a new one goes after those
        there are, and one the document leaves out stays."""
        wanted = row.values or []
        new = [v for v in wanted if v not in held]
        if [v for v in held if v in wanted] + new != wanted:
            self.cannot(
                "stat",
                row.name,
                f"stat {row.name}",
                f"its values are {', '.join(held)} here. A new value goes after them, and they are "
                "not put in another order.",
            )
            return
        for value in new:
            self.add("create", "enum value", f"{row.name}: {value}", STAT_HINTS)
        self.more(f"stat {row.name}", "value", [v for v in held if v not in wanted])

    def entries(self) -> None:
        """Each new entry one level below the new entries it rests on: its parents and the entries
        its kinds name (a Connection's ends, a period's calendar). Where those lead back to it, the
        last kind on the way is added after every entry is made, through the kind route."""
        depths: dict[str, int] = {}
        self.deferred: dict[str, list[str]] = {}

        def edges(row: EntryRow) -> list[tuple[str, str | None]]:
            found: list[tuple[str, str | None]] = [(p, None) for p in row.parents]
            found += [(s, kind) for kind, data in row.data().items() for s in references(data)]
            return found

        def depth(slug: str, path: list[tuple[str, str | None]]) -> int:
            """`path`: the slugs on the way here, each with the kind that led on (None: parent)."""
            if slug in depths:
                return depths[slug]
            row = self.doc_entries.get(slug)
            if row is None or self.held(slug) is not None:
                return -1
            below = [-1]
            for target, kind in edges(row):
                deferred = self.deferred.get(slug, [])
                if kind is not None and kind in deferred:
                    continue
                on_the_way = [s for s, _ in path]
                if target in on_the_way or target == slug:
                    loop = (
                        [*path[on_the_way.index(target) :], (slug, kind)]
                        if target != slug
                        else [(slug, kind)]
                    )
                    by_kind = [(s, k) for s, k in loop if k is not None]
                    if not by_kind:
                        self.problem(f"entry {slug}: its parents lead back to it.")
                        continue
                    source, last = by_kind[-1]
                    self.deferred.setdefault(source, []).append(last)
                    continue
                below.append(depth(target, [*path, (slug, kind)]))
            depths[slug] = 1 + max(below)
            return depths[slug]

        for row in self.doc.entry:
            depth(row.slug, [])
        for row in self.doc.entry:
            self.entry(row, depths.get(row.slug, 0))

    def entry(self, row: EntryRow, level: int) -> None:
        where = f"entry {row.slug}"
        for parent in row.parents:
            if not self.has_entry(parent):
                self.missing("entry", parent, f"{where}'s parent")
        for kind, data in row.data().items():
            for named in references(data):
                if not self.has_entry(named):
                    self.missing("entry", named, f"{where}'s {kind}")
        for name in [*row.stats, *row.tags]:
            if not self.has_stat(name):
                self.missing("stat", name, where)
        for name in row.tags:
            if self.stat_type(name) not in (None, "bool"):
                self.problem(f"{where}: {name} is not a tag (a bool stat).")
        existing = self.held(row.slug)
        kinds = set(row.kinds) if existing is None else self.kinds_after(row, existing)
        if row.public and "item" not in kinds:
            self.problem(f"{where}: `public` puts an item in the public catalog; it is no item.")
        if "feature" not in kinds and (row.repeatable or row.starts_inactive):
            self.problem(f"{where}: only a feature has `repeatable` and `starts_inactive`.")
        if existing is None:
            later = self.deferred.get(row.slug, [])
            self.add(
                "create", "entry", row.slug, ENTRY + max(level, 0), row.name, later=tuple(later)
            )
            for kind in later:
                self.add("create", "kind", f"{row.slug}: {kind}", KIND_LATER + max(level, 0))
            for name, value in row.stats.items():
                self.add("create", "value", f"{row.slug}: {name}", AFTER_ENTRIES, repr(value))
            for name in row.tags:
                self.add("create", "tag", f"{row.slug}: {name}", AFTER_ENTRIES)
            if row.description:
                self.add("create", "description", row.slug, AFTER_ENTRIES)
            return
        self.existing(row, existing)

    # --- an entry the library has ---------------------------------------------------------------

    def kinds_after(self, row: EntryRow, held: EntryState) -> set[str]:
        """Its kinds once the plan is written. A row without `kinds` says nothing of them."""
        return set(held.kinds) | (set(row.kinds) if "kinds" in row.model_fields_set else set())

    def when(self, slugs: list[str]) -> int:
        """Before anything new is made, or after it when a change names something new."""
        return CHANGE if all(self.held(s) is not None for s in slugs) else CHANGE_LATER

    def more(self, where: str, what: str, names: list[str]) -> None:
        """What a list has beyond the document: a list only grows (ADR 0573)."""
        if names:
            things = what if len(names) == 1 else f"{what}s"
            self.plan.notes.append(
                f"{where}: {len(names)} more {things} in the library: {', '.join(names)}."
            )

    def existing(self, row: EntryRow, held: EntryState) -> None:
        named = row.model_fields_set
        new_kinds = self.new_kinds(row, held) if "kinds" in named else {}
        self.name(row, held, new_kinds)
        self.columns(row, held)
        for kind, data in row.data().items():
            if kind in held.kinds:
                self.kind_data(row, held, kind, data)
        if "parents" in named:
            self.parents(row, held)
        self.values(row, held)
        self.tags(row, held)
        if row.description is not None:
            self.description(row, held)

    def new_kinds(self, row: EntryRow, held: EntryState) -> dict[str, int]:
        """The kinds it gains, each with the level it gains it at."""
        found: dict[str, int] = {}
        for kind in row.kinds:
            if kind not in held.kinds:
                data = row.data().get(kind)
                found[kind] = self.when(references(data) if data is not None else [])
                self.add("create", "kind", f"{row.slug}: {kind}", found[kind])
        extra = [k for k in held.kinds if k not in row.kinds]
        if extra:
            self.plan.notes.append(
                f"entry {row.slug}: is also {', '.join(extra)} in the library; a kind is not "
                "removed."
            )
        return found

    def name(self, row: EntryRow, held: EntryState, new_kinds: dict[str, int]) -> None:
        if row.name == held.name:
            return
        renamed = RENAMED | {"item"}
        if renamed & set(held.kinds):
            level = CHANGE
        elif levels := [level for kind, level in new_kinds.items() if kind in renamed]:
            level = min(levels)
        else:
            self.cannot(
                "name",
                row.slug,
                f"entry {row.slug}",
                f"it is called {held.name} here, and the API renames no entry that is only "
                f"{', '.join(held.kinds) or 'an entry'}.",
            )
            return
        self.overwrite(
            "name",
            row.slug,
            level,
            from_to(held.name, row.name),
            sides=(held.name, row.name),
        )

    def columns(self, row: EntryRow, held: EntryState) -> None:
        """An item's `public` and a feature's two columns. A kind it gains brings them with it."""
        if "public" in row.model_fields_set and "item" in held.kinds:
            public = self.state.public.get(held.id, False)
            if public != row.public:
                self.overwrite(
                    "public",
                    row.slug,
                    CHANGE,
                    from_to(public, row.public),
                    sides=(public, row.public),
                )
        if "feature" in held.kinds:
            columns = self.state.feature_columns.get(held.id, {})
            changes = {
                name: (columns.get(name, False), wanted)
                for name in ("repeatable", "starts_inactive")
                if (wanted := getattr(row, name)) is not None and wanted != columns.get(name, False)
            }
            if changes:
                said = ", ".join(f"{n}: {from_to(a, b)}" for n, (a, b) in changes.items())
                self.data_changes(f"{row.slug}: feature", CHANGE, said, changes)

    def data_changes(
        self, key: str, level: int, said: str, changes: dict[str, tuple[Any, Any]]
    ) -> None:
        before = {n: a for n, (a, _) in changes.items()}
        after = {n: b for n, (_, b) in changes.items()}
        self.overwrite("data", key, level, said, sides=(before, after), **after)

    def kind_data(self, row: EntryRow, held: EntryState, kind: str, data: BaseModel) -> None:
        """What the document names of a kind's data against what the library has of it."""
        have = self.state.kind_data.get(held.id, {}).get(kind, {})
        where, key = f"entry {row.slug}'s {kind}", f"{row.slug}: {kind}"
        changes: dict[str, tuple[Any, Any]] = {}
        said: list[str] = []
        for name in type(data).model_fields:
            if name not in data.model_fields_set:
                continue
            wanted: Any = getattr(data, name)
            current: Any = have.get(name)
            if isinstance(current, UUID):
                current = self.state.slug_of(current) or str(current)
            if name not in TABLES:
                if current != wanted:
                    changes[name] = (current, wanted)
                    said.append(f"{name}: {from_to(current, wanted)}")
                continue
            try:
                parts = _parts_changed(name, current or {}, wanted)
            except ValidationError as exc:
                first = exc.errors()[0]
                at = ".".join(str(p) for p in (name, *first["loc"]))
                self.problem(f"{where}: {at}: {first['msg']}")
                return
            if parts:
                changes[name] = (current, wanted)
                said.append(f"{name}: {', '.join(parts)}")
        fixed = [n.replace("_", " ") for n in changes if n not in CHANGEABLE.get(kind, ())]
        if fixed:
            self.cannot(
                "data",
                key,
                where,
                f"{'; '.join(said)}. The API does not change the {' or the '.join(fixed)} of a "
                f"{kind.replace('_', ' ')}.",
            )
        elif changes:
            self.data_changes(key, self.when(references(data)), "; ".join(said), changes)

    def parents(self, row: EntryRow, held: EntryState) -> None:
        have = {p: self.state.slug_of(p) for p in held.parent_ids}
        missing = [p for p in row.parents if p not in have.values()]
        if missing:
            detail = ", ".join(f"+ {p}" for p in missing)
            self.add("change", "parents", row.slug, self.when(missing), detail, add=tuple(missing))
        extra = {
            p: slug or str(p)
            for p, slug in have.items()
            if slug not in row.parents and (row.slug, slug) not in self.attached
        }
        if self.pruning_lists and extra:
            detail = ", ".join(f"- {name}" for name in extra.values())
            self.add("remove", "parents", row.slug, CHANGE_LATER, detail, drop=tuple(extra))
        else:
            self.more(f"entry {row.slug}", "parent", list(extra.values()))

    @property
    def pruning_lists(self) -> bool:
        """`--prune` on a document without a system takes from a list what the document leaves out;
        with one it keeps ADR 0498's meaning."""
        return self.plan.prune and self.doc.system is None

    def values(self, row: EntryRow, held: EntryState) -> None:
        for name, value in row.stats.items():
            stat = self.state.stats.get(name)
            key = f"{row.slug}: {name}"
            if stat is None or stat.id not in held.values:
                self.add("create", "value", key, AFTER_ENTRIES, repr(value))
            elif not same(current := held.values[stat.id], value, stat.value_type.value):
                self.overwrite(
                    "value", key, AFTER_ENTRIES, from_to(current, value), sides=(current, value)
                )

    def tags(self, row: EntryRow, held: EntryState) -> None:
        for name in row.tags:
            stat = self.state.stats.get(name)
            key = f"{row.slug}: {name}"
            if stat is None or stat.id not in held.values:
                self.add("create", "tag", key, AFTER_ENTRIES)
            elif held.values[stat.id] is not True:
                self.overwrite("tag", key, AFTER_ENTRIES, from_to(False, True), sides=(False, True))
        if "tags" not in row.model_fields_set:
            return
        extra = []
        for stat_id, value in held.values.items():
            stat = self.state.stat_by_id(stat_id)
            if value is not True or stat is None or stat.name in (*row.tags, *row.stats):
                continue
            group = self.state.group_by_id(stat.stat_group_id)
            if group is not None and _value(group.role) == "tags":
                extra.append(stat.name)
        if self.pruning_lists:
            for name in extra:
                self.add("remove", "tag", f"{row.slug}: {name}", AFTER_ENTRIES)
        else:
            self.more(f"entry {row.slug}", "tag", sorted(extra))

    def description(self, row: EntryRow, held: EntryState) -> None:
        wanted = (row.description or "").strip()
        information = held.description()
        if information is None:
            if wanted:
                self.add("create", "description", row.slug, AFTER_ENTRIES)
            return
        current = description_text(information)
        if current.strip() == wanted:
            return
        texts = description_payloads(information)
        if len(texts) != 1:
            self.cannot(
                "description",
                row.slug,
                f"entry {row.slug}",
                f"its description differs, and is {len(texts)} texts in the library: change it "
                "there.",
            )
            return
        self.overwrite(
            "description",
            row.slug,
            AFTER_ENTRIES,
            lines_changed(current, wanted),
            sides=(current, row.description),
        )

    def formula(self, row: FormulaRow) -> None:
        where = f"formula {row.stat} on {row.on}"
        if not self.has_entry(row.on):
            self.missing("entry", row.on, where)
            return
        for name in [row.stat, *stats_named(row.fields())]:
            if not self.has_stat(name):
                self.missing("stat", name, where)
        entry = self.held(row.on)
        stat = self.state.stats.get(row.stat)
        held = self.state.formulas.get((entry.id, stat.id)) if entry is not None and stat else None
        key = f"{row.on}: {row.stat}"
        if held is None:
            self.add("create", "formula", key, AFTER_ENTRIES, row.kind)
            return
        names = {s.id: s.name for s in self.state.stats.values()}
        current = from_api(
            {k: v for k, v in held.items() if k != "kind"},
            lambda i: names.get(i, str(i)),
            str(held.get("kind")),
        )
        if held.get("kind") != row.kind or canonical(row.kind, current) != canonical(
            row.kind, row.fields()
        ):
            self.overwrite("formula", key, AFTER_ENTRIES, row.kind)

    def prune_formulas(self, under: set[UUID], system_stats: set[UUID]) -> None:
        named = {(f.on, f.stat) for f in self.doc.formula}
        names = {s.id: s.name for s in self.state.stats.values()}
        for (entry_id, stat_id), _ in sorted(self.state.formulas.items(), key=str):
            entry = self.state.entries.get(entry_id)
            if entry is None or entry_id not in under or stat_id not in system_stats:
                continue
            if (entry.slug, names.get(stat_id)) not in named:
                self.add("remove", "formula", f"{entry.slug}: {names.get(stat_id)}", REMOVE)

    def template(self, row: TemplateRow) -> None:
        where = f"template {row.name}"
        slug = templates.system_slug(row, self.doc.system.slug if self.doc.system else None)
        if (
            slug is not None
            and slug not in self.state.systems
            and (self.doc.system is None or self.doc.system.slug != slug)
        ):
            self.missing("system", slug, where)
        if row.ancestor is not None and not self.has_entry(row.ancestor):
            self.missing("entry", row.ancestor, f"{where}'s ancestor")
        for slot in row.slot:
            if slot.group is not None and not self.has_group(slot.group):
                self.missing("stat group", slot.group, where)
        for name in templates.stats_named(row):
            if not self.has_stat(name):
                self.missing("stat", name, where)
        existing = self.state.templates.get(row.name)
        if existing is None:
            self.add("create", "template", row.name, AFTER_ENTRIES, f"{len(row.slot)} slots")
            return
        names = {s.id: s.name for s in self.state.stats.values()}
        groups = {g.id: g.name for g in self.state.groups.values()}
        doc_system = self.doc.system.slug if self.doc.system else None
        current = templates.from_out(
            existing,
            doc_system=doc_system,
            group_name=lambda i: groups.get(i, str(i)),
            stat_name=lambda i: names.get(i, str(i)),
            entry_slug=lambda i: self.state.slug_of(i) or str(i),
        )
        if not templates.same(current, row, doc_system):
            self.overwrite("template", row.name, AFTER_ENTRIES, f"{len(row.slot)} slots")

    def prune_templates(self, system_slug: str) -> None:
        named = {t.name for t in self.doc.template}
        for name, held in sorted(self.state.templates.items()):
            if held.system == system_slug and name not in named:
                self.add("remove", "template", name, REMOVE)

    def prerequisites(self, row: EntryRow) -> None:
        if row.prerequisites is None:
            return
        where = f"entry {row.slug}"
        if "feature" not in row.kinds:
            self.problem(f"{where}: only a feature has prerequisites.")
            return
        for comparison in row.prerequisites:
            for name in filter(None, (comparison.stat, comparison.right)):
                if not self.has_stat(name):
                    self.missing("stat", name, f"{where}'s prerequisites")
        existing = self.held(row.slug)
        held = self.state.prerequisites.get(existing.id) if existing else None
        if existing is None or held is None:
            if row.prerequisites:
                self.add(
                    "create", "prerequisites", row.slug, AFTER_ENTRIES, f"{len(row.prerequisites)}"
                )
            return
        if [c.model_dump() for c in held] != [c.model_dump() for c in row.prerequisites]:
            detail = f"{len(row.prerequisites)}"
            if held:
                self.overwrite("prerequisites", row.slug, AFTER_ENTRIES, detail)
            else:
                self.add("change", "prerequisites", row.slug, AFTER_ENTRIES, detail)

    def rule_held(self, on: str, label: str) -> GrantRuleOut | None:
        return next(
            (
                r
                for r in self.state.grant_rules
                if r.label == label and self.state.slug_of(r.entry_id) == on
            ),
            None,
        )

    def grant_rule(self, row: GrantRuleRow) -> None:
        where = f"grant rule {row.label} on {row.on}"
        for slug in [row.on, *row.options, *filter(None, [row.option_category])]:
            if not self.has_entry(slug):
                self.missing("entry", slug, where)
        for name in grants.stats_named(row):
            if not self.has_stat(name):
                self.missing("stat", name, where)
        if row.mode == "choose" and not row.options and row.option_category is None:
            self.problem(f"{where}: a choice needs `options` or an `option_category`.")
        key = f"{row.on}: {row.label}"
        existing = self.rule_held(row.on, row.label)
        if existing is None:
            self.add("create", "grant rule", key, AFTER_ENTRIES, row.mode)
            return
        current = grants.rule_from_out(existing, lambda i: self.state.slug_of(i) or str(i))
        if not grants.same_rule(current, row):
            self.overwrite("grant rule", key, AFTER_ENTRIES, row.mode)

    def prune_rules(self, under: set[UUID]) -> None:
        named = {(r.on, r.label) for r in self.doc.grant_rule}
        for rule in self.state.grant_rules:
            slug = self.state.slug_of(rule.entry_id)
            if rule.entry_id in under and (slug, rule.label) not in named:
                self.add("remove", "grant rule", f"{slug}: {rule.label}", REMOVE)

    def attach(self) -> None:
        for row in self.doc.attach:
            where = f"attach {row.entry} to {row.parent}"
            if not self.has_entry(row.entry):
                self.missing("entry", row.entry, where)
                continue
            if not self.has_entry(row.parent):
                self.missing("entry", row.parent, where)
                continue
            existing = self.held(row.entry)
            parent = self.held(row.parent)
            if existing is None or parent is None or parent.id not in existing.parent_ids:
                self.add("create", "attach", f"{row.entry}: {row.parent}", AFTER_ENTRIES)

    def prune(self) -> None:
        row = self.doc.system
        if row is None:
            return  # only what its entries' lists have beyond it, in `existing` (ADR 0573)
        system = self.state.systems.get(row.slug)
        if system is None:
            return
        self.prune_templates(row.slug)
        groups = [g for g in self.state.groups.values() if g.system_id == system.id]
        named_groups = set(self.doc_groups)
        named_stats = set(self.doc_stats)
        group_ids = {g.id for g in groups}
        for stat in self.state.stats.values():
            if stat.stat_group_id in group_ids and stat.name not in named_stats:
                self.add("remove", "stat", stat.name, REMOVE + 950)
        for group in groups:
            if group.name not in named_groups:
                self.add("remove", "group", group.name, REMOVE + 951)
        if system.root_entry_id is None:
            return
        children = self.state.children()
        under = self.state.descendants(system.root_entry_id)
        system_stats = {s.id for s in self.state.stats.values() if s.stat_group_id in group_ids}
        self.prune_formulas(under, system_stats)
        self.prune_rules(under)
        going = {
            e
            for e in under
            if (entry := self.state.entries.get(e)) is not None
            and entry.slug not in self.doc_entries
            and e != system.root_entry_id
            and is_vocabulary_entry(entry, children)
        }
        for entry_id in going:
            staying = [c for c in children.get(entry_id, []) if c not in going]
            if staying:
                entry = self.state.entries[entry_id]
                names = ", ".join(sorted(self.state.entries[c].name for c in staying)[:3])
                self.problem(
                    f"--prune: {entry.slug or entry.name} would go, but {names} inherit from it."
                )
        for entry_id in sorted(going, key=lambda e: -_depth(self.state, e)):
            entry = self.state.entries[entry_id]
            self.add(
                "remove",
                "entry",
                entry.slug or str(entry.id),
                REMOVE + 900 - _depth(self.state, entry_id),
            )


def _depth(state: LibraryState, entry_id: UUID, seen: frozenset[UUID] = frozenset()) -> int:
    entry = state.entries.get(entry_id)
    if entry is None or not entry.parent_ids or entry_id in seen:
        return 0
    return 1 + max(_depth(state, p, seen | {entry_id}) for p in entry.parent_ids)


def _value(current: Any) -> Any:
    return current.value if hasattr(current, "value") else current


def _filled(model: type[BaseModel], data: dict[str, Any]) -> dict[str, Any]:
    """The data with what the API fills in. A default of a generated model is a plain string, not
    the enum it stands for, which is no reason to warn."""
    return model.model_validate(data).model_dump(mode="json", warnings=False)


def _parts_changed(name: str, current: dict[str, Any], wanted: dict[str, Any]) -> list[str]:
    """The parts of a table (a calendar's moons, a Map's extent) the document names otherwise. What
    it leaves out is filled from the library, as the write does."""
    model = TABLES[name]
    if model is None:
        return [part for part in wanted if not alike(current.get(part), wanted[part])]
    after = model.model_validate({**current, **wanted}).model_dump(mode="json", warnings=False)
    before = (
        model.model_validate(current).model_dump(mode="json", warnings=False) if current else {}
    )
    return [part for part in wanted if not alike(before.get(part), after.get(part))]


def make_plan(
    doc: Document, state: LibraryState, *, prune: bool = False, keep: bool = False
) -> Plan:
    planner = _Planner(doc, state, prune, keep)
    planner.system()
    planner.roles_held()
    for group in doc.group:
        planner.group(group)
    for stat in doc.stat:
        planner.stat(stat)
    planner.entries()
    for formula in doc.formula:
        planner.formula(formula)
    for template in doc.template:
        planner.template(template)
    for entry in doc.entry:
        planner.prerequisites(entry)
    for rule in doc.grant_rule:
        planner.grant_rule(rule)
    planner.attach()
    if prune:
        planner.prune()
    return planner.plan
