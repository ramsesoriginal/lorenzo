# Persona check of the direction C prototype (RFC 0058, Phase 2)

The personas' own reports are in [`persona-check/`](persona-check/) (P1 and P4 in full; P2, P3, P5 and P6 returned their reports as text, condensed there by the moderator without changing a finding).

Run 2026-12-04, on the prototype as committed in `fe093de`. The six Phase 1 personas, on the same models and efforts as the debate ([appendix](../../../../rfcs/0058-appendix-the-debate.md)), each drove the prototype in a real browser (Playwright, Chromium) through their own tasks, at the widths they would use, and reported what they did, what happened and what they expected. Findings marked *tested* were reproduced by the persona; the moderator reproduced the disputed ones again (noted below). Formatting bar on selection (Q7) and the margin were already decided by the maintainer and were not re-argued.

## Verdicts

| Persona | Widths | Would switch? | What stops them |
| --- | --- | --- | --- |
| P1 Maren, Word only | 1440, 834 | Not yet | Markup (`**`, `[[ ]]`) appears in the paragraph she writes in; Ctrl+B then Ctrl+I inserts a stray word; "This is…" links at the end of the paragraph; a new book has no caret |
| P2 Ilse, LaTeX and Pandoc | 1440, 2200, keyboard only | Yes, "for the outline alone" | Focus falls out of the page after most page keys; Ctrl+Alt+I types into the text; Find and History ignore footnotes; numbering thinner than today |
| P3 Tobi, player | 430 touch, 1440 | Yes, for writing and the GM-only passage | No way to Read on the phone; the book looks are thin (no ornaments, pictures, page numbers, notes) |
| P4 Sanne, newspaper | 1440, 834 | Yes, for outline, in-place edits and Reading as | Cannot set a piece's byline or style; no control over where pieces sit on the page; the dateline lives in the shared masthead |
| P5 Kai, design | 430 to 2200, both themes | Yes at 1440 | The phone is not a complete app; four breaks in the keyboard path |
| P6 Rafael, DM | 1440, 834, 430 | Yes, for prep at home | Alternatives cannot be switched in Read or Focus; trapped in Focus on a phone; Reading as a player hides that player's own passage |

**What every persona would keep:** the outline rail (keys, drag, row menu, Undo messages), changes in place with no reload, the GM-only passage staying in its chapter with the plain "Who can see this passage" wording, the entry card, the clickable word count and "links here", Read one key away, and the chroma: Kai's scan of 16 screens found Archive Blue only on the caret, selection, focus ring and the one primary action.

## Checked by the moderator

- Ctrl+Alt+I in a paragraph also inserts "italic" (the Ctrl+I handler does not exclude Alt): **reproduced**.
- A footnote containing `[[Name]]` renders broken HTML: **reproduced**.
- Reading as "Mira's player" drops every restricted passage, including Mira's own: **confirmed in the code** (the prototype hides all of them for any reader but the author).
- Ctrl+E does nothing (P3): **not reproduced**; it switches from the page and from inside text. P3's real point stands: a phone has no keyboard, and at 430 there is no Read button.
- Focus lost after re-renders, the phone without a grip, the hidden Write/Read at 430, the selection lost before "This is…", focus stolen from a new book's first paragraph: **confirmed in the code**.

## Findings, merged, with what happens to each

Verdicts: **Proto** is a prototype bug to fix (the design already says otherwise); **Design** changes the design (and the prototype); **Decide** needs the maintainer; **Later** belongs to a later S/L item and is drawn or noted there; **Shell** belongs to the shell, not this app. Who reported it in brackets.

### A. The phone and touch (principle 5)

| # | Finding | Verdict |
| --- | --- | --- |
| A1 | No grip at 430, so Split, Make a Chapter, Move, Remove, Who can see this are unreachable [P5] | **Design**: the current block shows its grip at 430 too, left of the text; a tap opens the block menu as a sheet |
| A2 | No Write/Read at 430, not in ⋯ either [P3, P5, P6] | **Design**: the head keeps a compact Write/Read toggle at every width (44px); Read is also in ⋯ |
| A3 | Share shows only an icon at 430 [P3, P5] | **Design**: the readers stay in words, truncated with an ellipsis, never dropped (decision 3) |
| A4 | Targets under 44px on touch: rail rows 36, row ⋯ 26, rail close 28, alternatives arrows 28×26, the "GM only" mark 21 high, status-bar buttons 24, child rows 30, head at 834 36 [P3, P5, P6] | **Design**: every control 44px under a coarse pointer, at any width |
| A5 | Row ⋯ only on the current row; the Alt/drag hint shows on a phone [P3, P5] | **Design**: ⋯ always visible under a coarse pointer; the hint only for a fine pointer (or cut, see F6) |
| A6 | Phone bar always shown, laid out in the frame rather than on the visual viewport; toasts cover it [P5] | **Design**: the bar shows only while a paragraph is being written, pinned above the on-screen keyboard (`visualViewport`); toasts sit above it |
| A7 | Sheets (outline, Details) have no scrim, Esc does not close them, the page stays live [P5] | **Proto**: as the shell's other sheets (D26) |
| A8 | At 834 the newspaper collapses to one column [P4] | **Design**: two columns down to 720 |
| A9 | The outline sheet closes after "Add a chapter" [P3] | **Design**: it stays open on a structural action; it closes on opening a chapter |

### B. Keyboard and focus (the "focus never lost" requirement)

| # | Finding | Verdict |
| --- | --- | --- |
| B1 | Focus drops to `body` after Ctrl+Z, Ctrl+E, Ctrl+/, Ctrl+P, closing Details, opening History, choosing a version [P2, P5] | **Design**: a focus contract, written into the ADR: every key and every place returns focus where it was, caret included; a re-render restores it; tested in e2e |
| B2 | Ctrl+Alt+I also types "italic" [P2] | **Proto**, and a rule: page keys are checked before text keys, and no M8 key collides |
| B3 | After Alt+Down on a block, focus goes to the grip with no ring and Alt+Down stops working [P2, P5] | **Design**: focus stays in the moved text, caret kept, so moves repeat (as on the rail) |
| B4 | No keyboard way into the formatting bar; Tab removes it [P5] | **Design**: Alt+F10 focuses the bar (Word and Docs), roving focus, Esc back to the text |
| B5 | Links in Live cannot reach the entry card by keyboard [P5] | **Design**: with the caret in a link, Alt+Enter opens its card |
| B6 | Ctrl+F and Ctrl+H do nothing [P2] | **Design**: Ctrl+F opens Find in this work with the selection filled in, Ctrl+H the same with Replace |
| B7 | Ctrl+Alt+1, 2, 3 all make the same heading [P2] | **Proto** |
| B8 | The closed rail stays in the tab order [P5] | **Proto**: `inert` when closed |
| B9 | Ctrl+B then Ctrl+I loses the selection and inserts a word [P1] | **Proto**: formatting keeps the selection on the same words |
| B10 | "This is…" inserts the link at the end of the paragraph [P1] | **Proto**: the selection is kept across the dialog |
| B11 | A new book's first paragraph does not get the caret; typing triggers shell keys [P1] | **Proto**: the caret is in the first paragraph, the hint "Start typing" shows on an empty paragraph [P5] |
| B12 | Palette: "undo", "export", "number" find nothing; work actions below the app list [P2] | **Design**: the palette lists "Undo <what>", every ⋯ entry, and the work's actions first |
| B13 | Block menu: only two entries print their keys [P2] | **Proto** |

### C. Writing

| # | Finding | Verdict |
| --- | --- | --- |
| C1 | Markup appears in the paragraph being written; bold does not look bold until you leave it [P1]. Ilse likes exactly this [P2] | **Decide**, question 1 |
| C2 | Double-click in a paragraph not yet open selects nothing; the line jumps on the first click [P1] | **Design**: the click that opens a paragraph also places the caret or selection where it landed; the open paragraph keeps the same line breaks |
| C3 | No footnote button; only typed `^[ ]` [P3] | **Design**: "Footnote" in the bar's Text menu and the block menu; Ctrl+Alt+F |
| C4 | Footnote text only in a hover tooltip; no notes at the end in Read [P2, P3, P5] | **Design**: tap or Enter on the number shows the note in place; Read lists notes at the end of each chapter (the look may put them at the foot of the page in print) |
| C5 | A heading's level is not shown as markup in Source [P2] | **Proto**: Source shows every byte |
| C6 | Floating bar covers the line above [P1, P4, P5] | **Design**: it flips below the selection when it would cover text |
| C7 | The bar's Comment button has no label and no feature yet [P1, P4, P5] | **Design**: cut until S8 |
| C8 | Split ignores the cursor; its refusal leaves "Splitting…" and 45% opacity behind (fails contrast) and stacks messages over the menu [P5, P6] | **Design**: split at the caret; a refusal clears the pending state; pending is shown by its label and an icon, not opacity |
| C9 | Make a Chapter titles it with 40 characters cut mid-word [P6] | **Proto**: cut at a word, or "Untitled chapter" with the title selected |
| C10 | Make a Scene shows no Shared mark [P6] | **Proto** |
| C11 | Move to another chapter always appends [P6] | **Design**: the dialog asks "at the start / at the end"; precise placement is by drag in the outline |
| C12 | The block menu (13 entries) overflows the window and scrolls the whole shell [P1, P5] | **Design**: grouped (Move, Make, Readers, Copy, Remove) and it opens upward or scrolls inside itself; the shell must never scroll |
| C13 | The book's title has no obvious rename [P1] | **Design**: the title is edited in place on the book's own page (the root row opens it) |

### D. Undo and bad days

| # | Finding | Verdict |
| --- | --- | --- |
| D1 | Undo after typing silently dropped the typing; the oldest message's Undo reverted a newer change [P6] | **Design**: each message's Undo undoes its own change only; if a later change depends on it, it refuses in words ("Can't undo this: it was changed since. The version before is in History") as the server does (412, S2). The prototype's snapshot undo is replaced by per-step undo |
| D2 | Conflict and On this device are only words in the status bar; no action [P1, P5] | **Design**: the state strip (D13) with icon, words and an action: conflict shows "Compare and choose"; on this device says what is kept and that it is sent when back online |
| D3 | A refused join shows a success tick; a scene join says "chapters" [P2] | **Proto** |
| D4 | Toasts stack in the middle over the text column [P2] | **Shell**: noted for the shell's toast placement; this app keeps one message at a time |

### E. Places: History, Compare, Find

| # | Finding | Verdict |
| --- | --- | --- |
| E1 | History compares only against Now, inline, on text with footnotes and markup stripped [P2] | **Design**: compare any two versions; side by side at 1100 and up, one text with a switch below; on the source, footnotes included |
| E2 | "Name this version" does nothing; "Restore this passage" picks no passage [P2] | **Design**: name in place; select text in the old version, then "Restore these words" |
| E3 | Compare copies: two copies only; the word diff is noise between two voices; no readers per copy; no place for a note on a deliberate contradiction [P6] | **Design**: Compare lists every copy of the Scene with who can read it; pick two; side by side first, the word diff a toggle; a note on a passage is S8 |
| E4 | "Compare with…" in the block menu opened another work's History [P6] | **Proto**: it asks which text |
| E5 | Find misses footnotes; hits cannot be opened; the list is stale after Replace all; Ctrl+Z ignored [P2, P5] | **Design**: Find searches the source, footnotes included; each hit opens its place with the words selected; Replace all is one step Ctrl+Z undoes |
| E6 | Two back arrows in places [P5] | **Design**: one; the head's back leaves the place, not the work |

### F. Reading, looks, sharing

| # | Finding | Verdict |
| --- | --- | --- |
| F1 | Reading as a player drops all restricted passages, including that player's own [P6] | **Design**: Reading as shows exactly what that reader can read |
| F2 | Reading as is a 26px toggle between two readers, above the title page [P3, P6] | **Design**: a picker of every reader of the work (people, groups, characters), in the Read head where it cannot scroll away; while it is on, a quiet "Reading as Mira" stays visible, also in Focus, and Share's words follow it |
| F3 | Alternatives cannot be switched in Read or Focus [P6] | **Design**: the author sees the slot in Read and Focus (44px); readers never do |
| F4 | Browsing an alternative chooses it; "chosen" never shown; alternatives cannot be edited or renamed; a new empty alternative becomes the chosen one [P6] | **Design**: the arrows browse; a "Use this one" button chooses; the chosen one is marked; each alternative is edited in place and named; a new one is added unchosen |
| F5 | Focus: no exit from Write; the exit scrolls away in Read; no page turns; no chapter jump; overlaps the masthead on a phone [P5, P6] | **Design**: a fixed Leave focus button that fades in on any touch or pointer move; arrows, Space and swipe turn a screen; a contents button jumps between chapters |
| F6 | Look menu: names only; Book and Tome nearly the same [P3] | **Design**: each look with a small preview and one line; Book and Tome made distinct (Tome: old-book ornament, ruled headings, notes in the margin) — S4 |
| F7 | Books lack ornaments, pictures, maps, page numbers, a contents page [P3] | **Later (S4)**: pictures are already payloads and show in Read; page numbers, running heads and a contents page are print and look features |
| F8 | Newspaper: a piece's byline and style chips do nothing; "Style…" styles a block, not a piece [P4] | **Design**: the chips are buttons: the byline picks an entry (S5), the style picks the piece's style (S4) |
| F9 | Newspaper: new pieces only via "Add a chapter" on the root row [P4] | **Design**: Add offers "Piece" inside an issue; generally, the words for a child follow the look ("chapter" in a book, "piece" in a newspaper, "entry" in a diary) |
| F10 | Newspaper layout fixed: lead two columns, the rest stack in the third; no column rules, pull quote or picture [P4] | **Decide**, question 2 |
| F11 | The dateline lives in the shared masthead, so a new issue's date changes old issues [P4] | **Decide**, question 3 |
| F12 | "New issue from this one" only shows a message; nothing says what is shared or copied [P4] | **Design**: it opens Issue 15 at once with a message listing what is shared (the masthead) and what is copied |
| F13 | Share and "Who can see this" dialogs: labels wrap one word per line at 1440 [P3, P4] | **Proto** (the shell's `.row` is a grid) |
| F14 | Share: email field tiny on the phone; no names behind "Everyone at the table" [P3] | **Design**: the field takes the row; the dialog lists who "everyone" is |
| F15 | Export does not say whether the look applies, or whose view it exports; Ctrl+P is shown on Export [P2, P3, P4] | **Design**: Print (Ctrl+P) and Export are separate entries; both say "As Read shows it, for <reader>", and default to the work's readers, never the author's own view |
| F16 | No Pandoc-ready export (source folder, bibliography, edition choice) [P2] | **Design**: Export offers "LorenzoScript source and pictures, as files" (S6's round trip) and asks which edition; bibliography is L3 |
| F17 | Numbering: two levels, no restarts, prefixes or Part, less than today [P2] | **Design**: keep today's per-level numbering in full; nothing is lost in the rework |
| F18 | Details' "When it happens" and "Suggest dates" do nothing [P4] | **Proto** (they open the existing period picker) |
| F19 | A chapter with sub-chapters shows them as rows, not as one flow [P2] | **Design**: as today; writing through sub-chapters is Read's job; noted for later if asked again |

### G. Density and what earns its pixels

| # | Finding | Verdict |
| --- | --- | --- |
| G1 | At 2200 the head's controls sit 1,100px from the text [P5] | **Design**: the head is as wide as the page and its gutters |
| G2 | Cut: the rail's hint paragraph, the "Enter" chip on Continue, the Comment button, the breadcrumb while the rail is open, the second back button; use one icon for showing and hiding the outline [P5] | **Design**: all cut or merged as proposed |
| G3 | The word count does not look clickable [P1] | **Design**: it gets the shell's quiet button look (a hover underline is decoration only; the shape says it is a button) |
| G4 | Home lists works shared by others among one's own [P1] | **Design**: own works first, "Shared with you" below |
| G5 | The new-account picture is an empty box [P1] | **Proto**: the mascot (D24) |
| G6 | axe `region` on open menus [P5] | **Shell**: noted |

## Questions for the maintainer

1. **Markup while writing (C1).** Maren cannot accept `**` and `[[ ]]` appearing as she types; Ilse wants exactly that. (a) Keep it as now: the paragraph being written shows its source, quietly. (b) The paragraph stays formatted while you type, and a mark's markup shows only while the caret is inside that mark (as Obsidian and Typora do); Source (Ctrl+/) shows everything. (c) Never show markup in Live; only in Source. (b) and (c) mean the open paragraph is no longer a plain text area: the semilive editor (ADR 0511) gets a formatted field for one paragraph, with the byte-preservation test as the guard. Recommended: **(b)**, because it serves both, and it is the familiar pattern; it is also the largest piece of work in the rework.
2. **Newspaper layout (F10).** (a) The look decides the layout, as now. (b) Each piece gets a slot (Lead, Column, Box, Full width), and pieces flow in outline order. (c) Free placement on a page. Recommended: **(b)**; (c) is a layout tool, which the RFC cut.
3. **The issue's date (F11).** (a) An Edition gets its own in-world date (and number), and the newspaper look prints it under the shared masthead. (b) Each issue keeps its own copy of the masthead. (c) Placeholders in shared text that each edition fills (new syntax). Recommended: **(a)**; it fits L2 (a frozen in-world date) and needs no new syntax, though it adds a field to an Edition, so it needs its own ADR.

## Next

Fix every **Proto** and **Design** item in the prototype, then run the six personas again on the same tasks, and record the outcome here before the ADRs are written.
