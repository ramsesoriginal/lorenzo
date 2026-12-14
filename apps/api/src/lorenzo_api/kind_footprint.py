"""What each kind of entry writes beyond its tables, and the check that no two kinds overlap
(ADR 0558, RFC 0059 slice S1).

A copy and an update go table by table and field by field, so two kinds compose on one entry when
what they write is apart. The tables are owned in `copyable_tables` (each line names its kind);
the fields are owned here: each key of an entry's snapshot (`repository_content.entity_snapshot`),
which is also the name an update applies (`repository_updates`). A field two kinds write is
declared in SHARED with the reason, and with the field that keeps the two apart on an entry that
has both.

`collisions` is the whole check, plain data in and findings out, so a test can feed it a broken
footprint and see it fail.
"""

from __future__ import annotations

from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass

# The owners that are not a kind: `entity` for what every entry has whatever its kinds, `tenant`
# for what belongs to no entry (copy bookkeeping, campaigns, administration).
NON_KIND_OWNERS: frozenset[str] = frozenset({"entity", "tenant"})

# The snapshot keys, and so the update fields, of each owner.
FIELDS: dict[str, frozenset[str]] = {
    "entity": frozenset(
        {
            "name",
            "kinds",
            "slug",
            "prototypes",
            "stat_groups",
            "stats",
            "formulas",
            "place",
            "grant_rules",
            "frame_axes",
            "frames",
        }
    ),
    "item": frozenset({"in_public_catalog", "starts_inactive"}),
    "feature": frozenset(
        {"starts_inactive", "feature_starts_inactive", "repeatable", "prerequisites"}
    ),
    "clock": frozenset({"clock_ticking", "clock_relationships"}),
    "event": frozenset({"clock_readings"}),
    "calendar": frozenset({"calendar_definition", "calendar_reckonings"}),
    "calendar_period": frozenset({"calendar_period"}),
    "observance": frozenset({"observance_rule", "observance_calendar"}),
    "edition": frozenset({"edition_book"}),
    "scene_telling": frozenset({"scene_telling_scene"}),
    "scene_appearance": frozenset({"scene_appearance_scene"}),
    "location": frozenset({"part_of"}),
    "map": frozenset({"map_system", "map_theme", "map_view", "map_subject", "placements"}),
    "connection": frozenset({"connection"}),
    "relationship": frozenset({"relationship"}),
    "social_web": frozenset({"social_web"}),
}


@dataclass(frozen=True)
class Shared:
    owners: frozenset[str]
    reason: str
    # The field the second owner writes instead on an entry that has both, which must exist.
    apart: str | None = None


SHARED: dict[str, Shared] = {
    "starts_inactive": Shared(
        frozenset({"item", "feature"}),
        "a feature that is no item says its value under the item's key, so its snapshot is as it"
        " was",
        apart="feature_starts_inactive",
    ),
}


def collisions(
    owners: Iterable[tuple[str, str]],
    markers: Mapping[str, str],
    fields: Mapping[str, Collection[str]],
    shared: Mapping[str, Shared],
    present: Collection[str],
) -> list[str]:
    """What breaks the footprint: `owners` are the registry's (table, owner) lines, `markers` each
    kind's marker table, `fields` each owner's fields, `present` every field the code writes."""
    found: list[str] = []
    owner_of = dict(owners)
    for table, owner in owner_of.items():
        if not owner:
            found.append(f"table {table} has no owner")
    for kind, table in markers.items():
        if owner_of.get(table) != kind:
            found.append(f"marker table {table} of {kind} is owned by {owner_of.get(table)!r}")
    claimed: dict[str, set[str]] = {}
    for owner, names in fields.items():
        for field in names:
            claimed.setdefault(field, set()).add(owner)
    for field, by in sorted(claimed.items()):
        if len(by) > 1:
            declared = shared.get(field)
            if declared is None or not by <= declared.owners:
                found.append(f"field {field} is written by {sorted(by)}")
            elif declared.apart is not None and declared.apart not in present:
                found.append(f"field {field} of {sorted(by)} has lost {declared.apart}")
        if field not in present:
            found.append(f"field {field} of {sorted(by)} is not in the code")
    for field in sorted(set(present) - set(claimed)):
        found.append(f"field {field} has no owner")
    return found
