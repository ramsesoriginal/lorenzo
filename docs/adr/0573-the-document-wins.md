# 0573 - The document wins

Status: accepted (2026-12-15), decided with the maintainer, built (2026-12-16). Slice W1 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Amends [ADR 0498](0498-the-library-document.md), as built: "a description whose text differs is reported, not rewritten", and "a kind added to an entry the library already has is still a note, not a write".

## Context

ADR 0498 says a field the document names is set to the document's value. As built that holds for vocabulary and for an entry's values, but not for its description, and an entry's name, its public flag, its kinds and the data of its kinds are not compared at all. A renamed entry gives "0 to change" and exit code 0, so the files and the library drift apart unseen.

## Decision

- **Every field the document names is compared, and a difference is a change in the plan**: name, public flag, visibility, kinds, the data of each kind, parents, values, tags, description, notes and links. A text's change is shown as the number of lines added and removed, and whole with `--json`.
- **A field the document does not name is left alone**, as before.
- **A field the API cannot change is refused in the plan** (exit 1), with the row and the reason. It is never passed over.
- **`--keep` turns overwriting off.** New rows are made and missing values and links are added; every row that differs is listed as kept, and is not counted as pending. Exit code 0 when only kept rows remain.
- **Nobody's newer edit is lost.** Each change is sent with the version the plan read. If the row changed since, the API refuses it (412), the row is reported as "changed since the plan", and the run exits 1 after its level. Running again plans against the new state.
- **A kind is added, never removed.** A kind the library has and the document does not is a note: removing one deletes its data.
- **A list only grows, and says so.** Parents, participants, knowers, members, places, causes, a note's pictures and `about` gain what the document names. What the library has beyond it is a note, "1 more in the library", and `--prune` removes it. `contents` and a map's `layers` are the exceptions: each is an order, so it is set whole. A part left out of it stays in the library.
- **The slug is the identity.** An entry whose slug changed in the files is a new entry to the plan. To rename one, change its slug in the library first and then in the files.
- **`--prune` in a world** removes members of the lists a row names, and nothing else. It does not remove an entry or a note: nothing tells one the files made from one made in an app, so the plan says nothing about an entry that left the files, and removing it is done in the library. For a document with a `[system]` it keeps the meaning of ADR 0498.

## Consequences

- "0 to change" means that the library holds what the files say.
- An edit made in an app is overwritten by the next apply, after being shown. Exporting first, or `--keep`, avoids that.
- A script that applies with `--yes` should read the plan's counts, since overwriting is the default.
- A knower removed from the files still knows until `--prune`; the plan says so each time.

## As built (slice W1)

- It covers what a document holds today: the vocabulary, and an entry's name, `public`, kinds, the data of its kinds, a feature's two columns, parents, values, tags and description. Visibility, notes, knowledge and the lists on events come with the slices that bring them into the document (W4 to W7), and are compared the same way.
- Only what a row names is compared. A row without `kinds` says nothing of them, and a kind's table is compared field by field. A table of the API's own (a calendar's definition, an observance's rule, a map's system) is compared by its top-level parts, after the API's defaults are filled in, and a part left out is sent as the library has it.
- The API changes some of a kind's data and not the rest. It changes the ends and direction of a Connection and a Relationship, a map's system, a calendar's definition, an observance's rule and a social web's layout. It does not change which day a calendar period is, an observance's calendar, an edition's book, or a telling's or an appearance's scene: those are refused. It renames no entry that is bare or only a feature: refused too.
- An enum gains the values the document adds after those it has. Another order is refused, since formulas read the order ([ADR 0444](0444-min-max-and-a-bool-or-an-enum-as-a-number-in-a-formula.md)).
- A description is compared in the document's language (`en-US`, or that of its first text where it has none). A text in another language is left alone. Several texts in the one language are refused, not joined.
- With `--keep`, a field the library says nothing of is set, also on a stat or a group. A difference the API cannot write is listed as kept and does not stop the plan.
- The version goes with the writes the API checks: an entry's name, kinds and their data, parents, values, tags and formulas, and a description's text. Systems, stat groups, stats, templates, grant rules and prerequisites have no version to send, so an edit to one of those between the plan and the write is overwritten ([#1666](https://github.com/ramsesoriginal/lorenzo/issues/1666)).
- `lorenzo export` writes `public`, `repeatable` and `starts_inactive`, which it left out, and says when a text is left out.
