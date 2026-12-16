# 0577 - A create replays its id, and a taken name is a 409

Status: accepted (2026-12-15), decided with the maintainer, built (2026-12-16). Slice A1 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Completes [ADR 0222](0222-ids-made-by-the-client.md) and [ADR 0107](0107-entity-slugs-and-batch-resolve.md).

## Context

ADR 0222 says that a create sent again with an id the library already has returns the row with 200. `POST /entities`, `/items`, the notes, books, chapters, scenes and tellings do. Eight creates that took an `id` later do not: sent twice, they answer 409. Tried on 2026-12-15, three more writes answer 500 where the client could have been told what is wrong:

- `POST /campaigns` with a slug that is taken, with the database's statement in the answer;
- two creates with the same new slug at the same moment;
- two values of one stat group written to one entry at the same moment (issue #1282): both add the group.

## Decision

- **The eight creates follow ADR 0222's rule**: locations, maps, connections, relationships, social webs, calendars, clocks and observances. A row with that id that the caller can see is returned with 200, its `Location` and `ETag`, and nothing is written or logged. The look-up comes before every other check, so a taken slug does not make a replay fail. An id that is not the caller's to use stays the generic 409, also when the row is of another kind. The create operation of the relationships bulk route does the same, for each row.
- **One helper does it**, and a test goes through every route whose body has an `id` and sends it twice, so that the next create cannot miss it.
- **A taken name is a 409 wherever the database finds it.** A violation of the slug constraints of an entry and of a campaign is turned into the answer that the check before it gives, by the constraint's name. Any other integrity error stays an error.
- **The stat group is added with "do nothing if it is there"**, so that both values are written.
- **No answer carries a database statement.** An unexpected error gives the generic 500 problem; the log has the rest.

Two creates with one id at the same moment may still answer 201 and 409, as ADR 0222 records. A retry then gets the 200.

## Not in scope

Ids for inventory items, campaigns and verdicts, and the API document's `If-Match`: each is its own issue. Comparing the body of a replay, which ADR 0222 decided against.

## Consequences

- A client can repeat any create that takes an id, after a lost answer or an interrupted run.
- The change is additive for the API document.

## As built (slice A1)

- The 200 of a replay is not in the API document, as it is not for the creates that replayed before. The one change there is the text of the relationships bulk route.
- A replay answers with the route's own read of the entry, so its `ETag` is the one a read gives. It has no `Location`: the body has the id.
- In the bulk route a replayed create counts neither as new nor against the limit of relationships, and the standings sent with it are not written.
- The test that sends every create twice reads the list of routes from the API document, so a new create that takes an `id` fails it until it is added.
