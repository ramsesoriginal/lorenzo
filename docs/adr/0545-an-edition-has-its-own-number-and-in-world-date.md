# 0545 - An Edition has its own number and in-world date

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058, persona finding F11, answered by the maintainer on 2026-12-04: "(a): an Edition gets its own in-world date and number, which the newspaper look prints under the shared masthead". A model change, so it is its own stack after the rework (decision 6 of the RFC).

## Context

Sanne's masthead is one shared Scene, used by every issue, and its dateline lived inside it. Changing the date for Issue 15 therefore changed it in Issue 14 too.

Three answers were put to the maintainer:

- **(a)** the Edition carries its own date and number;
- **(b)** each issue keeps its own copy of the masthead;
- **(c)** placeholders in shared text, filled by each Edition.

The maintainer chose (a).

## Decision

**An Edition can have a number,** a positive whole number:

- It is stored on the `edition` row as `issue_number`, nullable, with a check that it is above zero.
- It is shown as "Issue 14" in the rail's root row and on the Edition's own page.
- "New issue from this one" fills the number with this issue's number plus one.

**An Edition can have an in-world date.** This is an ordinary date association of the Edition entry with a calendar period ([ADR 0309](0309-calendar-periods-events-and-date-associations.md)), chosen with the period picker ([ADR 0323](0323-the-calendar-period-picker.md)). No new storage is needed. The Edition's page shows it with "Set the date" or "Change".

**The newspaper look prints them under the masthead** as a dateline: "No. 14 · Fourthday, 14 Reaping, 1347", the date in the calendar's own words. Other looks print them on the title page when they are set.

**"New issue from this one":**

- It shares the masthead, copies the pieces, and opens the new issue.
- Focus goes to its date ("Set the date").
- Its message lists what is shared and what is copied.

## Consequences

- Shared text stays shared. Only the Edition's own facts change per issue.
- `edition` gains one column, through a migration. The table already has `tenant_id` and its row-level security policy, and nothing about copying changes (`copyable_tables.py` already lists it).
- Export and print show the dateline as Read does.
