# 0533 - A library says which type of relationship means membership

Status: accepted, asked for by the maintainer on 2026-12-03; part of [RFC 0050](../rfcs/0050-the-web-interface.md)'s
open points ([ADR 0528](0528-ui-h-retiring-the-old-frame-and-auditing-the-apps.md), H6). Builds on
[ADR 0400](0400-relationship-kinds-standings-and-direction.md) and [ADR 0401](0401-groups-and-relationships.md).

## Context

[ADR 0401](0401-groups-and-relationships.md) keeps membership in `group_member` and lets a relationship to a group say
only a role or a standing. It excluded a check for the two disagreeing. The design's Problems page for Social lists
"groups that disagree": a relationship that says an entry is a member of a group the group does not hold. That cannot
be worked out today because no type of relationship is built in: a library's own types decide what they mean, as
[ADR 0400](0400-relationship-kinds-standings-and-direction.md) leaves "directed" and "reads as" to the library.

## Decision

- **The library says which stat means membership.** The tenant gets `relationship_membership_stat_id`, one more of
  ADR 0400's settings: a bool stat definition of the library's own, cleared (not the tenant) if the definition is
  deleted, set and cleared through `PATCH /tenants/{id}` like the other three. It must be a bool stat, as "directed" is.
- **A type means membership when it holds that stat as true,** itself or by inheriting from a type that does. A
  relationship is a membership when it is directly of such a type.
- **`GET /tenants/{id}/relationship-problems` gains one kind, `member_not_in_group`.** For a relationship of a
  membership type that the reader sees, with a being on one end and something that is not a being on the other (the
  group: a group has no marker of its own, and may still be empty), it is reported when `group_member` does not hold
  that being for that group. Along a one-way relationship the being must be the first end; a two-way one may be read
  either way. Two beings, or two entries that are not beings (nesting stays a relationship between groups, ADR 0401),
  are not reported: only a being can be in `group_member`. Without the setting nothing is reported. It stays a read for those who manage
  relationships, and what the reader may not see is not reported.
- **It changes nothing else.** ADR 0401 stands: membership is `group_member`; a relationship grants no access and
  implies no membership; nothing synchronizes the two. This only tells staff where they disagree. What ADR 0401 listed
  as excluded, "a lint for their disagreement", is now this read, and only this: the rest of that exclusion stays.
- **The Types page of Social offers the setting** beside the other three ("Membership"), for those who administer the
  library.

## Validation and delivery

Tests: the setting must be a bool stat of the library (a text stat is refused) and is cleared when its definition is
deleted; a relationship of a type that holds it, to a group whose member list lacks the being, is reported, and is
not once the being is added; a type that inherits it counts; a false value, a relationship with no group, a nested one
and a hidden one are not reported; with no setting nothing is. Social shows the new kind in Problems and offers the
setting; its end-to-end suite covers both.

## Excluded

Changing `group_member` from a relationship (or the other way), a relationship granting access, reporting the opposite
disagreement (a member with no relationship), and a built-in meaning for any type.

## Consequences

- One column on `tenant`, one literal in the problems read; the OpenAPI schema and the generated client change.
- A library that does not name a membership stat sees no change.
