# P2 Ilse, round 2: report

**Verdict.** Yes, I would move the Salt Road novels now. Most of the focus contract holds, History works on the source with footnotes, and Find searches footnotes. Three things would still stop me working with the keyboard alone: Ctrl+Shift+K in text opens the link picker, not the palette; you need a mouse to select words to restore in History; and changing a setting in Contents and numbering throws focus to the page title.

## Walkthrough (1440, and 2200; keyboard only; scripts r01–r26, screenshots `r2-*.png` in my folder)

1. **Keyboard session.** Home → Tab ×9 → Enter opens Chapter 2, caret in text (`r2-02`). Shift+Tab walks back through the head to the rail in a sensible order. On the rail, the arrows, Home/End, Alt+↑↓→← and Ctrl+J (a clear dialog; Esc and Cancel bring focus back to the row) all work, and Ctrl+Z undoes four steps with focus following (`r2-04`, `r2-05`). In text, Alt+↓ twice and Alt+↑ keep the caret in the moved paragraph, and Ctrl+Z undoes each move and then the typing, putting the caret back where it was (r06). Shift+F10 and the Menu key open the block menu, and Esc returns to the text. Ctrl+Alt+I opens Details and types nothing. Ctrl+E goes to Read with the focus mark on the same block, and Ctrl+E again comes back to the same block. Ctrl+/ keeps the caret; Ctrl+\ to show the rail puts focus **into it**. Alt+F10 enters the formatting bar, the arrows move through it, and Esc goes back. Ctrl+Alt+1/2/3/0 give three heading levels and back to a paragraph. **Esc does nothing in Details** (r09), although ✕ is labelled "Close details (Esc)". **Ctrl+Shift+K in text opens "Link to a person, a place or a thing"** (`r2-10-palette`), the same as Ctrl+K; the palette opens only from outside text.
2. **Source.** Ctrl+/ now shows every byte: `## The ledger`, `[[ ]]`, `^[ ]` and `**` (`r2-08-source`). I typed `[@vance1950, p. 4]`, `[the ledger](#sec:ledger){.smallcaps}`, `$e^{i\pi}$` and `\emph{x}`. They are stored byte for byte, and Live and Read print them raw (`r2-23-pandoc-read`). In Live, a mark's markup shows only while the caret touches it. I accept it, because the preference (⋯ → "Show markup in the paragraph you write in") gives me back the full source of the current paragraph (r25). One trap: at the end of a paragraph that ends in a footnote, **End stops before the hidden `^[…]`**, so text typed there goes in front of the note, which moves the note's anchor onto my new sentence (r23).
3. **Structure.** Contents and numbering now has three levels. Each has a style (1, I, A, a, i, or no number) and "Before it", and the rail follows a change straight away (III.1). In LaTeX terms the levels read as \chapter, \section and \subsection, which is clear. What is missing is \part, \chapter\* (one row unnumbered), numbering that continues across a level above (the restart is fixed), and a choice of contents depth. Empty "Before it" fields show a placeholder of "Chapter " that looks like a value. Arrow keys on a Style select **throw focus to the h1** (r22). Editions are explained in one legible sentence.
4. **History.** Opened from ⋯ or the palette. Any two versions, side by side, on the source with footnotes, the old and new words marked (`r2-16-history`). "Rename this version" edits in place and Enter saves it. The old column is not focusable, so **you cannot select words to restore with the keyboard**. With a scripted selection, "Restore the selected words" restored one paragraph and offered Undo, and Ctrl+Z undid it (`r2-18-restored`). The toast covers the text being compared.
5. **Find and export.** Ctrl+F fills in the word under the caret. It searches footnotes ("Chapter 2, in a footnote"), Enter on a hit opens it with the words selected, the list refreshes after Replace all, and Ctrl+Z in the text undoes "Replaced 'chalk' 1 time" (r13–r15). No auto-named version appeared in History after Replace all, and chapter titles are not searched. Export now offers "LorenzoScript source and pictures, as files … ready for Pandoc", a choice of reader and a choice of edition (`r2-19-export`). Print is separate (Ctrl+P).
6. **Absent.** Cross-references (S9), citations (L3) and styles (S4). Citations pass through untouched, as L3 promises. Cross-references have no visible home: the link picker lists only entries, not "a chapter in this work". Style… is in the block menu.

## Findings

| #   | Screen      | What happens                                                                                                                               | What you expected                                | Severity | RFC                 | Tested   |
| --- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | -------- | ------------------- | -------- |
| N1  | Write       | Ctrl+Shift+K in text opens the link picker                                                                                                 | The palette (D25)                                | major    | M8, D25             | tested   |
| N2  | History     | The old column can't be focused, so words can't be selected by keyboard to restore                                                         | Caret or focusable paragraphs in the old version | major    | M13                 | tested   |
| N3  | Numbering   | ArrowDown on a Style select moves focus to the h1; a second arrow scrolls the page                                                         | Focus stays on the select                        | major    | focus contract, M16 | tested   |
| N4  | Details     | Esc does nothing (✕ says "Esc"); only Ctrl+Alt+I or ✕ closes it                                                                            | Esc closes and returns the caret                 | minor    | M10                 | tested   |
| N5  | Live        | End stops before a trailing hidden footnote; typing moves the note's anchor                                                                | End goes after the `]`                           | minor    | M9                  | tested   |
| N6  | Numbering   | No Part, no unnumbered row, restart fixed, contents fixed at two levels; empty fields show "Chapter "                                      | As in LaTeX, or at least \part and \chapter\*    | major    | M16                 | tested   |
| N7  | Read        | End-of-chapter notes have no numbers                                                                                                       | "1. He had told…"                                | minor    | M18                 | tested   |
| N8  | Find        | Replace all makes no named version in History; titles not searched                                                                         | The revision M15 promises                        | minor    | M15                 | tested   |
| N9  | Rail        | Undoing a join leaves the status bar at 184 words for a 78-word chapter                                                                    | Count follows                                    | minor    | M17                 | tested   |
| N10 | Write       | Showing the outline with Ctrl+\ moves focus into the rail; Esc from the block menu or Details puts the caret at offset 0, not where it was | Caret kept                                       | minor    | M7, M8              | tested   |
| N11 | Page        | Forward Tab from the last control wraps to "Add" or "Restore" and never reaches the head                                                   | Wraps to the top or skip link                    | polish   | M8                  | tested   |
| N12 | Toasts      | The toast still sits over the text column (History compare covered)                                                                        | Off the column                                   | minor    | M19                 | tested   |
| N13 | Export      | No YAML metadata, bibliography, file naming or order, and folders for nested chapters not described                                        | A Pandoc-ready tree with metadata.yaml           | major    | S6, L3              | inferred |
| N14 | Link picker | No cross-reference target ("Chapter in this work")                                                                                         | A place for S9 drawn                             | minor    | S9                  | tested   |
| N15 | Palette     | heading, join, move find nothing; with an empty query, work actions come after Apps                                                        | Every M8 key and the block and row menus         | minor    | M5, M8              | tested   |

## Round 1 findings, rechecked

| #   | Finding                                                           | Now                                                                                              | Tested or inferred |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------ |
| 1   | Ctrl+Alt+I types italic                                           | fixed                                                                                            | tested             |
| 2   | Focus lost after Ctrl+Z, Ctrl+E, Ctrl+/, Ctrl+P, Details, History | partly (all of these keep focus now; new losses N3, N10)                                         | tested             |
| 3   | Alt+↓ only once, focus to grip                                    | fixed                                                                                            | tested             |
| 4   | Find: no footnotes, stale list, no undo                           | fixed (N8 new)                                                                                   | tested             |
| 5   | History: only vs Now, stripped                                    | fixed                                                                                            | tested             |
| 6   | Naming does nothing; restore picks nothing                        | partly (works by mouse; N2)                                                                      | tested             |
| 7   | Ctrl+F and Ctrl+H do nothing                                      | fixed                                                                                            | tested             |
| 8   | Footnote with a link leaks HTML                                   | fixed                                                                                            | tested             |
| 9   | Numbering: two levels                                             | partly (three levels, styles, prefixes; N6)                                                      | tested             |
| 10  | Source hides heading markup                                       | fixed                                                                                            | tested             |
| 11  | Ctrl+Alt+1/2/3 the same                                           | fixed                                                                                            | tested             |
| 12  | Footnotes only in a tooltip                                       | partly (listed at chapter end, unnumbered)                                                       | tested             |
| 13  | Palette misses undo/export/number                                 | partly (found now; N1 regression, N15)                                                           | tested             |
| 14  | Export shows Ctrl+P                                               | fixed (Print separate)                                                                           | tested             |
| 15  | Toasts stack over the column                                      | partly (one at a time, still over the text)                                                      | tested             |
| 16  | Refused join shows a tick; scene join says "chapters"             | still there (green tick on "Nothing above to join with"; nested join says "Joined two chapters") | tested             |
| 17  | Block menu prints no keys                                         | fixed (every entry with a key shows it)                                                          | tested             |
| 18  | No Pandoc-ready export                                            | partly (source as files, edition choice; N13)                                                    | tested / inferred  |

## M items

M1 yes · M3 yes · M4 yes (Alt+F10) · M5 yes · M6 yes · M7 yes · M8 partly (N1, N15) · M9 yes · M10 mostly (N4) · M13 partly (N2) · M14 yes for revisions · M15 mostly (N8) · M16 partly (N6) · M17 yes (Count in Details; N9) · M18 mostly (N7) · M19 partly (N12, #16) · M20 yes.

## What works and must not be lost

- The rail is driven fully by keys, with undo that follows focus.
- Every Alt-move and undo keeps the caret.
- Read and Write keep your place.
- Source shows every byte, and foreign Pandoc syntax survives untouched.
- History compares any two versions, side by side, on the source.
- Find searches footnotes, and Replace all is one undoable step.
- Export offers source files and a choice of edition.

## One thing first

Finish the focus contract for every place: keyboard selection in History's old version (N2), Ctrl+Shift+K opening the palette everywhere (N1), and settings controls that keep focus (N3).
