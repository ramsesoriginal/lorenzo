# P3 Tobi, round 2 report

## Verdict

Yes, I would write my treatise here now. The phone blockers from this morning are gone (Read switch, footnote, bigger targets, a picker that shows who sees what). What would still make me hesitate is that the book is a book of text only: no picture on the title page, no map, no page numbers I can see before printing.

## Walkthrough (430 phone with touch, 1440 laptop)

1. **Write at 430.** Opened "Of their names", tapped the end of the last paragraph, pressed Enter and typed. The docked bar (Paragraph, H, B, I, x², This is…, lock) is always there, every button 44px (r2/a1.png, r2/b3.png). Footnote: the x² button (label "Footnote, Ctrl Alt F") puts `^[ ]` into the text with the cursor inside; I typed the note and it showed as a bracketed note (r2/b3.png). It works, but I would never guess that "x²" means footnote.
2. **Look.** ⋯ then "Look…" opens a sheet with six looks, each with a small picture and one sentence (r2/d1_look.png). Book and Tome now clearly differ: Book has a title page, centred headings and a drop capital; Tome has small capitals, ruled headings with a little ornament and notes in the margin. Light and dark both read well (r2/e_Book_dark_top.png, r2/e_Tome_light_top.png, r2/o1_1440_read.png). A toast says "Look: Tome. Read and print show it" with Undo. It feels like an old book at last, for text. Still missing: a picture on the title page (Add has "Picture…", but nothing in the look frames it), a map, page numbers or a contents page in Read.
3. **GM only.** The grey "GM only" chip above the passage is tappable (44px) and opens "Who can see this passage": Everyone, Mira (plays Ysolde), Joss (plays Brannoc), Gull's Rest crowd, GM only (r2/m1_gm.png). The line "Anyone else reads the chapter without it, and nothing shows that it is missing" is exactly what I wanted to know. In Read, "Reading as" Joss: Mira's passage and the GM passage are both gone and the paragraphs close up; Reading as Mira shows hers; Everyone at the table shows neither. I would trust it, because I can see it work. A ghost of doubt: the option says "GM only / Only you" but I am a player, so "you" is unclear.
4. **Share.** The button in the head says "Everyone at the table" (truncated "Everyone a…" at 430). The sheet lists Only you / Everyone at the table with the names (Mira, Joss) / Some of them, and an email field with a normal-sized Add (r2/n_share_430.png, r2/n_share_1440.png). Clear who can read it and how to change it. The read page also opens with "Everyone at the table can read this: Mira and Joss."
5. **Print and Export.** Print says "As Read shows it, with its look, for the reader you choose. Passages for other people are left out", with A4/Letter/A5, margins and "Page numbers and running heads". Export: Word, PDF (both "look included"), Markdown, source files, plain text, plus "For" and "Edition". For the table that is enough: I can hand each player a PDF made for them. I could not see a real preview, only the settings.
6. **Outline at 430.** The outline button opens a left sheet; every row and its ⋯ is 44px (r2/f1_outline.png). Root ⋯ then "Add a chapter" keeps the sheet open and the new "Untitled chapter" row appears with a toast; row ⋯ has Move up/Move down/Nest/Lift (r2/h1_rowmenu.png). Move up worked by touch (r2/i1_moved.png). Nothing needs hover or a mouse.
7. **Words.** See findings 6 and 8.

## Findings (new, round 2)

| #   | Screen          | What happens                                                                                                                             | Expected                                             | Severity | RFC | Tested   |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------- | --- | -------- |
| 1   | 430 bar         | Footnote button is labelled "x²" (superscript look); only the long press/aria name says Footnote                                         | A word or a note icon                                | minor    | M4  | Tested   |
| 2   | 430 menus       | Menus and row sheets still show keyboard keycaps (Ctrl P, Alt ↑, Enter) on a phone                                                       | Hide on touch                                        | polish   | M18 | Tested   |
| 3   | 430 outline     | After "Add a chapter" the toast says "Type its title" but nothing is focused (active element is a plain div)                             | Cursor in the title                                  | minor    | M6  | Tested   |
| 4   | 430 head        | Share button truncated: "Everyone a…"                                                                                                    | Short word, e.g. "Table" or a person icon with count | polish   | M12 | Tested   |
| 5   | GM dialog       | "GM only: Only you" but I am a player; the GM is not a named reader                                                                      | "GM only: you and the GM" or who the GM is           | minor    | M12 | Tested   |
| 6   | Look, Read      | Tome and Book have no picture, map, running head or page numbers; Print offers "Page numbers" but Read never shows them                  | At least a title-page picture slot                   | major    | S4  | Tested   |
| 7   | Read, 1440 Tome | Margin note sits below its mark and carries no number, so I cannot tell which line it belongs to                                         | Aligned with the mark                                | minor    | S4  | Tested   |
| 8   | Words           | "Edition", "This is…", "Scroll", "Nest under the one above", "Lift out one level", "Join with the one above" still read as program words | Plain words, maybe a hint line                       | minor    | M20 | Tested   |
| 9   | Book page       | Opening the book's page puts a blue focus ring on the title and shows "0 words"                                                          | Word count of the whole book                         | polish   | M6  | Tested   |
| 10  | Print on phone  | Print dialog is a settings sheet only; no preview                                                                                        | One-glance preview of page 1                         | minor    | S3  | Tested   |
| 11  | Remove          | "Remove from the outline" in red does not say whether the text is kept                                                                   | "Take out of the contents (keeps the text)"          | minor    | M6  | Inferred |

## Round 1 findings, rechecked

| #   | Finding                                                                           | Now (fixed / partly / still there)                                                                                                                                   | Tested or inferred |
| --- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 1   | 430: no Write/Read switch                                                         | Fixed: both buttons in the head, 52x44 each                                                                                                                          | Tested             |
| 2   | 430: no footnote control                                                          | Fixed (button works, cursor lands inside), but the "x²" label is cryptic, see new #1                                                                                 | Tested             |
| 3   | Look sheet: names only, Tome and Book nearly the same                             | Fixed: previews and a sentence each; Book and Tome are visibly different                                                                                             | Tested             |
| 4   | Read lacks ornaments, picture/map, page numbers, contents                         | Partly: ornament, small capitals, drop capital, margin notes, title page and "who can read this" line are in; no picture, map, page numbers or contents page in Read | Tested             |
| 5   | Reading as: 26px toggle, two readers only                                         | Fixed: a "Reading as" picker in the head with You, Mira, Joss, Everyone, Gull's Rest crowd; the result matches (Joss loses both restricted passages)                 | Tested             |
| 6   | Share and GM dialogs: labels one word per line at 1440                            | Fixed: normal rows with sub-lines                                                                                                                                    | Tested             |
| 7   | 430 Share: audience words hidden                                                  | Fixed on the sheet; the head button still truncates (new #4)                                                                                                         | Tested             |
| 8   | Share email field tiny, Add huge                                                  | Fixed: field 324x44, Add 44x44                                                                                                                                       | Tested             |
| 9   | No names behind "Everyone at the table"                                           | Fixed: "Mira (plays Ysolde), Joss (plays Brannoc)"                                                                                                                   | Tested             |
| 10  | Export does not say if Look applies or GM-only is left out; Print has no feedback | Fixed in words ("look included", "left out", "nothing shows they are missing"); no preview on the phone (new #10)                                                    | Tested             |
| 11  | 430 outline: ⋯ 26px, only current row shows it, hint names Alt                    | Fixed: every row has a 44px ⋯; menu moves by touch. Keycaps remain (new #2)                                                                                          | Tested             |
| 12  | Outline sheet closes after Add a chapter                                          | Fixed: it stays open                                                                                                                                                 | Tested             |
| 13  | Phone bar: same on selection, no footnote                                         | Partly: footnote added; bar is still the same on selection (I count that as fine, it is always reachable)                                                            | Tested             |
| 14  | Confusing words (Edition, Carrier, This is…, Scroll vs Front page)                | Partly: "Carrier" and "Front page" no longer in what I saw; Edition, "This is…" and Scroll remain                                                                    | Tested             |

## What works and must not be lost

- Docked 44px bar and Write/Read switch on the phone.
- GM-only passage in place, plain dialog, and "Reading as" that proves it.
- Share naming the readers with their characters; Export "For" and "Edition".
- Look sheet with previews; Look applying at once with Undo; dark mode of Book.
- Outline sheet staying open, touch Move up/down.

## One thing I would change first

Give the books a picture and a map: a frame for one picture on the title page and a "Map" block, plus page numbers visible in Read. That is the last gap between "text with nice type" and "a book my character wrote".
