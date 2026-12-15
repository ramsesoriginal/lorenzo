# Lorenzo Writing

A quiet writing surface for library and repository Authors. Start with a standalone Scene,
an unassigned Chapter or a Book. Books create their first Edition automatically. Write
LorenzoScript and ordered pictures, nest Chapters in an outline, interleave them with prose,
and read the composition continuously. Another Edition independently copies the manuscript.
Descriptions and notes stay separate. See [RFC 0047](../../docs/rfcs/0047-lorenzo-writing.md) and, for the rework, [RFC 0058](../../docs/rfcs/0058-the-writing-app-reworked.md).

## The interface

Writing is on the web shell ([ADR 0494](../../docs/adr/0494-writing-moves-into-the-web-shell.md)). The pages are `/`, the shelf (Home), and `/write/`, `/read/` and `/review/`, which are one work page (the old `?entry=` addresses redirect; `?review=` is never changed). A work's page has a page head, a drawer of side views, the save state and word count in the status bar, and a leave dialog. What each part still lacks is tracked in issues; the state of each slice is in its ADR.

## Features

Each row is the feature as it stands in `src/`; the ADR has the rules.

| Feature | What it does | ADR |
| --- | --- | --- |
| Shelf | **Write a book** makes a Book with its first Edition and Chapter 1 and opens it ready to type; **Start something else** starts a Scene, a Chapter, a Carrier or a character biography, or imports. Below: Continue where you stopped, your works with filter, search and when each was edited, Shared with you | [ADR 0519](../../docs/adr/0519-the-shelf-shows-when-a-work-was-edited.md) |
| Blocks | A grip and menu on each part, Alt with the arrow keys, a plus between parts, selecting parts, move to another Chapter from the menu | [ADR 0520](../../docs/adr/0520-move-a-block-to-another-chapter.md) |
| Layout | Text is formatted while you type (Live); **Show the source** switches to Source with a preview tab. Split is cut | [ADR 0538](../../docs/adr/0538-formatted-while-typing-markup-at-the-cursor.md) |
| Outline | The outline of the work beside its pages: drag parts and Chapters, add Chapters from a row's ⋯ or the plus at the end of a page, place an unassigned Chapter or a Scene from elsewhere, explicit up/down ordering; removing a Chapter keeps its text and subchapters | [ADR 0341](../../docs/adr/0341-books-editions-and-chapter-composition.md) |
| One undo history | Ctrl+Z and Ctrl+Shift+Z undo and redo typing and every structural change; a step that a later change depends on is refused in words | [ADR 0540](../../docs/adr/0540-one-undo-history-for-the-writing-page.md), [ADR 0543](../../docs/adr/0543-structural-undo-refuses-only-when-its-own-text-changed.md) |
| History and compare | A part's saved versions by date, compared word by word, restored by paragraph or loaded whole as the draft | [ADR 0328](../../docs/adr/0328-manuscript-bundles-and-revisions.md) |
| Find in work | Searches every part's texts at once, with Replace all; each replace is one undo step | [ADR 0542](../../docs/adr/0542-one-read-for-an-outlines-texts.md) |
| Read, Focus, Print | **Read** ends each chapter with its numbered notes; **Focus** (Ctrl+Shift+F) hides the chrome; **Print** (Ctrl+P) prints Read, each chapter on a new page | [ADR 0536](../../docs/adr/0536-the-writing-page-the-margin.md), [ADR 0539](../../docs/adr/0539-focus-on-the-writing-page-never-falls-out.md) |
| Look | **Look…** in ⋯: Plain, Book, Tome, Scroll, or Newspaper (an Edition's only), kept on each Edition and shown by Read, print and Word; named styles are class blocks | [ADR 0553](../../docs/adr/0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md) |
| Bylines | A part says who wrote it in the world, by an entry or a typed name; Read, print and exports set it; an entry's card lists what it signed | [ADR 0564](../../docs/adr/0564-a-part-says-who-wrote-it.md) |
| Newspaper slots | In the Newspaper look a piece takes a slot: Lead, Column, Box or Full width | [ADR 0544](../../docs/adr/0544-a-newspaper-piece-takes-a-slot-on-the-page.md) |
| Issue number and date | An Edition has its own number and in-world date; **New issue from this one** copies it as the next issue | [ADR 0545](../../docs/adr/0545-an-edition-has-its-own-number-and-in-world-date.md) |
| Alternatives | A slot in a Chapter holds alternative Scenes and one is used; "1 of 3" with **Use this one**, switched with Ctrl+[ and Ctrl+]; anyone who may not write the work reads only the used one | [ADR 0566](../../docs/adr/0566-a-slot-holds-alternatives-and-one-is-used.md) |
| Comments | A comment sits on a passage or a whole part, takes replies, and is resolved as a thread; those who write the work read all, a reviewer only the threads they started | [ADR 0567](../../docs/adr/0567-a-comment-sits-on-a-passage.md) |
| Cross-references | `[[#id]]` names a Chapter, telling or Scene by identity and shows its current number; **Link to a part…** writes it | [ADR 0568](../../docs/adr/0568-a-cross-reference-names-a-part-by-identity.md) |
| Read as | **Reading as** in Read's head shows what a reader Share names would get, as the API answers, with gaps shown as gaps | [ADR 0569](../../docs/adr/0569-read-as-asks-the-api-what-a-reader-gets.md) |
| Review | Authors add an existing account by email to an Edition and share its review address; the grant covers that Edition's manuscript and pictures only, and is revalidated within 30 seconds | [ADR 0343](../../docs/adr/0343-book-scoped-reviewers.md), [ADR 0508](../../docs/adr/0508-the-editions-shared-with-me-for-review.md) |
| Moves | **Move to another book…** moves an Edition or Chapter with its subtree; a retry never applies twice | [ADR 0344](../../docs/adr/0344-atomic-manuscript-moves.md) |
| Make a Chapter, Split text, Join | Selected blocks become a Chapter; a text block splits at a safe section boundary; **Join with the one above…** combines sibling Chapters, or the first Chapter into its parent | [ADR 0345](../../docs/adr/0345-extract-outline-into-chapter.md), [ADR 0346](../../docs/adr/0346-safe-paragraph-splits.md), [ADR 0347](../../docs/adr/0347-syntax-aware-manuscript-splits.md), [ADR 0348](../../docs/adr/0348-chapter-joins-and-guarded-redirects.md), [ADR 0374](../../docs/adr/0374-join-chapter-into-parent.md) |
| Scenes | **Make a Scene** moves blocks into a reusable Scene and leaves a shared telling; a telling is shared or **Make an independent copy**; Viewpoint and world references are explicit choices in Details | [ADR 0378](../../docs/adr/0378-extract-writing-into-a-scene.md), [ADR 0342](../../docs/adr/0342-scene-tellings-and-writing-references.md) |
| Carriers | An in-world document with its own writing and ordered coverage of whole Editions, Chapters, Scenes or single blocks, in **Form and covered writing…** | [ADR 0379](../../docs/adr/0379-carriers-and-ordered-coverage.md) |
| Numbering and contents | **Contents and numbering…**: each level's style and start, a Chapter's own number, a generated contents list, Index and Glossary Chapters | [ADR 0380](../../docs/adr/0380-chapter-numbering.md), [ADR 0381](../../docs/adr/0381-structural-contents-and-special-chapters.md) |
| Entry links | **Link to an entity** on selected words; a linked name opens the entry card | [ADR 0396](../../docs/adr/0396-reviewed-manuscript-links.md), [ADR 0536](../../docs/adr/0536-the-writing-page-the-margin.md) |
| Suggestions | Details suggest Being references (**Check names**) and Scene periods for you to review; nothing is filled in automatically | [ADR 0395](../../docs/adr/0395-reviewed-being-references.md), [ADR 0397](../../docs/adr/0397-reviewed-scene-periods.md) |
| Counts and goals | Word count (direct prose, or the assembled manuscript in Read), personal length targets, a writing timer and net-new session goals, all per account and library | [ADR 0382](../../docs/adr/0382-manuscript-word-counts.md), [ADR 0383](../../docs/adr/0383-personal-manuscript-length-goals.md), [ADR 0393](../../docs/adr/0393-personal-writing-timer.md), [ADR 0394](../../docs/adr/0394-personal-net-new-writing-session-goals.md) |
| Repository updates | **Composition updates** reviews connected writing, attachments and structure against the original copy and applies the chosen changes together | [ADR 0438](../../docs/adr/0438-atomic-manuscript-repository-updates.md) |
| Repository comparison | The earlier text-only comparison for direct updates | [ADR 0398](../../docs/adr/0398-copied-manuscript-comparison.md), [ADR 0429](../../docs/adr/0429-standalone-draft-repository-updates.md), [ADR 0430](../../docs/adr/0430-placed-chapter-text-updates.md), [ADR 0435](../../docs/adr/0435-nested-chapter-text-updates.md), [ADR 0436](../../docs/adr/0436-parent-chapter-text-updates.md) |
| Export | **Download LorenzoScript** (a ZIP with a `lorenzo-writing/1` manifest), **Download Markdown**, **Download Word** and **Print / Save as PDF**, from the saved preview; see [the source archive format](../../docs/reference/writing-source-archive.md) | [ADR 0478](../../docs/adr/0478-manuscript-export-snapshots.md), [ADR 0521](../../docs/adr/0521-markdown-in-and-out.md), [ADR 0522](../../docs/adr/0522-word-out.md) |
| Import | Markdown, text and Word files or a folder become Chapters or a Book; **Import a Writing archive (.zip)** brings a LorenzoScript ZIP back as a new copy, **Import an Edition…** adds one to a Book | [ADR 0521](../../docs/adr/0521-markdown-in-and-out.md), [ADR 0523](../../docs/adr/0523-word-in.md), [ADR 0565](../../docs/adr/0565-a-writing-archive-comes-back-in.md) |
| Edition copying | Another Edition independently copies the manuscript, starts private, and copies no notes or history | [ADR 0341](../../docs/adr/0341-books-editions-and-chapter-composition.md) |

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
