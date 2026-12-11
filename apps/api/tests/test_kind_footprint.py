"""Each kind's footprint (ADR 0558): every registry line names the kind that owns it, and the
tables, snapshot keys and update fields of two kinds do not overlap, except a field declared shared.

Read from the code without a database: the snapshot keys from `entity_snapshot`, the update fields
from the names `repository_updates` applies. A key either side adds without an owner fails here.
"""

import ast
import inspect
from typing import get_args

from lorenzo_api import repository_content, repository_updates
from lorenzo_api.copyable_tables import REGISTRY
from lorenzo_api.kind_footprint import (
    FIELDS,
    NON_KIND_OWNERS,
    SHARED,
    Shared,
    collisions,
)
from lorenzo_api.routers.entities import _KINDS
from lorenzo_api.schemas.entities import EntityKind

KINDS = frozenset(get_args(EntityKind))
MARKERS = {kind: model.__tablename__ for kind, model in _KINDS}
OWNERS = [(t.name, t.owner) for t in REGISTRY]


def _keys_of(node: ast.expr) -> set[str]:
    """The string keys of a dict literal, those of the dicts it spreads (`**({...} if ... else
    {})`) included."""
    found: set[str] = set()
    if isinstance(node, ast.Dict):
        for key, value in zip(node.keys, node.values, strict=True):
            if key is None:
                found |= _keys_of(value)
            elif isinstance(key, ast.Constant) and isinstance(key.value, str):
                found.add(key.value)
    elif isinstance(node, ast.IfExp):
        found |= _keys_of(node.body) | _keys_of(node.orelse)
    return found


def snapshot_keys() -> set[str]:
    tree = ast.parse(inspect.getsource(repository_content.entity_snapshot))
    returned = next(n for n in ast.walk(tree) if isinstance(n, ast.Return))
    assert returned.value is not None
    return _keys_of(returned.value)


def update_fields() -> set[str]:
    """Every field name `repository_updates` tests for: `name == "x"` and `name in {...}`."""
    found: set[str] = set()
    for node in ast.walk(ast.parse(inspect.getsource(repository_updates))):
        if not (
            isinstance(node, ast.Compare)
            and isinstance(node.left, ast.Name)
            and node.left.id == "name"
        ):
            continue
        for op, right in zip(node.ops, node.comparators, strict=True):
            if isinstance(op, ast.Eq) and isinstance(right, ast.Constant):
                found.add(right.value)
            elif isinstance(op, ast.In) and isinstance(right, ast.Set | ast.Tuple):
                found |= {e.value for e in right.elts if isinstance(e, ast.Constant)}
    return found


def present() -> set[str]:
    return snapshot_keys() | update_fields()


def test_every_registry_line_has_an_owner_that_is_a_kind_or_entity() -> None:
    for name, owner in OWNERS:
        assert owner in KINDS | NON_KIND_OWNERS, (name, owner)


def test_every_kind_owns_its_marker_table() -> None:
    owner_of = dict(OWNERS)
    assert set(MARKERS) == KINDS
    for kind, table in MARKERS.items():
        assert owner_of[table] == kind, (kind, table)


def test_update_fields_are_snapshot_keys_but_the_clock_records() -> None:
    # The clock records are spread into the snapshot from the index, not written as literal keys.
    assert update_fields() - snapshot_keys() == {
        "clock_readings",
        "calendar_reckonings",
        "clock_relationships",
    }


def test_every_owner_in_the_footprint_is_a_kind_or_entity() -> None:
    assert set(FIELDS) <= KINDS | NON_KIND_OWNERS
    for field, shared in SHARED.items():
        assert shared.owners <= KINDS | NON_KIND_OWNERS, field
        assert shared.reason, field


def test_the_footprints_are_disjoint() -> None:
    assert collisions(OWNERS, MARKERS, FIELDS, SHARED, present()) == []


# The checker itself, fed a footprint broken on purpose: it must say so.


def test_a_field_two_kinds_claim_is_a_collision() -> None:
    # The defect fixed before S1: a feature wrote `starts_inactive` beside an item.
    fields = {**FIELDS, "feature": FIELDS["feature"] | {"starts_inactive"}}
    found = collisions(OWNERS, MARKERS, fields, {}, present())
    assert any("starts_inactive" in f and "feature" in f and "item" in f for f in found), found


def test_a_shared_field_whose_split_is_gone_is_a_collision() -> None:
    # Reverting the fix: the feature's own key no longer exists in the code.
    without = present() - {"feature_starts_inactive"}
    fields = {k: v - {"feature_starts_inactive"} for k, v in FIELDS.items()}
    found = collisions(OWNERS, MARKERS, fields, SHARED, without)
    assert any("starts_inactive" in f for f in found), found


def test_a_marker_table_with_no_owner_is_a_collision() -> None:
    owners = [(name, "" if name == "item" else owner) for name, owner in OWNERS]
    found = collisions(owners, MARKERS, FIELDS, SHARED, present())
    assert any("item" in f and "owner" in f for f in found), found


def test_a_marker_owned_by_another_kind_is_a_collision() -> None:
    owners = [(name, "being" if name == "item" else owner) for name, owner in OWNERS]
    found = collisions(owners, MARKERS, FIELDS, SHARED, present())
    assert any("item" in f and "being" in f for f in found), found


def test_a_key_in_the_code_with_no_owner_is_a_collision() -> None:
    found = collisions(OWNERS, MARKERS, FIELDS, SHARED, present() | {"new_thing"})
    assert any("new_thing" in f for f in found), found


def test_a_shared_field_claimed_by_an_undeclared_kind_is_a_collision() -> None:
    fields = {**FIELDS, "being": FIELDS["being"] | {"starts_inactive"}}
    found = collisions(OWNERS, MARKERS, fields, SHARED, present())
    assert any("starts_inactive" in f and "being" in f for f in found), found


def test_shared_is_small() -> None:
    assert all(isinstance(s, Shared) for s in SHARED.values())
    assert len(SHARED) <= 3
