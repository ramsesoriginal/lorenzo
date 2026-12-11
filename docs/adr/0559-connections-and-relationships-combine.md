# 0559 - Connections and relationships combine

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).
Supersedes the "combines with no other kind" lines of [ADR 0363](0363-connections-the-kind-and-its-two-ends.md) and
[ADR 0399](0399-relationships-the-kind-and-its-two-ends.md).

## Context

A connection and a relationship each need two ends, so they could only be made by their own routes and were kept apart
from every other kind. A bridge that is also a Location, a pact that is also a Fact, or a tie that is also a road are
entries an author may want.

## Decision

- **Both kinds combine with any other** under [ADR 0557](0557-any-kind-on-any-entry.md).
- **`PUT /entities/{id}/kinds/connection` and `PUT /entities/{id}/kinds/relationship` take `end_a` and `end_b` in the
  body.** Without both the kind is refused (422).
- **An end is never a relationship**; ADR 0399's rule holds.

## Consequences

- Maps' routing and links stay kind-blind as before; an entry that is a connection is read as one whatever else it is.
