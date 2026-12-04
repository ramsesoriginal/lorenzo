# 0058 - The Writing app, reworked

Status: accepted as the baseline for the design (2026-12-04), decided with the maintainer; the design (Phase 2) may still change it. Phase 0 (the inventory) and Phase 1 (a six-persona debate, its consensus and the maintainer's answers) are written.
Builds on [ADR 0419](../adr/0419-writing-redesign.md) and [ADR 0494](../adr/0494-writing-moves-into-the-web-shell.md) (Writing in the web shell), the design in [docs/design/web/writing](../design/web/writing/README.md) (WR1 to WR12), the web grammar in [docs/design/web](../design/web/README.md) (D1 to D32), [ADR 0511](../adr/0511-the-semilive-lorenzoscript-editor.md) (the semilive editor) and [ADR 0521](../adr/0521-markdown-in-and-out.md) to [ADR 0523](../adr/0523-word-in.md) (Markdown and Word in and out). The transcript of the debate is [the appendix](0058-appendix-the-debate.md).

## Purpose

Writing works: every slice of RFC 0047 is built, and ADR 0494 moved it into the web shell. It still feels like a web application of the 2000s. This RFC reworks the **app itself** (its pages, regions, editor chrome, navigation inside the app and interactions) towards "Word with a few upgrades, or Obsidian with good plugins": familiar at once, near-monochrome, an interface that recedes, helpers that depend on what is being written, and writing that never waits for the network.

Out of scope and unchanged: the web shell (`packages/app-shell`: header, tab bar, status bar, palette, keyboard model, page templates, states), the API and the data model, unless the design truly needs a change, which then gets its own ADR first.

## Phase 0: what the app does today

Read from the code (`apps/writing/src`, 2026-12-04), its README and its 63 end-to-end scenarios, not from the design documents. Nothing here may be lost without a decision; cuts are listed in the consensus.

### Why it feels slow (findings)

- **Full-page reloads after every structural action.** About twenty `location.reload()`, `location.assign()` or `location.replace()` calls in `apps/writing/src/lib`: split, make a Chapter, make a Scene, move a block, undo, make independent, every outline drop, join, applying updates, creating an Edition, switching Write, Outline and Read. Each reload re-reads the entity, the outline chain, the numbering and the drafts.
- **Spinner-first and serial reads.** A work's page waits for `/me`, all libraries, the entity, the writing entry, the editor read and the drafts, in order, before anything shows. The outline tree reads every ancestor one by one, then its word counts one entry at a time on a timer.
- **Three different screens for one work.** The manuscript page (Write), the "outline page" (`compositionScreen`, with the composition tools as folded `<details>` panels) and Read are separate renders reached by navigation; a Book redirects to its first Edition.
- **Panels, not places.** Details, Saved revisions, Export, Move, Extract, Numbering, Contents, Updates, Editions, "Place an existing Chapter" and "Use a Scene" are folded `<details>` sections or dialogs, reached through an "Edition menu" that scrolls to them.
- **Chrome around every block.** Each text block carries its own label, toolbar, editor and selection bubble; a page of twenty blocks shows twenty toolbars.
- **Messages in the page.** Status and warnings are paragraphs above the text ("Saved", "Link copied."), not the shell's status bar and toasts (the status bar does mirror the save state).

### Pages and addresses

| Address | What it is |
| --- | --- |
| `/` | The shelf (Home), in the shell's `list-detail` template |
| `/write/?tenant=&entry=` | A work: the manuscript page for a Scene, a Chapter, an Edition, a Carrier or a biography with its own text; a Book redirects to its first Edition |
| `/write/?…&view=outline` | The outline page of an Edition or Chapter (composition tools) |
| `/read/?tenant=&entry=` | Read: the assembled manuscript, continuous |
| `/review/?tenant=&review=` | A reviewer's page for one Edition (the `?review=` link is never changed) |
| `/auth/redirect/` | Sign-in return |
| Old `?entry=`, `?view=` on `/` | Redirect to the new addresses, keeping the fragment |

### The shelf

- **Start writing** (primary): an untitled Scene opens at once; a title field beside it names it first.
- **Start something else** menu: Chapter, Book (with its first Edition), Carrier, Character biography, each with one plain line; **Import Markdown or Word files** and **Import a folder of Markdown or Word files** (`.md`, `.markdown`, `.txt`, `.docx`; one file becomes a Chapter, several a Book with a Chapter each, in name order; `[[links]]` kept and counted for the link review; Word pictures not imported).
- **Continue with …**: the work last opened in this browser.
- **Filter**: All, Books, Chapters, Scenes, Carriers, Biographies; **search** by name; a count of works shown; each row says when it was last edited (ADR 0519).
- **Shared with you to review**: Editions shared with this account.
- Empty state with the `empty-manuscript` mascot; a no-match state.
- Library switcher, palette, bell, account: the shell's.

### A work's page (Write)

- **Page head**: the way back ("Your writing"), the title, **Rename** (a dialog), **Save now**, **Focus** / Leave focus (hides the header, footer, drawer and controls; failures stay visible), **Outline** and **Read** links (Outline only for structured works), **Layout** menu (Source, Split, Live; remembered in this browser), **Side views** toggle.
- **The page is blocks** (the bundle editor's `blocks` option): a grip on each text block, picture and child Chapter; the grip's menu by click, right-click, the Menu key, Shift+F10 or a long press; **Alt + arrow** moves a block; a quiet **plus** between and after blocks adds text or a picture; **Select this block**, Shift-extend, and a **selection bar** ("N blocks selected": Make a Chapter, Make a Scene, Clear selection).
- **Block menu**: Split here (at the caret's section, safe boundaries only, refusal in words), Move to another Chapter (ADR 0520), Make a Chapter, Make a Scene, Copy link, Remove.
- **Each text block's editor** (`@lorenzo/lorenzoscript-editor` or, in Live, `@lorenzo/lorenzoscript-semilive-editor`): toolbar Bold, Italic, Heading, Bullets, Link, Entity link, Undo; Write and Preview tabs (Source) or side by side (Split); Live shows each paragraph formatted and opens the clicked one as source (Enter new paragraph, Shift+Enter line break, Escape, arrows across paragraphs, selection snaps to whole paragraphs, undo across paragraphs); **paste from Word** keeps headings, bold, lists, links and tables (Ctrl+Shift+V plain); **find and replace** (Ctrl+F, Ctrl+H); **`[[` completion** of entry names; **quiet highlighting** of the source.
- **Selected words bar**: Link these words (the reviewed entity link of ADR 0396), Make bold, Make italic.
- **Undo after a structural change**: Undo split, Undo Chapter, Undo Scene (ADR 0513, 0515, 0517), once, on the page it leads to.
- **A shared telling**: a sentence, **Make independent**, **Edit shared Scene**, Details.
- **A joined Chapter**: its notes, a link to the joined section, and any unsent draft from before the join as read-only text to copy.
- **Side views** (a drawer docked from 1100px, a sheet below; Close side views):
  - **Word count** card: direct prose including unsent edits; **personal length targets** (draft and reading, ADR 0383); **session goal** (Start, net words added after Start, Finish; per tab, account and library, ADR 0394); **writing timer** (minutes, start, pause, resume, reset; survives reload in the tab, ADR 0393).
  - **Details**: title and Save title, the recovery sentence, the **audience control** (who may read this text), Review and reviewers link (Editions); and, by kind: **viewpoint** (a biography) and Clear viewpoint, **world references** and Remove reference, **Check names** (suggested Being references, ADR 0395), **Suggested periods** and the Period lookup, Clear period (ADR 0397), **Repository comparison** and **Composition updates** for copies.
  - **Export** (a dialog): Preview saved writing, Download LorenzoScript (ZIP with manifest), Download Markdown, Download Word, Print / Save as PDF; refuses very large exports; says unsent changes are left out.
  - **Saved revisions**: a list by date; open one to preview it; **Load this revision as a draft**.
- **Save states**: Unsaved changes, Saving…, Saving your latest changes…, Saved, Recovered your unsent draft from this browser, "Your draft is kept here. Use Save now to retry", browser recovery unavailable (keep the tab open), **conflict** (the manuscript changed elsewhere: autosave stops, the saved version is shown, Keep my draft / Use saved, and Other unsent drafts from other tabs), access lost (draft hidden, not restored). Mirrored in the shell's status bar with the word count.
- **Leave dialog**: Stay and keep writing, or Leave anyway, when work is neither saved nor kept in this browser.

### The outline

- **The outline tree** beside every page of an Edition or Chapter: pinned open from 1100px, an **Outline** button and panel below; Chapters opened on demand; numbers from Numbering; words of each row's own prose; the current page marked; the other Editions of the Book listed as drop targets.
- **Drag on the tree**: a Chapter from the page onto a row nests it; onto a row's top or bottom edge places it before or after; onto an ancestor promotes it; within its parent reorders; **Alt while dropping joins** (into the Chapter before, or into the parent) after a confirmation; onto another Edition moves it there.
- **The outline page** (`view=outline`) of an Edition or Chapter: Write, Read, Up to parent, Review and reviewers, the **Edition / Chapter menu** (Composition updates, Numbering, Contents, Export, Move, Extract a Chapter, Extract a Scene), and the parts as rows with a grip (drag before or after, Undo), **Move up / Move down**, **Remove from outline** (keeps the text and subchapters), **Add chapter** (a title), **Place an existing Chapter** (Find Chapters), **Use a Scene** (Find Scenes, a new telling), **Editions** (Create independent edition: a private copy without notes or history), **Join with previous** and **Join into parent** with **Undo join** (ADR 0348, 0374, 0518).
- **Move** (ADR 0344): find an Edition or Chapter by title, choose a position, Promote one level, Make unassigned; a Chapter moves with its subtree; refused when it would widen readers.
- **Numbering** (ADR 0380): per level format, start and restart; per Chapter override, unnumbered, restart, end.
- **Contents** (ADR 0381): list, depth, template with `{title}` and `{number}`, include or exclude each Chapter; Contents, Index and Glossary Chapter kinds.
- **Carriers** (ADR 0379): Carrier form (prototype parents), Covered writing (whole Editions, Chapters, Scenes, tellings or a single block, ordered, interleaved with direct prose), Include whole writing, Remove coverage.
- **Composition updates** (ADR 0438): compare against the original copy, keep or take each change, **Select all clean**, apply together; the older text-only **Repository comparison** (ADR 0398, 0429 to 0436).

### Read and review

- **Read**: the assembled manuscript continuously, numbered, with contents; Word count of the reading, a highlighted passage or chosen blocks; the reading target; Export.
- **Review and reviewers** (Authors): add an existing account by email, the review address to share, Revoke review access.
- **The reviewer's page**: the Edition only; **Add note** under each part (the "Note on" choice), Save note, Edit your note; who sees it said plainly; a sheet on a phone with a sticky "Write a note"; a revoked review is one sentence (within 30 seconds or on return).

### Keys

| Key | Where | Does |
| --- | --- | --- |
| Ctrl/Cmd+K, `?`, G then W | Shell | Palette, the shortcut list, go to Writing |
| Ctrl+B, Ctrl+I, Ctrl+K (and the editor's other action keys) | Text editor | Bold, italic, link, and the rest of the editor's actions |
| Tab, Shift+Tab; Escape then Tab | Text editor | Indent, outdent; leave the editor |
| Enter (in a list) | Text editor | Continues the list |
| Ctrl+F, Ctrl+H | Text editor | Find, find and replace |
| Ctrl+Shift+V | Text editor | Paste plain |
| `[[` | Text editor | Name completion |
| Enter, Shift+Enter, Escape, arrows, F2 | Live | New paragraph, line break, close, move between paragraphs, open |
| Alt + Up/Down | A block's grip | Move the block |
| Menu key, Shift+F10 | A block's grip | The block menu |
| Alt while dropping | Outline tree | Join |

Not built though named in WR12: Ctrl+Alt+1 to 3 (headings), Ctrl+S (Save now), Ctrl+P (print), Ctrl+E (Write and Read).

### Rules that hold (from the design, "What stays true")

Writing is never lost quietly; recovery says what it is; restructuring checks first and leaves a revision; removing a place never removes the writing; a shared telling looks different from an independent one; coverage is not access; reviewers see only their own notes and the Edition; counts say what they count; large works stay fast; the API decides every permission.

## Phase 1: the debate

Six personas argued in four rounds, each a separate agent, with the moderator passing the positions between them: an amateur author who only knows Word (Maren), an expert author from LaTeX and Scrivener (Ilse), a player writing his character's book (Tobi), a DM making an in-game newspaper (Sanne), a designer guarding the web grammar (Kai) and a power-user DM writing perspectives and prepping alternatives (Rafael). Round 1 stated needs, Round 2 attacked and defended, Round 3 reworked, Round 4 fought over what was left. The full transcript is [the appendix](0058-appendix-the-debate.md).

**Where they converged by Round 4, without the moderator deciding:** no reloads; one page per work, with Write and Read as its two states (Ctrl+E); one formatting bar, not one per block; a grip only on the block being worked in; Live by default and Source one key away, never in the page head; the title edited in place; Share as a button that says in words who can read; audience badges only where a part differs from its parent; a Compare view for any two texts in place of a new kind of telling; looks and newspaper styles as one "named styles" mechanism applied at reading and print; an editor that stays ink on white; every key also a click, a menu entry and a palette action; no read receipts, no contradiction detection running by itself, no permanent cast panel.

**Facts the moderator checked against the code**, because the debate leaned on them:

- Audience is held per piece of Information: an entry may hold several, each with its own readers ([the domain](../domain/entities-knowledge-and-visibility.md)). A work's prose is one Information of type `manuscript`, whose text blocks and pictures are in reading order and share its audience (`apps/api`, `manuscript_block_moves.py`: "These Chapters have different sharing"). A passage with narrower readers placed inside that order is therefore a model change.
- The server's undo of a split, an extraction or a join (ADR 0513, 0515, 0517, 0518) answers 412 if the entry changed since, "which includes any later edit". A stack of several structural undos cannot rely on it once the person types.
- The export limits (5,000 entries, 20,000 occurrences, 50 MiB) do not touch a 120,000-word novel; Ilse's fear of a refused export does not hold.
- There is no API read of word counts per outline row (ADR 0494, W4: one read per row, on a timer).
- The shell's status bar takes the app's meta as a string (`statusBar({ meta })`); it cannot be clicked today.
- D25 already says that in an editor Ctrl+K inserts a link and the palette opens with Ctrl+Shift+K; Ilse's call to keep Ctrl+K as the palette contradicts the shell, which stays.

## Consensus

Where the personas still disagreed, the moderator decided and says why below, or lists the point as an open question for the maintainer. Persona keys: **M** Maren, **I** Ilse, **T** Tobi, **S** Sanne, **K** Kai, **R** Rafael.

### Decisions on the remaining conflicts

1. **Read is one state, shaped by the work's look; "at the table" is Read in Focus.** All six ended here in Round 4 (Kai withdrew his three states). Ctrl+E is the only switch between Write and Read; nothing else is a view. Focus (Ctrl+Shift+F, or the page's "⋯" menu) hides the chrome, raises the type one step and turns pages by arrow or swipe.
2. **The editor stays ink on white.** It takes a look's typeface and measure (type, not colour); paper tone, drop cap and title page appear in Read and print only. Kai withdrew the tone; Ilse's point decides it: in Live the paragraph being written turns into source, so a "dressed" editor flickers on exactly the line the caret is on, and every state colour would need four contrast audits instead of one. Tobi gets the look one key away, in under 100ms.
3. **Audience marks only where a part differs from its parent, and the Share button always names the work's readers in words** ("Only you", "Everyone at the table"). This answers Sanne's leak case (a whole issue open to the table) without a label on every piece, which Rafael showed the eye learns to skip. **A restricted passage stays inside its Scene or Chapter** (decided by the maintainer, 2026-12-04, replacing the moderator's first answer, which split it out into a Scene of its own): it is another text about the same Scene, not a new one. **Who can see this…** on a selection or a block makes that passage a text of the same work with narrower readers, in its place in the reading order, badged ("GM only"), and with every LorenzoScript feature (footnotes, links, `[[links]]`, tables, maths) as in any text block. Readers outside its audience read the work without it; nothing says how many such passages there are (D24). This needs a model change and is S3 below, with its own ADR; until it is built, the action is not offered.
4. **Ctrl+Z follows focus** (Ilse, Sanne), not one timeline across the page (Maren, Kai, Rafael). In a text block it is that block's undo, as now (Live undoes across its paragraphs). Outside a text block (the rail, a grip, the page) it undoes the last structural change, several steps back. Every structural change also shows a toast with **Undo**, and "Undo <what>" stays in the palette, so Maren always has a visible way. Reason: one merged timeline would need an editor engine over all blocks (decided against in November), and a Ctrl+Z in Chapter 30 that silently reorders Chapter 4 is worse than two honest scopes. Moves, reorders, promotions and removals undo by the opposite write and stack freely. Split, extraction and join use the server's undo; when it refuses, the toast says why in words and opens the revision from before ("Your text is safe: the version before the join is in History").
5. **Structure is visible from the first second for anything with Chapters.** The rail is pinned for a Book or Edition wherever it fits (Ilse, lowering Kai's threshold), and an **Outline** button stays in the page head when it does not. Rail rows drag from anywhere on the row and have a menu (touch) as well as keys.
6. **What ships with the rework and what follows.** Rafael's line, adopted: what only reads data or rearranges what exists ships with the rework; what changes stored syntax or the model follows, each with its own ADR. Two small API changes are needed for the rework to feel right (batched word counts; undo that refuses only when the content changed) and are asked as questions below, not assumed.
7. **The first screen** was the maintainer's, since it reverses a decision of 2026-11-18 (WR12, A1): the first button makes a Book (Q1, answered below).

### Features, by priority

**Must: the rework itself (no change to the API or model, unless Q4 says yes)**

| # | Feature | For | Replaces or keeps |
| --- | --- | --- | --- |
| M1 | **One page per work.** Write and Read are states of it (Ctrl+E, a Write/Read switch in the head); the outline page goes, its parts move to the rail, menus and settings places. No full-page reload after any action: changes update in place, structural ones animate into place (FLIP) and are pending in place until the server answers | all | The three screens, the ~20 reloads, `view=outline` (redirects to the page) |
| M2 | **Fast open.** Reads in parallel, not in series; the page paints from the shared read cache and the local draft first, then reconciles; the rail and counts fill in behind | all, K | The serial chain and the welcome spinner |
| M3 | **The page head is short:** title edited in place, Share (the audience in words), Write/Read, Outline when the rail is closed, and "⋯" (Focus, Source, Details, History, Find in work, Export, Settings of the work) | M, T, K | Rename, Save now, Focus, Outline and Read links, Layout and Side views buttons |
| M4 | **One formatting bar** for the page, following the caret: Bold, Italic, Heading, List, Link, **This is…** (link to an entry, first when the selected words match one), **Who can see this…** (from S3). On selection on desktop, docked above the keyboard on a phone; a setting docks it under the head or turns it off. The default on desktop is tested in Phase 2 (Q7) | M, T, I, K | A toolbar and label per block; the separate selected-words bar |
| M5 | **One grip, on the block being worked in.** The block menu by click, right-click, long press, Menu key, Shift+F10 and the palette: Split here, Move to…, Make a Chapter, Make a Scene, Who can see this… (from S3), Copy link, Compare with…, Remove; each entry shows its key | M, I, K | A grip on every block |
| M6 | **The outline rail:** pinned for structured works where it fits, a left sheet otherwise; arrows move between rows, Alt+Up/Down reorders, Alt+Right nests, Alt+Left promotes, a key joins after the existing confirmation; drag from anywhere on the row; a row menu for touch (Move up, Move down, Join, Remove from outline, Add chapter, Place an existing Chapter, Use a Scene); numbers, word counts and audience badges on rows; other Editions as drop targets | I, M, S, R | The tree and the outline page's rows, Move up/down buttons, folded "Place" and "Use a Scene" |
| M7 | **Undo** as decided above: focus-scoped Ctrl+Z, a toast with Undo for every structural change, several steps back | I, M | The one-time Undo line on the page an action leads to |
| M8 | **Keys** (each also a menu entry and a palette action): Ctrl+S save now, Ctrl+E Write/Read, Ctrl+Alt+1 to 3 headings, Ctrl+P print, Ctrl+/ Source, Ctrl+\ rail, Ctrl+Alt+I inspector, Ctrl+Shift+F Focus, Ctrl+F and Ctrl+H find and replace, Ctrl+K link (D25), Ctrl+Shift+K palette (D25) | I, K | The keys WR12 named and nobody built |
| M9 | **Live by default; Source one key away**, remembered per browser, never in the page head. A test proves the stored text is exactly what was typed in either layout | I, M, T | The Layout menu (and Split, cut by Q2) |
| M10 | **The inspector** (Ctrl+Alt+I, "⋯ › Details", a tap on a mark): This text (description, notes, viewpoint, period, world references, Check names, Suggested periods), On this page (the people and places linked), Copies (a telling's source, Make independent, copies of the same Scene, composition updates). Closed by default; a right pane from 1440, a sheet below | M, R, K | The side-views drawer's Details |
| M11 | **The entry card:** focus, tap or Enter on a `[[link]]` opens a small card from `@lorenzo/entry-preview` (hover may preview, never alone) | M, T | Nothing: the facts are only in other apps today |
| M12 | **Share** opens who can read the work (the audience control) and reviewers (add by email, the review address, revoke), in plain words; badges where a part differs | T, M, S, R | "Review and reviewers" link, the audience control in Details |
| M13 | **History as a place:** revisions by date and by who, **Compare** any two word by word (inline or side by side, computed in the browser), restore one passage or load the whole as a draft | I, R | The Saved revisions panel |
| M14 | **Compare** any two texts the person can read: two revisions, two Editions, two independent tellings of the same Scene; two columns at 1440, one with a switch below | R, I | Nothing (new view over existing reads) |
| M15 | **Find in work:** a full page of hits across every text block of the work, with context, Replace all (a revision is saved first, automatically named, and Undo is offered), match case, whole word, and regular expressions under More options | I, M | Find and replace per block only |
| M16 | **Settings places** (D21 settings template) for Numbering, Contents, a Carrier's form and coverage, and Editions (new Edition, "New from this one" for Sanne's issues); opened from "⋯", the rail's root row and the palette | K, S, I | Folded panels and the "Edition menu" that scrolls to them |
| M17 | **Count, goals and the timer** in the inspector's Count section, reached from "⋯", the palette and a click on the status bar's word count (Q3: yes) | M, K | The Word count card in the drawer |
| M18 | **Read**: the assembled work, numbered with contents for structured works; the reading count; Export; reviewers' **Add note** as today; Focus for the table | S, R, T | The Read screen |
| M19 | **Messages move to the shell:** the save state to the status bar (as now), confirmations and Undo to toasts, conflicts and access to the state strip (D13), in plain words with icon and pattern; nothing printed above the text | T, M, K | Status and warning paragraphs over the page |
| M20 | **Plain words before domain words**: the start menu and the block and row menus describe each kind in one line ("A Carrier: an in-world document, such as a codex or a scroll"); a word like Edition or telling appears only where that thing is in use (Q5) | M, T | Labels that assume the vocabulary |

**Should: their own ADRs, as stacks after the rework, in this order**

| # | Feature | For | Needs |
| --- | --- | --- | --- |
| S1 | **Batched word counts** for the outline (one read for a tree) | I, K, R | An API read (Q4); asked to come before M6 ships |
| S2 | **Undo that refuses only when the content changed**, so several structural undos still work after typing elsewhere | M, I, K | An API change to ADR 0513 to 0518 (Q4) |
| S3 | **Restricted passages**: a text block (or a run of them) inside a Scene or Chapter with its own readers, in its place in the reading order, with all of LorenzoScript (footnotes, links, tables, maths); badged where it differs; left out, without a trace, for anyone outside its readers in Read, review, export and counts | T, R, S, M | A model ADR: per-block audience in the manuscript, or several manuscript texts of one entry interleaved in one order (the ADR chooses); the splitter's footnote rule (ADR 0347) where a footnote crosses the boundary |
| S4 | **Named styles and looks.** A style is a class on a block (Epigraph, Notice box, Two columns, Pull-quote, Front page); a look (Plain, Book, Tome, Scroll; one flat paper tone and one ink, at least 4.5:1, no texture, no blackletter body) is a preset of styles for a whole work. Read and print share one stylesheet; Word gets a paragraph style of the same name; Markdown a fenced div. In the editor a styled block shows a quiet label | T, S, I | A syntax and storage ADR |
| S5 | **Bylines**: an optional "written by" on a part, linked to an entry, shown as a quiet label | S | A model ADR |
| S6 | **Round-trip import**: the LorenzoScript ZIP read back in; a folder of folders becomes nested Chapters; front matter becomes description and notes | I | An import ADR |
| S7 | **Alternatives**: a Chapter kind whose child Scenes are alternatives, one of them chosen on the server; only the chosen one is read by anyone but the Author; "1 of 3" in the margin only where one exists; switched by one tap or Ctrl+[ and Ctrl+] | R, S | A model ADR |
| S8 | **Comments on a passage** for Authors and reviewers (WR12 C2, already wanted) | T, I | Its own stack, already planned |
| S9 | **Cross-references** to Chapters and Scenes by identity (`[[#`), shown with the current number | I, R | A syntax ADR |
| S10 | **Read as…**: what a given account would read in this work, answered by the API | R, S, T | An API read |

**Later**

| # | Feature | For | Why later |
| --- | --- | --- | --- |
| L1 | A Word file returned with changes, compared against the Edition sent, on the keep-or-take screen | I | Reuses Compare (M14) and Word import; one editor's workflow |
| L2 | An in-world date as a frozen reference to a calendar entry, with "Update date" | S, R | Reuses the cross-reference resolution (S9) |
| L3 | Citations (`[@key]`) kept untouched through import, editing and export, with no interface | I | Pass-through only; a syntax promise |
| L4 | Search across all writing (WR12 C4) and a second pane (C5) | I, R | Already decided as stacks of their own; Compare covers the urgent part of C5 |

### What is cut, and what stays as it is

**Cut or not built** (none of these is built today, except where marked):

- **Read receipts** ("who has read it"): a privacy change at a game table (K, R; T conceded).
- **Contradiction detection** that runs by itself, and Maren's "Check my facts" over prose: guessing over prose, rejected by five of six. "On purpose, because…" goes in the Scene's existing notes (R).
- **Sibling tellings** as a third telling state: Compare (M14) covers the need (R conceded).
- **A permanent cast panel**: the entry card (M11) and the inspector's On this page cover it (M conceded).
- **Three Read states**: one Read and Focus (K withdrew).
- **A paper tone in the editor** (K withdrew).
- **Columns while typing**: columns exist in Read and print only (S conceded).
- **A Scrivener importer** (I conceded; S6 covers it).
- **Styles from a reference .docx** (I conceded).
- **The Split layout** (built): cut by the maintainer (Q2).
- **The outline page as a screen** (built): its functions move (M6, M16); its address redirects to the work's page. No function is lost.
- **The welcome spinner before a work** (built): replaced by cache-first painting (M2).

**Stays exactly as it is:** the web shell and its keyboard model (D25), apart from the additive status-bar option of Q3; the API and the data model, apart from what Q4 and the Should stacks ask; autosave, browser recovery, conflict handling and the leave dialog (their words move to the shell's places, M19); every structural operation and its checks and refusals; counts, targets, session goals and the timer and what they count; export (LorenzoScript ZIP, Markdown, Word, Print / Save as PDF) and import (Markdown and Word); the reviewer's page and its `?review=` address; the addresses `/`, `/write/`, `/read/`, `/review/` and their redirects; paste from Word, find and replace, `[[` completion and quiet highlighting; the shelf's filter, search, last-edited times and "Shared with you to review"; every rule in "What stays true".

### Design requirements

- **Chroma budget.** The app's chrome has no hue. Archive Blue appears in four places only: the caret, the selection (D11), the focus ring and the one primary action on a screen. A problem or a state uses the shell's state strip and status bar, each with an icon, a word and a pattern (principle 3). Links to entries are a dotted underline in ink, not blue. A shared telling is a hatched left rule with an icon and the word "Shared". Audience badges are the neutral badge (D10). A look's paper tone belongs to Read and print only (S4).
- **Density.** The writing column is the editor's 720px measure (D21) in the Reading role (18 to 20px Newsreader); a look may set 640 to 820px. The rail is 260px with Compact rows (36px) on a fine pointer; nothing in the chrome is under 13px; 44px targets on touch at every density.
- **Regions.** 1440: rail, a 56px gutter for the grip, the page, a 56px gutter for marks, the inspector on demand (340px). 834: the page full width; the rail a left sheet; the inspector a right sheet; Compare one text with a switch. 430: the head holds title, Share and "⋯"; formatting docked above the keyboard; marks as chips at the start of a block; the rail a left sheet; the inspector, menus and dialogs bottom sheets (D26).
- **Motion.** 150 to 220ms for small changes, 220 to 320ms for sheets and the rail, structural changes animated into place (FLIP); every opening, closing, moving or switching thing has a transition (principle 10); with reduced motion nothing moves and nothing reloads.
- **Accessibility.** WCAG 2.1 AA: axe clean in light and dark on every state of every slice; text 4.5:1, controls 3:1 (D6); one landmark per region; the rail is a tree with roving focus; every drag has a keyboard and a menu path; hover is decoration only; live regions for pending and settled structural changes; focus never lost after a change in place.
- **Keyboard.** M8, the rail keys of M6 and the shell's D25. Every key is also a menu entry that prints it, and a palette action. A switch for single-key shortcuts (D25) covers any added later.
- **Empty and error states.** A new work: "Start typing. Select words to format them." (no coach marks). A work that cannot be read: the shell's page states with the mascot (D24). A refused action: a toast in words with what is kept and what to do (open History, review sharing). Offline or a failed save: the status bar and state strip as now; writing goes on into the local draft.
- **Performance budgets**, measured before the first slice and after each: keystroke to paint p95 under 50ms on a 100,000-word Edition in Live (only blocks in view are rendered as formatted); open a work under 300ms from the cache and under 1s from the network; Write and Read switch under 100ms with no network; a structural change shown pending in place under 100ms; the outline's counts in one read (S1).

### Familiar patterns we copy

| From | Pattern | Here |
| --- | --- | --- |
| Word | Navigation pane of headings and chapters | The rail (M6) |
| Word | Mini toolbar on a selection | The formatting bar (M4) |
| Word | Word count in the status bar opens statistics | Count (M17) |
| Word, Docs | Ctrl+S, Ctrl+Z, Ctrl+P, Ctrl+B and I, heading keys, right-click menus | M5, M7, M8 |
| Google Docs | A Share button that names who can read | Share (M12) |
| Google Docs | Version history as its own page, named versions, compare | History (M13) |
| Google Docs | Comments in the margin | S8 |
| Obsidian | Live preview with source a key away; Ctrl+E to read | M9, M1 |
| Obsidian | `[[` completion, a card on a link, the command palette | Built; M11; the shell |
| Obsidian, VS Code | Search across files as a page of hits | Find in work (M15) |
| Scrivener | The binder driven by keys (here Alt+arrows) | M6 |
| Scrivener | Compile formats as presets of styles | Looks (S4) |
| iA Writer | One quiet column; focus mode | The page, Focus |
| Notion | A block handle shown on the block being worked in | M5 |
| Bear, Ulysses | Markup that recedes | Live and quiet highlighting (built) |
| Apple Books, Kindle | Full-screen reading with arrow or swipe page turns | Read in Focus (M18) |
| Homebrewery | A book's look chosen once | Looks (S4) |

## The maintainer's answers (2026-12-04)

The consensus is accepted as the baseline for the design; it may change once the design is drawn.

1. **Q1. The first button makes a Book.** "Write a book" makes a Book with its first Edition and Chapter 1, the caret in it, the word Edition never shown; the menu beside it keeps "A single scene", "A chapter on its own", "An in-world document" (Carrier), "A character's account" (biography) and the imports. This replaces WR12 A1 (2026-11-18). The shelf stays Home, with Continue as its first row, opening from the cache.
2. **Q2. The Split layout is cut.** Live and Source remain; Source keeps its Write and Preview tabs.
3. **Q3. The status bar's word count can be clicked**, opening Count (goals, the timer), through a small additive option in `@lorenzo/app-shell` with its own ADR. The status bar may carry other functions of the work where that makes sense (for example the links to this work, the backlinks of WR12 B5); each is proposed in the design.
4. **Q4. Both API changes, yes:** a batched read of word counts for an outline (S1) and undo that refuses only when the content changed (S2), each with its own ADR and PR before the slice that draws it.
5. **Q5. Domain words stay**, each with a one-line description where it is chosen and shown only where that thing is in use; "Who can see this" replaces "audience" everywhere in the interface.
6. **Q6. The Should stacks in the order listed** (S1 to S10), with S1 and S2 in the rework.
7. **Q7. The formatting bar's desktop default** is decided in Phase 2, from the prototype.

And one correction to the consensus: **a restricted passage is not split out into a new Scene.** It is another text about the same Scene, in its place, with all of LorenzoScript (decision 3, S3).
