# Lorenzo Writing

A quiet writing surface for library and repository Authors. Start with a standalone Scene,
an unassigned Chapter or a Book. Books create their first Edition automatically. Write
LorenzoScript and ordered pictures, nest Chapters in an outline, interleave them with prose,
and read the composition continuously. Another Edition independently copies the manuscript.
Descriptions and notes stay separate. See [RFC 0047](../../docs/rfcs/0047-lorenzo-writing.md) and ADRs 0327–0329, 0341–0348, 0374 and 0378–0382.

The outline offers explicit up/down ordering and placing unassigned Chapters; removing a Chapter
from an outline keeps its text and subchapters. Edition copying starts private, without copying
notes or history. All editing retains conditional autosave, per-account browser recovery and
saved prose revisions. Personal length goals, session goals and timers, reviewed name/date
suggestions and manuscript repository updates are available; their details appear below.

Scene reuse creates a separate telling each time. A shared telling reads the Scene manuscript;
Make independent copies its current prose and pictures before editing. Viewpoints and world
references are explicit choices in Details, with no inferred Events or sharing. Character
biographies are private Being entries intended for writing, without campaign or inventory powers.

Authors can open Review and reviewers for an Edition, add an existing signed-in account by
email, and share its review address. The grant covers only that Edition's manuscript tree and
pictures. Reviewers read and write their own LorenzoScript notes, visible only to them and
Authors. Revocation closes subsequent reads and clears an open review at its next revalidation
(within 30 seconds, or on returning to the page). Reviews do not grant library membership,
source Scene access, research, editing or saved history. Grants and review notes are excluded
from repository copies and releases. Review notes use explicit Save; they are not stored offline.

## The interface

Writing is on the web shell ([ADR 0494](../../docs/adr/0494-writing-moves-into-the-web-shell.md)).
It has four pages: `/` is the shelf, Home (RFC 0058 Q1): **Write a book** makes a Book with its first
Edition and Chapter 1 and opens Chapter 1 with the caret in it, and the menu beside it starts a
single scene, a chapter on its own, an in-world document (a Carrier) or a character's account (a
biography), or imports. Every new work opens ready to type. Continue where you stopped is the first
row, then your works with filter and search and when each was edited
([ADR 0519](../../docs/adr/0519-the-shelf-shows-when-a-work-was-edited.md)), then Shared with you:
the Editions others ask you to review. A new account sees the empty-manuscript mascot. And
`/write/`, `/read/` and `/review/` are a work's page (the old `?entry=` addresses redirect; `?review=` is never changed; `/review/` serves the same
page as the others). A work's page has a page head, a drawer of side views, the save state and
word count in the status bar, and a leave dialog. The page is blocks (a grip and menu on each
part, Alt with the arrow keys, a plus between parts, selecting parts, Split here, Make a Chapter
or a Scene, move to another Chapter from the menu, [ADR 0520](../../docs/adr/0520-move-a-block-to-another-chapter.md)),
with the Layout menu (Source, Split, Live, the last from `@lorenzo/lorenzoscript-semilive-editor`),
paste from Word, and the outline of the work beside its pages, where parts
and Chapters can be dragged; closed, it gives its room back to the page. The name in the page head
names the work: a Book and its Edition together while they share the name. The ⋯ menu deletes it,
and asks whether its chapters are kept on Home, each on its own (the default), or deleted too. Chapters are added from the book's row in the
outline, from a row's ⋯ (Add a chapter after), or from the plus at the end of a page, which also
places a chapter written before or a Scene from elsewhere. A chapter opens with its title ready to
type, and a title is written on its page like its text. A part's page lists the parts inside it,
which can be dragged onto the outline. **Contents and numbering** (from ⋯, or the book's row) is one
page of settings, each saved as it changes: the numbering levels, the contents list, a chapter's own
number and what it is, the Editions, and composition updates. The page keeps one undo history
([ADR 0540](../../docs/adr/0540-one-undo-history-for-the-writing-page.md)): typing, in steps a pause,
a new paragraph, formatting or a move elsewhere ends, and every structural change (split, Make a
Chapter or a Scene, a move to another Chapter, the part's own blocks moved, added or removed, the
outline's changes), in the order they happened. Ctrl+Z and Ctrl+Shift+Z undo and redo from
anywhere on the page, a message's Undo takes back its own step, and the palette's first entry is
"Undo: …". A step checks that it still applies, and refuses in words, pointing to History, when
a later change depends on it. Two places open over the part, which stays as it was beneath them,
caret and unsaved typing included, until the head's back arrow or Escape: **History and compare**
lists the part's saved versions by date, compares any two (or one with the page as it is) word by
word on the source, side by side on a wide screen and switched on a phone, restores the older
version's paragraphs that a selection touches (or the one reached by Tab, with Enter), and loads a
whole version as the draft; **Find in work** (Ctrl+F, Ctrl+H to replace) searches every part's
texts at once, footnotes included, read in one go
([ADR 0542](../../docs/adr/0542-one-read-for-an-outlines-texts.md)), with match case, whole words and
patterns under More options. Restoring, loading and Replace all are each one step of the history;
the database keeps the version from before every change, so a replace is also in History. Named
versions, and who wrote each, need the API to record them and are not built yet. **Read** ends each
chapter with its notes, numbered through the chapter, and a note's number opens the note in place
beside its words. **Focus** (Ctrl+Shift+F) hides the chrome, sets Read's type a step larger, turns
Read's pages with the arrows, Page Up and Down and Space, and leaves by Esc or a "Leave focus" button
that fades in on any pointer, touch or Tab. **Print** (Ctrl+P) prints Read and nothing else of the
screen, each chapter on a new page, and goes back to Write when started there. Read and print show the
work's look ([ADR 0553](../../docs/adr/0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)),
chosen with **Look…** in ⋯ (Plain, Book, Tome or Scroll) and kept on each Edition, and print what you
read: choosing another reader needs the API to answer for them (S10). Export, composition
updates and the repository comparison are dialogs. What each part still lacks is tracked in issues;
the state of each slice is in the ADR.

## Bylines

A Scene told in a work, a Chapter, or a Scene, Chapter or Carrier that stands alone can say who
wrote it in the world ([ADR 0564](../../docs/adr/0564-a-part-says-who-wrote-it.md)). The chip under
its title, "Add a byline" or "by Orlea Vint", opens the Byline menu:

- the entries the work's bylines already name, then **Find an entry…**;
- **Type a name…** for a name that is no entry;
- the bylines in use, each with Remove and Move up or down;
- **No byline**.

Each change can be undone. Read and print set the bylines under the part's title, as its look
styles them. An entry's name opens its card, which lists under "Wrote" every part it signed that
the reader can see. A reader who can't read an entry sees nothing of that byline.

Exports carry bylines too:

- **Word:** a paragraph in the style "Byline", made from Normal.
- **Markdown:** a line `*by Orlea Vint*`.
- **LorenzoScript ZIP:** the manifest lists each part's bylines, with the entry's id or the typed name.

Word and Markdown coming back in leave a byline as its words.

## Newspaper slots

An Edition can take the **Newspaper** look, in the Look sheet: "Pieces side by side on a three-column
page, each in its slot" ([ADR 0544](../../docs/adr/0544-a-newspaper-piece-takes-a-slot-on-the-page.md)).
Its pieces are the parts placed directly in it. Under a piece's title, beside its byline, the chip
"On the page: Column" opens the slot menu:

- **Lead:** two columns wide;
- **Column:** one column, the plain setting;
- **Box:** one column, ruled round;
- **Full width:** across the page.

Each change can be undone. In another look, the menu says that slots show in the Newspaper look.

Read and print set the pieces in outline order on a grid of three columns, under the issue's name:

- On a narrower reading column the grid has two columns, and on a phone one.
- Print always has three.
- Each piece ends with its own notes.
- Its byline is set in small capitals, to the left.
- The Edition's own text, if any, stands above the grid.

Word can't set pieces side by side, so a Newspaper work's Word file sets them one after another in
continuous sections: a Full width piece across the page, a Lead in two columns, and the Columns and
Boxes after it in three, a Box's paragraphs ruled round. The export dialog says so. Markdown leaves
slots out.

## An issue's number and date

An Edition is also an issue, with its own number and its own date in the world
([ADR 0545](../../docs/adr/0545-an-edition-has-its-own-number-and-in-world-date.md)). Its settings have a **This issue**
section:

- **Number:** saved as it changes, with Undo.
- **In-world date:** "Set the date" opens the period picker in the dialog "The date of this issue",
  for a day, a month or a year of a calendar in the library. Saving makes it the Edition's date,
  with Undo.

With a number, the Edition says "Issue 14" under its name in the rail and in the line under its title,
unless its name already says it. Read and print set the dateline "No. 14 · 14 Reaping 1347" under
its name, in small capitals: under the Newspaper's masthead between rules, and on Book's title page.
The exports carry it too:

- **Word:** a paragraph in the style "Dateline" under the title.
- **Markdown:** an italic line, `*No. 14 · 14 Reaping 1347*`.
- **The printable export:** a line set as Read sets it.

A numbered Edition, or one in the Newspaper look, offers **New issue from this one** in its rail
row's menu. It copies the issue as "Make another edition" does, names it "Issue 15", opens it at
"Set the date", and says what the new issue shares with the old one and what it copies.

## Moving writing

**Move to another book…**, in a row's menu of the outline, finds an Edition or Chapter by title, chooses a position,
promotes a nested entry one level, or makes it unassigned. A Chapter moves with its subtree;
a Scene telling keeps its identity and shared or independent manuscript. Text, pictures and
notes are preserved. Moves check the entry and both outlines, reject cycles and refuse to add
reviewers implicitly. A retry acknowledges the original operation without applying it twice.
Operational move receipts and structural checkpoints are excluded from repository copies.

This is RFC 0047 W5a ([ADR 0344](../../docs/adr/0344-atomic-manuscript-moves.md)).
**Make a Chapter**, from the selected blocks, moves a consecutive range of complete text blocks,
pictures and child entries into a new Chapter at the same position (W5b,
[ADR 0345](../../docs/adr/0345-extract-outline-into-chapter.md)). It preserves payload identities,
LorenzoScript, audiences and notes, with a saved manuscript revision and structural checkpoint.
**Split text** divides a saved text block at a safe section boundary (W5c,
[ADR 0346](../../docs/adr/0346-safe-paragraph-splits.md)). Place the cursor at the section
that should begin the second block, choose it and confirm. Both parts keep their wording,
locale and audience; either can then be extracted into a Chapter. A saved revision retains
the original text. The first part keeps its payload identity; the second receives a new one.

The parser-aware splitter ([ADR 0347](../../docs/adr/0347-syntax-aware-manuscript-splits.md))
accepts boundaries between complete lists, quotations, tables, code, display math and class
blocks, as well as distinct headings. It keeps footnote dependencies and potentially colliding
heading anchors together. Texts with contents directives, abbreviations or local fragment links
still stay whole. Place the cursor after a blank line at the start of the next section;
an unsafe boundary is refused without moving the cursor's choice.

**Join with the one above…**, in a row's menu or by an Alt drop, combines adjacent sibling Chapters ([ADR 0348](../../docs/adr/0348-chapter-joins-and-guarded-redirects.md)).
Text blocks, pictures and children keep their identities and wording. The former Chapter keeps
its notes and history, with a link to its section in the destination when that section is still
available to the reader. Matching sharing and current versions are required. Old unsent text
can be copied from a read-only recovery view. For the first Chapter it joins into the part it is in ([ADR 0374](../../docs/adr/0374-join-chapter-into-parent.md)): it removes a
Chapter heading from the outline and puts its text, pictures and children in its place,
preserving the reading order. The parent may be a Chapter or Edition; the old Chapter keeps
the same guarded link, notes and history as a sibling join.

**Make a Scene** ([ADR 0378](../../docs/adr/0378-extract-writing-into-a-scene.md)) moves
consecutive text blocks and pictures into a reusable Scene, leaving a shared telling in their
place. It preserves payload identities, wording, pictures and sharing; notes stay at the source.
Selections containing Chapters or tellings are refused. Place it elsewhere with **A Scene from elsewhere…** from the plus to share edits,
or **Make independent** on a telling to write a separate version.

**Carriers** ([ADR 0379](../../docs/adr/0379-carriers-and-ordered-coverage.md)) can stand alone
with their own writing. In **Form and covered writing…**, **Carrier form** selects ordinary prototype parents, and
**Covered writing** includes whole Editions, Chapters, Scenes or tellings, or a single text/picture
block. References can cross Books and interleave with direct prose. Source edits remain visible;
removing coverage leaves the source intact. Coverage grants no access and is not physical containment.

**Chapter numbering** ([ADR 0380](../../docs/adr/0380-chapter-numbering.md)) is optional and
separate from titles. Open **Contents and numbering…** on an Edition (or an unassigned Chapter tree)
to choose each level's style and start, and whether it shows the number above; "No number" at a
level ends the numbering there. On a Chapter, the same page can override
a number, leave a Chapter unnumbered, restart or end a sequence. Outlines, continuous reading
and Book reviews show the resulting labels. Moving Chapters recalculates them; copies retain
the settings. Hidden Chapters do not leave numbering gaps. A book from **Write a book** and a
chapter on its own start numbered 1, 2, 3; anything else starts unnumbered (ADR 0380's Addendum).

**Structural contents and special Chapters** ([ADR 0381](../../docs/adr/0381-structural-contents-and-special-chapters.md))
are set in **Contents and numbering…**. An Edition or standalone Chapter tree chooses its
list, depth and a text template with `{title}` and optional `{number}`. Each Chapter can be
included or excluded independently; included descendants remain listed. Contents Chapters place
the generated list before their authored prose. Index and Glossary Chapters stay authored
LorenzoScript. Reading and Book review links respect the reader's access. These lists do not
combine headings inside separate texts, and do not generate indexes, glossaries or page numbers.

**Link to an entity** ([ADR 0396](../../docs/adr/0396-reviewed-manuscript-links.md)) lets an author
select one name in manuscript prose, find accessible entries and choose by link name. The
label keeps the exact selected wording. Undo, autosave and saved backlinks use the ordinary
LorenzoScript editing path.

A linked name opens **the entry card** ([ADR 0536's Addendum](../../docs/adr/0536-the-writing-page-the-margin.md)):
a click, a tap or Alt+Enter at the caret shows the entry's kind, name, what the reader may see of
it and how often the work names it, beside the line, with **Open in** the app that keeps it and
**Close** (Esc). It is Writing's own dialog; the other apps keep `@lorenzo/entry-preview`'s tooltip.

**Suggested Being references** ([ADR 0395](../../docs/adr/0395-reviewed-being-references.md))
appear in Details when editing a Scene. Choose **Check names** to scan the current prose for
accessible Beings. Choose a unique match to add a private Scene reference. The review flags
names shared by several Beings and asks for a fresh scan when the draft or references change.

**Writing session goals** ([ADR 0394](../../docs/adr/0394-personal-net-new-writing-session-goals.md))
count net editing changes after Start, including unsaved work. Deletions subtract; structure
changes, loaded revisions and other authors' versions add no credit. Progress follows this
browser tab across entries and reload, separately for each account and library. Finish retains
the result until you explicitly start a new session. This is drafting progress, not saved activity.

**Writing timer** ([ADR 0393](../../docs/adr/0393-personal-writing-timer.md)) lives inside
Word count in Write. Choose minutes, start, pause, resume or reset. It survives reload and
entry navigation within this browser tab, separately for each account and library, and
quietly shows when time has elapsed. Closing the tab ends its recovery lifetime.

**Personal word targets** ([ADR 0383](../../docs/adr/0383-personal-manuscript-length-goals.md))
are available inside Word count. Each Author keeps separate targets for direct draft prose and
assembled reading, with live remaining-word progress. Targets belong to the account and are
excluded from Edition duplication and repository content.

**Word count** ([ADR 0382](../../docs/adr/0382-manuscript-word-counts.md)) measures the current
direct prose in Write, including unsaved edits. In Read or a Book review, open Word count to
measure the assembled manuscript, highlight a displayed passage or choose text blocks. Repeated
Carrier references count on every appearance. Referenced footnote prose counts once per block.
Generated navigation, code, math, notes and structural titles contribute no words.

## Run and verify

- `mise run //apps/writing:dev` — port 4327.
- `mise run //apps/writing:lint`, `:test`, `:build` — normal app checks.
- `mise run //apps/writing:test-e2e` — real API, isolated Postgres database, fake Authgear.
  Set `E2E_BROWSER_CHANNEL=msedge` to use installed Edge locally.

The app is in the web shell ([ADR 0494](../../docs/adr/0494-writing-moves-into-the-web-shell.md)), and uses the shared brand, app shell, API client, LorenzoScript editor and Information
bundle editor. The one app stylesheet, `src/styles/app.css`, arranges a work's page and uses
brand tokens only (checked by `src/styles.test.ts`). `PUBLIC_API_BASE_URL`, `PUBLIC_AUTHGEAR_ENDPOINT`,
`PUBLIC_AUTHGEAR_CLIENT_ID` and optional `PUBLIC_BRANDING_CSS_URL` configure the build.

Unsent drafts (including image Files) live in IndexedDB, separately by API/account/library/
manuscript and editor session. They survive closing a tab. Local drafts are opened only after
the server authorizes the current editor; signing out clears the visible page, not that account's
pending recovery. Storage failure warns to keep the tab open. Concurrent server edits stop
autosave and require an explicit choice. This is not offline browsing or live collaboration.
Server revisions contain prior content, never old sharing grants; deleting Information deletes
its history. This screen does not offer that destructive action.

The pages are `/`, `/write/`, `/read/` and `/review/`, driven by `?tenant=` and `?entry=` (or `?review=`), plus `/auth/redirect/` for sign-in.

Deployed at <https://lorenzo-writing.pages.dev/> on Cloudflare Pages; [the setup guide](../../docs/operations/writing-setup.md) records the procedure. `.env.example` lists the build variables.

**Suggested periods** ([ADR 0397](../../docs/adr/0397-reviewed-scene-periods.md)) in direct Scene Details
checks prose for full names of existing visible calendar periods. Review a match and explicitly
set an empty Scene period. Ambiguous names use the manual Period lookup. Existing periods, relative
dates and dates not yet created in a calendar are never filled or replaced automatically.

**Repository updates** ([ADR 0438](../../docs/adr/0438-atomic-manuscript-repository-updates.md))
are available in Details and in **Contents and numbering…** under **Composition updates**. Review connected writing,
attachments and structure against the original copy, choose which changes to keep or take, then
apply the selected changes together. This covers Books, Editions, Chapters, Scenes and tellings,
biographies and Carriers, including placements, coverage, redirects, numbering and contents.
Stable elements keep their identities when moved between manuscripts. Incomplete dependent
choices are refused without applying part of the update. Local additions and entries removed
upstream remain in the library; ordinary notes retain their existing update behavior.

Older copies explicitly show when the original composition was not recorded. Keeping or taking
that version establishes a baseline without inventing history. Updates read the currently allowed
repository source, including its published release when public. Missing world dependencies and
link-name collisions must be resolved through the ordinary repository review first.

Save or recover affected browser drafts before applying updates, including drafts in other tabs.
Accepted changes preserve manuscript revisions and a private structural checkpoint, retain
existing audiences and reviewer grants, and add no writing-session credit. A change that would
widen access is refused until the author separately reviews sharing. New writing starts private.
Attachments are compared by their contents; the review does not show attachment previews.

The earlier **Repository comparison** remains available for direct text-only updates with unchanged
payloads and copied composition ([ADR 0398](../../docs/adr/0398-copied-manuscript-comparison.md),
[ADR 0429](../../docs/adr/0429-standalone-draft-repository-updates.md),
[ADR 0430](../../docs/adr/0430-placed-chapter-text-updates.md),
[ADR 0435](../../docs/adr/0435-nested-chapter-text-updates.md), and
[ADR 0436](../../docs/adr/0436-parent-chapter-text-updates.md)).

## Exporting and importing writing

**Export** opens a preview of saved writing from the editor, assembled reading or Edition review.
It leaves unsent editor changes alone. **Download LorenzoScript** saves a ZIP containing exact
UTF-8 text, original picture bytes and a `lorenzo-writing/1` manifest. The manifest retains stable
entry/payload IDs, reading order, repeated Carrier coverage, shared tellings, source locales and
numbering/contents settings. It describes the selected authorized composition, not a library backup.
Notes, history and unrelated world references are omitted.

**Download Markdown** ([ADR 0521](../../docs/adr/0521-markdown-in-and-out.md)) and **Download Word**
([ADR 0522](../../docs/adr/0522-word-out.md)) make one `.md` or `.docx` file in the browser from the
same saved preview, in the same order and numbering as the printable export. Markdown holds each
text as its LorenzoScript source and each picture as an inline `data:` image; Word is made from the
syntax tree with real headings, lists, tables, footnotes and pictures. Links to library entries stay
as plain words in Word, and a generated contents list is not exported in either. A named style
([ADR 0553](../../docs/adr/0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)) goes to Markdown as the fenced div Pandoc
writes (`::: epigraph` … `:::`), and to Word as a paragraph style of its name ("Epigraph", "Notice
box"), defined from Normal; Two columns is a two-column section there, and a Front page has a page of
its own. Word takes the work's look for the typefaces of Normal and the headings; Markdown leaves the
look out.

**Print / Save as PDF** opens the browser print dialog. Choose Save as PDF and turn off browser
headers and footers for a clean manuscript. The printable document uses LorenzoScript headings,
tables, local footnotes, pictures, Chapter numbering and contents, with self-hosted brand fonts.
Repeated passages have distinct local link targets. Pagination follows the browser's paper settings;
advanced publishing and other formats remain deferred.

The four outputs recheck access and the preview's version. If saved writing changes, refresh the preview.
Review exports remain limited to the granted Edition. Exports over 5,000 distinct entries, 20,000
reading occurrences or 50 MiB of text/pictures ask for a smaller section rather than truncating it.
See [ADR 0478](../../docs/adr/0478-manuscript-export-snapshots.md) and
[the source archive format](../../docs/reference/writing-source-archive.md).

The shelf's **Start something else** menu imports documents: **Import Markdown or Word files** and
**Import a folder of Markdown or Word files** read `.md`, `.markdown`, `.txt` and `.docx` in the
browser ([ADR 0521](../../docs/adr/0521-markdown-in-and-out.md), [ADR 0523](../../docs/adr/0523-word-in.md)).
One file becomes a Chapter; several become a new Book with a Chapter for each file, in name order
(numbers compared as numbers). A folder of folders comes in nested
([ADR 0565](../../docs/adr/0565-a-writing-archive-comes-back-in.md)): the folder chosen is the Book,
each folder inside it a Chapter named for it, and a file named like its folder, or `index.md`, gives
that folder's Chapter (or the Book) its own text. Front matter's `title:` names the Chapter;
`description:` (or `synopsis:`, `summary:`) and `notes:` become its description and notes, private to
Authors; other keys are left out and named once in the status line.
`[[links]]` are kept as written and counted for the link review; other files are named as left
out, and Word pictures are not imported. A fenced div in Markdown, and a Word paragraph in one of the
named styles, come back as the class block of that style.

**Import a Writing archive (.zip)**, in the same menu, brings a downloaded LorenzoScript ZIP back as
a new copy ([ADR 0565](../../docs/adr/0565-a-writing-archive-comes-back-in.md)): an Edition's archive
becomes a new Book, and any other part's becomes that part, standing alone. A Book's **Import an
Edition…** (its ⋯ menu, the rail's root row, or the palette) adds an Edition's archive to that Book as
its newest Edition. The API checks and makes all of it in one step, or nothing. What the archive
names is found again where this library has it; where it doesn't, a Scene is made new, a viewpoint
and a date are left out, a byline keeps its name as text, and a passage is narrowed to Authors only.
The page that opens says what was made, and its **Details** lists each of those.
