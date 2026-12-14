# 0562 - Reach follows the kinds

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

A GM who manages events reaches Fact, Event, Location, Map, Clock, Connection, Relationship and Social web entries
(`information_visibility.py`), and an Author's reach is decided per kind (`campaign_access.entry_in_author_reach`). Both
were written when those kinds stood alone. On a mixed entry, a marker would otherwise widen reach to a being or an item
the GM or Author does not otherwise reach.

## Decision

- **Fact, Event, Location, Map, Clock, Connection, Relationship and Social web markers add an event-managing GM's
  reach only to entries with no `being` or `item` marker.** One rule for every world-content marker.
- **An Author's reach follows the strictest kind on the entry.** An Author who may not edit beings does not edit an entry
  that is an item and a being.

## Consequences

- Adding a kind never widens who reaches an entry beyond what its strictest kind allows.
