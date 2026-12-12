# 0544 - A newspaper piece takes a slot on the page

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058, persona finding F10, answered by the maintainer on 2026-12-04: "(b): each piece gets a slot (Lead, Column, Box, Full width), and pieces flow in outline order". Belongs to S4 (named styles and looks), whose ADR decides how a style is stored. This ADR fixes what a slot means.

## Context

Sanne's weekly newspaper had a fixed layout: the lead in two columns, and the rest stacked in the third. She could not say where a piece sits.

Three answers were put to the maintainer:

- **(a)** the look decides the layout;
- **(b)** each piece takes a slot;
- **(c)** free placement on a page.

(c) is a layout tool, which the RFC cut. The maintainer chose (b).

## Decision

**A part placed in an Edition can name a slot:** Lead, Column, Box or Full width. The slot belongs to the placement, not to the part. A shared masthead can therefore be Full width in every issue, and a piece used in two issues can sit differently in each. A part with no slot is a Column.

**The newspaper look draws slots on a three-column page grid, with rules between the columns:**

| Slot       | Grid columns | Text columns | Other                             |
| ---------- | ------------ | ------------ | --------------------------------- |
| Full width | 3            | 3            | used for the masthead or a banner |
| Lead       | 2            | 2            |                                   |
| Column     | 1            | 1            |                                   |
| Box        | 1            | 1            | ruled all round                   |

**Pieces flow in outline order,** filling the grid row by row (`grid-auto-flow: dense` is not used, so the order on the page is the outline's order). Reordering the outline reorders the page, and the slot says how wide each piece is.

**The grid narrows with the paper:**

- **At 999px and below:** two columns. A Lead and a Full width take both.
- **At 720px and below:** one column. Every piece is full width, in outline order.
- **Print:** uses the paper's width, with the same rules.

**In Write,** a piece's slot is a chip under its title ("On the page: Lead"), next to its byline and style. It is chosen from a menu with one line describing each slot.

**Other looks ignore slots.** A Book or a Tome reads in outline order as always.

## Not in scope

Free placement, page breaks between front and inner pages, jump lines ("continued on page 3"). These belong to a layout tool, if one is ever asked for.

## Consequences

- Sanne controls the front page with two things she already understands: the order in the outline and one word per piece.
- The placement gains one optional attribute, through S4's storage. Export to Word maps slots to section columns where it can and says so where it cannot.

## Addendum (2026-12-12): how it is built

The decision above stands. This addendum fixes what it left to S4 and to the build, now that S4's looks ([ADR 0553](0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)) and bylines ([ADR 0564](0564-a-part-says-who-wrote-it.md)) exist.

### Where the slot is kept

**`manuscript_slot`:** one row per piece with a slot, in a table of its own, as a look is kept.

| Column      | What it holds                                         |
| ----------- | ----------------------------------------------------- |
| `entity_id` | the part placed in the Edition (primary key)          |
| `tenant_id` | the library, with row-level security                  |
| `slot`      | `lead`, `box` or `full`; Column is the absence of row |

- **Why its own table, not a column on the placement:** a dozen writes delete and re-insert an outline's placements (a move, a split, a join, a passage). A column there would be lost on each of them.
- **It still belongs to the placement:** the part placed is the key, and each placing of a shared Scene is a telling of its own. So a masthead told in every issue has a slot in each, and the same Scene can sit differently in two issues, as the decision says.
- **A slot counts only on a part placed directly in an Edition.** The write refuses any other part. A part moved out of the Edition keeps its row, which nothing reads, and it counts again if the part comes back.
- **Copies, updates and the release:** like the look, it has its line in `copyable_tables.py`. Copies, repository updates, the release document and "New issue from this one" ([ADR 0545](0545-an-edition-has-its-own-number-and-in-world-date.md)) carry it.

### The API

- **Reads:** the entry read and the outline's texts read ([ADR 0542](0542-one-read-for-an-outlines-texts.md)) give each part its `slot`, null for Column. So does the export snapshot.
- **The write:** `PUT …/writing/entries/{id}/slot`, with `{"slot": "lead" | "column" | "box" | "full"}` and the entry's version as `If-Match`. Column deletes the row.

### The Newspaper look

**A fifth look, Newspaper,** joins Plain, Book, Tome and Scroll in the Look sheet: "Pieces side by side on a three-column page, each in its slot."

- **Where it is offered:** only for an Edition, whose pieces are what it lays out. A Chapter or Scene that stands alone has no pieces.
- **In Write:** the page stays ink on white, in the look's type, as for every look.
- **In Read and print,** an Edition in the Newspaper look draws:
  - its pieces, the parts placed directly in it, on the grid of the decision;
  - each piece with its title, its byline, its text and its own parts in it, and its notes at its end;
  - its own text, if any, above the grid.
- **Bylines:** small capitals, set left, above the piece's first line, as ADR 0564 has it.
- **Other looks** ignore slots, as decided.

### In Write

**The slot chip:** "On the page: Lead", or "On the page: Column" when there is no row, in the meta line under a piece's title, next to its byline.

- It shows only on a part placed directly in an Edition.
- It opens a menu headed "On the page (pieces flow in outline order)". Each slot has its line:
  - Lead: two columns wide;
  - Column: one column;
  - Box: one column, ruled round;
  - Full width: across the page.
- A change is a structural change, with a toast and Undo.
- The chip shows whatever the look. A slot matters only in the Newspaper look, so the menu says so when the work has another: "Slots show in the Newspaper look."

### Word

**What Word can do:** it can't set pieces side by side, but it can set a run of text in columns. So the Newspaper look maps the slots to continuous sections:

- **a Full width piece:** a section of one column across the page;
- **a Lead:** a section of two columns;
- **Columns and Boxes in a row:** one section of three columns, which they flow through. A Box's paragraphs are bordered.

**The export dialog says so** for a Newspaper work: "Word sets a Lead in two columns and the pieces after it in three, one after another: pieces side by side are for Read and print." Markdown leaves slots out.

### The stack

- **N1 (API):** `manuscript_slot`, its write, the reads, the export snapshot, copies, updates and the release document, and `newspaper` as a look.
- **N2 (Writing):** the Newspaper look in the Look sheet, the slot chip and menu, and the grid in Read and print.
- **N3 (Writing):** the slots in Word, and the export dialog's sentence.
