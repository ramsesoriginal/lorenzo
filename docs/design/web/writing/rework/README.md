# Writing, reworked: the prototype (RFC 0058, direction C, "the margin")

A clickable prototype of the reworked Writing app ([RFC 0058](../../../../rfcs/0058-the-writing-app-reworked.md)), built on the shell prototype in [`../../prototype`](../../prototype). It is a design artefact, not the app. All its data is made up ([`rw-data.js`](rw-data.js)), nothing is saved or sent, and server waits are faked.

## Run it

From the repository root:

```bash
python3 -m http.server 8731
```

Then open `http://localhost:8731/docs/design/web/writing/rework/index.html`. The "Prototype controls" bar at the top is not part of the design. It switches:

- the width (430, 834 or 1440) and the theme;
- the work: a novel, a player's book, a newspaper, or session prep;
- whether later features (S3 to S10) are drawn;
- the save state;
- an empty account.

## Direction C, in one paragraph

Each work has one page. Write and Read are two states of that page (Ctrl+E), and nothing reloads.

- **The outline rail** sits on the left. You can drive it with keys (Alt with the arrows moves, nests and lifts out; Ctrl+J joins), by dragging, or from a row's menu.
- **The page has three columns.** The left gutter holds the grip of the block you are writing in. The middle is the text, ink on paper, in one 720px column. The right gutter holds marks: who can see a passage, alternatives, comments.
- **Formatting:** text stays formatted while you type. A mark's markup (`**`, `[[ ]]`, `^[ ]`) shows only while the cursor touches it, and every character is saved exactly as typed. When you select words, one formatting bar appears above or below them, on whichever side covers fewer lines.
- **Structural changes** happen in place, animated, with an Undo message. Changes the server has to decide show "pending" on the block.
- **Places:** History, Compare, Find and the book's settings are reached from the page, and the head's back arrow returns to it.

## What to try

| Screen            | How                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Writing           | Continue on Home opens Chapter 2. Type: bold stays bold. Arrow onto a link or a footnote and its markup appears; leave it and it folds away. Select words for the bar.         |
| Keys              | Ctrl+B, Ctrl+I, Ctrl+K (This is…), Ctrl+Alt+F (footnote), Ctrl+Alt+0–3 (paragraph and headings), Alt+F10 (into the bar), Shift+F10 (the block menu), Alt+↑/↓ (move the block). |
| Undo              | Ctrl+Z undoes typing and structure, step by step, and focus comes back to where it was. An older message's Undo refuses in words if a later change depends on it.              |
| Outline           | Focus a row in the rail, then Alt+Up/Down/Left/Right or Ctrl+J. Or drag a row. Each change offers Undo.                                                                        |
| An entry card     | Click an underlined name, or put the cursor in it and press Alt+Enter.                                                                                                         |
| A context helper  | Ctrl+Alt+I opens Details. The word count in the status bar opens Count, and "3 links here" lists the links to this chapter.                                                    |
| History and Find  | ⋯ then History and compare: pick any two versions, then select words in the older one and restore them. Ctrl+F finds in the whole work, footnotes included; Ctrl+H replaces.   |
| A GM-only passage | Work: Player's book. The passage stays in its chapter with a mark in the margin. Reading as Mira shows Mira's passage and leaves out the GM's.                                 |
| The newspaper     | Work: Newspaper. Each piece has a byline, a slot on the page (Lead, Column, Box, Full width) and a style. The issue's page holds its number and in-world date. Then Read.      |
| A new issue       | In the rail, the issue's ⋯ then "New issue from this one". The masthead is shared, the pieces are copied, and the new issue asks for its date.                                 |
| Alternatives      | Work: Session prep. The arrows browse; "Use this one" chooses. The author sees the same slot in Read.                                                                          |
| Copies of a Scene | Work: Session prep, then the copy note on "The East Gate": every copy, who can read it, any two side by side.                                                                  |
| A bad day         | Save: Conflict shows a strip with "Compare and choose". Save: On this device says what is kept.                                                                                |
| Phone             | Width 430: the bar docks above the keyboard and starts with "Paragraph" (the block menu). The outline and Details open as sheets.                                              |

The ⋯ menu's "Show markup in the paragraph you write in" turns on the other way of writing: the paragraph you are in shows its full source.

## What it fakes

- **Text blocks:** a paragraph stands for a text block. The real app has one manuscript per entry, with many paragraphs per text block, edited by the LorenzoScript editor. This prototype only shows how the page behaves.
- **LorenzoScript:** only a small subset is supported: `[[Name]]`, `[[Name|words]]`, `**bold**`, `*italic*` and `^[footnotes]`.
- **Formatted typing:** the field keeps the source string and draws it formatted. Every source character stays in the page, and markup is hidden by CSS unless the cursor touches its mark. The real editor needs inline source positions from `@lorenzo/lorenzoscript`, which it does not export yet.
- **Waits** are a fixed 650ms. Undo restores the state from before, rather than asking the server.
- **Later features** are drawn ahead of their decisions, so the margin is designed with room for them: restricted passages (S3), named styles and looks (S4), bylines (S5), alternatives (S7), comments (S8) and Reading as (S10). "Later features: Hide" shows the page without them.

## Checked

**The test runs:**

- Every screen was checked at 1440, 834 and 430, in light and dark. None has console errors.
- None has axe-core violations (WCAG 2.1 AA rules), apart from one moderate best-practice item. While the outline or Details is open as a sheet at 834, the page behind it is inert, so axe finds no level-one heading. This is deliberate: the sheet is modal.
- A scripted run of 34 checks passes. It covers the keyboard path, focus after every action, undo and Find.

**Persona checks:** the six personas used the prototype hands-on. Their findings, what happened to each, and the second round are in the [persona check](persona-check.md). After round 2 all six would switch; the blockers they still found are fixed, and what is left for later is listed there with where it goes.
