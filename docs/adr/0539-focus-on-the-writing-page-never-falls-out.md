# 0539 - Focus on the Writing page never falls out

Status: accepted, 2026-12-07, with the maintainer's approval of the design. Phase 2 of [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) (persona findings B1, B3 and B10, and M8's "a keyboard path for everything"). Part of the design of [ADR 0536](0536-the-writing-page-the-margin.md).

## Context

In the first prototype, focus dropped to `body` after Ctrl+Z, Ctrl+E, Ctrl+/, Ctrl+P, closing Details, opening History and choosing a version. A page that redraws in place loses focus whenever it replaces the element that had it. That breaks Ilse's keyboard-only session and every screen reader.

## Decision

**Every action says where focus goes,** and the page keeps a description of the last focused place, not a reference to an element:

- a text block, with its selection in source offsets;
- an outline row;
- a keyed control (`data-fk`);
- the title.

After any redraw, the description is found again.

**The rules:**

- **Back to where it was.** A menu, dialog, sheet, card or place gives focus back to where it came from when it closes. If that place is gone (a removed block, for example), focus goes to its neighbour.
- **Into the result.** A structural change puts focus in its result, with the caret kept:
  - a moved block keeps its caret, so Alt+↑ repeats;
  - a split puts the caret at the start of the second text;
  - a new paragraph gets the caret at once, so fast typing after Enter is never lost.
- **Undo returns focus** to where the undone change happened, with the selection it had.
- **Write and Read keep your place.** Switching (Ctrl+E) keeps the passage in view and focused.
- **A place's title** takes focus when the place opens, and the head's back arrow returns to the page.
- **The safety net.** If focus still falls to the page or `body`, with no pointer down, it goes back to the last known place.

**Ordering:**

- A restore that an action asks for wins over the safety net. The safety net never moves focus while a restore is pending.
- A synchronous action (Enter, a silent op) restores at once, so keys typed in the same frame land in the right place.

**Focus is visible everywhere but in the text you write in:**

- The writing paragraph shows no box; the caret and the grip mark it.
- In Read, a focused paragraph shows a bar in the margin.
- Every control uses the shell's focus ring.

## Consequences

- The keyboard path is complete. A scripted check of 34 steps (keys, menus, dialogs, places, undo) found focus where it belonged after each one.
- Every new action in Phase 3 declares where focus goes, and its slice's tests check it.
