# P6 Rafael, round 2 (returned as text; saved by the moderator)

## Verdict

I would switch, for both session prep and perspective books. Alternatives now work in Read and Focus on the tablet, Compare shows all three copies with who reads each, and Reading as is trustworthy.

Two things stop me:

- On the phone, Focus entered from Write still has no exit I can tap. The tap lands on the formatting bar and edits my text.
- Split at the cursor never splits.

## Findings

| #   | Screen                          | What happens                                                                                               | Expected                                              | Severity | RFC         | Tested |
| --- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------- | ----------- | ------ |
| 1   | Focus from Write, 430           | Leave focus and Contents sit under the phone bar. A tap opens "This is…", and the next tap inserted a link | Exit on top; Focus hides the phone bar                | blocker  | M8, M18, D4 | Tested |
| 2   | Block menu, Split at the cursor | Always refused: choosing the item resets the caret to 0, so typing lands at the start                      | Split at the caret                                    | major    | M5, M19     | Tested |
| 3   | Who can see this…               | Radio buttons give one audience per passage, from players only, no characters                              | Tick several readers; characters too                  | major    | S3          | Tested |
| 4   | Compare copies                  | Two copies at a time; a row does not open its copy; no "new copy for another perspective"                  | Three or four columns; open a copy; add one from here | major    | M14         | Tested |
| 5   | Status bar                      | The count is stale after Ctrl+Z (54 against 63)                                                            | Live                                                  | minor    | M17         | Tested |
| 6   | Slot while browsing             | Nothing says which one is chosen; going from 3 to 1 wraps without a cue                                    | "Pleading is chosen" beside the counter               | minor    | S7          | Tested |
| 7   | Make a Chapter                  | The opening paragraph moves to the end as Chapter 2                                                        | A chapter in place, or a message saying where it went | minor    | M5          | Tested |
| 8   | Focus, 834 touch                | Leave focus and Contents are 36px high; a horizontal swipe does not turn the page                          | 44px; a swipe turns                                   | minor    | A4, M18     | Tested |
| 9   | Undo messages                   | One message at a time, so older changes are reachable only by Ctrl+Z                                       | A short undo list                                     | minor    | D4, S2      | Tested |
| 10  | Messages                        | A toast covers the chapter card and Add at 1440; Leave focus covers the last line at 430                   | Clear of text                                         | polish   |             | Tested |
| 11  | Reading as                      | The count still includes hidden passages (93 as Mira)                                                      | The reader's count, or say it is the author's         | polish   | S10, M17    | Tested |

## Round 1, rechecked

- **Fixed:** 1, 3, 4, 5 (small gap, #6), 6, 9, 12, 13 (as "History of this text…"), 14.
- **Partly:**
  - 2: fixed from Read, worse from Write (#1).
  - 7: Ctrl+Z is strict; an older message's refusal could not be reached (#9).
  - 8: no swipe turn; 36px targets.
  - 10: every copy is listed with its readers; still two at a time.
  - 11: the count includes hidden passages.
  - 15: messages no longer stack; Split still never splits.
  - 16: the title is fixed; the count is still stale.
  - 17: Leave focus covers the last line.
- **Undo order** (Ctrl+Z ×4 after Make a Chapter, Move, then typing): typing, Move, Make a Chapter, then "Nothing to undo", in strict order.

## What works

- The framed slot, the same in Write, Read and Focus.
- "Readers now see this one", with Undo.
- Compare's readers per copy, and the word differences as a toggle.
- The Reading-as picker, kept in Focus.
- The pending label on the block.
- Ctrl+Z in strict order across typing and structure.
- Contents in Focus.
- "Copies" in Details.

## Missing, and where it fits

- **Compare:** three or four columns, and "Make another copy for…" on the copy note.
- **Notes:** a shared-facts note (S8).
- **Who can see this:** several readers ticked at once.
- **In Focus:** a "Pick at the table" list in Contents.
- **In the status bar:** "2 slots, 1 unchosen" and "3 copies".
