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
