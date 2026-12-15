# 0570 - The library document holds a world

Status: accepted (2026-12-15), decided with the maintainer, not built. Slices W3, W5, W6, W7 and W8 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Extends [ADR 0498](0498-the-library-document.md).

## Context

Format 2 of the library document gives an entry every kind and the data its kinds need, so `apply` can make the entries of a world. It cannot say anything that hangs on them: a note and who knows it, where a being is, who took part in an event and when, what a map shows, what a chapter says. `export` writes the vocabulary of a system or the neutral one and leaves every other entry out.

## Decision

- **The document grows; there is no second format for content.** `format = 3` adds the fields below. Formats 1 and 2 read as before.
- **Names, not ids.** An entry is named by its slug and a note as `entry#key` ([ADR 0572](0572-a-notes-key-makes-its-id.md)). A name may be used before or after its row and in any file of the document. A name in neither the document nor the library is refused before anything is written.
- **On any entry**: `at` (the location it is at), `about` (what a fact is about), `visibility` (`restricted`, `participants` or `library`, for an event or a fact, as the API allows), and `[[entry.note]]` with:
  - `key`, `title`, `type` (default `note`), `kind` (the epistemic kind, in the author's words), `text` or `file`, `public` (default false);
  - `known_by`: entries, each a slug or `{ slug, confidence }`;
  - `verdicts`: `{ evidence, verdict }`, with `evidence` another note; `derived_from`: the notes this one retells.
- **By kind**, in the table named as the kind:
  - `event`: `dates` (`{ calendar, year, segment, day }`), `participants`, `causes`, `before` (events this one comes before), `readings` (`{ clock, reading }`), `learns` (`{ who, note }`);
  - `location.part_of`; `map.places` (`{ entry, geometry }`, the geometry as the API takes it); `social_web.members`; `clock.reckonings` (`{ calendar, date, reading }`);
  - `edition.contents` and `chapter.contents`: the parts in reading order; `scene_telling.viewpoint`; and for a chapter or a telling its text, as `text` or `file`.
- **What the API decides, the API decides.** The CLI checks names, shapes and duplicates. Whether two kinds go together or an order would be circular is the API's answer, printed with the row it belongs to.
- **Writing order** follows what a row needs: entries with their values and notes; then places, people and links between entries; then knowledge, verdicts and sources; then contents. What hangs on events goes through its bulk write ([ADR 0580](0580-a-bulk-write-of-what-hangs-on-events.md)); one at a time without it, because every such write locks the event order of the library and moves versions. Different rows elsewhere go four at a time. Pictures come last ([ADR 0579](0579-pictures-in-a-document.md)).
- **`lorenzo export world PATH`** writes every entry the reader may see, with its notes and links, the vocabulary it uses as `requires` or as tables, and a notice for each thing it leaves out (an entry with no slug, a field the format does not have). `--under SLUG` takes one entry and what descends from it.
- **The round trip.** Applying an export to an empty library and exporting again gives the same files. Applying it to the library it came from writes nothing.
- **Commands it replaces.** `lorenzo information create` goes in W3 and `lorenzo being create` in W10. The lists of `lorenzo information` stay.

## Not in scope

Map frames, lived order, bylines, looks, slots, comments and reviews: [`lorenzo batch`](0575-lorenzo-batch.md) reaches them.

## Consequences

- One planner knows how every row is found and written, for vocabulary and content alike.
- A library can be read back as files, so what is in it can be compared with what was meant.
- A new surface in the API is invisible to the document until a field is added; `export` says what it left out.
- A plan over many events is slower than one over entries alone, until the API reads their links across a library.
