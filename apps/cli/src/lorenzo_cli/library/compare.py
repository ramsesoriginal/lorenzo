"""Whether a library says what a document says, and how a difference is shown (ADR 0573)."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation
from difflib import SequenceMatcher
from typing import Any

_DICE = re.compile(r"^(\d*)[dw](\d+)(.*)$")
# A detail longer than this is shown by its first words; `--json` has the whole.
SHOWN = 40


def _dice(text: str) -> tuple[int, int, str] | None:
    """`2d6`, `d6`, `W6` and `1D6` as (count, sides, the rest), the way RFC 0056 reads them."""
    found = _DICE.match(text.strip().lower())
    if found is None:
        return None
    count, sides, rest = found.groups()
    return int(count or 1), int(sides), rest.replace("w", "d")


def same(a: Any, b: Any, of: str | None = None) -> bool:
    """Whether a value in the library is the value a document names. `of` is the stat's type: a
    text is compared as it is written, anything else the way the API reads it."""
    if isinstance(a, str) and isinstance(b, str):
        if of == "text":
            return a.strip() == b.strip()
        dice_a, dice_b = _dice(a), _dice(b)
        if dice_a is not None and dice_b is not None:
            return dice_a == dice_b
        return a.strip().lower() == b.strip().lower()
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, int | float) and isinstance(b, int | float):
        return float(a) == float(b)
    return bool(a == b)


def _number(value: Any) -> Decimal | None:
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


def alike(a: Any, b: Any) -> bool:
    """Whether two pieces of a kind's data say the same: a number is the same however the API
    writes it (`29.5` comes back as "29.5"), and a field that is null is one that is not there."""
    if isinstance(a, dict) and isinstance(b, dict):
        return all(alike(a.get(k), b.get(k)) for k in {*a, *b})
    if isinstance(a, list | tuple) and isinstance(b, list | tuple):
        return len(a) == len(b) and all(alike(x, y) for x, y in zip(a, b, strict=True))
    number_a, number_b = _number(a), _number(b)
    if number_a is not None and number_b is not None:
        return number_a == number_b
    return bool(a == b)


def shown(value: Any) -> str:
    text = "nothing" if value is None else str(value)
    text = " ".join((text.lower() if isinstance(value, bool) else text).split())
    return text if len(text) <= SHOWN else text[: SHOWN - 1].rstrip() + "…"


def from_to(before: Any, after: Any) -> str:
    return f"{shown(before)} -> {shown(after)}"


def lines_changed(before: str, after: str) -> str:
    """`+2 -1 lines`, the way a diff counts them."""
    old, new = before.strip().splitlines(), after.strip().splitlines()
    added = removed = 0
    for tag, i, j, k, m in SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag != "equal":
            removed += j - i
            added += m - k
    return f"+{added} -{removed} lines"
