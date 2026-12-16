# 0578 - A bulk write of entries with their notes

Status: accepted (2026-12-15), decided with the maintainer. The route is built (A2, 2026-12-16), the CLI's use of it (W12) is not. Slices A2 and W12 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Builds on [ADR 0217](0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md), [ADR 0222](0222-ids-made-by-the-client.md) and [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

A world is written one request a row, and the API is the limit: one process is busy with about four requests at once, and sending more gains nothing. A batch alone does not help. The bulk route for relationships ([ADR 0400](0400-relationship-kinds-standings-and-direction.md)) takes one transaction but writes row by row, and 100 of them took 4.7 s. The archive import writes its rows as sets, and a book of 47,000 words took 0.16 s.

## Decision

**`POST /tenants/{t}/entities/batch`** creates entries, whole or not at all.

- **A request holds up to 200 entries** and, over all of them, up to 1,000 notes and 4 MB of text. Each entry is the body of `POST /entities` with `id` required, plus:
  - `stats`: own values, `{ stat_definition_id, value }`;
  - `information`: notes as `POST /entities/{id}/information` takes them, each with a required `id`, and with `knowers` (`{ entity_id, confidence }`).
- **Entries may name one another** as a parent, an end, a scene, a calendar or a knower, in any order and in a circle.
- **It creates and never changes.** An entry or note whose id the library already has is a replay, returned as `existing` and left alone; a missing note on an existing entry is created. The same request sent twice writes nothing the second time.
- **One refusal refuses the request**, and nothing is written. The problem lists every row at fault, up to 100, with its index, its field and the reason that the single route gives.
- **Rows are written as sets.** The number of statements depends on the tables touched and not on the number of rows. A test holds it to the same count for 10 and for 200 entries.
- **The rules are the single routes' rules**, from the same functions: what a kind needs, which kinds go together, a stat's type and bounds, row-level security, what a repository refuses. A parity test sends each refused case both ways and compares the answers.
- **Who may call it**: someone who may write the whole library. Standing that depends on each entry would be a check for each row; such a caller gets 403 and uses the single routes, and the CLI does that by itself.
- **The activity log** has one row for each entry, as ADR 0084 asks, inserted as a set.
- **The answer** is, in the request's order, each entry's `id`, `created` or `existing`, and its version.

**The CLI** sends new entries with their values and notes this way, 200 at a time, and everything else by the single routes. A refused batch is reported by row, like any other write. Against an API without the route it uses the single ones.

## Not in scope

Changing or deleting in bulk: after a first apply, changes are few, and each needs its version. Vocabulary in bulk, with formulas, templates and grant rules (issue #1272). Links of events in bulk, which are [ADR 0580](0580-a-bulk-write-of-what-hangs-on-events.md). Rewriting the relationships route, which keeps its purpose.

## Consequences

- A first apply sends entries and notes in a few dozen requests, not more than a thousand.
- A failure costs one batch, not one row, so the CLI's plan must catch what it can before sending.
- The library's export revision moves once for each batch.
- A large batch holds its transaction longer than a single write. The limits above are confirmed by measurement (below).

## As built (slice A2)

- **Two more limits**: over all of its entries a request holds up to 5,000 values and 5,000 knowers. A body over a limit, or with an id, a stat or a knower given twice, is the usual validation problem, with nothing read.
- **Measured** on a local API and database: 50 entries with a slug, a parent, two values and a note took 8.2 s by the single routes and 0.11 s in one request. 200 entries with 1,000 notes of 1 KB took 0.6 s, and with 4 MB of text 1.1 s, most of it reading the references in the text. The same request again took 0.05 s.
- **A value brings the stat's group to the entry**, as `acquire_group` does on the single route.
- **The refusal** is a 422 whatever the rows' own answers are. `refused` lists `index`, `id`, `field` (`slug`, `stats[2].value`, `information[0].knowers[1].entity_id`) and the single route's `type`, `title`, `status` and `detail`; `refused_count` counts them all. An entry gives its first fault, and each of its values and notes its own.
- **Parents in a circle** are refused: that is an inheritance cycle. Two new entries may still know each other's notes.
- **The version** is the entry's `updated_at`. The answer is 201, and 200 when there was nothing to write.
- **An entry that was there keeps its values too**: only a note that is missing is added, and the activity log gets that note's row.
- **Who may call it**: an Owner or an Organizer who has opted out of no campaign, and in a repository an Author too.
- **One rule moved into the shared check**: `POST /entities` now keeps the library's limits of connections and relationships, as their own routes do.
