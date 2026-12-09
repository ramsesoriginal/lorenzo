# 0536 - The Writing page: one page per work, with a margin

Status: accepted, 2026-12-07, with the maintainer's approval of the design. Phase 2 of [RFC 0058](../rfcs/0058-the-writing-app-reworked.md). The design is the prototype in [docs/design/web/writing/rework](../design/web/writing/rework/README.md) (direction C, "the margin"), checked by the six personas in [the persona check](../design/web/writing/rework/persona-check.md). Builds on [ADR 0494](0494-writing-moves-into-the-web-shell.md) (Writing in the web shell) and replaces the layout of [ADR 0419](0419-writing-redesign.md) where they differ.

## Context

RFC 0058's consensus (M1 to M20) asks for:

- one page per work, with Write and Read as states of it;
- an outline rail;
- a short page head;
- one grip, on the block being worked in;
- context helpers in place of modes;
- no reload after any action.

It leaves the shape of the page to Phase 2. Three directions were drawn. The maintainer chose C, "the margin", and asked that it be checked against the personas and against accessibility before it is recorded.

## Decision

**One page per work.** Write and Read are two states of it (Ctrl+E, and a Write/Read switch in the head at every width). The outline page (`view=outline`) redirects to the work's page. Nothing reloads:

- changes update in place;
- structural changes animate into place (FLIP);
- a change the server must decide shows "pending" on the block until it answers.

**The page has three columns in Write.**

- **Left gutter:** the grip of the block being written in. The grip opens the block menu, grouped under Move, Make, and Readers and versions. Each entry prints its key. The menu also opens by right-click, the Menu key, Shift+F10 and the palette. On a phone, the menu is the "Paragraph" button at the start of the docked bar.
- **Middle:** the text, ink on paper, in one column of at most 720px.
- **Right gutter:** marks, shown only where something differs from its parent: who can see a passage, alternatives, comments (later). Below 1100px, marks sit above their passage.

**The rail** holds the outline:

- It is pinned for a Book or an Edition where it fits, and is a left sheet with a scrim below 1100px.
- Rows have numbers, word counts and marks.
- Keys: arrows move between rows; Alt with the arrows moves, nests and lifts out; Ctrl+J joins.
- Rows drag from anywhere on the row, and each row has a ⋯ menu that is always shown.
- The root row's menu holds the work's settings and its Editions.
- The closed rail is `inert`.

**The page head** holds, in order:

- back;
- Outline (an icon);
- the work's title, as a rename button when the rail does not show it;
- in Read, "Reading as" (from S10);
- Share, naming who can read the work in words;
- Write/Read;
- ⋯ (Focus, Details, Show the source, Find, Replace, History and compare, Look, Contents and numbering, Print, Export, Share).

At 1099px and below, Share moves into ⋯ while "Reading as" is shown, so that Write/Read always fits.

**Context helpers, not modes:**

- **Details** (Ctrl+Alt+I) is a right pane from 1200px and a sheet below it.
- **The entry card** opens on a click on a link, or with Alt+Enter at the caret.
- **The status bar's word count and "N links here"** are buttons ([ADR 0541](0541-status-bar-parts-can-be-buttons.md)).

**Places** are full pages reached from the page:

- History and compare;
- Compare copies;
- Find and replace;
- a conflict ("Two versions of …");
- the work's settings.

The head's back arrow leaves the place, not the work, and a place's title takes focus when it opens.

**Read** is the assembled work in its look:

- The looks are Plain, Book, Tome, Scroll and Newspaper. Tome puts its notes in the margin from 1100px.
- Footnotes open in place, and each chapter ends with its notes.
- Focus (Ctrl+Shift+F) hides the chrome, turns pages with the arrows and Space, and keeps a "Leave focus" button that fades in on any pointer or touch. On a phone it sits above the docked bar. Swipe to turn a page comes later.
- Print (Ctrl+P) prints Read for a chosen reader and nothing else of the screen: each chapter starts a page, and a newspaper piece is never split across pages.

**Home** shows the person's own works first, then "Shared with you" below. Continue is its first row. A new account sees the empty-manuscript mascot and "Write a book".

**Bad days are drawn.** A conflict shows the state strip with "Compare and choose", which opens the conflict place: keep yours, keep theirs, or keep both with theirs as an alternative. Work kept only on this device is said in the strip and the status bar. A refusal says why in words, and clears any pending state.

## Not in scope

The shell itself, apart from [ADR 0541](0541-status-bar-parts-can-be-buttons.md). Restricted passages, styles and looks, bylines, alternatives, comments and "Reading as" are drawn in the prototype so the margin has room for them. Each is still its own stack (S3 to S10), with its own ADR.

## Consequences

- The three screens become one, and the reloads go. The slices of Phase 3 build this page, one tested slice at a time.
- The prototype is the reference for spacing, words and behaviour. Where an implementation differs, the difference is recorded in the slice's PR.
- Two API changes come first ([ADR 0542](0542-one-read-for-an-outlines-texts.md), [ADR 0543](0543-structural-undo-refuses-only-when-its-own-text-changed.md)), as RFC 0058's Q4 asked.

## Addendum (2026-12-08): Writing's entry card is the prototype's dialog

The entry card was first built as `@lorenzo/entry-preview`'s tooltip, the one Inventory and Maps show. Writing now draws the prototype's card instead, decided with the maintainer: a small dialog beside the line, never over it, with the entry's kind, name, the stats and excerpt the reader may see, how often the work names it, "Open in" the app that keeps it, and Close (Esc). A click, a tap or Alt+Enter opens it; hover opens nothing. Opened from the keyboard it takes focus, and Esc or Close puts the caret or focus back where it was. Writing still reads the card through the package's cache and wording; only the drawing is its own. The other apps keep the tooltip unchanged.
