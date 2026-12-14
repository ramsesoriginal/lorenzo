# 0561 - The audience of a gained kind, and hidden physical entries

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).
Resolves, for this case, the question [ADR 0305](0305-facts-and-entry-audiences.md) deferred and
[RFC 0044](../rfcs/0044-facts-audiences-and-information-bundles.md) left open.

## Context

A Fact, an Event or a Clock carries an entry audience ([ADR 0305](0305-facts-and-entry-audiences.md)). Once those kinds
combine with others ([ADR 0557](0557-any-kind-on-any-entry.md)), two questions follow: what audience an entry has when it
gains one of them, and what a restricted entry that is also physical shows to those outside its audience.

## Decision

- **An entry that gains `fact`, `event` or `clock` keeps the audience it already has.** Gaining the kind adds no
  restriction.
- **A restricted entry that is also `item`, `item_instance` or `being` is hidden whole** from those outside its audience:
  the entry, its containment, and its contribution to its containers' aggregates (weight and the like).

## Consequences

- A container's aggregates differ by reader when it holds a hidden entry; a reader cannot infer a hidden entry from them.
- The item and item-instance routes apply the entry audience gate like every other entry read. So do the change
  feed, giving a container's contents and a stat history.
- Capacity checks still count a hidden entry's weight: a container cannot hold more than it physically can.
- A visible entry inside a hidden container stays directly openable; its own audience decides.
