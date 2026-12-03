# 0535 - A library's card counts what is in it

Status: accepted, asked for by the maintainer on 2026-12-03; [ADR 0528](0528-ui-h-retiring-the-old-frame-and-auditing-the-apps.md)
(H6). Builds on [ADR 0030](0030-tenant-campaign-read-api.md)'s `GET /tenants`.

## Context

The account hub's Libraries page draws a card for each library. The design's card says "4 people · 2 campaigns · 3
repositories" and carries an "Updates waiting" chip when a repository the library copied has news. The built card says
only the number of campaigns, and it takes that from one read per card (`GET /tenants/{id}/campaigns`), next to the
read of the description. People, repositories and updates would be three more reads per card, for a page that draws
every library at once.

## Decision

- **`GET /tenants` counts for every row it returns,** in the same request: `campaigns_count`, `people_count`,
  `repositories_count` and `updates_waiting` on `TenantSummaryOut`. The counts are read tenant by tenant, in that
  tenant's own row-level-security context (a page of tenants is small, and each count is one grouped query, never one
  per row inside a tenant).
- **Only what the caller may see is counted.** `campaigns_count` is the campaign list as the caller would read it: a
  secret campaign counts only for a tenant admin and for that campaign's own GM. `people_count`, the distinct people of
  the roster, is given only to an Owner or an Organizer, who alone read the roster, and is `null` for anyone else.
  `repositories_count` and `updates_waiting` are given to members of the library and are `null` for a participant who
  holds no membership. A number a standing does not allow is absent, never zero.
- **`repositories_count`** is the repositories the library holds: those granted to it and those it copied.
- **`updates_waiting`** counts only repositories the library has _copied_ (built on), not those merely offered to it,
  using the test the Shelf already uses for "update announced": still offered to it, published and not delisted, and
  published after the library last updated from it (copying counts as the first update).
- **The card** says the counts it was given, in that order, and shows the "Updates waiting" chip when `updates_waiting`
  is above zero. It no longer reads the campaign list.

## Validation and delivery

Tests: an Owner's row counts campaigns (the secret one too), people, repositories and the one copied repository with
news (an offered one and one with nothing new are not counted as updates); a participant's row counts only the
campaigns they may see and gives the other three as null. The account hub's end-to-end suite reads a card's counts, and
its unit tests cover the wording.

## Excluded

- **A count per campaign or per person on the list of libraries** beyond these four numbers.
- **Counting across tenants in one query.** Row-level security filters on the tenant of the request, so the counts are
  read one tenant at a time; a platform that outgrew this would move them to a stored count, which is a later decision.
