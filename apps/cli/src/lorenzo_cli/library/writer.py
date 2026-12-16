"""Carrying a plan out (ADR 0497, ADR 0498): level by level, up to four requests at a time within a
level, and the result listed in the plan's order whatever order the requests finished in. A failure
stops the levels after its own, and a signal everything that has not begun (ADR 0576); what was
written stays, and the next apply finds it.

A change to what an entry says is sent with the version the plan read (ADR 0573), so an edit made
since is not lost: the API refuses the write, and the next plan shows it.
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from itertools import groupby
from typing import Any
from uuid import UUID

from lorenzo_cli.client import ops
from lorenzo_cli.client.errors import LorenzoApiError, LorenzoConnectionError, StaleResourceError
from lorenzo_cli.client.etags import ABSENT, etag_for
from lorenzo_cli.client.models import (
    CalendarDefinitionInput,
    EntityCreate,
    EntityKindPut,
    EntityParentsRequest,
    FactUpdate,
    InformationCreate,
    ItemUpdate,
    MapPut,
    PayloadDescriptionUpdate,
    PrerequisitesIn,
    RecurrenceRule,
    SetEntityStatRequest,
    SocialWebSettings,
    StatDefinitionCreate,
    StatDefinitionUpdate,
    StatEnumValueCreate,
    StatGroupCreate,
    StatGroupUpdate,
    StatValueType,
    SystemCreate,
    SystemUpdate,
)
from lorenzo_cli.client.transport import LorenzoClient
from lorenzo_cli.console import Levels
from lorenzo_cli.interrupts import Stop
from lorenzo_cli.library import formulas, grants, templates
from lorenzo_cli.library.document import Document
from lorenzo_cli.library.planner import (
    AFTER_ENTRIES,
    CHANGE,
    CHANGE_LATER,
    ENTRY,
    GROUP,
    KIND_LATER,
    REMOVE,
    ROOT,
    STAT,
    STAT_HINTS,
    SYSTEM,
    Action,
    Plan,
)
from lorenzo_cli.library.state import CONCURRENCY, LOCALE, LibraryState, description_payloads

CHANGED_SINCE = "it changed since the plan. Plan again to see it as it is now."


@dataclass
class Result:
    done: list[Action] = field(default_factory=list)
    failed: list[tuple[Action, str]] = field(default_factory=list)
    # Not reached: after a failure or an interruption.
    skipped: list[Action] = field(default_factory=list)
    # Sent when it was stopped at once, without an answer.
    unknown: list[Action] = field(default_factory=list)
    interrupted: bool = False
    # Where the library does not say what was written; None while nobody has looked.
    differences: list[Action] | None = None

    def as_json(self) -> dict[str, Any]:
        return {
            "interrupted": self.interrupted,
            "done": [a.as_json() for a in self.done],
            "failed": [{**a.as_json(), "reason": why} for a, why in self.failed],
            "skipped": [a.as_json() for a in self.skipped],
            "unknown": [a.as_json() for a in self.unknown],
            "differences": None
            if self.differences is None
            else [a.as_json() for a in self.differences],
        }


class _Ids:
    """What exists, by name and slug, as the writes make more of it."""

    def __init__(self, state: LibraryState) -> None:
        self._lock = threading.Lock()
        self.systems = {slug: s.id for slug, s in state.systems.items()}
        self.groups = {name: g.id for name, g in state.groups.items()}
        self.stats = {name: s.id for name, s in state.stats.items()}
        self.entries = {e.slug: e.id for e in state.entries.values() if e.slug}
        self.templates = {name: t.id for name, t in state.templates.items()}
        self.rules = {f"{state.slug_of(r.entry_id)}: {r.label}": r.id for r in state.grant_rules}

    def put(self, table: str, key: str, value: UUID) -> None:
        with self._lock:
            getattr(self, table)[key] = value


class _Writer:
    def __init__(self, client: LorenzoClient, plan: Plan, state: LibraryState) -> None:
        self.client = client
        self.doc: Document = plan.document
        self.path = {"tenant_id": plan.tenant.id}
        self.ids = _Ids(state)
        self.state = state
        self.rows = {row.slug: row for row in self.doc.entry}
        # The entries the plan read, by slug, and the version of each as this run moves it. One
        # entry's writes run in turn, so no two threads move one version.
        self.held = {e.slug: e for e in state.entries.values() if e.slug is not None}
        self.versions = {s: e.version for s, e in self.held.items() if e.version is not None}
        self.parents = {slug: list(e.parent_ids) for slug, e in self.held.items()}
        self.values_written: set[tuple[str, str]] = set()

    def run(self, action: Action) -> None:
        kind = action.kind.replace(" ", "_")
        getattr(self, f"_{action.verb}_{kind}")(action, dict(action.fields))

    # --- systems --------------------------------------------------------------------------

    def _create_system(self, action: Action, _: dict[str, Any]) -> None:
        row = self.doc.system
        assert row is not None
        made = self.client.call(
            ops.CREATE_SYSTEM, path=self.path, body=SystemCreate(slug=row.slug, name=row.name)
        ).value
        self.ids.put("systems", row.slug, made.id)

    def _change_system(self, action: Action, fields: dict[str, Any]) -> None:
        self.client.call(
            ops.UPDATE_SYSTEM,
            path={**self.path, "system_id": self.ids.systems[action.key]},
            body=SystemUpdate(name=fields["name"]),
        )

    def _change_root(self, action: Action, fields: dict[str, Any]) -> None:
        self.client.call(
            ops.UPDATE_SYSTEM,
            path={**self.path, "system_id": self.ids.systems[action.key]},
            body=SystemUpdate(root_entry_id=self.ids.entries[fields["root"]]),
        )

    # --- the vocabulary -------------------------------------------------------------------

    def _system_id(self, group_system: bool) -> UUID | None:
        if group_system and self.doc.system is not None:
            return self.ids.systems[self.doc.system.slug]
        return None

    def _create_group(self, action: Action, _: dict[str, Any]) -> None:
        row = next(g for g in self.doc.group if g.name == action.key)
        values: dict[str, Any] = {"name": row.name, "system_id": self._system_id(row.system)}
        values |= {f: getattr(row, f) for f in ("role", "priority", "mandatory", "position")}
        made = self.client.call(
            ops.CREATE_STAT_GROUP,
            path=self.path,
            body=StatGroupCreate(**{k: v for k, v in values.items() if v is not None}),
        ).value
        self.ids.put("groups", row.name, made.id)

    def _change_group(self, action: Action, fields: dict[str, Any]) -> None:
        body = dict(fields)
        if "system" in body:
            body["system_id"] = self.ids.systems[body.pop("system")]
        self.client.call(
            ops.UPDATE_STAT_GROUP,
            path={**self.path, "stat_group_id": self.ids.groups[action.key]},
            body=StatGroupUpdate(**body),
        )

    def _create_stat(self, action: Action, _: dict[str, Any]) -> None:
        row = next(s for s in self.doc.stat if s.name == action.key)
        values: dict[str, Any] = {
            "name": row.name,
            "stat_group_id": self.ids.groups[row.group],
            "value_type": StatValueType(row.type),
            "role": row.role,
            "enum_values": row.values,
            "unit": row.unit,
            "adjustable_in_play": row.adjustable_in_play,
            "pin": row.pin,
            "signed": row.signed,
            "position": row.position,
            "min_value": row.min,
            "max_value": row.max,
        }
        made = self.client.call(
            ops.CREATE_STAT_DEFINITION,
            path=self.path,
            body=StatDefinitionCreate(**{k: v for k, v in values.items() if v is not None}),
        ).value
        self.ids.put("stats", row.name, made.id)

    def _change_stat(self, action: Action, fields: dict[str, Any]) -> None:
        body: dict[str, Any] = {}
        for name, value in fields.items():
            if name.endswith("_hint"):
                body[f"{name}_id"] = self.ids.stats[value]
            else:
                body[{"min": "min_value", "max": "max_value"}.get(name, name)] = value
        self.client.call(
            ops.UPDATE_STAT_DEFINITION,
            path={**self.path, "stat_definition_id": self.ids.stats[action.key]},
            body=StatDefinitionUpdate(**body),
        )

    def _create_enum_value(self, action: Action, _: dict[str, Any]) -> None:
        stat, value = action.key.split(": ", 1)
        self.client.call(
            ops.ADD_STAT_ENUM_VALUE,
            path={**self.path, "stat_definition_id": self.ids.stats[stat]},
            body=StatEnumValueCreate(value=value),
        )

    # --- entries ---------------------------------------------------------------------------

    def _moved(self, slug: str, version: str | None) -> None:
        """A write of this run gave the entry a new version: the next one carries that."""
        if slug in self.versions and version is not None:
            self.versions[slug] = version

    def _on_entry(
        self, slug: str, op: ops.Op[Any], body: Any, *, named: str = "entity_id", **path: Any
    ) -> None:
        """A write that carries the entry's version and answers with its next one."""
        reply = self.client.call(
            op,
            path={**self.path, named: self.ids.entries[slug], **path},
            body=body,
            if_match=self.versions.get(slug),
        )
        self._moved(slug, reply.etag)

    def _kind_fields(self, data: Any) -> dict[str, Any]:
        """A kind's data as the API takes it: an entry's slug becomes its id (`calendar` is sent
        as `calendar_id`)."""
        return self._with_ids(data.model_dump(exclude_none=True))

    def _with_ids(self, data: dict[str, Any]) -> dict[str, Any]:
        ids = {"calendar": "calendar_id", "parent_period": "parent_period_id", "book": "book_id"}
        ids["scene"] = "scene_id"
        sent: dict[str, Any] = {}
        for name, value in data.items():
            if name in ("end_a", "end_b") or name in ids:
                sent[ids.get(name, name)] = self.ids.entries[value]
            else:
                sent[name] = value
        return sent

    def _create_entry(self, action: Action, fields: dict[str, Any]) -> None:
        row = next(e for e in self.doc.entry if e.slug == action.key)
        later = set(fields.get("later", ()))
        kinds = [k for k in row.kinds if k not in later]
        values: dict[str, Any] = {
            "name": row.name,
            "slug": row.slug,
            "kinds": kinds,
            "parents": [self.ids.entries[p] for p in row.parents],
            "in_public_catalog": row.public if "item" in kinds else None,
            "repeatable": row.repeatable,
            "starts_inactive": row.starts_inactive,
        }
        for kind, data in row.data().items():
            if kind not in later:
                values.update(self._kind_fields(data))
        made = self.client.call(
            ops.CREATE_ENTITY,
            path=self.path,
            body=EntityCreate(**{k: v for k, v in values.items() if v is not None}),
        ).value
        self.ids.put("entries", row.slug, made.id)

    def _create_kind(self, action: Action, _: dict[str, Any]) -> None:
        slug, kind = action.key.split(": ")
        row = self.rows[slug]
        data = row.data().get(kind)
        fields = self._kind_fields(data) if data is not None else {}
        if kind == "item" and row.public:
            fields["in_public_catalog"] = True
        if kind == "feature":
            columns = {"repeatable": row.repeatable, "starts_inactive": row.starts_inactive}
            fields |= {n: v for n, v in columns.items() if v is not None}
        self._on_entry(slug, ops.ADD_ENTITY_KIND, EntityKindPut(**fields), kind=kind)

    def _change_name(self, action: Action, _: dict[str, Any]) -> None:
        row = self.rows[action.key]
        if "item" in (*self.held[row.slug].kinds, *row.kinds):
            self._on_entry(row.slug, ops.UPDATE_ITEM, ItemUpdate(name=row.name))
        else:
            self._on_entry(row.slug, ops.RENAME_ENTITY, FactUpdate(name=row.name))

    def _change_public(self, action: Action, _: dict[str, Any]) -> None:
        row = self.rows[action.key]
        self._on_entry(row.slug, ops.UPDATE_ITEM, ItemUpdate(in_public_catalog=row.public))

    def _change_data(self, action: Action, fields: dict[str, Any]) -> None:
        """A kind's data, as the document names it. What a write replaces beyond that is sent as
        the plan read it."""
        slug, kind = action.key.split(": ")
        held, version = self.state.kind_held.get((self.held[slug].id, kind), (None, None))
        if kind == "map":
            system = fields["system"]
            if system.get("kind", held.system.get("kind")) == held.system.get("kind"):
                system = {**held.system, **system}
            replaced = MapPut(
                system=system,
                subject_entity_id=held.subject.id if held.subject else None,
                theme_hint=held.theme_hint,
                view=held.view,
            )
            self._on_entry(slug, ops.REPLACE_MAP, replaced, named="map_id")
        elif kind == "social_web":
            settings = SocialWebSettings(
                layout=fields["layout"],
                layout_seed=held.layout_seed,
                theme_hint=held.theme_hint,
                view=held.view,
                standing_stat_id=held.standing_stat_id,
                as_of_event=held.as_of_event.id if held.as_of_event else None,
            )
            self._on_entry(slug, ops.REPLACE_SOCIAL_WEB, settings, named="web_id")
        elif kind == "calendar":
            before = held.definition.model_dump(mode="json", exclude_none=True)
            # The definition has a version of its own; writing it moves the entry's to the same.
            reply = self.client.call(
                ops.REPLACE_CALENDAR_DEFINITION,
                path={**self.path, "entity_id": self.ids.entries[slug]},
                body=CalendarDefinitionInput.model_validate({**before, **fields["definition"]}),
                if_match=version,
            )
            self._moved(slug, reply.etag)
        elif kind == "observance":
            before = self.state.kind_data[self.held[slug].id][kind]["rule"]
            rule = RecurrenceRule.model_validate({**before, **fields["rule"]})
            self._on_entry(slug, ops.REPLACE_OBSERVANCE_RULE, rule)
        else:
            body = EntityKindPut(**self._with_ids(fields))
            self._on_entry(slug, ops.ADD_ENTITY_KIND, body, kind=kind)

    def _set_parents(self, slug: str, parents: list[UUID]) -> None:
        body = EntityParentsRequest(parent_ids=parents)
        self._on_entry(slug, ops.REPLACE_ENTITY_PARENTS, body)
        self.parents[slug] = parents

    def _change_parents(self, action: Action, fields: dict[str, Any]) -> None:
        new = [self.ids.entries[parent] for parent in fields["add"]]
        self._set_parents(action.key, [*self.parents[action.key], *new])

    def _remove_parents(self, action: Action, fields: dict[str, Any]) -> None:
        gone = fields["drop"]
        self._set_parents(action.key, [p for p in self.parents[action.key] if p not in gone])

    def _add_parent(self, slug: str, parent: str) -> None:
        """A parent for an entry another document owns: added to those it has at this moment."""
        path = {**self.path, "entity_id": self.ids.entries[slug]}
        current = self.client.call(ops.GET_ENTITY, path=path)
        have = [p.id for p in current.value.prototypes]
        wanted = self.ids.entries[parent]
        if wanted in have:
            return
        self.client.call(
            ops.REPLACE_ENTITY_PARENTS,
            path=path,
            body=EntityParentsRequest(parent_ids=[*have, wanted]),
            if_match=current.etag,
        )

    def _create_attach(self, action: Action, _: dict[str, Any]) -> None:
        entry, parent = action.key.split(": ")
        self._add_parent(entry, parent)

    def _value_version(self, slug: str, stat: str) -> str | None:
        """The version of the entry's own value the plan read, `ABSENT` where it read none, and
        nothing for an entry this run made or a value it has written."""
        held = self.held.get(slug)
        if held is None or (slug, stat) in self.values_written:
            return None
        return held.value_versions.get(self.ids.stats[stat], ABSENT)

    def _on_value(self, action: Action, op: ops.Op[Any], body: Any = None) -> None:
        slug, stat = action.key.split(": ")
        reply = self.client.call(
            op,
            path={
                **self.path,
                "entity_id": self.ids.entries[slug],
                "stat_definition_id": self.ids.stats[stat],
            },
            body=body,
            if_match=self._value_version(slug, stat),
        )
        self.values_written.add((slug, stat))
        self._moved(slug, etag_for(reply.value.updated_at))

    def _set_value(self, action: Action) -> None:
        slug, stat = action.key.split(": ")
        # A prototype adds a group to everything under it by carrying a value in it.
        body = SetEntityStatRequest(value=self.rows[slug].stats[stat], acquire_group=True)
        self._on_value(action, ops.SET_ENTITY_STAT, body)

    def _create_value(self, action: Action, _: dict[str, Any]) -> None:
        self._set_value(action)

    def _change_value(self, action: Action, _: dict[str, Any]) -> None:
        self._set_value(action)

    def _create_tag(self, action: Action, _: dict[str, Any]) -> None:
        self._on_value(action, ops.SET_ENTITY_TAG)

    def _change_tag(self, action: Action, _: dict[str, Any]) -> None:
        self._on_value(action, ops.SET_ENTITY_TAG)

    def _remove_tag(self, action: Action, _: dict[str, Any]) -> None:
        self._on_value(action, ops.CLEAR_ENTITY_TAG)

    def _create_description(self, action: Action, _: dict[str, Any]) -> None:
        row = next(e for e in self.doc.entry if e.slug == action.key)
        assert row.description is not None
        self.client.call(
            ops.CREATE_INFORMATION,
            path={**self.path, "entity_id": self.ids.entries[row.slug]},
            # A description is titled with its entry's name (ADR 0165).
            body=InformationCreate(
                title=row.name,
                type="description",
                is_public=True,
                content=row.description,
                locale=LOCALE,
            ),
        )

    def _change_description(self, action: Action, _: dict[str, Any]) -> None:
        information = self.held[action.key].description()
        assert information is not None
        text = description_payloads(information)[0]
        self.client.call(
            ops.UPDATE_PAYLOAD,
            path={**self.path, "payload_id": text.id},
            body=PayloadDescriptionUpdate(content=self.rows[action.key].description),
            if_match=etag_for(text.updated_at),
        )

    # --- formulas ----------------------------------------------------------------------------

    def _formula_version(self, slug: str, stat: str) -> str | None:
        if slug not in self.held:
            return None
        key = (self.ids.entries[slug], self.ids.stats[stat])
        return self.state.formula_versions.get(key, ABSENT)

    def _set_formula(self, action: Action) -> None:
        slug, stat = action.key.split(": ")
        row = next(f for f in self.doc.formula if f.on == slug and f.stat == stat)
        self.client.call(
            ops.SET_COMPUTED_STAT,
            path={
                **self.path,
                "entity_id": self.ids.entries[slug],
                "stat_definition_id": self.ids.stats[stat],
            },
            body=formulas.body(row.kind, row.fields(), lambda name: self.ids.stats[name]),
            if_match=self._formula_version(slug, stat),
        )

    def _create_formula(self, action: Action, _: dict[str, Any]) -> None:
        self._set_formula(action)

    def _change_formula(self, action: Action, _: dict[str, Any]) -> None:
        self._set_formula(action)

    def _remove_formula(self, action: Action, _: dict[str, Any]) -> None:
        slug, stat = action.key.split(": ")
        self.client.call(
            ops.DELETE_COMPUTED_STAT,
            path={
                **self.path,
                "entity_id": self.ids.entries[slug],
                "stat_definition_id": self.ids.stats[stat],
            },
            if_match=self._formula_version(slug, stat),
        )

    # --- templates ---------------------------------------------------------------------------

    def _template_body(self, name: str) -> Any:
        row = next(t for t in self.doc.template if t.name == name)
        return templates.to_body(
            row,
            doc_system=self.doc.system.slug if self.doc.system else None,
            system_id=lambda slug: self.ids.systems[slug],
            group_id=lambda group: self.ids.groups[group],
            stat_id=lambda stat: self.ids.stats[stat],
            entry_id=lambda slug: self.ids.entries[slug],
        )

    def _create_template(self, action: Action, _: dict[str, Any]) -> None:
        made = self.client.call(
            ops.CREATE_TEMPLATE, path=self.path, body=self._template_body(action.key)
        ).value
        self.ids.put("templates", action.key, made.id)

    def _change_template(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.REPLACE_TEMPLATE,
            path={**self.path, "template_id": self.ids.templates[action.key]},
            body=self._template_body(action.key),
        )

    def _remove_template(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.DELETE_TEMPLATE,
            path={**self.path, "template_id": self.ids.templates[action.key]},
        )

    # --- features and grant rules -------------------------------------------------------------

    def _set_prerequisites(self, action: Action) -> None:
        row = next(e for e in self.doc.entry if e.slug == action.key)
        self.client.call(
            ops.PUT_PREREQUISITES,
            path={**self.path, "feature_id": self.ids.entries[row.slug]},
            body=PrerequisitesIn(
                prerequisites=[
                    grants.comparison_to_api(c, lambda name: self.ids.stats[name])
                    for c in row.prerequisites or []
                ]
            ),
        )

    def _create_prerequisites(self, action: Action, _: dict[str, Any]) -> None:
        self._set_prerequisites(action)

    def _change_prerequisites(self, action: Action, _: dict[str, Any]) -> None:
        self._set_prerequisites(action)

    def _rule(self, action: Action, *, creating: bool) -> Any:
        on, label = action.key.split(": ", 1)
        row = next(r for r in self.doc.grant_rule if r.on == on and r.label == label)
        return grants.rule_body(
            row,
            entry_id=lambda slug: self.ids.entries[slug],
            stat_id=lambda name: self.ids.stats[name],
            creating=creating,
        )

    def _create_grant_rule(self, action: Action, _: dict[str, Any]) -> None:
        made = self.client.call(
            ops.CREATE_GRANT_RULE, path=self.path, body=self._rule(action, creating=True)
        ).value
        self.ids.put("rules", action.key, made.id)

    def _change_grant_rule(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.REPLACE_GRANT_RULE,
            path={**self.path, "rule_id": self.ids.rules[action.key]},
            body=self._rule(action, creating=False),
        )

    def _remove_grant_rule(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.DELETE_GRANT_RULE, path={**self.path, "rule_id": self.ids.rules[action.key]}
        )

    # --- pruning ---------------------------------------------------------------------------

    def _remove_stat(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.DELETE_STAT_DEFINITION,
            path={**self.path, "stat_definition_id": self.ids.stats[action.key]},
        )

    def _remove_group(self, action: Action, _: dict[str, Any]) -> None:
        self.client.call(
            ops.DELETE_STAT_GROUP,
            path={**self.path, "stat_group_id": self.ids.groups[action.key]},
        )

    def _remove_entry(self, action: Action, _: dict[str, Any]) -> None:
        path = {**self.path, "entity_id": self.ids.entries[action.key]}
        current = self.client.call(ops.GET_ENTITY, path=path)
        self.client.call(ops.DELETE_ENTITY, path=path, if_match=current.etag)


# What the levels of a plan are called while it runs, each with the first level of its range.
LEVEL_NAMES = (
    (SYSTEM, "System"),
    (GROUP, "Groups"),
    (STAT, "Stats"),
    (STAT_HINTS, "Stat details"),
    (CHANGE, "Changes"),
    (ENTRY, "Entries"),
    (KIND_LATER, "Kinds"),
    (CHANGE_LATER, "Later changes"),
    (AFTER_ENTRIES, "Values and texts"),
    (ROOT, "Root"),
    (REMOVE, "Removals"),
)
# How long a wait for the requests in flight lasts before it looks for a signal.
LOOK = 0.1


def level_name(level: int) -> str:
    return next(name for first, name in reversed(LEVEL_NAMES) if level >= first)


def apply(
    client: LorenzoClient,
    plan: Plan,
    state: LibraryState,
    *,
    levels: Levels | None = None,
    stop: Stop | None = None,
) -> Result:
    """Write the plan. A plan with problems is never applied. `stop` is looked at before every
    request: once it is asked, those in flight are waited for and nothing else is started."""
    if plan.problems:
        raise ValueError("A plan with problems is never applied.")
    writer = _Writer(client, plan, state)
    levels = levels or Levels(len(plan.actions))
    stop = stop or Stop()
    started: set[int] = set()
    # By action: None when it was written, else why not.
    outcomes: dict[int, str | None] = {}

    def one(action: Action) -> None:
        started.add(id(action))
        why: str | None = None
        try:
            writer.run(action)
        except StaleResourceError:
            why = CHANGED_SINCE
        except (LorenzoApiError, LorenzoConnectionError) as exc:
            why = str(exc)
        except Exception as exc:  # reported with the action, not lost in a worker thread
            why = f"{type(exc).__name__}: {exc}"
        outcomes[id(action)] = why
        levels.row(written=why is None)

    def in_turn(actions: list[Action]) -> None:
        for action in actions:
            if stop.asked:
                return
            one(action)

    def written(level: list[Action], pool: ThreadPoolExecutor) -> bool:
        """Whether all of the level was. Writes to one row run one after another, each with the
        version the one before it gave; different rows run side by side."""
        by_row: dict[str, list[Action]] = {}
        for action in level:
            by_row.setdefault(action.key.split(": ")[0], []).append(action)
        running = {pool.submit(in_turn, actions) for actions in by_row.values()}
        while running:
            # In short waits, since on Windows a signal is not seen during a long one.
            finished, running = wait(running, timeout=LOOK)
            for future in finished:
                future.result()
            stop.tell()
            if stop.at_once:
                return False
        return all(outcomes.get(id(action), "") is None for action in level)

    pool = ThreadPoolExecutor(max_workers=CONCURRENCY)
    try:
        for name, same_name in groupby(plan.levels(), key=lambda rows: level_name(rows[0].level)):
            parts = list(same_name)
            levels.start(name, sum(len(part) for part in parts))
            whole = all(written(part, pool) for part in parts)
            levels.end()
            if not whole or stop.asked:
                break
    finally:
        pool.shutdown(wait=not stop.at_once, cancel_futures=True)

    # In the plan's order, whatever finished first.
    known, began = dict(outcomes), set(started)
    result = Result(interrupted=stop.asked)
    for action in plan.actions:
        if id(action) in known:
            why = known[id(action)]
            if why is None:
                result.done.append(action)
            else:
                result.failed.append((action, why))
        elif id(action) in began:
            result.unknown.append(action)
        else:
            result.skipped.append(action)
    return result
