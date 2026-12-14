"""An exported entry keeps every kind a document can carry (RFC 0059, ADR 0557, ADR 0563)."""

from __future__ import annotations

from typing import Any, cast
from uuid import uuid4

from lorenzo_cli.library.document import parse
from lorenzo_cli.library.exporter import _entry_row, to_toml
from lorenzo_cli.library.state import EntryState, LibraryState


def _row(kinds: list[str]) -> Any:
    state = LibraryState(tenant=cast(Any, None))
    entry = EntryState(
        id=uuid4(),
        slug="sword",
        name="Sword",
        kinds=kinds,
        parent_ids=[],
        values={},
        information=[],
    )
    return _entry_row(entry, state)


def test_every_kind_it_can_carry_is_exported_in_order() -> None:
    row = _row(["item", "being", "fact", "scene_appearance", "scene", "feature"])
    assert row.kinds == ["item", "being", "fact", "scene", "feature"]


def test_an_exported_entry_with_several_kinds_reads_back_the_same() -> None:
    row = _row(["item", "being", "clock", "location"])
    from lorenzo_cli.library.document import Document

    text = to_toml(Document(format=1, name="x", entry=[row]))
    back = parse(text)
    assert back.entry[0].kinds == ["item", "being", "clock", "location"]
