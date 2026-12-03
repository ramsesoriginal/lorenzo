# 0534 - A Session names its starting period

Status: accepted, asked for by the maintainer on 2026-12-03; [ADR 0528](0528-ui-h-retiring-the-old-frame-and-auditing-the-apps.md)
(H6). Builds on [ADR 0441](0441-sessions-moves-into-the-web-shell.md).

## Context

Sessions' Home draws "starts Greening 3" under each Session (screen 14). A Session carries only the id of its starting
period, so the page reads the period once for every row. A campaign with thirty Sessions makes thirty reads after the
list is drawn, one by one, for a line of words. ADR 0441 left it undrawn for that reason; it was drawn later, with the
cost.

## Decision

- **`SessionOut` gains `start_period_name`,** what the starting period is called, or null when the Session has none or
  the reader may not see that period (`start_period_id` is already null then, and the name is never given without it).
  Every read that returns a Session returns it, so the list read of a library carries it for every row.
- **The pages stop reading the period for its name.** Home's rows and the Session page's details and status bar say it
  from the Session they already have.
- **"Not placed in order" stays one read per campaign** (`session-sequence`, only for a campaign the person manages):
  that is already one read and not one per Session.

## Validation and delivery

Tests: a Session read names its starting period; a Session with none gives null (one the reader may not see already gives no
id, and so no name); the Sessions read of a library carries the name in every row. Sessions' end-to-end suite says the name on Home
and the Session page, and asks for no period by itself.

## Excluded

The period's calendar or its date, and anything about the campaign's order beyond what `session-sequence` says.

## Consequences

- One more field on `SessionOut`; the schema, the generated client and the CLI's models change.
