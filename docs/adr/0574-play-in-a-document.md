# 0574 - Play in a document

Status: accepted (2026-12-15), decided with the maintainer, not built. Slice W10 of [RFC 0060](../rfcs/0060-a-world-from-files.md); groups come with knowers in W3. Replaces "Play is not library content" in the addendum of [ADR 0498](0498-the-library-document.md), which recorded [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md)'s client sweep.

## Context

The document left play out altogether: a Session, an inventory item, a Character and a Feature instance are never in one. But a prepared world has characters, things in chests and a session to come, and the API already lets a repository hold and copy all of it except campaigns and sessions (`copyable_tables.py`). A group, which a secret may be known to, could not be written either, though it is nothing but an entry with members.

## Decision

- **A document may hold play**, in format 3:
  - `members` on an entry: the beings of a group. A group is a bare entry (`kinds = []`), and this is all that makes it one;
  - `character = {}` on a being: it is a character, with no player;
  - `item_instance` on an entry of that kind: `of` (the item), `in` (a container), `quantity`, `owner`, `active`;
  - `[[campaign]]`: `slug`, `name`, `description`, `game_system`, `system`, `secret`;
  - `session` on an entry of that kind: `campaign`, `real_date`, `starts` (a date in a calendar) and `scenes`, its scenes in order.
- **Accounts are never in a document.** No player, GM, member, invite or roster: those are people, someone else may apply the same file elsewhere, and adding a person is their decision or an administrator's. A character is given to a player in the app or with `lorenzo character`.
- **Only what is prepared.** What happened during a session (what was presented, to whom, personal notes) is not written or exported.
- **A repository takes everything but campaigns and sessions.** The API refuses a campaign there and a session needs one, so the plan names those rows before anything is written. They can stand in a file of their own, outside the folder a repository takes.
- **Each play row has a slug**, though the API does not ask for one, because it is found by it.
- **`export world` leaves play out unless `--play` is given**, except groups, which are always written because notes name them. It says what it left out, and how many characters have players it did not write. A Feature instance stays out: it is granted, not authored ([ADR 0456](0456-the-grants-read-apply-picks-and-revocation.md)).
- **A thing in a container is written after the container.** A capacity the API refuses is reported with the row; the document does not override it.

## Consequences

- A group can know a secret in the same file that states it, in a library and in a repository.
- A document with a campaign or a session is for a library only. The plan says so at once.
- Exporting a library's play writes the state of its inventories, so applying it later moves things back to where the files say. That is why it has to be asked for.
