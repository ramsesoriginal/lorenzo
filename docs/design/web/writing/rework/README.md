# Writing, reworked: the prototype (RFC 0058, direction C, "the margin")

A clickable prototype of the reworked Writing app ([RFC 0058](../../../../rfcs/0058-the-writing-app-reworked.md)), built on the shell prototype in [`../../prototype`](../../prototype). It is a design artefact, not the app: all its data is made up ([`rw-data.js`](rw-data.js)), nothing is saved or sent, and server waits are faked.

## Run it

From the repository root:

```bash
python3 -m http.server 8731
```

Then open `http://localhost:8731/docs/design/web/writing/rework/index.html`. The "Prototype controls" bar at the top is not part of the design. It switches the width (430, 834, 1440), the theme, the work (a novel, a player's book, a newspaper, session prep), the formatting bar (Q7), whether later features (S3 to S10) are drawn, the save state and an empty account.

## Direction C, in one paragraph

One page per work. Write and Read are two states of that page (Ctrl+E); nothing reloads. On the left, a rail holds the outline, driven by keys (Alt with the arrows moves, nests and lifts out; Ctrl+J joins), by dragging, or by a row menu. The page has three columns: the left gutter holds the grip of the block you are writing in and its named style; the middle is the text, ink on paper, one 720px column; the right gutter holds marks: who can see a passage, alternatives, comments. One formatting bar appears over a selection (or stays docked; Q7 is still open). Structural changes happen in place, animated, with an Undo message; the ones the server decides show "pending" on the block. History, Compare, Find and the book's settings are places reached from the page, with a way back.

## What to try

| Screen            | How                                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Writing, Live     | Continue on Home opens Chapter 2. Click a paragraph: only that one shows its markup. Select words for the bar.                                                           |
| Outline           | Focus a row in the rail, then Alt+Up/Down/Left/Right or Ctrl+J. Or drag a row. Each change offers Undo.                                                                  |
| An entry card     | Click an underlined name in a paragraph you are not writing in.                                                                                                          |
| A context helper  | Ctrl+Alt+I opens Details: this text, who is on this page, count and goals. The word count in the status bar opens Count; "3 links here" lists the links to this chapter. |
| Comparing         | ⋯ then History and compare. In Session prep, the copy note on "The East Gate" compares two independent copies.                                                           |
| A GM-only passage | Work: Player's book. The passage stays in its chapter with a mark in the margin; Read shows it to you and drops it for "Mira's player" (Reading as).                     |
| The newspaper     | Work: Newspaper, then Read (Ctrl+E). Ctrl+Shift+F is Focus, for reading at the table.                                                                                    |
| Alternatives      | Work: Session prep. Ctrl+[ and Ctrl+] switch the chosen one.                                                                                                             |
| Phone             | Width 430: the bar docks above the keyboard, marks sit above their passage, the outline and details open as sheets.                                                      |

## What it fakes

- A paragraph stands for a text block. The real app has one manuscript per entry with many paragraphs per text block, edited by the LorenzoScript editor; this prototype only shows how the page behaves.
- The LorenzoScript here is a small subset: `[[Name]]`, `[[Name|words]]`, `**bold**`, `*italic*` and `^[footnotes]`.
- Waits are a fixed 650ms. Undo restores a snapshot rather than asking the server.
- Later features (restricted passages S3, named styles and looks S4, bylines S5, alternatives S7, comments S8, Reading as S10) are drawn ahead of their decisions so the margin is designed with room for them. "Later features: Hide" shows the page without them.

## Checked

Every screen at 1440, 834 and 430, light and dark, runs with no console errors and no axe-core violations (WCAG 2.1 AA rules). The six personas then used it hands-on: see the [persona check](persona-check.md) for their findings and what happens to each.
