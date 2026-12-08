# 0546 - A restricted passage is a text of its own, in its place

Status: proposed, 2026-12-08, with three of the maintainer's four answers (below). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S3, the first stack after the rework. Decision 3 of the RFC and the maintainer's correction (2026-12-04) fix what it must do: a restricted passage stays inside its Scene or Chapter, "another text about the same Scene, in its place, with all of LorenzoScript". This ADR chooses the model, which the RFC leaves open: an audience on each block of the manuscript, or several texts of one entry in one order. The maintainer's answers, and the one question still open, are at the end.

## Context

A GM writes one paragraph of a Chapter that the players must not read, such as what a character secretly suspects. Today the whole manuscript of an entry has one audience, so the paragraph can be hidden only by moving it into another entry. That changes the outline, and it puts the secret somewhere else, away from the words it belongs beside.

What the model holds today:

- **A manuscript is one Information bundle.** `manuscript` is a singleton Information type: one per entry. The bundle carries the audience (`is_public`, and Knowledge rows naming characters, groups or players, ADR 0304), its author and its order of payloads. Every payload in it, every block of text or picture, has the bundle's readers.
- **GMs, Authors, owners and organisers read past the audience.** A GM reads the Information of what their campaign reaches (ADR 0035). An Author reads the manuscripts of the library (ADR 0327). An owner or organiser reads everything (ADR 0096).
- **An entry's outline is served as a list of elements.** `GET …/writing/entries/{id}` returns `elements`, in order: payloads of its own manuscript, and the Chapters and tellings placed between them (`manuscript_placement.before_payload_id`, `position`). The stored positions are never served. A child the caller cannot read is left out, and is left out of the version too. `PUT …/composition` takes the same list back.
- **The other reads follow the bundle's audience:**
  - the texts of an outline (ADR 0542);
  - export (ADR 0478, "both visibility gates");
  - a structural undo's digests (ADR 0543);
  - revisions, which are kept per bundle (ADR 0328);
  - copying, where notes, history, Knowledge and grants are not copied (ADR 0341).
- **A reviewer has an explicit grant to an Edition's manuscript bundles,** which reads past their audience (ADR 0343).

**Two models were considered:**

- **An audience on each block.** Every read of a payload would have to learn a second audience, and Knowledge would need rows per payload as well as per bundle, along with the copy, grant and undo rules that go with them. The audience machinery would exist twice.
- **Several texts of one entry, in one order.** The audience stays where it is, on an Information bundle. What is new is a place in the entry's order. Every read that already filters bundles by their readers leaves a passage out for anyone outside it.

This ADR takes the second.

## Decision

### The model

**A passage is an Information bundle of the entry, of a new type, `manuscript_passage`.** It is not a singleton: an entry can hold several. It is technical, so a notes editor doesn't list it. It holds payloads like the manuscript: text blocks with all of LorenzoScript, and pictures. It has its own audience through the same `…/information/{id}/audience` read and write. A passage starts with no readers beyond those who read past the audience, so "GMs and Authors only" is its first state.

**Its place is a row of a new tenant table, `manuscript_passage`.** The row holds:

- `information_id`, which is also the key;
- `tenant_id`;
- `before_payload_id`: a payload of the same entry's own manuscript, or null for the end;
- `position`, its order among the passages and placements that share that place.

The table has row-level security with `FORCE`, and its keys include `tenant_id` (`db.same_tenant_fk`). It is a content table in `copyable_tables.py`, carried by its Information. A passage stands only before a block of the manuscript itself, never before a block of another passage. Two passages side by side are two rows at the same place.

**A passage is read by its own readers,** whether or not they read the rest of the work (answer 3). The rule is the one every Information bundle has: its audience, and those who read past it. A passage can therefore narrow the work's readers ("GMs and Authors only") or reach someone the work doesn't ("only Mira"), such as a letter only one player receives, inside a Chapter nobody else is given.

- **The entry still has to be visible to them.** As for any Information, a passage is never read by someone the entry itself is hidden from. Who can see this… says so when a chosen reader can't see the entry ("Mira can't see this Chapter, so she wouldn't read this").
- **The two audiences are independent.** Changing who reads the work doesn't change who reads a passage, and the other way round. Share says when a work holds passages with readers of their own ("2 passages have readers of their own"), so that narrowing the work never quietly leaves a passage wider than it.

**The outline gains an element kind, `passage`.** Its `id` is the passage's Information id. Its blocks are listed with it, in the passage's own order.

- `GET …/writing/entries/{id}` lists a passage only to a caller who reads it.
- A caller outside it gets a list, and a version, exactly as if it did not exist. Nothing in what they receive counts or numbers the passages they don't read, so a gap gives nothing away.
- `PUT …/composition` takes passages in the list like Chapters. Only Authors compose, and an Author reads every passage, so a composition can't drop one the caller didn't see.

### What follows it

**Reads:**

- The texts of an outline (ADR 0542) include each passage the caller reads, after its entry's own texts and marked with its passage id.
- Export (ADR 0478) writes the passages the exporter reads, in place, as ordinary text. The LorenzoScript ZIP's manifest records each passage's place and readers, so that round-trip import (S6) can make it again.
- Counts, Find in work, Read, print and review all work from those reads, so a passage a reader cannot read is missing from all of them, without a trace.

**Restructuring carries a passage with the block it stands before:**

- moving blocks (ADR 0520);
- extracting into a Chapter or a Scene (ADR 0345, ADR 0378);
- splitting (ADR 0346, ADR 0347);
- joining (ADR 0348, ADR 0374).

A move into another entry is checked like any other move, so it cannot add readers (`require_no_new_readers`). When a block a passage stands before is removed, the passage moves before the next block, or to the end, the same way a Chapter placed there moves.

**Undo, revisions and copies:**

- **Undo:** making a passage and returning it to the text are structural steps, with receipts and digests (ADR 0543). They are undone like the others, in the page's one history (ADR 0540).
- **Revisions:** a passage keeps its own, as every bundle does.
- **Copies:** copying an Edition, making a telling independent, or copying a repository copies the passage and its place, but not its grants, as ADR 0341 has it for every bundle. A copied passage is therefore read by GMs and Authors only until its readers are chosen again. A copy can make it narrower, never wider. A telling that shares its Scene's manuscript shares the Scene's passages with it.

**Reviewers.** A reviewer's grant (ADR 0343) covers the Edition's manuscripts, not its passages (answer 1). A reviewer reads a passage only if its own audience names them.

**Carriers.** A Carrier that points at a block of a passage gives no access to it (ADR 0379). The block is drawn only for a reader of the passage.

### In Writing

**Share.** ADR 0536 puts Share in the head, naming who reads the work in words, but the rework did not build it. Passages are badged where their readers differ from the work's, and Share says when a work holds passages with readers of their own, so Share is needed before passages are. It is built over the manuscript's audience, with the audience endpoint the API already serves. Whether as R3 of this stack or as a slice of its own before it is question 4.

**Who can see this…** sits on the block's menu (ADR 0536) and on the formatting bar (ADR 0537), as the RFC lists them:

- **On a block, or a run of blocks,** it makes them a passage in their place.
- **On a selection,** it makes a passage of the whole paragraphs the selection touches. A block is split at the paragraph boundaries first, by the safe-boundary rules of ADR 0346 and ADR 0347, footnotes included.
- **Its dialog offers:**
  - "GMs and Authors only", the first choice;
  - chosen characters, groups and players, by name;
  - on a passage that exists, "Everyone who reads this work", which returns its blocks to the text in their place.

**On the page, to those who read a passage:**

- **The page:** it stands in its place and is edited like any other text.
- **The margin:** a neutral badge in words beside it ("GMs and Authors only", "Mira and the GMs") marks where its readers differ from the work's (decision 3). When it reaches someone the work doesn't, the dialog says so before it is saved ("Mira doesn't read the rest of this work; she will read this passage on its own").
- **The rail:** a part that holds a passage carries the same badge.
- **Read and print:** the passage is drawn without any badge. A player who reads the passage sees the same badge in Write.

**To a reader outside a passage,** the page, the rail, the counts, Read, Find, print and export show the work as if the passage were not there.

**To a reader of a passage who doesn't read the rest of the work,** the same reads show only what they read: the entry's name, its passages that are theirs, and the parts below it they read. There's no sign of other text, and its counts are their passages' counts. They reach it as they reach anything they read: Home lists a work they read any part of, passages included. R1 adds what the shelf's read needs for that, if it doesn't serve it already.

"Read as…" (S10) will let an Author check both.

### Slices

| #   | Slice                                                                                                  | Lands in                          |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| R1  | Passages in the model: the type, the table, the `passage` element, the reads, copies and export        | `apps/api`, `@lorenzo/api-client` |
| R2  | Making a passage and returning it to the text, with receipts; restructuring carries passages           | `apps/api`                        |
| R3  | Share in the head, naming and choosing the work's readers (ADR 0536)                                   | `apps/writing`                    |
| R4  | Who can see this… on the block menu and the formatting bar; passages drawn and badged; undo            | `apps/writing`                    |
| R5  | Passages in Read, print, counts, Find, History and export; the manifest; the end-to-end test of a leak | `apps/writing`                    |

R5's end-to-end tests read a work through every read named above, twice:

- as a player outside a passage: the passage's words, its badge and any count that would include it never reach them;
- as a player who reads only a passage: nothing of the rest of the work's text, and no count of it, reaches them.

## Consequences

- No second audience mechanism. Every read that already filters Information by its readers keeps passages from the people outside them, and gives them to the people they name. The new work is in the places that order an entry's elements and carry them through restructuring.
- Every place in the API that reads `type == "manuscript"` has to be checked for passages: about a dozen modules (`manuscript_*.py`, `routers/writing*.py`, `routers/manuscript_*.py`, carriers, chapter numbering, export). R1 and R2 list each one in their pull requests, with a test.
- A passage made from a selection inside a block leaves that block as two blocks. A reader who doesn't read the passage sees two paragraphs where the writer once had one block, which is what they would see after any split.
- A passage cannot start in the middle of a paragraph (answer 2). Hiding a sentence inside a paragraph is not offered.
- A passage that adds readers is a deliberate widening, chosen in its dialog with the reader named. It is the one way a text inside a work reaches someone the work doesn't, and the badge, the dialog's sentence and Share's count of such passages are what keep an Author aware of it.
- Passages are not a general way to hide parts of any entry's description or notes. Those already repeat as Information bundles with their own audiences.
- The generated clients gain the element kind and the fields, and the OpenAPI check sees additions. A client that does not know `passage` would show a passage's blocks nowhere, which errs on the safe side.

## The maintainer's answers (2026-12-08)

1. **Reviewers: no.** A reviewer's grant covers an Edition's manuscripts, not its passages. A reviewer reads a passage only if its own audience names them.
2. **Whole paragraphs.** A passage starts and ends at a paragraph boundary; a selection widens to the paragraphs it touches. Hiding a sentence inside a paragraph is not offered.
3. **A passage may add readers.** It is read by its own readers, whether or not they read the rest of the work, so a letter only Mira receives can stand inside a Chapter nobody else is given. The entry itself still has to be visible to them. (First answered "only narrow", then changed the same day.)

Still open:

- **4. Share first.** Should Share (R3) be built in this stack, as the draft has it, or as a small slice of its own before it?
