# 0569 - Read as asks the API what a reader gets

Status: accepted, 2026-12-14, with the maintainer's answer to its question (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S10, the last of its Should stacks, after cross-references ([ADR 0568](0568-a-cross-reference-names-a-part-by-identity.md)). The RFC asks for "an API read". It adds a parameter to the reads Read already makes, and a menu to Read.

## Context

RFC 0058's row for S10:

> **Read as…**: what a given account would read in this work, answered by the API

Two DMs asked for it in the debate ([appendix](../rfcs/0058-appendix-the-debate.md)). Sanne, Round 1: "a 'read as player X' preview before I print". Rafael, Round 1: "I want a 'Read as…' toggle in Read: pick a player or character and see exactly what they'd get, with gaps shown as gaps." And in Round 2 he set the condition: "The API decides every permission. A client-side guess that's wrong is worse than nothing, because it gives me false confidence. So either the API answers 'what can this account read in this Edition' … or there's no preview at all." In Round 3 he kept it: "Read-as comes from the API or doesn't exist."

What there is today:

- **Who reads a work** is its top entry's audience: everyone in the library, or GMs and Authors only, or some players and entries (characters, groups). Share names them in words ([ADR 0536](0536-the-writing-page-the-margin.md), `readersInWords`).
- **Passages narrow it** ([ADR 0546](0546-a-restricted-passage-is-a-text-of-its-own-in-its-place.md)), and so do parts with audiences of their own and unused alternatives ([ADR 0566](0566-a-slot-holds-alternatives-and-one-is-used.md)).
- **One gate decides** what a person reads: `resolve_information_visibility` for an account, used by every read. It is plain Python over sets the API resolves for the account (its players, their characters, their groups, its role).
- **Read makes two reads:** the outline (`GET …/writing/entries/{id}`) and its texts ([ADR 0542](0542-one-read-for-an-outlines-texts.md)), from which Writing also counts words.

## Decision

### The API answers for a reader

**The outline and texts reads take `as`,** one of the work's readers:

- `as=player:{id}`: a player;
- `as=entry:{id}`: a character or a group;
- `as=everyone`: any member of the library, for a work shared with everyone.

**The answer is what that reader gets, worked out by the same gate**, built for them instead of the caller:

- **A player** reads as their account reads, with the visibility the API resolves when that account signs in. A player without an account reads through their player row and their characters, which is what an account holding only that player would get.
- **A character** reads what is open to it: what is public, and what names it or one of its groups.
- **A group** reads "what all of them can read" (answer 1): what names the group itself, or what every member of the group reads.
- **Everyone** reads what is public in the library, and nothing that names a particular reader.

**It never shows more than the caller reads.** The answer is what both the reader and the caller read. A reader never gets an administrator's tier this way, nor an Author's.

**Who may ask:** only those who may write the work (ADR 0566). For anyone else, `as` is refused with `403`.

**Which readers:** only those Share names for the work. A player or an entry that the top entry's audience doesn't name is refused with `422` ("Read it as one of the work's readers"), and so is `everyone` for a work that isn't shared with everyone. `GET …/writing/entries/{id}/readers` lists the readers that `as` takes, with their names and, for a group, its members.

**The answers are the caller's alone.** `Cache-Control: private, no-store`, as for every Writing read, and Writing keys its cache by the reader as well as by the part, so a reader's copy and the writer's never mix.

Nothing is written, and no table is added.

### In Writing

**"Reading as" sits in Read's head,** beside Share, as the prototype draws it. It is there only when the work has readers beyond GMs and Authors. Its menu:

- "You, the author: every passage", checked by default;
- each player and character Share names;
- each group, as "{name}: what all of them can read";
- "Everyone in this library", for a work shared with everyone.

**Reading as someone shows what they get,** from the API's answer:

- **Gaps are shown as gaps.** Where the writer's copy has a passage or a part that the reader's doesn't, a quiet line says "Not in {name}'s copy". The writer sees where they are, and the reader's copy is what the API says.
- **Numbers and Contents** are the reader's, since they come from the reader's own tree (ADR 0380).
- **The count** in the status bar says "{n} words as {name} reads it", as the prototype has it.
- **Focus** shows a chip, "Reading as {name}".
- **Print prints what is shown,** so a DM can print a player's copy. The gap lines are not printed.

**It ends with Read.** Going back to Write, or opening another work, reads as you again. The choice isn't saved.

**A failed answer shows nothing.** If the API refuses or fails, Read says "Couldn't read it as {name}" and shows the writer's copy again, never a guess.

### The stack

1. **R1, API:** `as` on the two reads, the readers list, the gate built for a player, a character, a group and everyone, and the refusals. Tests compare each reader's answer with what the same reader's own sign-in reads, over audiences, passages, parts with audiences of their own, unused alternatives and hidden entries.
2. **R2, Writing:** the menu, the reader's copy with its gaps, numbers, count, chip and print. An e2e reads a work as a player and checks the page against what that player's own sign-in shows.

## Not in scope

- **Export as a reader.** Print covers the case the debate named. A Word or Markdown export as a reader can use the same parameter later.
- **Read as someone who isn't a reader of the work.** Share decides who reads, and Read as shows only those it names (answer 1).
- **Write as a reader.** Write always shows everything the writer may write.

## Consequences

- A DM sees exactly what a player gets before handing a work out, answered by the API that will give it to them. Nothing is guessed in the browser.
- No new rule of visibility is written. The gate that decides for the reader when they sign in decides here.
- A writer who isn't an administrator still sees no more than they read themselves.

## The maintainer's answer (2026-12-14)

1. **Who the author reads as:** "Each reader Share names": each player and character the work is shared with, and a group as "what all of them can read", as in the prototype. It is offered to anyone who may write the work, and it never shows more than the author can read.
