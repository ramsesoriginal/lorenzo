# 0572 - A note's key makes its id

Status: accepted (2026-12-15), decided with the maintainer, not built. Slice W3 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Amends [ADR 0222](0222-ids-made-by-the-client.md), which says a client's ids must be random.

## Context

Every other row of a document is found by a slug or a name. A note has neither: an entry may hold any number of notes of one type, titles repeat and change, and a note created twice is two notes. An id sent with the create makes the create safe to repeat, if the second run can work out the same id.

## Decision

- **Each note in a document has a `key`**: lowercase letters, digits and hyphens, unique on its entry. It is never shown in the library. `entry#key` names the note elsewhere in the document.
- **The id is made from the entry and the key**: a version 5 UUID with the entry's id as namespace and `note/<key>` as name. The entry's id, not its slug, so a changed slug changes no note. The same key gives the same id on any machine, with no state file.
- **ADR 0222 is amended for this case only.** Its reason for random ids was that a guessed or reused id clashes. Here the namespace is itself an id that only the library's readers know, and a clash stays what it was: a generic 409 that says nothing about who holds the id. Entries keep random ids.
- **The description and the manuscript need no key.** An entry has one description and a chapter one text, so they are found by what they are. `description` and `manuscript` are not allowed as keys.
- **Finding a note**, in this order:
  1. by its id;
  2. otherwise by a note on the same entry with the same type and title;
  3. otherwise by one with the same type and text.

  Steps 2 and 3 count only when exactly one such note exists and no other key has claimed it. They find notes written in an app and notes of a copied library, whose ids are new. The plan says when a note was found this way. Two candidates are a note in the plan, and the row is refused until a title tells them apart.
- **Export** writes a key from the title, and a number when titles repeat. The id does not reveal a key, so a key an author chose is not recovered: exporting over existing files keeps the key that gives a note's id.

## Not in scope

A key stored in the library. It would make the match exact after a copy, at the price of a field every client carries.

## Consequences

- A note is written once however often the files are applied, and its title can change.
- Changing a key makes a new note unless step 2 or 3 finds the old one.
- In a library copied from a repository, a note that was both retitled and rewritten since the copy is not recognised and is made again; the plan shows it as a create.
