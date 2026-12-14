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

## Addendum (2026-12-14)

Decided with the maintainer while building the routes:

- **`POST /entities` takes `end_a`, `end_b` and `one_way` too**, so an entry can be a connection or relationship from
  the start. Ends with no connection or relationship among the kinds are refused (422).
- **Adding either kind uses the same check as adding any kind**, not the Locations and Maps standing of
  `POST /connections` and `POST /relationships`.
- **A connection may name itself as an end** (a bridge that is one end of its own road). A relationship may not.
- **Sending different ends to an entry that already has the kind replaces them**, honouring `If-Match` when sent.
- **Audience:** an entry that gains either kind keeps its audience. A new entry starts restricted only when it is a
  connection or a relationship alone, as Locations and Maps do.
- **A relationship's `starts_at` and `ends_at`** are set by `PUT /relationships/{id}` only.
- **No database guard** keeps two concurrent writes from both passing "an end is never a relationship"; the route check
  is enough.
