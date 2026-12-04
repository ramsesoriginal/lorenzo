# 0058 - The Writing app, reworked

Status: draft (2026-12-04). Phase 1 of the rework: the inventory, a six-persona debate and its consensus. Not yet decided with the maintainer.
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
