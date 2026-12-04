# 0540 - One undo history for the Writing page

Status: proposed, Phase 2 of [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) (persona finding D1, M7). **Reverses the RFC's decision 4** ("Ctrl+Z follows focus"); asked of the maintainer at the approval of the design.

## Context

RFC 0058 decision 4 had two parts:

- In a text block, Ctrl+Z is that block's own undo. Outside one, it undoes the last structural change.
- Every structural change shows a toast with Undo.

The reason given was that "one merged timeline would need an editor engine over all blocks". Maren, Kai and Rafael wanted one timeline; Ilse and Sanne wanted undo to follow focus.

In the first prototype, Rafael found the result confusing:

- Undo after typing silently dropped the typing.
- The oldest message's Undo reverted a newer change.

With [ADR 0538](0538-formatted-while-typing-markup-at-the-cursor.md), every block of the page is a field over its source string, edited by our own code. One history over the page then costs no editor engine: every edit is already a string edit with a before and an after.

## Decision

**One history for the page,** covering typing and structure in the order they happened.

- **Typing:** it is grouped into steps: a pause of 900ms, a new paragraph, formatting, or a move elsewhere ends a step.
- **Structure:** each structural change (move, nest, join, split, make a Chapter or a Scene, remove, replace all, choose an alternative, rename) is one step with a title ("Move “Taren”").
- **Ctrl+Z and Ctrl+Shift+Z** undo and redo it, from the text or from anywhere on the page. The palette's first entry is "Undo: <title>".

**Every step checks that it still applies** before it undoes anything:

- A typing step checks that the text is still as that step left it.
- A structural step checks its own result.

If a later change depends on it, Undo refuses in words, as an error toast: "Can’t undo this. It was changed since. The version from before is in History", with an "Open History" button. Nothing is silently skipped or dropped.

**The toast of a structural change carries Undo for that change only.** Only one message shows at a time.

**On the server,** a structural undo uses its operation's undo (ADR 0513 to 0518). With [ADR 0543](0543-structural-undo-refuses-only-when-its-own-text-changed.md), that undo refuses only when its own text changed, so the page's history and the server agree.

## Consequences

- Undo behaves one way everywhere, and every message's Undo means what it says.
- The history lives for the page's lifetime. Leaving the work ends it, and History (versions) is the record beyond it.
- In the second persona round, Rafael undid typing, a move and Make a Chapter in strict order, and Ilse's keyboard session undid rail and text steps with focus following each one. Neither found a step that undid the wrong thing.
- The RFC's decision 4 is replaced. If the maintainer prefers the RFC's rule, the prototype's history can be split by focus without changing the per-step checks.
