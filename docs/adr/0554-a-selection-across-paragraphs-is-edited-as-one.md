# 0554 - A selection across paragraphs is edited as one

Status: accepted, 2026-12-11, at the maintainer's request. Amends the selection bullet of [ADR 0511](0511-the-semilive-lorenzoscript-editor.md); the rest of ADR 0511 and the formatted field of [ADR 0538](0538-formatted-while-typing-markup-at-the-cursor.md) stand.

## Context

ADR 0511 decided that a selection across paragraphs "snaps to whole paragraphs, copies their source, and typing over it does nothing". In use that reads as a broken editor:

- Words dragged over from one paragraph into the next can't be deleted or typed over, so the only way to remove them is block by block.
- Words selected in one paragraph that isn't the one being written can't be typed over either, and the selection bar doesn't come up for them, because the paragraph is drawn, not written in.
- A drag that starts in the paragraph being written stops at its edge, because that paragraph is the only one the browser lets the selection live in.

The rework prototype (`docs/design/web/writing/rework`) has every paragraph as its own editable field, so selected words there can always be typed over. The maintainer asked for the Writing editor to behave that way: select, then delete or type, as in any word processor.

## Decision

- **A selection on the drawn paragraphs is a range of the source.** Each end is mapped from the rendered text back to the source. The characters shown are found in the source in order, stepping over markup; footnote numbers and notes the renderer adds are left out. Inside the paragraph being written the field holds the source itself, so the place is exact. The original text area gets the range as its selection, so the app's selection bar, "This is…" and "Who can see this…" read it as they read a selection in the open paragraph.
- **Typing, Backspace, Delete, Enter, pasting and cutting act on all of it** as one edit of the text, one step of undo. Writing then goes on in the paragraph where the edit ended, with the caret there. Paragraphs taken out whole leave one blank line between what is left. Copying copies the source of the range. The toolbar's actions run on the range as on the whole text.
- **Words let go of in one paragraph that is not open open it**, with the same words selected, so the selection bar and every key work there as in the paragraph being written. This applies to paragraphs and headings; a list, table or code block keeps the selection on its drawn form and is edited by the rule above.
- **A drag that starts in the paragraph being written and goes on into another closes it**, and the selection goes on across the paragraphs from where the drag began.
- **Checked** in jsdom (the mapping, typing, deleting, Enter and a replacement across paragraphs, and a selection in formatted text) and by a Writing end-to-end test that drags across paragraphs, from the open one and within one, in Chromium.

## Consequences

- The mapping from drawn text to source is exact for text without markup and at the right word with it. A selection ending right beside markup can leave a mark's opening or closing markup on one side of the edit. The open paragraph then shows it, and undo takes the edit back.
- An edit that crosses the edge of a styled block (ADR 0553) can take one of its two lines with it, as deleting across a box's edge does in a word processor; the block's markup is then in the open paragraph to put right, or undo takes it back.
- The editor listens for keys, the clipboard and the mouse on the document while a selection is on it, and only for an event from inside the editor or from the page with nothing focused.
