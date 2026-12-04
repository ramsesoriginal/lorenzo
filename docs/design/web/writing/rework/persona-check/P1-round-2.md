# P1 Maren, round 2 (salt, 1440 and 834)

## Verdict

Yes, I would now start my book here: the first-page trap is gone, bold and italic look like bold and italic, and the "This is..." link does what it says. What still stops me is that I cannot open a character card by clicking a name (only by a key combination I would never find), and brackets still appear round a name when I click it.

## Walkthrough

1. **New account.** Home now has a real picture (a sleeping cat on a map, r2-1-new.png) above "Begin with a sentence" and one "Write a book" button. One click opens the book with the caret already in the page: I typed a sentence, Enter, a second paragraph, no stray shortcuts (r2-1-typed.png). Next to the title there is a dashed "Name it" button; I clicked it, typed "The Salt Road", Enter, and the title changed. The count says 12 words and the left list says "Chapter 1".
2. **Tuesday.** "Continue" on Home goes straight to Chapter 2 with the caret already in the first paragraph; I typed and the words landed there (r2-2-typing.png). Short path, and I did not have to click first.
3. **Format.** Double-clicking a word in a paragraph I had not touched selected it at the first try, and the bar appeared (r2-3-sel.png: Text, B, I, x2, "This is...", "Who can see..."). Ctrl+B then Ctrl+I on the same word: it became bold italic and stayed selected, no stray words, no asterisks on screen (r2-3-bi.png). Click away and it is plain bold italic. With no selection, Ctrl+B and typing "hello" gave bold "hello", as Word does. Asterisks and brackets show only when my cursor is in or touches the thing: clicking "Wren" shows `[[Wren]]` (r2-3-wren.png) and clicking inside the bold word shows `**`. Ctrl+Z after that bold-with-no-selection left `****` in the middle of "weather" (r2-4-card.png shows it). The bar still sits over the line above the selection (r2-3-sel.png).
4. **Taren's eyes.** Clicking "Taren Holt" with the mouse showed `[[Taren Holt]]` and no card (tried 3 clicks, several words, in a fresh paragraph too). Alt+Enter with the cursor in the name opens it: "Eyes: grey", "Named 7 times", "Open in Beings" (r2-4-card2.png). The card sits under the line but hides the paragraph below. "This is..." on the selected word "waiting" opened "Link "waiting"" with "Search people, places and things", and the list says Being, Place, Group. I chose Wren: the word itself became the link, toast "“waiting” is Wren. Your words stay as you wrote them." with Undo; Ctrl+Z reverted it (r2-4-linked.png).
5. **Reorder.** Dragging "The guild hall" over "Grey water" moved it and renumbered, toast "Moved “The guild hall”" with Undo; Ctrl+Z put it back. Alt+Up on the focused row did the same and undid the same way (r2-5-key.png). Safe.
6. **Count.** The "106 words" at the bottom looks like a button now, with a small icon. It opens a Details pane with "Count and goals": this page, whole book, goal 1,500, "Start a session goal", "Timer", and a plain line saying they are kept in this browser tab.
7. **Save.** `local`: "Kept on this device" at the bottom and a strip "Not connected. What you write is kept on this device and sent when you are back online." `conflict`: a hatched red strip "“Taren” was changed on another device while you wrote here. Your text stays on this page; nothing is saved until you choose." with a "Compare and choose" button, and "Not saved: changed on another device" at the bottom (r2-7-conflict.png). Both tell me what is true and what to do. I did not follow "Compare and choose" through.
8. **Contents, print, reader.** The "..." menu now has "Contents and numbering...", "Print... Ctrl P", "Export...", "Look...", "Share “The Salt Road”...", plus "Show the source" and "Show markup in the paragraph you write in" (r2-8-more.png). Ctrl+E shows the whole book as numbered chapters. The block menu (grip) is grouped as Move / Make / Readers and versions and fits the window (bottom 567 of 900, and of 700). Words I still do not know: Look, Style, Show the source, "Add an alternative", Told by, Check names, Beings, Edition.
9. **834.** Same page; the Outline moves behind a button, the bar appears over the selection and covers the line above (r2-9-sel.png). Bold applied. Fine to write on.

## Findings

| #   | Screen         | What happens                                                                                                                          | What you expected                                          | Severity | RFC item    | Tested/inferred    |
| --- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------- | ----------- | ------------------ |
| 1   | Writing, names | Clicking a linked name with the mouse shows `[[Name]]` and never opens the entry card; only Alt+Enter does                            | A click shows the card; no brackets                        | major    | M11, M9, B5 | Tested             |
| 2   | Writing        | Ctrl+Z after Ctrl+B with no selection leaves `****` inside the word                                                                   | Undo removes the marks                                     | minor    | M8          | Tested             |
| 3   | Writing        | Brackets and asterisks still appear while the cursor touches a name or bold word, and the line shifts                                 | Accepted by the maintainer; only a Word user's first scare | polish   | Answer 1    | Tested             |
| 4   | Bar            | Covers the line above; B, I, x2 are icons only                                                                                        | Bar beside or below; labels                                | minor    | M4, C6      | Tested             |
| 5   | Entry card     | Placed under the name, hides the next paragraph                                                                                       | Beside the text                                            | polish   | M11         | Tested (Alt+Enter) |
| 6   | Menus          | "Look", "Style", "Add an alternative", "Make a Scene, to use elsewhere", "Readers and versions", "Show the source" mean nothing to me | One plain line each                                        | minor    | M20         | Tested             |
| 7   | Reorder toast  | Says "Moved", not that my text is untouched                                                                                           | One reassuring line                                        | polish   | M6          | Tested             |

## Round 1 findings, rechecked

| #   | Finding                                                                                       | Now (fixed / partly / still there)                                                                                | Tested or inferred        |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 1   | New book: no caret, typing triggers shell shortcuts, click does nothing                       | fixed                                                                                                             | Tested                    |
| 2   | Empty dashed box picture on new Home                                                          | fixed (cat picture)                                                                                               | Tested                    |
| 3   | `[[ ]]`, `**`, `*` appear in the paragraph I am in; bold/italic not shown until I click away  | partly: B and I show at once, markup only shows where the cursor touches; `[[ ]]` still shows when I click a name | Tested                    |
| 4   | Ctrl+B then Ctrl+I loses the selection and pastes a stray word                                | fixed                                                                                                             | Tested                    |
| 5   | Double-click in an untouched paragraph selects nothing, line jumps                            | fixed (selected at first try)                                                                                     | Tested                    |
| 6   | "This is..." links at the end of the paragraph, wrong word, toast lies                        | fixed                                                                                                             | Tested                    |
| 7   | Save states small, not clickable, "autosave stopped" frightening                              | fixed (plain strips, what to do, Compare and choose)                                                              | Tested                    |
| 8   | Block menu runs off the window                                                                | fixed                                                                                                             | Tested (900 and 700 high) |
| 9   | Bar covers the line above; icon-only buttons                                                  | still there                                                                                                       | Tested                    |
| 10  | Jargon words (Edition, Scene, Look, Style, Alternative, Source, Told by, Check names, Beings) | partly: "Make a Scene, to use elsewhere" and "Readers and versions" explain themselves; the rest are unchanged    | Tested                    |
| 11  | Count not recognisable as clickable                                                           | fixed (button look, icon)                                                                                         | Tested                    |
| 12  | "Untitled book", no way to rename                                                             | fixed ("Name it", works)                                                                                          | Tested                    |
| 13  | Home shows works that are not mine first                                                      | not rechecked (I went straight through Continue)                                                                  | Inferred                  |
| 14  | Entry card covers text under it                                                               | still there (and the click that opens it is broken, #1)                                                           | Tested                    |
| 15  | No word "Contents" or "Print" in the menu                                                     | fixed ("Contents and numbering...", "Print...")                                                                   | Tested                    |
| -   | Caret not put back where I stopped on Continue (round 1, walkthrough 2)                       | fixed (caret in the chapter)                                                                                      | Tested                    |

## What works (do not lose)

- Continue on Home, caret ready in the chapter; "Write a book" with the caret ready.
- Bold and italic shown as bold and italic at once; Ctrl+B/Ctrl+I together on one word.
- "This is..." with a plain list and the "Your words stay as you wrote them" toast with Undo.
- Drag, Alt+Up/Down and Ctrl+Z for the outline.
- Save strips that say what happens next.
- Read (Ctrl+E), Print and Contents named in the menu, count and goals in one pane.

## One thing to change first

Make a click on a name open its card (and not show `[[ ]]`), and say how to get it by keyboard too; checking a character's eyes without leaving the page is the thing I would use every day.
