# 0060 - A world from files

Status: accepted in its shape (2026-12-15), decided with the maintainer; not built. What the maintainer decided is listed under
Decided inputs; the details below it, [ADR 0576](../adr/0576-progress-interruption-and-read-back-of-a-large-apply.md) and the open
questions are proposals under review.
Decisions: [ADR 0570](../adr/0570-the-library-document-holds-a-world.md) to [ADR 0578](../adr/0578-a-bulk-write-of-entries-with-their-notes.md).
Builds on [RFC 0057](0057-the-command-line-for-game-systems.md), which built the library document, on
[RFC 0059](0059-any-kind-on-any-entry.md), which let it hold every kind, and on
[RFC 0029](0029-epistemic-status-of-information.md) for who knows what.

## Purpose

A whole world, with its entries, notes, secrets, places, events, relationships, manuscript and play, is written as files, applied with
one command, applied again without duplicates, read back and compared. A run says what it will do, shows where it is, can be
interrupted at any point and continued, and ends by saying whether the library matches the files.

## Where it stands

Tried and measured on 2026-12-15 against a local API at commit `3b800f04`, in an ext4 clone, with a world of 300 entries, 100 events,
400 relationships, 500 notes and 47,000 words in 40 chapters:

| What | Result |
| --- | --- |
| One process, one request at a time | 2,040 requests, 109 s |
| Four at a time | 2,108 requests, 52 s |
| Eight, sixteen at a time | 55 s, 58 s: one API process is full at about four |
| Four, eight at a time, API with four workers | 34 s, 28 s |
| `lorenzo api`, one process per request | about 250 ms a request |
| `lorenzo apply`, 840 entries and 300 descriptions, stopped midway and run again | no duplicates; a third run has nothing to do |
| One bulk request of 100 relationships | 4.7 s: one transaction, but each row written on its own |
| The archive import of the 47,000-word book | 0.16 s |

What is missing or wrong today:

- A document holds no notes, knowledge, positions, participants, dates or text, and `export` leaves world content out.
- `apply` ignores a changed name and a changed end of a relationship: the plan says "0 to change" and exits 0.
- An interrupted run prints no summary.
- Eight creates answer 409 when an id is sent again, and three situations answer 500 (ADR 0577).

## Decided inputs

The maintainer's answers of 2026-12-15:

1. The library document grows to hold a world, **and** there is a batch runner for everything else.
2. A note has a short key in the document, and the key makes its id.
3. The document wins over the library, with every change in the plan, and a flag turns overwriting off.
4. A folder of TOML files with texts beside them is the default; Markdown with front matter is read and written too.
5. Content and play are both in the first version.
6. The API gaps are filed as issues; replay, refused names and the concurrent value write are fixed first, and a bulk write is built.

Binding from before: the CLI repeats no rule the API can state once; output, exit codes and `--json` follow
[ADR 0495](../adr/0495-the-clis-output-and-machine-contract.md) and [ADR 0496](../adr/0496-one-write-contract-for-every-cli-command.md);
start-up and requests follow [ADR 0497](../adr/0497-the-clis-start-up-and-request-budget.md).

## Hard invariants

- Applying the same files twice writes nothing the second time, whatever happened to the first run.
- A difference between files and library is always in the plan: as a change, as something kept, or as something the API cannot change.
  It is never left out.
- What changed in the library after the plan was read is not overwritten.
- Applying never deletes an entry. `--prune` removes only what [ADR 0573](../adr/0573-the-document-wins.md) lists.
- A secret is never made wider by default: a note is private unless its row says otherwise.
- No file names a person's account.

## Design

### Commands

```text
lorenzo plan|apply   PATH | --starter NAME  -t LIBRARY  [--keep] [--prune] [--yes] [--json]
lorenzo export world PATH                   -t LIBRARY  [--under SLUG] [--markdown] [--play]
lorenzo batch        FILE | -               -t LIBRARY  [--journal FILE] [--yes] [--json]
lorenzo schema       [document | batch | output COMMAND]
```

`PATH` is one file or a folder. `lorenzo information create` and `lorenzo being create` go once the document covers them; the lists
of `lorenzo information` stay. `lorenzo api` stays for a single request.

### The document

`format = 3` adds these to an entry. Every entry is named by its slug, every note as `entry#key`.

| On | Fields | ADR |
| --- | --- | --- |
| any entry | `note` (key, title, type, kind, text or file, public, `known_by`, `verdicts`, `derived_from`), `at`, `about`, `visibility` | 0570, 0572 |
| an event | `event`: `dates`, `participants`, `causes`, `before`, `readings`, `learns` | 0570 |
| a location, a map, a social web | `location.part_of`, `map.places`, `social_web.members` | 0570 |
| a clock | `clock.reckonings` | 0570 |
| an edition, a chapter, a telling | `contents`, `text` or `file`, `scene_telling.viewpoint` | 0570 |
| a bare entry | `members` (beings), which makes it a group | 0574 |
| play | `character`, `item_instance`, `session`, and `[[campaign]]` | 0574 |

```toml
[[entry]]
slug = "mira-vance"
name = "Mira Vance"
kinds = ["being"]
description = "Runs the salt office."
at = "the-gull"

[[entry.note]]
key = "ledger"
title = "The ledger is false"
kind = "rumour"
file = "notes/mira-ledger.md"
known_by = ["harbour-watch", { slug = "clay-golem", confidence = 60 }]
```

### Files

A folder has `library.toml` (format, name, `requires`, `[system]`), any number of TOML files that each hold tables, and the texts
they name. The same entry may be a Markdown file instead, with its fields as front matter and its text as the body
([ADR 0571](../adr/0571-a-document-is-a-file-or-a-folder.md)).

### The batch runner

`lorenzo batch` sends a JSON Lines file of requests, one after another unless lines say they may go together, with the names of
earlier results usable in later lines, and a journal that lets a second run continue ([ADR 0575](../adr/0575-lorenzo-batch.md)). It
knows nothing about what a request means: it can't show a difference, and says so. It is for a surface the document does not have.

### Feedback and speed

- One bar counts rows and names the level, `Relationships 212 of 400 · 1,310 of 3,000 · 0:41`. With no animation, one plain line is
  written as each level ends.
- The first Ctrl-C lets the requests in flight finish, then prints what was and was not written; a second one stops at once.
- A run ends by reading back the rows it wrote and naming each difference.
- At most four requests run at once, as ADR 0497 says. More gained nothing on one API process.
- A run is held to a number of requests, not to a time: applying again reads and writes nothing, and a first apply sends entries with
  their values and notes through the bulk write. A test counts both.
- `--version`, `--help` and completion stay within ADR 0497's budget: the YAML reader and the document code load only when a file is
  read.

## Delivery

Each slice is one pull request with unit tests for its pure parts, end-to-end tests in `tests/e2e`, a test that nothing animates on a
pipe or with `--json`, and the README and JSON Schema of what it changes.

| Slice | What | ADR | Builds on |
| --- | --- | --- | --- |
| A1 | API: every create with an id replays it, a taken name is a 409, concurrent values on one entry work | 0577 | |
| A2 | API: the bulk write of entries with their notes | 0578 | A1 |
| W1 | The plan compares every field the document names; `--keep`; writes carry the version the plan read | 0573 | |
| W2 | Progress by rows, interruption, the read-back | 0576 | W1 |
| W3 | Format 3 with notes, keys, groups, knowers, verdicts, sources and `about`; `information create` goes | 0570, 0572, 0574 | W2 |
| W4 | Folders, and texts in files of their own | 0571 | W3 |
| W5 | Places: `at`, `part_of`, places on a map, members of a social web | 0570 | W4 |
| W6 | Events: dates, participants, causes, order, learning, readings, reckonings, visibility | 0570 | W4 |
| W7 | Writing: contents, chapters and tellings with their text | 0570 | W4 |
| W8 | `lorenzo export world`, and the round trip | 0570, 0571 | W5, W6, W7 |
| W9 | Markdown with front matter, read and written | 0571 | W8 |
| W10 | Play: characters, inventory items, campaigns, sessions; `being create` goes | 0574 | W8 |
| W11 | `lorenzo batch` | 0575 | W2 |
| W12 | The planner sends new entries through the bulk write | 0578 | A2, W3 |
| W13 | The guide, the walkthrough, and the world above applied again for a before and after | | all |

The first step is W1: it needs no API change and ends the case in which an edit is silently not applied. A1 can be built beside it.

## What the API does not have

Filed as issues, worked around until they are built. The work is tracked in issue #1669:

- The API document calls `If-Match` optional on writes that refuse without it: nine were tried, and the code has about forty such checks
  (issue #1666). The CLI always sends it on a change.
- An inventory item, a campaign and a verdict take no client id. The document finds the first two by slug and a verdict by its two
  notes, so a lost answer is settled by reading again. A group needs none: it is a
  bare entry, which `POST /entities` makes under an id (issue #1667).
- Participants, order, dates, learning and audiences have no read across a library, so a plan reads them once per event
  (issue #1668).
- The bulk write of vocabulary (issue #1272) stays its own work.

## Not in scope

A two-way sync of a folder (discussion #1303); a backup that loses nothing (discussion #1304); people, invites, rosters of accounts
and what happened during a session; map frames and axes, lived order, bylines, looks, slots, comments and reviews, which
`lorenzo batch` reaches; turning other Markdown dialects into LorenzoScript, which Writing's import does; native Windows.

## Open questions

1. **Entries that leave the files.** Proposed: the plan lists nothing about them and `--prune` never removes an entry of a world,
   because nothing tells an entry the files made from one made in an app. The alternative is to prune under a root the document names.
2. **Pictures.** Proposed: not in these slices. `lorenzo batch` can send one, and a `picture` field follows as its own slice.
3. **Links in bulk.** Participants and event order stay one request each, with a version. Proposed: measure after W13, and add a bulk
   route only if they then dominate.
4. **A changed slug.** The slug is the identity, so changing it in the files makes a second entry. Proposed: rename it in the library
   first. The alternative is a `was` field.

## Consequences

Easier: a world is files that can be reviewed, kept in git, applied, interrupted, applied again and checked; an edit in the files
always arrives or is named; a surface the document lacks is still scriptable and resumable.

Harder, and accepted: the document is the CLI's largest format and grows with the API; two ways to write the same entry (TOML and
Markdown) must give the same plan; edits made in the apps are overwritten unless exported first or kept with `--keep`; the batch runner
is a second tool with weaker guarantees.
