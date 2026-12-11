# 0553 - A style is a class block in the text, a look is a setting of the work

Status: accepted, 2026-12-11, with the maintainer's answers to its four questions (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S4, the next stack after restricted passages ([ADR 0546](0546-a-restricted-passage-is-a-text-of-its-own-in-its-place.md)) and Scenes in the text ([ADR 0552](0552-a-scene-stands-in-the-text-where-it-is-told.md)). The RFC fixes what S4 must do and asks for "a syntax and storage ADR"; [ADR 0544](0544-a-newspaper-piece-takes-a-slot-on-the-page.md) waits on it too. This ADR chooses where a style and a look are kept.

## Context

RFC 0058's row for S4:

> **Named styles and looks.** A style is a class on a block (Epigraph, Notice box, Two columns, Pull-quote, Front page); a look (Plain, Book, Tome, Scroll; one flat paper tone and one ink, at least 4.5:1, no texture, no blackletter body) is a preset of styles for a whole work. Read and print share one stylesheet; Word gets a paragraph style of the same name; Markdown a fenced div. In the editor a styled block shows a quiet label.

What is there already:

- **Read draws Plain only.** P9 built Read, Focus and print without looks, as the maintainer chose ([ADR 0536](0536-the-writing-page-the-margin.md)).
- **The editor stays ink on white.** RFC 0058's decision 2: the page you write on takes a look's typeface and measure (type, not colour), and paper tone, drop cap and title page appear in Read and print only.
- **LorenzoScript has class blocks.** A line holding only `{{` and classes opens a block, and a line holding only `}}` closes it (`packages/lorenzoscript/SPEC.md`, "Class blocks and spans"). They nest, hold anything, and render as a `div` with those classes. "Classes only style text, they never hide it." The parser and every renderer already know them; Word export draws their contents and drops the classes.
- **The prototype** (`docs/design/web/writing/rework`) has:
  - a block grip menu with "Style…": Plain, Epigraph, Pull-quote, Notice box, In-world document;
  - a "Look…" sheet in the page's "⋯" menu: Plain, Book, Tome, Scroll and Newspaper, each with a picture and one sentence, kept on the work ("The Harbour Crier" is a Book whose look is Newspaper);
  - for a newspaper piece, a slot and a piece style (Gossip, Notice), which ADR 0544 gives to the placement.
- **A Book's Editions** each have their own outline (ADR 0341). Read reads an Edition, or a Chapter or Scene that stands alone.

**Two places for a style were considered:**

- **A field on the block** (`payload.style`). Every path that carries a block would have to learn it: copies and repository updates (ADR 0341, ADR 0438), revisions (ADR 0328), the undo digests (ADR 0543), moves, splits and joins (ADR 0344 to ADR 0348), restricted passages (ADR 0546), Find, compare and export. A style could only cover one whole block.
- **A class block in the text.** It is already carried, compared, revised, undone, moved and found with the text, because it is text. It can cover one paragraph or several, and a typed `{{.epigraph` works as well as the menu.

This ADR takes the second for styles. A look is not part of any text: it belongs to the work.

## Decision

### A style is a named class block

**A style is a class block whose class is one of a fixed list of names:**

| Style             | Class         | What Read and print do                                                                                  |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| Epigraph          | `epigraph`    | narrower, set right, italic, with its attribution on its own line                                       |
| Pull-quote        | `pull-quote`  | larger, between rules, beside the text where the look has room                                          |
| Notice box        | `notice`      | small type, ruled all round                                                                             |
| Two columns       | `two-columns` | its paragraphs in two columns from 720px, one below                                                     |
| Front page        | `front-page`  | a page of its own before the text: centred, with space above                                            |
| In-world document | `in-world`    | a sheet the characters hold: narrower, ruled round, in the look's document type, its notes kept with it |

Read applies only these names. Any other class stays what it is today: a class on a `div` that no stylesheet draws.

**Choosing a style edits the text.** The grip menu's "Style…" lists Plain and the six styles, with the one in use checked:

- choosing a style wraps the block's text in `{{.name` and `}}`, or changes the name if it already has one;
- choosing Plain removes the two lines.

It is one text change, so undo (ADR 0540), History and compare, and a conflict treat it as any other edit.

**In the editor a styled block shows a quiet label.** In Live, the opening and closing lines are hidden while the caret is outside them, and the block carries its style's name as a quiet label at its top left ("Epigraph"), in the chrome's meta type, with no colour (RFC 0058's chroma budget). With the caret on one of those lines, or in Source, the lines show as they are. The block keeps the editor's ink on white: what a style looks like is Read's and print's.

### A look is a setting of the work

**A look is one of Plain, Book, Tome and Scroll,** kept as a setting of the work, beside its numbering and contents settings. A work with no look set is Plain.

**Where it is kept:** on each Edition, so that two Editions of one Book can look different, or on a Chapter or Scene that stands alone (answer 2). A Chapter inside an Edition takes the Edition's look. A new Edition starts Plain; a duplicated Edition keeps the look of the one it was duplicated from.

**What a look is:** a preset of the styles plus the page around them, in one stylesheet that Read and print share:

- one flat paper tone and one ink, at least 4.5:1, with no texture;
- a typeface for the body, never blackletter, and one for headings;
- a measure between 640 and 820px;
- what it does to headings, chapter openings and notes: Book adds a title page, centred headings and a drop capital; Tome adds small capitals, ruled headings with an ornament, and its notes in the margin from 1100px (ADR 0536); Scroll runs the chapters on in one column, with no page breaks between them.

The editor takes the look's body typeface and measure, and nothing else (RFC 0058, decision 2).

**It is chosen in the "Look…" sheet** from the page's "⋯" menu, as the prototype draws it: each look with a small picture and one sentence. Choosing one is a structural change with a toast and Undo (ADR 0540).

**The API keeps it in a setting of its own:** `manuscript_look`, one row per work (`entity_id`, `tenant_id`, `look`), with no row meaning Plain. `GET …/writing/entries/{id}` returns `look`. `PUT …/writing/entries/{id}/look` sets it, with the entry's version as `If-Match`. Like every tenant table, it has `tenant_id`, row-level security and a line in `copyable_tables.py`. Copies and repository updates carry it with the rest of the composition (ADR 0341, ADR 0438). The update graph lists it only when it is not Plain, so that what was compared before compares the same.

### Out of the app

- **Print and PDF** are Read in its look, as now.
- **Word** gets a paragraph style of the same name ("Epigraph", "Pull-quote", "Notice box", "Two columns", "Front page", "In-world document") for each paragraph inside a styled block, defined in `styles.xml` from Normal. The look gives Normal and the headings their typefaces. Two columns becomes a two-column section where Word can, and a Front page starts on a page of its own. A Word document coming in turns a paragraph in one of those styles back into the class block (ADR 0523).
- **Markdown** gets a fenced div: `::: epigraph` … `:::`, as Pandoc writes it. A Markdown file coming in turns a fenced div with one of the names back into the class block (ADR 0521). The look is left out of Markdown, as the prototype's export sheet says.

### What S4 leaves to others

- **The Newspaper look** is listed in ADR 0536 but needs slots (ADR 0544) and an Edition's number and date (ADR 0545). It comes with ADR 0544's stack (answer 4), whose slot is kept on the placement it belongs to.
- **Styles of one's own,** a style editor, or a look built from styles by hand, are not part of S4.

### The stack

- **L1 (API):** `manuscript_look`, its read and write, copies, repository updates and the release document.
- **L2 (Writing):** the "Look…" sheet, and Read and print in Plain, Book, Tome and Scroll, with the editor taking the look's type.
- **L3 (Writing):** "Style…" in the grip menu, the label in the editor, and the six styles in every look.
- **L4 (Writing):** Word and Markdown, out and in.

## The maintainer's answers (2026-12-11)

1. **Where a style is kept:** a class block in the text, as proposed.
2. **Where a look is kept:** on each Edition, not on the Book, so that two Editions of one Book can look different. A Chapter or Scene that stands alone keeps its own.
3. **Which styles:** the RFC's five and the prototype's "In-world document", for a letter or a page the characters hold.
4. **The Newspaper look:** with ADR 0544's slots, as proposed.

## Consequences

- A style needs no change to the model or the API, and nothing that carries text needs to learn it.
- A style can be typed, found, compared and undone like any text, and it can cover several paragraphs.
- A style's name is in the text, so a typo makes a class no stylesheet draws. The menu writes the names, and the label shows only for the six names, so a block with a misspelt name has no label.
- A look adds one small table and one setting to the update graph, which bumps the release document's format once.
- Read and print gain four looks, each audited once for contrast, since the editor stays ink on white.
