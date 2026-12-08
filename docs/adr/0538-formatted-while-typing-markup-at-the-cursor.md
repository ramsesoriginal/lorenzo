# 0538 - Formatted while typing; markup only at the cursor

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058, persona finding C1, answered by the maintainer on 2026-12-04:

> b if it can be done without too much overhead – if we can still keep it minimal, responsive, accessible, fast, smooth. If that's not possible, we'll go with a.

It can, so the answer is (b). Changes [ADR 0511](0511-the-semilive-lorenzoscript-editor.md) (the semilive editor) and adds to [ADR 0509](0509-lorenzoscript-block-ranges.md) (block ranges).

## Context

The semilive editor (ADR 0511) shows every paragraph formatted and turns the paragraph being written into a text area holding its source. The personas split on this:

- **Maren (Word only)** cannot accept `**` and `[[ ]]` appearing as she types. Bold does not look bold until she leaves the paragraph.
- **Ilse (LaTeX)** wants to see the source.

The maintainer chose the middle answer, as in Obsidian's live preview and Typora: text stays formatted while you type, and a mark's markup shows only while the cursor touches that mark. That is acceptable only if it stays minimal, fast and accessible, and if it never changes a character of what was typed. ADR 0511's rules still hold: no editor engine and no new dependency, in our own code.

The prototype ([docs/design/web/writing/rework](../design/web/writing/rework/README.md)) builds it in plain JavaScript over `contenteditable`, and was tested at 430, 834 and 1440.

## Decision

**The model is the source string.** The field shows a projection of it in which every source character is present in the page:

- Markup sits in its own spans next to the words it marks, and CSS hides it unless its mark is open.
- A mark is open while the caret or the selection touches it, bounds included.
- Opening and closing a mark changes only an attribute, never the text, so the caret does not jump.

**Every edit goes through the string:**

- **Typing and editing:** `beforeinput` is handled with `preventDefault`. The edit is applied to the source at the source offsets of the selection, and the field is drawn again with the caret placed. This covers typing, deleting, paste (as plain text, or through the existing paste-from-Word, ADR 0512), line breaks, Enter (a new paragraph) and the browser's own bold, italic, undo and redo.
- **IME composition:** it is left to the browser. The field is reconciled from its text on `compositionend`.
- **Copy and cut:** they put the source slice on the clipboard, so markup is never lost.
- **Moving the caret:** the left and right arrows step through hidden markup as one step, opening the mark they enter. Up and down at the first or last line move to the next block.

**`@lorenzo/lorenzoscript` gains one additive export:** `inlineRanges(source)`. It returns the inline marks of a block (strong, emphasis, link, footnote, and later the rest of the inline grammar), each with:

- its source range;
- the ranges of its opening and closing markup;
- its children.

It comes from the parser's own rules, like `blockRanges` (ADR 0509), so the field never parses LorenzoScript a second way.

**The semilive editor gains the formatted field** as its default surface for prose blocks. Blocks the field does not draw (tables, code, maths) open as source, as now.

**A test proves byte preservation.** For a corpus of sources and edit scripts, the stored text after editing in the formatted field equals the text after the same edits in the text area, byte for byte. This extends M9's test.

**The source paragraph stays, as a preference:** ⋯ then "Show markup in the paragraph you write in". It is remembered per browser. Ctrl+/ still shows the whole source.

**Accessibility:**

- The field is a `contenteditable` with `role="textbox"` and `aria-multiline`.
- Hidden markup is `display: none`, so a screen reader reads the words, not the asterisks.
- An open mark's markup is read, as it is shown.
- Footnote bodies are hidden until opened, and their number is read.

## Not in scope

Tables, code and maths in the formatted field: they keep opening as source. Spell-check language and autocorrect stay the browser's.

## Consequences

- Maren never sees markup she did not touch, and Ilse sees it exactly where she works, or everywhere with the preference.
- The editor owns its input handling, which is more code than a text area. In return, the risk of losing a character sits in one tested place: the string edit.
- `beforeinput` and `getTargetRanges` need current browsers, which the shell already requires. A browser without them falls back to the source paragraph.
