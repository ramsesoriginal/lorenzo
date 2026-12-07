# 0542 - One read for the texts of an outline

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058 S1 (Q4, answered by the maintainer on 2026-12-04: "a batched read of word counts for an outline"), to come before the slice that draws the rail's counts.

## Context

The outline counts each row's words after the page settles, one row at a time. For each row, it reads the whole entry (`GET /tenants/{tenant_id}/writing/entries/{id}`), then counts that entry's manuscript texts in the browser (`countSources`: LorenzoScript rendered to prose, then `Intl.Segmenter` words). The code says so: "the API has no count".

A book of 40 chapters is therefore 40 reads behind the page. Find in work (M15) and Read need the same texts too, so they would add their own reads.

A server-side count was considered and set aside. The server would have to render LorenzoScript and segment words exactly as the browser does. Any difference would make the rail and the Count card disagree. One counting rule, in one place, matters more than saving the browser the arithmetic.

## Decision

**`GET /tenants/{tenant_id}/writing/entries/{id}/texts`** returns the manuscript texts of the entry and of every part below it in its outline, as far as the caller may read them. The response is the same as each entry read would give:

- the same row-level security;
- the same readers rule;
- restricted parts left out without a trace for a reader outside them.

**Response:**

- One item per entry, in outline order: `{ entry_id, parent_id, version, texts: [{ payload_id, content }] }`.
- Each part appears once, however many places in the outline use it.

**Paging:**

- It is paged by entries (`limit`, default 100, at most 500), with a cursor. A book is normally one page.
- The response carries an `ETag` built from the versions it holds, so a second read with `If-None-Match` answers 304.

**Writing counts in the browser,** with `countSources` as now, from this one read:

- the rail's row counts;
- the Count card's scopes ("This page", "Whole book");
- Find in work's search over every text, footnotes included.

The read is cached with the page's other reads, and refreshed by the versions it already watches.

## Consequences

- One read in place of one per row. Find and Read stop needing reads of their own.
- The response can be large for a long book. It is plain text, compressed by the transport, and paged. If a book outgrows that, a counts-only variant can be added later without changing this one.
- The generated clients gain the operation, and the OpenAPI check sees an addition, not a break.
