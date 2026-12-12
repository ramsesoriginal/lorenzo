# 0557 - Any kind on any entry

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

Kinds are marker rows on `entity` ([ADR 0012](0012-entity-table.md), [ADR 0217](0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md)).
Each kind was added with a guard that refuses other kinds "in this slice" or "until proven". Those guards stop authors at
combinations the data can hold and that mean something in a world: an item becomes sentient and is also a being; a being
turns to stone and is also an item.

## Decision

- **An entry may hold any set of kinds.** Authors, GMs, worldbuilders and agents are trusted to say what a thing is.
- **The API refuses only what is structurally unsound:**
  - missing required data: a map's system, a calendar's definition, a connection's or relationship's ends, a calendar
    period's calendar and year, an observance's calendar and rule, an edition's book, a scene telling's scene, a social
    web's layout;
  - `character` without `being` (a character is a being; removing `being` removes `character`);
  - an inventory item (`item_instance`) that is also `item`;
  - an entry as a physical container while it has no physical kind (`item`, `item_instance`, `being`): a `fact`, an
    `event` or the calendar family alone holds no things; beside a physical kind it does (a letter that is also a box);
  - a relationship end that is itself a relationship ([ADR 0399](0399-relationships-the-kind-and-its-two-ends.md)).
- **Every "in this slice" and "until proven" combination guard goes.**
- **Removing a kind** is allowed whenever the data that remains is sound. `event` may be removed. The entry's audience row
  stays while any kind remains; removing one kind never deletes it.

## Supersedes

Narrows the combination lines of [ADR 0217](0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md),
[ADR 0305](0305-facts-and-entry-audiences.md), [ADR 0309](0309-calendar-periods-events-and-date-associations.md),
[ADR 0317](0317-sessions-scenes-and-collaborative-planning.md), [ADR 0320](0320-explicit-clocks-readings-and-reckonings.md),
[ADR 0327](0327-lorenzo-writing.md), [ADR 0331](0331-a-location-may-be-any-kind.md),
[ADR 0336](0336-maps-the-kind-its-system-and-its-placements.md), [ADR 0406](0406-the-social-web.md) and
[ADR 0454](0454-features-two-kinds-and-what-a-holder-has.md). The rest of each stands.

## Consequences

- Soundness is proved per kind, not per pair ([ADR 0558](0558-proof-by-footprint-not-matrix.md)).
- Audience and reach of mixed entries need their own rules ([ADR 0561](0561-audience-of-a-gained-kind.md),
  [ADR 0562](0562-reach-follows-the-kinds.md)).
- Clients show every kind of an entry ([ADR 0563](0563-scene-appearances-publish-and-kinds-in-responses.md)).
