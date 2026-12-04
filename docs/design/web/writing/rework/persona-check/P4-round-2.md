# P4 Sanne, "The Harbour Crier", Issue 14: round 2 (rwlater=1, 1440 and 834)

## 1. Verdict

Yes, I would switch now. In round 1 I could not make an issue at all; now I can give a piece a byline, a slot and a style, make Issue 15 with its own date, and print a table copy per reader. Two things would still stop me handing out a real issue. After "New issue" the old Issue 14 vanishes from the outline, and the real print has not been proved: the prototype has no print stylesheet and Print only shows a toast.

## 2. Walkthrough

1. **Front page** (`r2/02-read.png`). Ctrl+E now looks like print: masthead, "NO. 14 / FOURTHDAY, 14 REAPING, 1347" between double rules, a two-column lead with a picture caption (the picture is a dashed placeholder), column rules, a real pull quote, a ruled Notices box, an italic Whispers column. Still missing: a visible page edge and balanced column heights (blank space under Smugglers; Notices fell below the first screen).
2. **New piece, byline, style** (`05`-`14`). The title line has three buttons: "by The Editor" (a list of entries plus "A friend of the paper" and "No byline"), "On the page: Lead" (Lead, Column, Box, Full width, each explained, "pieces flow in outline order") and "Style: Plain" (Plain, Gossip, Notice). Add then "A piece, after this one" made "Untitled piece" with the title selected. I typed a title, a body with `[[Wren]]`, then set Orlea Vint, Box, Gossip; Read showed a ruled italic box with the byline at once, and a toast said "Read shows it." About a minute, no help needed.
3. **Next issue** (`20`-`25`). Root ⋯ (visible only on hover) has Add a piece, "Open the issue's page (date, number)", Numbering and contents…, New issue from this one. It lands me in Issue 15 on an issue page: Number 15, in-world date "Not set", "Set the date", and the pieces as cards. The toast: "Shared with Issue 14: the masthead. Copied: 4 pieces, which you can change without touching Issue 14. It starts private." The date dialog uses the world's calendar; I set "Fifthday, 21 Reaping, 1347" and Read printed it under the masthead as "NO. 15". The masthead page says "The date and number are not part of it: each issue has its own." The trap is gone. "Scene" is still an odd word for a masthead.
4. **Different players** (`30`-`33`). Smugglers has a lock and a "Gull's Rest crowd" chip. Reading as offers You, Mira, Joss, Everyone, Gull's Rest crowd. Mira and Everyone: Smugglers gone, page reflows. Joss and the crowd: present. The banner follows: "As Mira sees it. Passages for other people are left out." Yes, one issue serves different players.
5. **World facts** (`40`-`44`). The selection bar is labelled. "This is…" lists entries and "New entry…". Details "When it happens" opens the in-world date dialog; "Suggest dates" offers "Fourthday, 14 Reaping, 1347 (the date of Issue 14 of the Crier)". On this page lists Orlea Vint.
6. **Reorder** (`46`, `47`). Row ⋯ has Move up/down (Alt arrows), Nest, Lift, Join. Move up put Whispers above Notices; Read followed; Undo toast. Slot plus order is real control. I still cannot pin a piece to a particular column.
7. **Print, export** (`50`, `51`). Ctrl+P opens a dialog: For (default Everyone at the table, not my view), Paper A4/Letter/A5, Margins, "Page numbers and running heads". Export: Word, PDF, Markdown, source, plain text, with the same "For" and an Edition choice. Good design; but in print emulation the outline and header still print over the page (`pdfq-1.png`) and Print… only toasts.
8. **834** (`61-834-read.png`). Two columns, rules and pull quote kept; it looks like a newspaper.

## 3. Findings (new or remaining)

| #   | Screen            | What happens                                                                                                                                                                            | What I expected                                                             | Severity | RFC item        | Tested/inferred                                  |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------- | --------------- | ------------------------------------------------ |
| 1   | After "New issue" | The outline root becomes "Issue 15". Issue 14 appears nowhere: not in the outline, not on Home (which lists "The Harbour Crier · Issue 15"), and the old "Editions…" menu entry is gone | A way to open Issue 14 again and a list of issues                           | major    | M16, decision 3 | Tested                                           |
| 2   | Print and PDF     | There is no print stylesheet. In print media the shell, outline and bars stay and cut off the page. "Page numbers and running heads" is ticked for a one-sheet paper                    | Print shows only the front page, one A4 sheet, no running heads for a paper | major    | M18, M8         | Tested (print emulation, PDF); stylesheet absent |
| 3   | Read, front page  | Column heights do not balance; the Notices box falls below the first screen while column 3 is empty; no page edge or sheet size shown                                                   | Pieces fill the empty gap, and I can see where the page ends                | minor    | S4              | Tested                                           |
| 5   | Issue page, date  | Weekday and day are separate free fields. "Fifthday, 21 Reaping" is not checked against the calendar, and the date is not a linked calendar entry                                       | A day picker from the world's calendar                                      | minor    | L2              | Tested                                           |

## 4. Round 1 findings, rechecked

| #   | Finding                                                             | Now                                                                                                                           | Tested or inferred   |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 1   | Byline and style chips do nothing (F8)                              | Fixed: both are buttons with pickers, plus a slot button                                                                      | Tested               |
| 2   | "Style…" styles a block only; no slot (F10, answer 2)               | Fixed: slot (Lead, Column, Box, Full width) and piece style; Read shows it                                                    | Tested               |
| 3   | New piece only through "Add a chapter" (F9)                         | Fixed: "A piece, after this one" in Add and "Add a piece" on the root, in newspaper words                                     | Tested               |
| 4   | Fixed column layout; no rules, pull quote, picture, page size (F10) | Partly: rules, pull quote, picture with caption, slots, flow in outline order are there; no page edge, no balancing           | Tested               |
| 6   | "New issue" only a toast; nothing says what is shared (F12)         | Fixed: lands in Issue 15, toast lists shared and copied; but Issue 14 then disappears (new finding 1)                         | Tested               |
| 7   | Dateline in the shared masthead (F11, answer 3)                     | Fixed: number and date per issue, printed under the masthead; the note says so                                                | Tested               |
| 8   | "When it happens" and "Suggest dates" did nothing (F18)             | Fixed: both open the calendar dialog and a list of suggested dates                                                            | Tested               |
| 9   | Banner says "Everyone" while reading as Mira                        | Fixed: "As Mira sees it…"                                                                                                     | Tested               |
| 10  | Share/"Who can see" labels wrap one word per line (F13)             | Fixed at 1440 in the Print and Export dialogs I opened; I did not reopen "Who can see this…"                                  | Inferred             |
| 11  | Selection bar covers the line above; unlabelled icon (C6, C7)       | Partly: the bar's buttons are now all labelled and the odd Comment icon is gone; I did not check whether it still covers text | Tested (labels only) |
| 12  | Ctrl+P was only a toast; no page size or margins (F15)              | Partly: a real dialog with paper, margins and reader; the printed sheet itself is not shown or styled                         | Tested               |
| 13  | Export said nothing about whose view (F15)                          | Fixed: "For", defaulting to Everyone at the table                                                                             | Tested               |
| 14  | At 834 the newspaper collapses to one column (A8)                   | Fixed: two columns                                                                                                            | Tested               |
| 16  | I did not confirm a Gull's Rest drinker sees Smugglers              | Confirmed: Joss and the crowd see it, Mira and Everyone do not                                                                | Tested               |

## 5. What works (keep it)

- Slot plus outline order as the page model, and the one-line slot names.
- Piece head chips with pickers, and "Read shows it" right after.
- "New issue from this one", and its toast that names what is shared and what is copied.
- Per-issue number and date in the world's calendar, with "Suggest dates" from the text.
- Reading as with live reflow, the honest banner, and the print and export "For" choice defaulting to the table.
- Pull quote, rules, caption and boxed notices, and two columns at 834.

## 6. One thing to change first

Keep Issue 14 reachable after "New issue": a list of issues (or the old Editions…) in the root menu. Then give the Read page a print stylesheet that shows only the sheet, so I can trust the paper I hand out.
