# 0537 - The formatting bar appears on selection

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058 Q7, answered by the maintainer on 2026-12-04 ("When you select"). Part of the design of [ADR 0536](0536-the-writing-page-the-margin.md).

## Context

RFC 0058 M4 asks for one formatting bar for the page instead of a toolbar for each block. It left open whether, on a desktop, the bar appears over a selection or stays docked under the head (Q7). The prototype offered both. The maintainer chose "when you select".

## Decision

**On a desktop, the bar appears when words are selected,** and goes when the selection collapses.

- **Placement:** it sits above or below the selection, on whichever side covers fewer lines of text, and never under the page head.
- **Contents, in order:** Text ▾ (Paragraph, Heading 1 to 3, Quote), Bold, Italic, Footnote, then "This is…". The last button reads "This is <name>" when the selected words match an entry. "Who can see…" (from S3) follows.
- **No Comment button until S8.**

**On a phone, the bar is docked above the keyboard while a paragraph is being written.** It sits on the visual viewport, and toasts move above it. Its first button is "Paragraph", which opens the block menu (there is no grip on a phone).

**The keyboard reaches everything on the bar:**

- **Into the bar:** Alt+F10 moves focus into it. Arrows move between its buttons (roving focus), and Esc returns to the text with the selection kept.
- **Its own keys:** every button has one (Ctrl+B, Ctrl+I, Ctrl+Alt+F, Ctrl+K, Ctrl+Alt+0 to 3). The bar's tooltip and accessible name start with the button's visible words and end with the key.

**A setting can turn the bar off,** for people who format by key alone.

## Consequences

- The page has no toolbar row, and nothing shows while you type.
- A selection-following bar needs care for covering text. The "fewer lines" rule was tested at 430, 834 and 1440. When both sides cover the same number of lines, it still covers one line of a dense paragraph, which was accepted.
