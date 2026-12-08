# 0543 - A structural undo refuses only when its own text changed

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058 S2 (Q4, answered by the maintainer on 2026-12-04: "undo that refuses only when the content changed"), to come before the slice that offers several structural undos. Changes the precondition of [ADR 0513](0513-undo-a-manuscript-split.md), [0515](0515-undo-a-chapter-extraction.md), [0517](0517-undo-a-scene-extraction.md) and [0518](0518-undo-a-join.md).

## Context

Each structural undo takes `If-Match` with the entry's version as the caller last read it. It answers 412 "if the entry changed since, which includes any later edit".

On the reworked page ([ADR 0540](0540-one-undo-history-for-the-writing-page.md)), a person splits a paragraph, types in another paragraph of the same chapter, then undoes the split. The server refuses, though nothing the split made has changed. Several structural undos in a row fail in the same way, because each one changes the version the next one was given.

## Decision

**Each receipt also keeps what its operation produced:**

- a digest of the content of each payload the operation made or changed;
- the placements it made.

A split keeps both texts. An extraction keeps the moved payloads and the new part's placement. A join keeps the joined text.

**The undo checks those, not the entry's version:**

- It goes ahead when every payload in the receipt still has the content digest it recorded, and every placement is where the operation left it.
- It answers 412, in words naming what changed ("The second text was edited since the split"), when any of them differs.
- Edits to other texts of the same entry, or to other entries, no longer block it.

**`If-Match` becomes optional on these undos.** When it is given and still matches, the undo goes ahead without the content check, as before.

**Unchanged:**

- the 409 for texts that no longer follow one another;
- once only (the receipt goes with the undo);
- the author-only rule.

**The answer carries the entry's new version,** so the page's later saves and undos use it.

**Existing receipts,** written before this change, have no digests. For them the old version check applies, so nothing is undone on weaker evidence than before.

## Consequences

- Undo works step by step after typing elsewhere, as the page's history expects.
- A receipt grows by one digest per payload. Receipts are private and already short-lived in use.
- The four operations' tests gain a case each: an edit elsewhere in the entry, after which the undo succeeds; and an edit to the operation's own text, after which it refuses with 412.
