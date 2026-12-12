# 0564 - A part says who wrote it

Status: accepted, 2026-12-12, with the maintainer's answers to its four questions (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S5, the next stack after named styles and looks ([ADR 0553](0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)). The RFC asks for "a model ADR". [ADR 0544](0544-a-newspaper-piece-takes-a-slot-on-the-page.md) draws a piece's byline beside its slot.

## Context

RFC 0058's row for S5:

> **Bylines**: an optional "written by" on a part, linked to an entry, shown as a quiet label.

It comes from Sanne, who writes a weekly in-world newspaper (the debate's P4):

- **She writes as several people.** She writes as Orlea Vint, the gossip, then as the harbour watch's bulletin, then as a stern editor.
- **A typed byline won't do.** She can't filter or restyle typed text, so she wants "by Orlea Vint" to be data.
- **She uses it every week.** It is cheaper than her other asks, so it goes first.
- **It must be visible.** A byline is one of the quiet labels on each piece that stop her showing the wrong piece at the table.

What is there already:

- **No author field.** A part has none. The closest thing is a Scene telling's viewpoint ([ADR 0342](0342-scene-tellings-and-writing-references.md)), which is a Being whose eyes the Scene is told through: that is not who wrote it.
- **The prototype** (`docs/design/web/writing/rework`, the newspaper) has:
  - a chip under a piece's title, "by Orlea Vint" or "Add a byline";
  - a menu headed "Who wrote it, in the world", which lists the library's Beings, offers a name that is no entry ("A friend of the paper") and "No byline";
  - Read prints "by …" under the piece's title.
- **Settings of their own.** A work's look is kept in a table of its own, one row per work ([ADR 0553](0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)), and copies and repository updates carry it.
- **Who sees what.** Restricted passages are left out, without a trace, for anyone outside their readers ([ADR 0546](0546-a-restricted-passage-is-a-text-of-its-own-in-its-place.md)). The entry read names only the entries its reader can see ([ADR 0556](0556-writing-answers-at-once.md)).

## Decision

### A part has bylines, in order

**A part can name who wrote it, in the world:** none, one or several, in order. Each byline is either:

- **an entry** of any kind the author can read, such as a Being (Orlea Vint), a group (the harbour watch) or a place; or
- **a name** typed for it that is no entry ("A friend of the paper", "The Editor").

Several bylines read "by Orlea Vint and Tam Reed", or "by A, B and C".

**The part is what carries them:** a Scene telling, a Chapter, or a Scene, Chapter or Carrier that stands alone (answer 2). They are not on the text and not on the placement:

- two tellings that share one Scene's text can carry different bylines;
- a piece copied into the next issue ("New issue from this one", ADR 0545) keeps its bylines;
- a part moved to another Chapter keeps them.

An Edition or a Book has no byline: the work's author is the library's, and its title page names it.

### Who sees a byline

**A reader sees a byline naming an entry only if they can read that entry** (answer 3). Otherwise it is left out, without a trace, as a restricted passage is:

- "by Orlea Vint and Tam Reed" reads "by Tam Reed" to someone who cannot read Orlea's entry;
- it reads nothing to someone who can read neither.

**A typed name is part of the piece:** whoever can read the part sees it.

### Where it shows

**In Write,** the part's bylines are a quiet chip under its title, next to its slot and style (ADR 0544): "by Orlea Vint", or "Add a byline" when there is none. The chip is a button that opens the Byline menu:

- **Who wrote it, in the world:** the entries already named in this work's bylines first, then "Find an entry…", which searches the library as the link picker does ([ADR 0536](0536-the-writing-page-the-margin.md));
- **Type a name…:** for a name that is no entry;
- **the bylines in use,** each with Remove, and "Move up" and "Move down" when there are several;
- **No byline:** removes them all.

Each change is a structural change, with a toast and Undo ([ADR 0540](0540-one-undo-history-for-the-writing-page.md)).

**A byline naming an entry is a link.** It opens the entry's card (RFC 0058 M11), as a `[[link]]` in the text does. The card lists what that entry wrote in the library, under "Wrote", as far as the reader can see: that is how Sanne finds everything Orlea wrote.

**In Read and print,** bylines are a line under the part's title: "by Orlea Vint". The look styles it:

- **Plain:** italic, in the meta type;
- **Book and Tome:** small capitals, centred under the heading;
- **Scroll:** set as Plain;
- **Newspaper** (ADR 0544): small capitals, set left, above the piece's first line.

A part shown without its title, such as a Scene told in a Chapter with its name hidden (ADR 0552), shows its bylines at its start.

**Out of the app:**

- **Word:** a paragraph in the style "Byline" under the heading, defined from Normal.
- **Markdown:** a line `*by Orlea Vint*` under the heading.
- **The LorenzoScript ZIP:** the manifest lists each part's bylines, with the entry's id or the typed name, so a round trip (S6) can bring them back.
- **Imports:** Word and Markdown coming in leave them as text.

### What the API keeps

**`manuscript_byline`:** one row per byline.

| Column            | What it holds                                         |
| ----------------- | ----------------------------------------------------- |
| `id`              | the row's own id                                      |
| `tenant_id`       | the library, with row-level security                  |
| `entity_id`       | the part that carries it                              |
| `position`        | its place among the part's bylines, from 0            |
| `named_entity_id` | the entry it names, or null                           |
| `name`            | the typed name, or null; 1 to 200 characters, trimmed |

- **Constraints:**
  - a check that exactly one of `named_entity_id` and `name` is set;
  - a unique `(entity_id, position)`;
  - foreign keys that include `tenant_id` (`db.same_tenant_fk`, ADR 0117).
- **Deleting the part** deletes its bylines.
- **Deleting a named entry** is refused while a byline names it, as for a viewpoint, with a message naming the part.

**The reads:**

- `GET …/writing/entries/{id}` returns `bylines`: a list of `{entity_id, name}` the reader may see, in order. A typed name has no `entity_id`. An entry's `name` is its current name.
- The outline's texts read ([ADR 0542](0542-one-read-for-an-outlines-texts.md)) returns each part's bylines the same way, so Read has them in its one read.
- `GET …/writing/bylines/{entity_id}` lists the parts the reader can see whose bylines name that entry, with each part's work, for the card's "Wrote".

**The write:** `PUT …/writing/entries/{id}/bylines`, with the whole list as the body and the entry's version as `If-Match`.

- A list naming an entry the author cannot read is refused.
- So is a part that cannot carry bylines, such as an Edition or a Book.
- A byline the author cannot see is kept where it is when they save the rest: the list they send replaces only what they can see. Saving never removes what they could not see.

**Copies and repository updates** carry the bylines with the part (ADR 0341, [ADR 0438](0438-atomic-manuscript-repository-updates.md)), as they carry a telling's viewpoint:

- a copy that leaves out an entry a byline names refuses, and names the entry ("Copy this part together with the entries its bylines name");
- a typed name is copied as it is;
- the update graph lists bylines only when a part has some, so what was compared before compares the same.

Like every tenant table, `manuscript_byline` has a line in `copyable_tables.py`.

### The stack

- **B1 (API):** `manuscript_byline`, its write, its place in the entry read, the texts read and the new read for the card, copies, repository updates and the release document.
- **B2 (Writing):** the chip and the Byline menu in Write; bylines in Read and print, in every look; the byline's link and the card's "Wrote".
- **B3 (Writing):** Word, Markdown and the LorenzoScript ZIP.

## Not in scope

- **Credits beyond "written by"** (illustrated by, translated by, edited by): bylines are one role. Another role would be its own decision.
- **A piece's own style** (the prototype's Gossip and Notice). The S4 styles cover a block; a piece style belongs with the Newspaper look (ADR 0544), if it is wanted.
- **Filtering the outline or Find in work by byline.** The card's "Wrote" answers "what did Orlea write"; a filter can come later if the card is not enough.

## Consequences

- Sanne signs a piece with one click, and everything Orlea wrote is one card away.
- Who wrote a piece in the world is data. A secret identity stays secret from anyone who can't read the entry.
- A part gains one optional list, in a table of its own. Like the look, it is carried by every copy, update and release without changing how texts are stored.
- An entry named in a byline can't be deleted until the byline names something else, as with a viewpoint.

## The maintainer's answers (2026-12-12)

1. **What a byline names:** an entry, or a typed name that is no entry, as the prototype has it.
2. **Where it is kept:** on the part (the telling, Chapter or standalone Scene), not on its text and not on its place in an issue.
3. **A reader who can't read the named entry:** sees nothing of that byline, as with restricted passages. A typed name always shows.
4. **How many:** several, in order.
