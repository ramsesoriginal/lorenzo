# 0565 - A Writing archive comes back in

Status: accepted, 2026-12-14, with the maintainer's answers to its four questions (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S6, the next stack after bylines ([ADR 0564](0564-a-part-says-who-wrote-it.md)). The RFC asks for "an import ADR". It adds an importer to the source archive of [ADR 0478](0478-manuscript-export-snapshots.md), and nested folders and front matter to the Markdown import of [ADR 0521](0521-markdown-in-and-out.md).

## Context

RFC 0058's row for S6:

> **Round-trip import**: the LorenzoScript ZIP read back in; a folder of folders becomes nested Chapters; front matter becomes description and notes.

It comes from Ilse, the expert author (the debate's P2): "I can export that LorenzoScript ZIP, but nothing in the inventory imports it back. A one-way exit is a door painted on a wall. Round-tripping my own export is my test for 'no lock-in'." She also moves in from a tool whose project is a tree of folders, each document with a synopsis and notes. Today:

- **The ZIP** (`lorenzo-writing/1`, ADR 0478) holds a work as its export snapshot: every part, in order, with its texts and pictures, restricted passages ([ADR 0546](0546-a-restricted-passage-is-a-text-of-its-own-in-its-place.md)), numbering and contents settings, bylines (ADR 0564), slots ([ADR 0544](0544-a-newspaper-piece-takes-a-slot-on-the-page.md)) and an Edition's number and date ([ADR 0545](0545-an-edition-has-its-own-number-and-in-world-date.md)). Its README says "An importer is not provided." Nothing reads it.
- **The snapshot leaves out** three things a round trip needs: the work's look ([ADR 0553](0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)), the Book's name when the work is an Edition, and the Scene and viewpoint of a telling (ADR 0478 drops world identities outside the exported graph).
- **Markdown import** (ADR 0521) runs in the browser on the existing operations. Nested folders are flattened into one Book in name order, and front matter is dropped.

## Decision

### The archive is read by the API, in one step

`POST /tenants/{tenant_id}/writing/imports` takes the ZIP as a file upload and makes the whole work in one transaction: all of it, or nothing.

- **Who may:** an Author of the library, as for making a Book or a Chapter.
- **Where it lands:** a new work, or, with `into_book_id`, a new Edition of a Book the Author can write (see below).
- **The answer:** the new work's id, the page to open (the Chapter, or the Edition), and a summary of what was made and what was not found or left out (below).

### Always a new copy

Every import makes new entries with new ids. The archive's ids only say how its parts refer to each other; they are remapped, never reused. An import never changes, restores or merges into what is already in the library, even when the parts it came from are still there. The archive stays what ADR 0478 says it is: manuscript source, not a backup.

### What comes back

Everything the snapshot holds:

- **Parts and order:** each Edition, Chapter, Scene telling, Carrier and biography, with its name and kind, and its composition in order (own texts and pictures, child Chapters, tellings, Carrier coverage of whole parts or single blocks).
- **Texts:** each text exactly as it was, byte for byte; each picture with its bytes and media type.
- **Restricted passages**, in their place, with their blocks.
- **Settings:** numbering and contents settings, with the ids inside them remapped; a telling's "show the title"; a piece's slot; an Edition's number. A setting that names a part the archive doesn't hold is dropped.
- **The look** of the work, and the Book's name. The snapshot gains both, so an archive made from now on carries them; one made before comes back in Plain, its Book named for its Edition.
- **Bylines**, in order.

What the archive never held stays out, as ADR 0478 says: notes, descriptions, history, review grants and notes, goals and unsent drafts. A joined part (a guarded redirect) is left out, since its text lives in its destination.

### What it names outside the work is reconnected where found

The archive names entries outside the work: a telling's Scene, a viewpoint character, an entry a byline names, a passage's readers, an issue's in-world date. Each is linked again if an entry with that id exists in this library and the Author can read it. Otherwise:

| What the archive names        | If found                                       | If not found                                                                                 |
| ----------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| A telling's Scene             | a telling of that Scene, with its own text     | a new Scene, named for the telling; tellings that shared one text in the archive share it again |
| A viewpoint                   | kept                                           | dropped                                                                                      |
| A byline's entry              | kept                                           | kept as a typed name, the name the archive gives                                             |
| A passage's readers           | each reader found is kept                      | a reader not found is dropped; a passage left with no readers is readable by Authors only     |
| An Edition's in-world date    | kept                                           | dropped; the number stays                                                                    |

- **A Scene found in the library keeps its own text.** A telling that used the Scene's shared text in the archive comes back with that text as its own, so an import never changes what the library already says about a Scene.
- **A passage is never read more widely than in the archive.** Dropping a reader narrows it; it falls back to Authors only, never to everyone. Readers are only in an Author's archive: an archive made by a reviewer comes back with every passage readable by Authors only.
- **`[[links]]` in the text** stay as written, as in every import. They resolve by name, as they always do.

The snapshot keeps the ids of a telling's Scene and viewpoint when the exporter can read them, in an Author's export only. That changes ADR 0478's rule for those two ids: an Author's archive is the Author's own, and the ids are no more than the bylines already carry. A reviewer's export still leaves them out.

### The summary

After an import, the page opens and a toast says what was made ("Imported *The Harbour Crier*: 14 chapters, 3 pictures"). If anything was not found or was left out, the toast has **Details**, which lists it in plain words, for example:

- "2 Scenes weren't in this library, so new ones were made: *The East Gate*, *The Pact*."
- "A viewpoint wasn't found and was left out: in *Chapter 4*."
- "1 passage is now readable by Authors only, because its readers weren't found: in *Chapter 9*."
- "A joined chapter was left out: *Old Chapter 3*."

### Into an open Book

A Book's ⋯ menu (and the rail's root row and the palette) gets **Import an Edition…**. It takes an archive whose work is an Edition and adds it to this Book as its newest Edition, with its own name, number, date and look. An archive of anything else is refused in words: "This archive holds a Chapter, not an Edition. Import it from Home."

### On Home

Home's import menu, beside the Markdown and Word imports, gets **Import a Writing archive (.zip)**:

- an Edition's archive becomes a new Book, named as in the archive, with that Edition;
- a Chapter's, a Scene's, a telling's, a Carrier's or a biography's becomes that part, standing alone, with what it holds.

### Checked before anything is made

The archive comes from outside, so the API checks it before it makes anything, and refuses it in words if it is not right:

- **The file:** a ZIP of at most 50 MiB; `manifest.json` names `lorenzo-writing/1`; the sizes it declares add up to at most 50 MiB before anything is inflated; no file is read that the manifest doesn't name.
- **The manifest:** it parses as the snapshot, with at most 5,000 parts and 20,000 places in the reading (ADR 0478's bounds); every part, block and passage it refers to is in it; nothing is placed inside itself.
- **The contents:** each text is UTF-8 and each file matches its `sha256`; each picture passes the checks of a picture upload. A picture that doesn't is left out and counted in the summary.
- **What a refusal says:** "This isn't a Writing archive", "This archive was made by a newer Lorenzo", "This archive is damaged: *text/….lorenzoscript* doesn't match its checksum", or "This archive is too large to import together".

### Folders and front matter (Markdown import)

The Markdown import of ADR 0521 stays in the browser, on the existing operations, and gains:

- **A folder of folders becomes nested Chapters.** Each folder becomes a Chapter named for the folder, holding its files and folders in name order (numbers compared as numbers). A file named like its folder, or `index.md`, gives the folder's Chapter its own text and front matter, before its children. The top folder becomes the Book.
- **Front matter becomes description and notes.** `title:` names the Chapter, as before; `description:` (or `synopsis:`, `summary:`) becomes the Chapter's description; `notes:` becomes its notes. Both are ordinary Information of the Chapter, private to Authors, beside its manuscript (ADR 0327). Other keys are dropped, and the summary names them once ("Front matter keys left out: status, tags").
- **Word files in a folder** take the same place as Markdown files; they have no front matter.

The Markdown export (ADR 0521) stays one file: a round trip of a whole work is the ZIP's job.

### The stack

- **I1 (API):** the import route, its checks, the remapping, reconnecting and summary; the snapshot's look, Book name, and a telling's Scene and viewpoint in an Author's export; the archive's README.
- **I2 (Writing):** Import a Writing archive on Home, Import an Edition… on a Book, the toast and its Details; a round trip in the browser of a work with every kind of part.
- **I3 (Writing):** nested folders and front matter in the Markdown import.

## Not in scope

- **Restoring or merging into existing parts.** An import is always a copy (the maintainer's second answer). Undoing a change is History's job.
- **Importing other tools' project files** (a `.scriv` package, an Obsidian vault's attachments). A folder of Markdown and Word files is the way in; another format would be its own decision.
- **The world entries themselves.** An archive holds writing, not the Scenes, characters and calendars it names; a library's entries move by repository copies (ADR 0118).
- **Importing an archive into a Chapter.** Into a Book is the one place inside a work; a Chapter can be moved after.

## Consequences

- Ilse's test passes: a work exported as a ZIP comes back, in this library or another, with its structure, texts, pictures, passages, settings and look.
- An import is one request and one transaction. A large work comes in without hundreds of calls, and a failure leaves nothing half-made.
- The import can't change anything that is already there, and it can't widen who reads a passage.
- An Author's archive now carries the ids of a telling's Scene and viewpoint. It already carried those of bylines and passage readers.
- No new table: the import writes the rows a copy writes.

## The maintainer's answers (2026-12-14)

1. **Where the archive is read:** by the API, in one step, in one transaction.
2. **When the same archive comes back where its parts still are:** always a new copy, with new ids.
3. **What it names outside the work:** reconnected where an entry with that id exists in this library and can be read; otherwise kept as a name, dropped, or narrowed to Authors only, as the table says.
4. **Where it can be imported:** on Home as a new work, and into an open Book as a new Edition.
