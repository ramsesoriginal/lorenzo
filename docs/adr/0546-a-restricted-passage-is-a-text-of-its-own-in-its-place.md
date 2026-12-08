# 0546 - A restricted passage is a text of its own, in its place

Status: proposed, 2026-12-08. [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S3, the first stack after the rework. Decision 3 of the RFC and the maintainer's correction (2026-12-04) fix what it must do: a restricted passage stays inside its Scene or Chapter, "another text about the same Scene, in its place, with all of LorenzoScript". This ADR chooses the model, which the RFC leaves open: an audience on each block of the manuscript, or several texts of one entry in one order. Four questions for the maintainer are at the end.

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

**One rule decides who reads a passage:** whoever can read both the entry's manuscript and the passage. A passage can narrow who reads; it can never add a reader the work doesn't have. So no rule is needed for what happens when the two audiences are changed one after the other.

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

**Carriers.** A Carrier that points at a block of a passage gives no access to it (ADR 0379). The block is drawn only for a reader of the passage.

### In Writing

**The Share button comes first.** ADR 0536 puts Share in the head, naming who reads the work in words, but the rework did not build it. The work's readers are what a passage narrows, so this stack starts by building Share over the manuscript's audience, with the audience endpoint the API already serves.

**Who can see this…** sits on the block's menu (ADR 0536) and on the formatting bar (ADR 0537), as the RFC lists them:

- **On a block, or a run of blocks,** it makes them a passage in their place.
- **On a selection,** it makes a passage of the whole paragraphs the selection touches. A block is split at the paragraph boundaries first, by the safe-boundary rules of ADR 0346 and ADR 0347, footnotes included.
- **Its dialog offers:**
  - "GMs and Authors only", the first choice;
  - chosen characters, groups and players, by name;
  - on a passage that exists, "Everyone who reads this work", which returns its blocks to the text in their place.

**On the page, to those who read a passage:**

- **The page:** it stands in its place and is edited like any other text.
- **The margin:** a neutral badge in words beside it ("GMs and Authors only", "Mira and the GMs") marks where its readers differ from the work's (decision 3).
- **The rail:** a part that holds a passage carries the same badge.
- **Read and print:** the passage is drawn without any badge. A player who reads the passage sees the same badge in Write.

**To a reader outside a passage,** the page, the rail, the counts, Read, Find, print and export show the work as if the passage were not there. "Read as…" (S10) will let an Author check exactly that.

### Slices

| #   | Slice                                                                                                  | Lands in                          |
| --- | ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| R1  | Passages in the model: the type, the table, the `passage` element, the reads, copies and export        | `apps/api`, `@lorenzo/api-client` |
| R2  | Making a passage and returning it to the text, with receipts; restructuring carries passages           | `apps/api`                        |
| R3  | Share in the head, naming and choosing the work's readers (ADR 0536)                                   | `apps/writing`                    |
| R4  | Who can see this… on the block menu and the formatting bar; passages drawn and badged; undo            | `apps/writing`                    |
| R5  | Passages in Read, print, counts, Find, History and export; the manifest; the end-to-end test of a leak | `apps/writing`                    |

R5's end-to-end test reads a work as a player outside a passage, through every read named above. It checks that the passage's words, its badge and any count that would include it never reach that player.

## Consequences

- No second audience mechanism. Every read that already filters Information by its readers keeps passages from the people outside them. The new work is in the places that order an entry's elements and carry them through restructuring.
- Every place in the API that reads `type == "manuscript"` has to be checked for passages: about a dozen modules (`manuscript_*.py`, `routers/writing*.py`, `routers/manuscript_*.py`, carriers, chapter numbering, export). R1 and R2 list each one in their pull requests, with a test.
- A passage made from a selection inside a block leaves that block as two blocks. A reader who doesn't read the passage sees two paragraphs where the writer once had one block, which is what they would see after any split.
- A passage cannot start in the middle of a paragraph. Hiding a sentence inside a paragraph is not offered.
- Passages are not a general way to hide parts of any entry's description or notes. Those already repeat as Information bundles with their own audiences.
- The generated clients gain the element kind and the fields, and the OpenAPI check sees additions. A client that does not know `passage` would show a passage's blocks nowhere, which errs on the safe side.

## Questions for the maintainer

1. **Reviewers.** A reviewer reads an Edition's manuscripts past their audience (ADR 0343). Should that grant reach restricted passages too?
   - **(a) No:** a reviewer reads what the work's readers read. This draft assumes (a), the safe choice.
   - **(b) Yes:** the grant covers every passage of the Edition.
   - **(c) Per passage:** "and its reviewers" is offered as a choice in Who can see this….
2. **Whole paragraphs.** Is it enough that a passage starts and ends at a paragraph boundary? Or must a sentence inside a paragraph be hideable too? That would need inline markup and a second mechanism, so this draft says no.
3. **No new readers.** A passage is read only by those who read the work too, so it can narrow the readers but never widen them. Is that right? Or should a passage be able to reach a player who doesn't read the rest of the work, such as a letter only Mira receives, inside a Chapter nobody else is given?
4. **Share first.** Should Share (R3) be built in this stack, as the draft has it, or as a small slice of its own before it?
