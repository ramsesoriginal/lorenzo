# 0580 - A bulk write of what hangs on events

Status: accepted (2026-12-16), decided with the maintainer that the links are written in bulk too; the shape below is under review; not built. Slices A3 and W14 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Beside [ADR 0578](0578-a-bulk-write-of-entries-with-their-notes.md); keeps the rules of [ADR 0312](0312-explicit-event-order-and-causality.md), [ADR 0313](0313-event-participation-browsing-and-calendar-addresses.md) and [ADR 0314](0314-optional-event-learning-records.md).

## Context

A participant, a cause, an order, a learning, a date and a clock reading are each one request, and each needs the event's version. Writing one takes a lock on the event order of the whole library and moves the version of the event and of the other end, so two writes on different events wait for one another, and a version read a moment ago is often old. In a trial, 14 of 16 participants added to one event at once were refused with 412. The only safe way today is to read and write in turn.

## Decision

**`POST /tenants/{t}/events/links/batch`** adds links to events, whole or not at all.

- **A request names up to 200 events and, over all of them, up to 2,000 links.** Each event has its `id`, its version as `if_match`, and any of:
  - `participants`: beings;
  - `relationships`: `{ event_id, kind, direction }`, with the kinds of ADR 0312, so both cause and order;
  - `learning`: `{ being_id, information_id }`, of a being who takes part, also by this request;
  - `periods`: the calendar periods it is dated to;
  - `readings`: `{ clock_id, reading }`.
- **The version is still required.** It is checked once for each event, before anything is written, so ADR 0312's protection stays. The version is the one the entity export and the answer of `POST /entities/batch` already give, so no read for each event is needed. The other ends need none: adding a link overwrites nothing of theirs.
- **It adds and never removes.** A link that is there is answered as `existing` and moves no version. A reading of a clock the event already has is the exception: it is replaced.
- **The order is checked once**, for the library's order with all new relationships in it. A circle refuses the request and names the events on it.
- **One refusal refuses the request**, with every row at fault up to 100, its index and the single route's reason. The single routes' functions decide, and a parity test sends each refused case both ways, as in ADR 0578.
- **Rows are written as sets**, under one lock of the event order; a test holds the number of statements to the same count for 10 and for 200 events.
- **Who may call it**: whoever may order events in the library (ADR 0312). Someone who may edit only certain events gets 403 and uses the single routes.
- **The activity log** has one row for each changed event, with the number of links of each sort and no names.
- **The answer** gives the new version of every entry it touched, the beings and other events included, so that the next write needs no read.

**The CLI** sends all new links of events this way, 200 events at a time, after the entries and the calendar periods. A change of one event after that uses the single routes.

## Not in scope

Removing in bulk; a being's own lived order ([ADR 0319](0319-personal-lived-order-as-event-evidence.md)); sharing a relationship with readers, which stays its own write; where an entry is and what a location is part of, which can be written side by side already.

## Consequences

- Links between events cost a few requests for a world instead of two for each link.
- The lock is held for one longer transaction instead of many short ones, so someone ordering events in an app waits for it once. The limits are a proposal, to be confirmed by measurement in A3.
- Reading the links back still takes requests for each event, until issue #1668 is built.
