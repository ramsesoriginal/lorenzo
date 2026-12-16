# 0498 - The library document: `lorenzo plan`, `apply` and `export`

Status: accepted (2026-11-17), decided with the maintainer, built (2026-11-18). Slice C5 of [RFC 0057](../rfcs/0057-the-command-line-for-game-systems.md),
grown by C6 (formulas), C7 (templates) and C8 (features and grant rules). Replaces the seed file of
[ADR 0143](0143-lorenzo-seed-taxonomy-and-stats.md) and [ADR 0181](0181-the-seeds-four-layers-and-a-system-root.md).

_Originally numbered 0484; renumbered before merge - the Maps ADRs 0481, 0482, 0490 and 0491 reached `main` first, so the RFC 0057 block moved as a whole to 0495-0507. Same precedent as ADR 0050/0054/0068/0069/0087._

## Context

A system is many rows that refer to one another: a system, its groups and stats, entries with parents and values, formulas on
entries, templates, features and the rules that grant them. Made one command at a time it is long and hard to review; the seed could
describe only groups, stats, categories, two formula kinds and attachments. The API has no bulk write and no export of a system.

## Decision

- **One TOML document** describes a system or the neutral vocabulary. Top level: `format = 1`, `name` (how other documents require
  it), `requires` (names of documents whose rows it refers to), and an optional `[system]`. Tables:
  - `[system]` `slug`, `name`, `root` (an entry's slug);
  - `[[group]]` `name`, `system` (true for the document's system), `role`, `priority`, `mandatory`, `position`;
  - `[[stat]]` `name`, `group`, `type` (`int`, `float`, `text`, `bool`, `enum`, `dice`), `values` (an enum's), `unit`, `role`, `min`,
    `max`, `max_hint`, `min_hint`, `resolved_hint`, `adjustable_in_play`, `pin`, `signed`, `position`;
  - `[[entry]]` `slug`, `name`, `kinds`, `parents`, `public`, `stats`, `tags`, `description`, and for a feature `repeatable`,
    `starts_inactive` and `prerequisites`;
  - `[[formula]]` `on` (an entry), `stat`, `kind` and the fields of that kind, with stats named by name ([ADR 0500](0500-formulas-from-the-command-line.md));
  - `[[template]]` with `[[template.slot]]` ([ADR 0501](0501-templates-campaigns-and-beings-from-the-command-line.md));
  - `[[grant_rule]]` with `conditions` ([ADR 0502](0502-features-and-grants-from-the-command-line.md));
  - `[[attach]]` `entry`, `parent`: a parent added to an entry another document owns (ADR 0172).
- **Identity.** A system by slug, a group and a stat by name, an entry by slug, a formula by entry and stat, a template by name, a
  grant rule by its entry and label, prerequisites as a feature's whole list. Every entry the document names has a slug.
- **`lorenzo plan FILE -t LIBRARY`** reads the library and lists what applying would create (`+`), change (`~`) and, with `--prune`,
  remove (`-`), and what it cannot do (a stat's type or group differs, which the API does not change; a name the prefix rule refuses;
  a role held by another stat). Exit 0 nothing to do, 2 changes pending, 1 something it cannot do.
- **`lorenzo apply`** writes the plan under [ADR 0496](0496-one-write-contract-for-every-cli-command.md) in the order of
  [ADR 0497](0497-the-clis-start-up-and-request-budget.md). A field the document names is set to the document's value; a field it does
  not name is left as the library has it. **It never deletes.** `--prune` removes the rows of the document's system (or, for a document
  without one, the rows it made, by name and slug) that the document no longer names, after showing them and the number of libraries
  that copied each (ADR 0386).
- **`lorenzo export SYSTEM | neutral -t LIBRARY [-o FILE]`** (`export system SLUG` in full) writes a document: for a system, its row, its groups and their stats,
  the entries under its root, the formulas, grant rules and prerequisites on those entries and its templates; for `neutral`, the
  groups of no system, their stats and the entries outside every system's root that carry their values. `requires` names the documents
  the export refers to that it does not contain. Applying an export to an empty library and exporting again gives the same document.
- **`--starter NAME`** stands for a document that ships with the CLI ([ADR 0505](0505-starters-replace-the-seed.md)); `lorenzo starter
  list|show NAME` lists and prints them and needs no login.
- **Validation before the API.** The document is checked against its JSON Schema (`lorenzo schema document`) and the API's rules the
  CLI can know (the slug pattern, the `<slug>_` prefix, formula limits, a role's type) before any request.
- **The command groups are edits over this planner**: `stat-group create X` is a plan of one row, so a command and a document never
  disagree on what a row means.

## Not in scope

Formula notation (RFC 0016), unit conversion, documents in another format, a merge of two documents into one.

## Consequences

- A system is a file to read, review, keep in a repository's history and apply again; editors validate it from the schema.
- The planner is the one place that knows how a row is found and written.
- Applying is additive by default, so a document applied to a library with its own additions keeps them.

## As built (slice C5)

- `export` is a group (it also exports an inventory and a calendar), so the neutral document is `lorenzo export neutral`, and
  `lorenzo export SLUG` stands for `lorenzo export system SLUG`.
- The entries a document holds are its vocabulary: an entry under the system's root (or under no root, for `neutral`) is exported,
  and pruned, only when it is a feature or something inherits from it; a leaf item imported under a root is content.
- (Changed by [ADR 0573](0573-the-document-wins.md): such a document now prunes its rows' own lists, and no row.) `--prune` is refused for a document without a `[system]`: nothing tells a neutral row a document made from one the library made.
- A description is created when an entry has none; one whose text differs is reported, not rewritten (rewritten since ADR 0573).
- A library is read with the entry export (ADR 0262) in pages of 500. Writes to one row run in turn, different rows four at a
  time: two values written to one entry at once both add its stat group, and the API refuses the second.

## Addendum (2026-12-14): format 2, every kind and its data

Decided with the maintainer in [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md)'s client sweep ([ADR 0557](0557-any-kind-on-any-entry.md)):
a document carries every kind an entry has, never only some of them and never `item` in place of the rest.

- **`format = 2`** adds every kind but play to `kinds`, kept in the API's order ([ADR 0563](0563-scene-appearances-publish-and-kinds-in-responses.md)),
  and the data of each kind that rests on something, in a table on the entry named as the kind: `map` `system`;
  `connection` and `relationship` `end_a`, `end_b`, `one_way`; `calendar` `definition`; `calendar_period` `calendar`, `year`,
  `segment`, `day`, `parent_period`; `observance` `calendar`, `rule`; `edition` `book`; `scene_telling` and `scene_appearance`
  `scene`; `social_web` `layout`. The fields are the API's; an entry is named by its slug where the API takes its id (`calendar`
  for `calendar_id`). A kind without its table, or a table without its kind, is refused.
- **Format 1 reads as before**; any other kind, or any kind table, needs format 2. An export writes 1 when nothing in it needs 2.
- **Play is not library content**: a Session, an inventory item, a Character and a Feature instance are never in a document. An
  export leaves them out, and an entry that is only play is skipped with a notice.
- **`apply`** makes an entry one level after the new entries its parents and kinds name. Where kinds lead back to an entry (two
  Connections, each the end of the other), the last kind on the way is left out of its `POST /entities` and added through
  `PUT /entities/{id}/kinds/{kind}` once every entry exists. A kind added to an entry the library already has is still a note, not
  a write.
- **`export`** reads each kind's data from a read that returns it: a Map, Connection, Relationship, Calendar, Observance and Social web
  by id, a calendar period from the period list, a Scene telling's Scene from the writing entry, and an Edition's Book and a Scene
  appearance's Scene from the entry detail (`edition_book_id`, `appearance_scene_id`). A kind whose data it still cannot read (a
  target the reader cannot see, or one with no slug) is left out with a notice.

## Addendum (2026-12-15): a world

Decided in [RFC 0060](../rfcs/0060-a-world-from-files.md), not built: format 3 holds notes, knowledge and links ([ADR 0570](0570-the-library-document-holds-a-world.md)) and play ([ADR 0574](0574-play-in-a-document.md)), and a document may be a folder with Markdown in it ([ADR 0571](0571-a-document-is-a-file-or-a-folder.md)). Built: every field a document names is compared and written ([ADR 0573](0573-the-document-wins.md)), which ends the two exceptions under "As built" and in the addendum above.
