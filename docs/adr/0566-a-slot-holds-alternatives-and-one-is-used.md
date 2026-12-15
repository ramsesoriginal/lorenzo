# 0566 - A slot holds alternatives, and one is used

Status: accepted, 2026-12-14, with the maintainer's answers to its three questions (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S7, the next stack after round-trip import ([ADR 0565](0565-a-writing-archive-comes-back-in.md)). The RFC asks for "a model ADR". It adds one table to the composition of [ADR 0341](0341-books-editions-and-chapter-composition.md) and one rule to the entry gate.

## Context

RFC 0058's row for S7:

> **Alternatives**: a Chapter kind whose child Scenes are alternatives, one of them chosen on the server; only the chosen one is read by anyone but the Author; "1 of 3" in the margin only where one exists; switched by one tap or Ctrl+[ and Ctrl+]

Rafael, the DM who preps, asked for it in the debate ([appendix](../rfcs/0058-appendix-the-debate.md), Round 1). He writes three versions of a villain's monologue for one spot in a session Chapter. At the table he needs to pick one in a tap. Afterwards, the one he used is canon, and the other two stay findable "because the gloating version will turn up in a later arc". Sanne wants the same for "three headlines for the lead, pick one", since a headline is a Scene.

What the model holds today:

- **A telling stands in its place.** An Edition or a Chapter orders its own text blocks, its Chapters and its tellings (ADR 0341, ADR 0342). A telling is a use of a Scene, with the Scene's text or one of its own, and since [ADR 0552](0552-a-scene-stands-in-the-text-where-it-is-told.md) it stands in the text, with or without its title.
- **Nothing says that two Scenes are rivals.** Three Scenes side by side are read one after another.
- **Faking it leaks.** Setting the two unused ones to "Only me" works until a switch at the table needs two audience saves and one of them fails. Rafael, Round 3: "'Chosen' is a fact the server holds, not something the interface hides."

## Decision

### A slot is a Chapter that holds alternatives

**A new tenant table, `manuscript_alternatives`, makes a Chapter a slot.** A Chapter with a row is a slot. Every other Chapter is unchanged. The row holds:

- `entity_id`: the Chapter, also the key;
- `tenant_id`;
- `chosen_entity_id`: the telling that is used.

The table has row-level security with `FORCE`, and its keys include `tenant_id` (`db.same_tenant_fk`). The chosen telling's key, with the slot's, refers to its placement (`manuscript_placement`, child and parent), so the database itself keeps the chosen telling inside its slot. A chosen telling can't be moved out or removed until another one is chosen. The table is a content table in `copyable_tables.py`, carried with its Chapter.

**What a slot holds:**

- **Tellings only.** A slot holds no text of its own, no Chapters and no passages. A composition that would put anything else in it is refused.
- **At least one.** One is always chosen.

**A slot is drawn as its chosen telling.** It has no heading, no number and no row in Contents. Numbering (ADR 0380) and Contents (ADR 0381) pass over it as if its chosen telling stood in its place. The telling's own `shows_title` (ADR 0552) decides whether a title is printed. The slot's name is the first alternative's, for the rail and for lists.

**A slot can stand wherever a telling can:** in an Edition or a Chapter, before a block of its text or at the end.

### Who reads what

**Those who may write the work read every alternative.** That is:

- the library's or repository's Authors, owners and orgas, who are the ones who may arrange a work today;
- the person who made the work, that is, who created its top entry (the Book, the Carrier or the biography), even when their role is otherwise a player's or a GM's (answer 2).

The API answers this with one rule, "may write the work". Anyone the API later allows to write a work is covered by the same rule.

**Everyone else reads the chosen one only.** An alternative that is not chosen is hidden by the entry gate (`visible_entry_clause` and `hidden_entry_ids`), the way an audience hides an entry (answer 3).

- **Everywhere:** Read, print, export, review, counts, the texts of an outline (ADR 0542), Find in work, search, lists, an entry's own page, the Sessions app's list of where a Scene is told (ADR 0555), the bot and the command line. Nothing in what they receive counts or numbers the unused alternatives, so the gap gives nothing away.
- **The Scene with it:** a Scene that is told, and is told only as unused alternatives, is hidden with them. A Scene told anywhere else, or not told at all, keeps its own audience.
- **No wider than its audience:** the chosen alternative is read by its own audience and those who read past it, as any telling is. Being chosen never adds a reader.
- **Reviewers:** a reviewer's grant (ADR 0343) is a reader's. A reviewer reads the chosen one only.

**The outline says what a slot is.** `GET …/writing/entries/{id}` lists a slot as an element of a new kind, `alternatives`.

- For someone who may write the work: its tellings in order, and `chosen`.
- For everyone else: the chosen telling alone. The slot's version doesn't change for them when an unused one is edited.

### Choosing

**Choosing is one write.** `PUT …/writing/alternatives/{id}/chosen` takes a telling of the slot, with the slot's version in `If-Match`. It changes only `chosen_entity_id`, so nothing can half-fail. Only those who may write the work call it. The page's history (ADR 0540) records it, and Undo chooses the earlier one again.

**Making a slot.** `POST …/writing/alternatives` takes a telling that is not in a slot, a new id for the slot, and a new id and name for a second Scene and its telling. In one transaction it:

1. makes the slot in the telling's place;
2. moves the telling into it, as the chosen one;
3. makes the new Scene and its telling after it.

The new Scene is made as Make a Scene makes one (ADR 0378). It copies the audience of the entry it is made in, its text is empty, and it isn't chosen. The call is idempotent on its ids, like the other creation routes.

**Further alternatives** are made with the routes that exist: a new Scene and `POST …/writing/tellings` into the slot, or "A Scene from elsewhere…" to use a Scene that already exists. **Reordering** uses `PUT …/composition` on the slot.

**Leaving a slot:**

- **Removing an alternative** removes its telling, as removing any telling does. Its Scene stays, now read by its own audience. Writing's confirmation names that audience before it does it.
- **Keep only this one** removes the slot. Its chosen telling takes the slot's place, and the unused tellings are removed. Their Scenes stay.

Both are structural steps, with receipts and digests (ADR 0543), undone in the page's one history.

### What follows it

- **Read, print, export and review** use the chosen alternative, for everyone, writers included. That is what the work is.
- **Markdown and Word** write the chosen one in its place, with no trace of the others.
- **The LorenzoScript archive** (ADR 0478) is the work's source. For someone who may write the work, it keeps every alternative and which one is chosen, and round-trip import (ADR 0565) makes the slot again. For anyone else, it holds the chosen one as an ordinary telling. The archive's format gains a minor version, and older archives import unchanged.
- **Counts and goals** count what Read shows: the chosen one.
- **Copies** carry the slot, its order and its choice: copying an Edition, a repository copy, a release and repository updates (ADR 0438). The release format gains a version, and older documents have no slots.
- **Restructuring:**
  - A slot moves as one part (ADR 0520, the rail's moves).
  - Extracting a Chapter or a Scene (ADR 0345, ADR 0378) never takes blocks from inside a slot, because a slot has no text of its own.
  - Joining into a slot is refused.
  - Splitting a telling inside a slot is refused. The text is split on the Scene's own page.

### In Writing

**Nothing changes on a page without a slot** (RFC 0058: "1 of 3" never shows up unasked). Nothing is drawn, no setting is added, and no word is added to the menus except "Add an alternative" on a Scene.

**Making one.** A Scene in the text gets "Add an alternative" in its grip menu (ADR 0537) and the palette. It makes the slot and shows the new, empty alternative in the Scene's place, with the caret in it and the counter reading "2 of 2". The Scene that was there stays the used one.

**The counter in the margin.** Beside a slot, in the right gutter (ADR 0536), a quiet segmented control reads "‹ 1 of 3 ›", with "Used" or "Not used" under it.

- **Size:** 44px high on touch.
- **Switching** shows another alternative in the slot's place, to edit it there. It doesn't choose it (answer 1).
- **How to switch:** ‹ and ›; Ctrl+[ and Ctrl+] while the caret is in the slot; a swipe on touch.
- **The page remembers** which alternative it showed, per slot, in the browser.
- **The keys** are listed in the shortcuts and in the palette ("Show the next alternative").

**Use this one.** On an alternative that isn't used, the counter offers "Use this one", one tap. A toast says "Readers now get "Pleading"", with Undo. The used one has no button, only "Used".

**The menu of a slot** (the counter's "⋯", the grip, the rail row) has:

- Add an alternative;
- Use this one;
- Remove this alternative;
- Keep only this one;
- Move up and Move down, as for a Scene.

**The rail** lists a slot as one row named after it, with "3 alternatives". Its alternatives are listed under it, and the unused ones say "Not used".

**Readers never see it.** Read, print, review and the pages of someone who can't write the work show the chosen Scene in its place and nothing else, because the API gives them nothing else.

### The stack

1. **A1, API:** the table, its migration and policy, the outline's `alternatives` element, making a slot, choosing, the composition rules, numbering and Contents passing over a slot, and the entry gate's rule. Tests show that an unused alternative is missing for a player from every read listed above.
2. **A2, API:** copies, releases and repository updates; export (the chosen one in Markdown and Word, every alternative in the LorenzoScript archive for writers), and the archive's import making the slot again.
3. **A3, Writing:** the counter, switching and its keys, Use this one with Undo, Add an alternative, the slot's menu and the rail.
4. **A4, Writing:** Remove this alternative and Keep only this one with their confirmations; Read, print, review and Count checked against a player's view, in an e2e that signs in as one.

## Not in scope

- **Branches, merging or a history of choices.** Saved revisions already keep each alternative's history.
- **Chapters as alternatives.** A slot holds Scenes; a whole Chapter as an alternative can be added later as another kind of child.
- **Seeing two alternatives side by side.** Compare (M14) already compares any two texts.
- **Different choices for different readers.** One choice per slot. A passage (ADR 0546) gives one reader a text of their own.

## Consequences

- A DM can prep several versions of one moment and switch the one players get in one tap. The others are never read by anyone who can't write the work, wherever they look.
- The entry gate gains a rule. Every read that already goes through it is covered without a change, and the tests of A1 check that each one does.
- Numbering, Contents, export and the restructuring routes learn to pass over a slot. Each is a small change in a known place.
- A Scene removed from a slot becomes readable by its own audience. Writing names that audience before the removal.
- Nothing changes for works without a slot.

## The maintainer's answers (2026-12-14)

1. **Switching shows; "Use this one" chooses.** Going through the alternatives while prepping never changes what readers get.
2. **Who reads the unused ones:** "Authors, Admins and whoever else can write the book/document (players or GMs who created it, ..)". This ADR reads that as the API's "may write the work": the library's Authors, owners and orgas, and the person who created the work's top entry.
3. **Hidden everywhere.** The entry gate hides an unused alternative, as an audience does, not only the work's own reads.
