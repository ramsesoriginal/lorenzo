# 0567 - A comment sits on a passage

Status: accepted, 2026-12-14, with the maintainer's answers to its two questions (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S8, the next stack after alternatives ([ADR 0566](0566-a-slot-holds-alternatives-and-one-is-used.md)). It is C2 of WR12 in [the Writing design](../design/web/writing/README.md), answered yes on 2026-11-18. It replaces the review notes of [ADR 0343](0343-book-scoped-reviewers.md) with comments, and keeps that ADR's grants, its review read and its rules about what a reviewer can reach.

## Context

RFC 0058's row for S8:

> **Comments on a passage** for Authors and reviewers (WR12 C2, already wanted)

WR12 C2 says what is missing:

> Reviewers' notes belong to a Chapter or Scene; Authors cannot comment on their own text. Comments anchored to a passage, resolved or not, for Authors and reviewers; later, suggestions that an Author accepts. Needs a model for an anchor that survives editing.

Tobi, the player who writes, said it in the debate ([appendix](../rfcs/0058-appendix-the-debate.md), Round 2): "The GM writes 'your character couldn't know that' next to the line. I tap the comment and fix the text. That is the one review feature I need. It shows only when a comment exists. No reviewer roles and no review process."

What the model holds today:

- **Review notes** (ADR 0343): a reviewer with a grant on an Edition writes LorenzoScript notes on an entry of that Edition. Their audience is fixed: the note's author and the library's Authors. A reviewer edits their own notes only, and Authors read every note but cannot write one.
- **A block of text is a payload.** A part's manuscript is an Information whose text payloads are its blocks, in order. A passage with readers of its own (ADR 0546) is another Information of the same entry, with its own payloads. Every payload has a stable id, and the review read already gives a reviewer the ids of the text blocks it shows.
- **Editing changes a block's text, not its id,** except where a block is split, joined or moved to another part, which makes new payloads.

## Decision

### A comment is a thread on a passage

**A new tenant table, `writing_comment`, replaces `writing_review_note`.** One row is one message. A thread is its first message and the replies to it. A row holds:

- `id`, a client id, so that a retry makes nothing twice;
- `tenant_id`;
- `entry_id`: the part whose text the thread is on (a telling, a Scene, a Chapter, an Edition, a biography). Replies carry their thread's;
- `parent_id`: empty on a thread, the thread's id on a reply. A reply to a reply is a reply to the thread;
- `payload_id`: the block the thread is on, or empty for a thread on the whole part. On delete of the payload it is set to empty (`ON DELETE SET NULL (payload_id)`), so the thread falls back to the part;
- `quote`: the words that were selected, at most 500 characters, or empty for a thread on a whole block;
- `author_id`, `created_at`, `content` (LorenzoScript, at most 10,000 characters) and `version`, as a review note has them;
- `resolved_at` and `resolved_by`, on a thread only.

The table has row-level security with `FORCE`. Its keys include `tenant_id` (`db.same_tenant_fk`): to the entry, to the payload and to the thread. Removing the entry removes its threads. The table is operational, like the notes it replaces: it is excluded from copies, releases and repository updates in `copyable_tables.py`, and it is never exported.

**The anchor survives editing.** A thread knows its block and the words it was on. A page shows it on the first place in that block where the words still stand. When the words are gone, it shows at the start of the block and says "The text it was on has changed". When the block is gone, it shows on the part and says "The text it was on was removed". A thread is never lost because the text moved under it.

### Who comments, and who reads what

**Two kinds of people comment** (answer 1):

- **Those who may write the work**, the rule of [ADR 0566](0566-a-slot-holds-alternatives-and-one-is-used.md): the library's Authors, owners and orgas, and whoever made the work. They comment on any part of a work they may write, and read every thread on it.
- **Reviewers** with a grant on an Edition (ADR 0343). They comment on what the review read shows them, and read only the threads they started, with every reply in them, including those of the people who write the work. They never read another reviewer's thread, nor a thread that someone who writes the work started.

**Everyone else**, players and readers included, neither reads nor writes a comment. The routes answer them as if the part had no comments.

**What a comment is on, it must be able to read.** A thread on a passage with readers of its own (ADR 0546), or on an unused alternative (ADR 0566), is read only by people who read that text. A reviewer can't start one there, because the review read never shows it. When a reviewer's grant is revoked, they lose their threads with the rest of the review. Those who write the work keep them.

### Threads, replies, resolving

**A comment takes replies** (answer 2). Anyone who reads a thread may reply to it.

**A thread is resolved as a whole,** by those who may write the work or by the person who started it, and reopened by the same people. A resolved thread leaves the margin. It stays in the work's list of comments under "Resolved", and a reply reopens it.

**Each person changes only their own words.** The author of a message edits it, with its version in `If-Match`, as a review note is edited today. They delete it too. Deleting a thread's first message deletes the thread. Those who may write the work also delete any thread, to clear a work of comments, but never rewrite someone else's words.

### The routes

- **`GET /tenants/{t}/writing/entries/{id}/comments`** lists the threads the caller may read on the part and on every part it holds: the same tree the texts read covers ([ADR 0542](0542-one-read-for-an-outlines-texts.md)). Each comes with its replies, its authors' names, and whether it is resolved. It is one read for a page. With `?resolved=false` it leaves out resolved threads.
- **`PUT /tenants/{t}/writing/comments/{id}`** writes one message. A new id makes it (`201`). The same id and the same body again is a retry (`200`). Changed words on an existing message need its version in `If-Match`.
- **`PUT` and `DELETE /tenants/{t}/writing/comments/{id}/resolved`** resolve and reopen a thread.
- **`DELETE /tenants/{t}/writing/comments/{id}`** deletes a message, or a thread with its replies.

A reviewer calls the same routes. The API finds their grant from the part, the way the review read does (ADR 0343), and every call checks the grant and the current tree again. All responses are `Cache-Control: private, no-store`.

**The review notes are carried over.** The migration makes each `writing_review_note` a thread on the whole of its entry, with its author, its date, its text and its version, and drops the old table. The review read (`GET …/writing/reviews/{edition}`) stops returning `notes`, and the note route (`PUT …/reviews/{edition}/notes/{id}`) is removed. Both are listed as accepted breaking changes.

### In Writing

**The margin shows a comment only where one exists.** In the right gutter (ADR 0536), beside the block, a mark with the comment icon and, for more than one thread, the count. The words a thread is on are underlined with a dotted line in ink while its thread is open. Nothing is drawn where there are no comments.

**Starting one.**

- **Comment** in the formatting bar (M4), for the selected words. It was cut from the prototype until S8 (C7 in [the persona check](../design/web/writing/rework/persona-check.md)), and comes back with a label.
- **Comment** in the block's menu (M5), for the whole block.
- **Comment on this part** in "⋯", for a thread on the whole part.
- **Ctrl+Alt+M**, as in Word and Google Docs, from the selection or the block. It is listed in the shortcuts and in the palette.

**A thread opens as a card** beside its block on a wide screen, and as a sheet from the bottom on a phone. The card has:

- the quote;
- each message with its author and when it was written;
- a box to reply;
- Resolve, or Reopen;
- "⋯" with Edit and Delete, for one's own messages.

The card's box is the same LorenzoScript field as the rest of Writing, so a comment can link to an entry or a part.

**Comments** in "⋯" lists every thread of the work: open ones first, then "Resolved", each with its quote and part. Choosing one opens its part and its card.

**Read hides comments.** Read, print and every export show the work as readers get it. Only Write shows comments.

**The review page** (ADR 0343) shows a reviewer the same marks, card and Comment action on its read-only text, in place of the notes it has today.

### The stack

1. **C1, API:** the table, its migration with the notes carried over, its policy, the four routes, and the rules of who reads and writes what. Tests cover Authors, the maker of a work who is a player, a reviewer with a grant, a second reviewer, a revoked reviewer and a player; a payload that is removed; restricted passages and unused alternatives; and retries and stale edits.
2. **C2, Writing:** the marks, Comment in the bar, the block menu, "⋯" and the keys, the card and the sheet, replies, Resolve and Reopen, and the list of comments.
3. **C3, Writing:** the review page comments on passages in place of notes. An e2e signs in as an Author and as a reviewer and checks each sees what this ADR says.

## Not in scope

- **Suggestions that an Author accepts.** WR12 C2 names them as "later". They need a model of a proposed change, and get their own ADR.
- **Mentions and notifications.** Nobody is told of a new comment except by opening the work. The notifications of [ADR 0058](0058-notifications.md) can learn it later.
- **Comments in other apps.** The Sessions app, the bot and the command line don't show comments.
- **Comments for players.** A player who can read a work doesn't comment on it, by answer 1.

## Consequences

- A GM writes "your character couldn't know that" next to the line, and the player fixes the text and resolves it, with no review process.
- Authors can comment on their own work, which review notes never allowed.
- A reviewer keeps the privacy ADR 0343 gave them: no reviewer reads another's words.
- The review notes are gone as a separate thing. Every one is a thread now, on its part.
- A comment never leaves the library: copies, releases and exports carry none.

## The maintainer's answers (2026-12-14)

1. **Who comments and reads:** "Authors + reviewers; reviewers see own". Those who may write the work comment and read every thread. A reviewer comments and reads their own threads with their replies, and no other reviewer's. Review notes become comments on a whole part.
2. **Threads with replies,** resolved as a whole by an Author or the person who started it, and reopened. Resolved threads leave the margin and stay in a list.
