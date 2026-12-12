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

## Addendum (2026-12-12): how it is built

The decision above stands. This addendum fixes what it left to the build, now that the Newspaper look and its masthead exist ([ADR 0544](0544-a-newspaper-piece-takes-a-slot-on-the-page.md)).

### The number

**`edition.issue_number`:** an integer, nullable, with the check `issue_number > 0`. No row means no number.

- **Copies, updates and the release:** a copy carries it with the Edition row. A repository update offers it as a field of the Edition's structure, `issue_number`, present only when set. The release document carries it in a map of its own, `edition_numbers`, so its format moves up by one.
- **"New issue from this one":** `POST …/writing/editions` with `source_edition_id` gives the new Edition the source's number plus one, unless the request names a number itself. A source without a number gives none.

### The date

**The Edition's date is its date associations** ([ADR 0309](0309-calendar-periods-events-and-date-associations.md)), written with the existing `PUT …/entities/{id}/dates`. Nothing new is stored.

- **Which one is the issue's date:** the first the reader can see, in the order `GET …/entities/{id}/dates` lists them (calendar, then year, month and day). An issue normally has one; if it has more, the rest are still its dates, but only the first is printed.
- **Its words:** the period's own name, as its calendar gives it ("14 Reaping 1347").
- **Who sees it:** whoever may see the period, as for any date association. A reviewer from outside the library sees no date, as with a byline that names an entry.

### The API

- **Reads:** the entry read of an Edition gives `issue_number` and `issue_date`, the date as `{"entity_id", "name"}` or null. The export snapshot gives the same two on the Edition's entry.
- **The write:** `PUT …/writing/entries/{id}/issue-number`, with `{"issue_number": 14}` or `{"issue_number": null}` and the entry's version as `If-Match`. It refuses any part that is not an Edition. Like any other change to the Edition, it moves the Edition's version.

### In Writing

- **"Issue 14":** shown under the Edition's name in the rail's root row and in the meta line under its title on its own page, when it has a number.
- **"This issue":** the Edition's settings have a section of that name, with:
  - **Number:** a whole-number field, saved when it changes and cleared when emptied, with Undo;
  - **In-world date:** the date, or "Not set", and a button "Set the date" or "Change", which opens the period picker ([ADR 0323](0323-the-calendar-period-picker.md)) for one day, month or year in a dialog titled "The date of this issue". Saving writes the Edition's dates, with Undo;
  - the line "The Newspaper look prints them under the masthead. Changing them changes only this issue."
- **"New issue from this one":** in the ⋯ menu of the rail's root row, for an Edition with a number or in the Newspaper look.
  - It makes the issue through `POST …/writing/editions`, named "Issue 15" when the source has a number, and opens it.
  - Focus goes to its "Set the date".
  - Its message says what is shared and what is copied: "Shared with Issue 14: 1 Scene. Copied: 3 pieces, which you can change without touching Issue 14. It starts private. Set its date here."
  - A Scene told in its Scene's own text is shared; everything else is copied, as "Make another edition" already copies.

### Read, print and export

- **The dateline:** "No. 14 · 14 Reaping 1347", with whichever of the two is set, in the interface type, in small capitals.
- **Where it goes:**
  - **Newspaper:** under the masthead, the issue's name, between two rules.
  - **Book and Tome:** on the title page, under the name.
  - **Plain and Scroll:** under the name.
- **Word:** a paragraph in the style "Dateline", made from Normal, under the title.
- **Markdown:** a line under the title, `*No. 14 · 14 Reaping 1347*`.
- **The printable export** draws it as Read does.

### The stack

- **D1 (API):** the column, its write, the reads, "New issue" numbering, copies, updates, the release document and the export snapshot.
- **D2 (Writing):** "Issue 14" in the rail and on the page, the "This issue" settings with the period picker, "New issue from this one", and the dateline in Read and print.
- **D3 (Writing):** the dateline in Word, Markdown and the printable export.
