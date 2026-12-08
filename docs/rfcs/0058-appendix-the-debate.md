# RFC 0058, appendix: the debate

The transcript of the six-persona debate behind [RFC 0058](0058-the-writing-app-reworked.md), run 2026-12-04. Each persona was a separate agent; the moderator passed each one the brief, the Phase 0 inventory and the other positions, round by round, and kept this record. The texts are the agents' own, unedited, apart from headings. They speak in character, and what they claim about the app is their reading of the inventory, not a checked fact; the consensus in the RFC is where claims are checked and decided.

| Persona | Who | Model, effort |
| --- | --- | --- |
| P1 Maren | Amateur book author, only ever used Word | sonnet, medium |
| P2 Dr. Ilse Brandt | Expert author: LaTeX, Scrivener, Pandoc, git | opus, high |
| P3 Tobi | Player writing his scholar character's in-game book | sonnet, medium |
| P4 Sanne | DM making a weekly in-game newspaper, "The Harbour Crier" | sonnet, medium |
| P5 Kai | Designer: modern, responsive, minimal UI; guards the web grammar | opus, high |
| P6 Rafael | Power-user DM: perspectives in worldbuilding, branches in session prep | opus, high |

The brief every agent received is reproduced at the end.

## Round 1: Needs

### P1 Maren (amateur author)

I'm writing my first novel. I've only ever used Word, and I don't plan to learn anything new, so I'll say what I need as moments.

**Opening it the first time.** I want a blank page with a cursor and my title at the top, and nothing else. Your "shelf" is a list of "works" with filters for Chapters, Scenes, Carriers and Biographies. I don't know what a Scene is as opposed to a Chapter, or what a "Carrier" is. "Start writing" is fine, but then "Start something else" offers me a Chapter, a Book, a Carrier and a Character biography. I'd freeze. I want to type "Chapter 1" and write. If my book is a pile of Scenes with no Book around it, I'll be lost. One thing called "my novel", with chapters inside it, is what I understand.

**Tuesday evening, forty minutes before gaming night.** I open the app and want to be on the last page I wrote, with the cursor where I stopped. "Continue with…" is close, but I'd rather skip that screen. I type for half an hour. I don't want toolbars hovering over every paragraph. Twenty little grips and toolbars on a page would make me feel I'm editing a form. I want to select words and get bold and italic, and that's all. I do not want to see what's behind my words. I don't know Markdown. If I see asterisks or `[[` brackets I'll think it's broken. Your "Live" layout is the only one that looks like Word, so that should be the default and the only one I ever see. "Source", "Split" and "Write/Preview tabs" would scare me.

**Losing track of an eye colour.** I'm in chapter 12 and can't remember if Taren's eyes are grey or green. I don't want to leave the page or open another tab. I want to click or hover his name and see a small card with his details and what I've said about him. Better, I want a side panel that follows what I'm writing: it shows the people and places on the page I'm on. You do have "Check names" and "world references", but they are buried in "Details" in a side drawer. I'd never find them. When I type a name, I want the app to offer him, like autocomplete in Word. "Link these words" and "Entity link" mean nothing to me. I'd call it "this is Taren".

I also dread the app contradicting me. If I write "green eyes" and his sheet says grey, I'd like a quiet nudge and not an error.

**Reorganising chapters.** On Sunday I realise chapter 7 belongs before chapter 5. I expect to open a list of my chapters on the left, like the Navigation pane in Word, and drag chapter 7 up. Your outline exists, but I'd hit "Outline" or "Read" and be sent to a different screen. That's three screens for my book, and I don't understand why. Worse, "Move", "Extract a Chapter", "Join into parent", "Place an existing Chapter" and "Numbering" are folded into an "Edition menu". I'd never find "Extract" or "Join". I'd also be afraid of dragging something and losing it. I want Ctrl+Z to undo it, and I want to be told my text is safe.

#### Things I'd never find or understand

- "Edition", "Telling", "Composition updates", "Repository comparison", "Make independent". I don't know any of these words.
- "Audience", "viewpoint", "Period lookup" and "Carriers" sit in the Details drawer.
- Settings like "Numbering" and "Contents". I want a Table of Contents button, as in Word.
- Session goal, timer and targets are useful to me, but they're tucked away. I'd like a small word count at the bottom that I can click to open them.

#### What I dread

- Losing text. Your "conflict", "Keep my draft / Use saved" and "unsent draft" messages frighten me. I just want it to save, and to be told in plain words if something is wrong.
- Pages that reload or spin after I split a chapter. Word doesn't do that.
- Having to choose a "layout" or learn "modes".

#### My ideal

A white page, my chapters in a quiet list on the left, and my cast and places in a quiet panel on the right. The right panel shows only what's on the page I'm on, and I can ignore it. Selecting text shows Bold, Italic and "This is a person or place". Right-clicking a chapter offers Move, Split and Delete. Export to Word is one visible button, because my friends and my editor will want it. The advanced features (copies for different readers, reviewers, in-world books) stay hidden until I ask for them. When I say "send this to my friend to read", it just works. Nothing should be on screen unless it helps me right now.

### P2 Dr. Ilse Brandt (expert author)

I'll start with what is right, so you know I'm not here to complain for sport. LorenzoScript is plain text, with footnotes and TeX maths. The Source layout exists. Find and replace exists. Numbering has per-level formats and restarts, and Contents has a template. Export gives me a ZIP with a manifest and also Markdown. This is the first writing tool I have looked at that does not want to own my sentences. Don't lose any of that in the rework.

Here are my moments.

**Moving in.** My trilogy's first volume is 120,000 words in Scrivener: three Parts, 41 chapters and about 300 scene documents, each with a synopsis, notes and a status label. Today Lorenzo imports `.md`, `.txt` or `.docx`. Each file becomes a Chapter, in name order, with no nesting, and pictures from Word are dropped. My binder would arrive flattened into 300 siblings sorted alphabetically. I need one of two things: a `.scriv` importer, or at least a folder import where nested directories become nested Chapters and YAML front matter becomes the description and notes. Worse still: I can export that LorenzoScript ZIP, but nothing in the inventory imports it back. A one-way exit is a door painted on a wall. Round-tripping my own export is my test for "no lock-in".

**Restructuring Part II at 1 a.m.** Chapter 17 has to come before 15, and 22 has to become a subchapter of 21. In Scrivener I do this with Ctrl+arrow keys in the binder without looking. Here I would drag on the tree, hold Alt to join, and then the page reloads after every drop. That makes five reloads to reorder five chapters, and Undo works only once, on the page the action leads to. What I need: the outline takes the keyboard focus. Alt+Up/Down reorders, Alt+Left/Right promotes and demotes, and a key joins after the same confirmation. No reload, and undo goes as many steps back as I like. Ctrl+S, Ctrl+E and the heading keys are still "named in WR12, not built". A writing app without Ctrl+S is not a writing app.

**Renaming across the manuscript.** Find and replace sits in each text block's editor. I rename a minor character across all 41 chapters. I need find and replace over the whole Book, with regex and a preview of every hit, and a revision saved before it runs.

**A reference that gets renumbered.** In chapter 30 I write "as the Archivist admitted in Chapter 14". Then I insert a chapter, and it's wrong. `[[Name]]` links point to world entries, but I see no way to point at a Chapter or a Scene. I need a cross-reference by stable identity, never by title or position, that renders as the current number from Numbering, the way `\ref` does. Citations as well: my in-world scholars quote real sources. A `[@key]` syntax with a BibTeX or CSL-JSON file and a bibliography at export, compatible with Pandoc, so nothing breaks if I leave.

**The editor wants .docx.** My editor works only in Word. She needs real named styles in the file: Heading 1, Block Text, and my own "Epigraph" and "In-world document", ideally from a reference `.docx` I supply. Hand-made formatting is no use to her. Then she sends it back with tracked changes. What happens then? If Word import just overwrites, or creates a new Chapter, I'm finished. I need the returned file shown as a diff against the Edition I sent, change by change, keep or take each one, the way Composition updates already work for copies. And export must never refuse "very large exports" for a single novel. 120k words is not large.

**Diffing two drafts.** Saved revisions is a list by date: open one, load it as a draft. There is no comparison. I need to name a revision ("before Part II restructure"), compare any two revisions or any two Editions word by word, side by side or inline, and restore just one passage instead of the whole text.

**What I dread:** twenty toolbars on a page of twenty blocks. A Live mode that rewrites my source behind my back. A "smart" interface that hides the structure when I want to see it. The mouse.

**My ideal:** one quiet page with the outline as a panel I can drive by keyboard, plain text underneath, every action in the palette, and an export to a folder I can put in git and run Pandoc on. And the same folder imports back in unchanged.

### P3 Tobi (player)

I'm not technical. I want to write my character's book, "A Treatise on the Drowned Gods". Today I'd open Google Docs, or Homebrewery if I felt brave.

**Friday, 6:50 pm, a link from the GM.** He says "put your book in Lorenzo, everyone can read it there." I tap the link. I want to see my book, or an empty page I can type on. I don't want to pick things out of a menu. I looked at your list: "Scene", "Chapter", "Edition", "Carrier", "telling", "Start something else". I don't know any of that. I wrote a book. A book has pages. If the first screen asks me to choose between a Scene and a Book, I'll close the tab and go back to Google Docs. I want one big button that says "Write a book", and then I type.

**On the train, phone, 20 minutes.** I write a paragraph and my stop comes. I shut the phone. I need to know it's kept without having to think about it. "Unsaved changes", "Saving…", "Recovered your unsent draft from this browser" all make me nervous. Tell me when something is wrong and say nothing the rest of the time. A thumb has to be able to do the formatting, with no tiny toolbar and no keyboard shortcuts. I won't remember "Alt + arrow moves a block".

**Making it look like a book.** I want parchment, a nice old-looking font, and a big first letter on each chapter (a drop cap). I want a title page. I'd like page numbers and a contents list, and I wouldn't want to build the contents list myself. I see you have "Numbering" and "Contents" tucked away. That's the right idea, but "Numbering: per level format, restart, override" means nothing to me. I'd like to pick a look from three or four, like "old tome", "scroll" and "plain", and see it change straight away. I don't want to know about "Source, Split, Live". I just want what I see to be what I get. The word "Markdown" scares me.

**Game night.** I want to say "I've put it there, go read it". My table opens it and reads it like a book, with nice pages and no editing tools in the way. I don't want to hear "Edition", "Read", "Review and reviewers" and "Revoke review access". I want a Share button with a few people ticked: the table, or only the GM. Later I'd like to see who has looked at it, so I know someone read it.

**The GM-only page.** One page, maybe a footnote, should be for the GM only. It would say what my character secretly suspects about the drowned gods. The other players must not see it, and I need to be sure of that. "Audience" is a word I don't use. Say "Who can see this", and show me clearly, right on the page, what is hidden from whom, with a little marker, and not in a side panel. I'm afraid I'll share the wrong thing by mistake.

**"Your character wouldn't know that."** The GM reads my book and says my scholar couldn't know that a god is buried under the harbour. I want him to be able to write a comment in the margin, like in Google Docs. I fix it, and I don't want to start a separate "review" process for that. Also, if I change a name, such as a god, I'd like the book to follow. I like that you can link to things in the world. But "Entity link", "Check names" and "viewpoint" mean nothing to me. Let me type the name of the god and have it become a link, with no further steps.

**What I dread.** Losing pages. Two people changing the same text and one of us getting an error message. Having to learn the tool before I can write. Pop-ups one after another. A page that spins before it shows my own writing.

**My ideal.** I open the link and my book is there, as pages, and I click anywhere and write. A quiet bar shows up only when I select words (bold, italic, link). The look of the book is one choice. Sharing is one button. A GM-only page is one marker. Everything else stays out of my sight. If it feels like Google Docs with a nicer book style, I'm happy.

Words meaning nothing to me: Scene, Chapter (as a technical thing), Edition, Carrier, telling, independent copy, Audience, Numbering, Composition updates, Repository comparison, LorenzoScript, Markdown, Source/Split/Live, Entity link, viewpoint, Extract, Promote, Join, Outline (when it isn't a plain table of contents).

### P4 Sanne (newspaper DM)

Thursday night, issue 14 is due Saturday, and I'm about to lose an hour to the tool before I write a line.

**What I do.** Every week I put out four to six items: a front-page lead, two or three short pieces, a notice column, and the gossip column by Madame Orlea Vint, who is a liar. Each has its own voice. The in-world date sits under the masthead ("Fourthday, 14 Reaping, 1347"), and the names have to match the library: the harbourmaster, the guild hall, the ship that sank.

**Moment 1: starting.** I want to open issue 14 by copying issue 13 and have the masthead, the date line and the column slots already there. Today I'd use "Create independent edition" and get a private copy. That's right for a copy, but nothing says "this is an issue". A Book with Editions fits a series of issues in theory. In practice, is Issue 14 an Edition of "The Harbour Crier", or a new Book? I don't know, and the app shouldn't make me work it out. The masthead is a Scene I reuse. A shared telling is exactly right there, so a fix to the masthead reaches every issue. But I never want to hunt through "Use a Scene" and Find Scenes to place it.

**Moment 2: the gossip column.** I write as Orlea, then as the harbour-watch bulletin, then as a stern editor. I need each piece to carry a byline ("by Orlea Vint") that is data, not typed text, so I can filter or restyle everything she wrote. Today there is no author field on a Scene, and the only close thing is the biography viewpoint. I'd rather not turn Orlea into a Carrier. She's a person, not an artefact.

**Moment 3: the in-world date.** The front page needs the date from my calendar entry, not typed by hand. If I change "today" in the campaign, the paper date should follow. Does LorenzoScript do that? I can only link `[[Name]]`, not pull a value.

**Moment 4: layout like print.** Columns, a big headline, a pull-quote, a boxed notice, a small ad. I know it's Markdown and I accept that. I dread a "Live" layout that shows only a single prose column, and an Export that gives me a Word file I then have to rebuild by hand. I don't need Word-level layout. I need a few named page styles ("front page", "two columns", "notice box") that I choose per block or per piece, and that Print / Save as PDF respects.

**Moment 5: the piece only some players read.** The article about the smuggler ring has to be readable only by the two characters who are in the Gull's Rest crowd. The audience control exists, and I like that. But I fear I'll set it on one piece, forget, and show the whole paper at the table. I want the issue's page to show, at a glance, which pieces are limited and to whom, and a "read as player X" preview before I print.

**Moment 6: at the table.** Saturday I either print it or put it on the table's screen. Read is closest, but it reads like a manuscript, with chapter numbers and a contents list I don't want. I want a clean "front page" view, full screen, one tap to go to page 2, with no controls showing. Print has to match.

**What I dread.** Reloads after every move (the outline reload when I drag a piece to page 2 kills my flow). Folded panels for things I use every issue. A toolbar on every block, because a paper is many short blocks.

**Ideal.** One surface where an issue is a page I arrange: pieces as cards I can drag between front and inside pages, the masthead pinned, the date line live, bylines and audience shown as small quiet labels on each piece, and the finished paper one keystroke away as print or screen. Everything else stays out of sight until I touch it.

**Where today's model does not fit.**

- Issues as a series. I need "new issue from the last one".
- Bylines on pieces.
- A live in-world date.
- Page styles and columns.
- A read-as-player preview.
- A Read that is not manuscript-shaped.

### P5 Kai (designer)

My diagnosis: today's app is not slow because of how it looks. It feels slow because the person keeps hitting seams: reloads, panels you have to dig into, and twenty copies of the same chrome.

#### Screen by screen

- **Shelf.** This one is mostly fine. It is a list-detail page that does its job. I would keep "Start writing" as the only filled button on the screen. "Continue with…" should open the work straight away with no spinner.
- **Write.** The page head carries Rename, Save now, Focus, Outline, Read, Layout and Side views. That is seven controls competing with the title.
  - Rename should be the title itself, edited in place.
  - Save now should be Ctrl+S and the status bar.
  - Outline and Read are not other pages. They are different states of the same page.
  - Twenty blocks means twenty toolbars, Write/Preview tabs and labels. Make it **one** formatting bar that follows the caret.
  - The grip should show for the focused block only, never for every block and never only on hover (principle 4).
  - "Saved" and "Link copied" printed as paragraphs move the text under the cursor. They belong in the status bar and in toasts (D26).
- **Outline page.** This should go entirely. Its rows become the outline rail, and the rail's row menus hold Move up, Join, Remove and Add chapter.
  - Numbering, Contents and Carrier coverage are used rarely but carefully. Each earns a proper settings-and-forms place (D21), not a folded `<details>`.
  - The Edition menu that scrolls you to a panel is the worst pattern in the app.
- **Read.** Make it a view of the same document with editing switched off. Ctrl+E toggles between writing and reading in under 100ms, with no navigation.
- **Side views drawer.** It mixes the inspector (Details, references, audience) with tools (count, goal, timer). Split them:
  - The inspector covers the block the caret is in and opens with Ctrl+Alt+I.
  - Count, goal and timer become one popover from the word count, which is already in the status bar. That last part needs the maintainer's word, because the status bar belongs to the shell (D18 only lists it as an idea).
- **Audience.** Today it is buried in Details. Principle 2 says who can see the text must never need a lookup. It gets a neutral badge (icon and words) beside the title, always visible.

#### What I would copy, and from where

- **Word's navigation pane** for the outline rail: familiar from the first second.
- **iA Writer's** quiet column, and its focus mode, which dims everything except the current paragraph instead of hiding the UI.
- **Obsidian's** live preview, which we already have. Make Live the default.
- **Bear's** markup that fades back.
- **Google Docs' version history** for Saved revisions: a full-screen place, with dates down the side.
- **Notion's** block handle, but shown on focus rather than on hover.
- **Craft** is the model for discipline, not for its card stacks.

#### What I dread

- "Smart" helpers popping up uninvited.
- A Notion-style zoo of sidebars.
- `[[links]]` drawn in blue.
- A floating selection bubble on a phone, where it fights the operating system's own menu.

#### Chroma budget

The app's own chrome uses zero hue. Archive Blue is allowed in exactly four places:

- the caret,
- the selection (D11),
- the focus ring,
- the one primary action on a screen.

Links to entries get a dotted underline in ink. A shared telling is marked by a hatched left rule plus an icon and a word, not by a tint. Conflict and access problems go to the state strip (D13).

#### Density

- The writing column is 720px. Text uses the Reading role, 18 to 20px Newsreader.
- The outline rail is 260px and uses Compact rows.
- On a large screen the inspector is a third pane. Below 1100px it is a side sheet.
- Nothing in the chrome is set below 13px.

#### Motion

- Small changes take 150 to 220ms. Rails and sheets take 220 to 320ms.
- A structural action (split, move, make a Chapter) animates the block into its new place (FLIP), then offers Undo in a toast instead of the current one-time Undo button.
- With reduced motion on, blocks jump instantly, and they still never reload.

#### Phone at 430px

- The outline is a sheet that comes in from the left edge.
- Formatting sits in a bar just above the keyboard, with 44px targets.
- Long press on a block opens its menu, which is a bottom sheet.
- Focus mode hides everything except the text and the status bar.

#### Keyboard

- Ctrl+S saves now.
- Ctrl+Alt+1 to 3 set headings.
- Ctrl+E switches between Write and Read.
- Ctrl+\ shows or hides the outline.
- Ctrl+Shift+F turns Focus on and off.
- Ctrl+K stays as link and Ctrl+Shift+K as the palette (D25).
- Alt+arrows move blocks, as they do now.
- Every row in the rail can be reached with the arrow keys.

#### Performance budgets

| Moment | Budget |
| --- | --- |
| Keystroke to paint | One frame (16ms). p95 under 50ms on a 100,000-word Edition in Live, so only the visible blocks are rendered |
| Open a work | Text shows from the local cache or draft in under 300ms; network-first in under 1s. No serial chain: `/me`, the entry and the drafts are read in parallel, and the rail fills in behind |
| Switching views | Under 100ms, no network |
| Structural action | Optimistic, under 100ms, reconciled in the background |
| Outline word counts | One batched read. If the API cannot do that, it is the one API change I would argue for |

#### My ideal

One place per work. The outline rail sits on the left, the page in the middle, and the inspector on the right only when asked for. Everything else is a key, a row menu or a toast. The page is the product.

### P6 Rafael (power-user DM)

Sunday afternoon. Coffee, the Siege of Vell, and three windows I wish were one.

**The same night, three ways.** The night the east gate fell gets told three times: in *The Chronicle of Vell* (a Book whose Edition is the court version), in *Ash on the Gate* (the rebels' pamphlet, which I'd make a Carrier because it's a physical thing the players can find), and in Brother Aldric's diary (a biography with Aldric as viewpoint). Today I'd write "The East Gate" as one Scene and give each book a telling. But a **shared** telling is the same text in every book, and I don't want that. A **Make independent** copy goes the other way and cuts all ties. After that, nothing in the app says these three passages are about the same night. Composition updates compare a copy against its original. I don't want to merge them; I want to *see them side by side*. What fits me is a third option between shared and independent: sibling tellings of one Scene, three texts that know about each other. Open any one of them and the other two are a click away, in a column beside it, scrolling roughly together.

**The date problem.** The Chronicle says the gate fell on the 14th of Thawmonth. Aldric writes "the night after the feast", which is the 15th. Did I mean that, or did I slip? Today I have no way to say. **Suggested periods** and world references tell me which period a passage touches, but they don't flag that two sibling tellings disagree, and there's nowhere to write "on purpose: the court backdated it to hide the bribe". My ideal: when two siblings name different dates or numbers for the same event, a grey margin mark appears. I click it and choose "intentional", with a reason only I see, or "fix". Whatever I mark intentional never nags me again. Any colour should be on accidental mistakes only.

**Who reads what.** Each work has its own **audience**, fine. But the pamphlet is readable by everyone who looted the print shop, and the diary only by Mira's player. And **coverage is not access**: a Carrier covering a Chapter doesn't hand out that Chapter. I'm fine with that rule. What I dread is a quiet leak. I want a "Read as…" toggle in Read: pick a player or character and see exactly what they'd get, with gaps shown as gaps.

**Wednesday, 40 minutes before prep ends.** I write three versions of Vorlath's monologue: gloating, pleading, and silent with only a gesture. Today I could make three unassigned Scenes or three Chapters, but nothing tells the app they're *rivals for one slot*. **Saved revisions** are a single line of history, not branches. My ideal is that one spot in the session Chapter holds several alternatives. I see "1 of 3" in the margin, switch with a key, and write each one in place. No git vocabulary, no merge screens, no "branch" dialog.

**At the table, tablet in one hand, dice in the other.** The players just spared the lieutenant. I need the pleading version, now. Open the session, see the slot, swipe to version 2, tap. Big type, nothing else on screen. If that takes a full-page reload, a spinner or a menu that scrolls to a `<details>` panel, I'll improvise instead and never open the app at the table again.

**Sunday after.** The version I picked becomes **canon**: it's the one Read shows and the one any audience sees. The other two don't disappear. They go to "not used" on the slot, findable later, because the gloating version will turn up in a later arc. This is the one place I think the model has to change. Nothing today records "chosen". Audience isn't the answer: players never see the unused versions, but those versions still exist for me.

**What I dread overall:** twenty toolbars on a prep page of twenty handouts. Alternatives built as a mode I have to switch into. Hunting for which version I actually played. And contradictions I meant being flagged forever as errors.

**Where the model doesn't fit:** sibling tellings (somewhere between shared and independent), a contradiction marked "on purpose" with a private reason, a slot holding alternatives with one marked chosen, and previewing the text as a given reader sees it. Everything else (Editions, Carriers, audiences, viewpoints, periods, export to print a handout) I already use. It just has to be fast and get out of my way.

## Round 2: Attack and defend

Each agent received all six Round 1 positions, and had to attack at least two other personas' ideas, defend its own and say what it concedes.

### P1 Maren (amateur author)

#### Attack

*Ilse's citations syntax `[@key]`, her BibTeX file, and her "regex find and replace with a preview of every hit".* I don't know what any of that is. If it becomes visible, with a cursor in a book and a "Bibliography" something appearing, I'd think I broke the thing. Ilse says she hates twenty toolbars, so I trust she won't want these in my face. Fine, but then they must not be in the menus I see. Also her "Source layout" and her "plain text underneath" are exactly what I dread. I'm not saying take Source away. I'm saying I should never meet it. If I open a chapter and see her raw text, I'll think the app is broken.

*Ilse's Alt+arrow outline keys and Ctrl+Alt headings.* I'd never find them. The shortcut is not the problem. The problem is that if shortcuts are the only way, I'm stuck. Dragging and right-click must stay primary.

*Rafael's "1 of 3" alternatives slot with a "chosen" marker and "not used" pile.* It's clever, and it frightens me. A margin mark on my page that says "1 of 3" would make me ask what I did wrong. The grey "contradiction" mark with "intentional" and a private reason is the same: Kai wants no uninvited helpers, and I asked for a quiet nudge on eye colour, but I never want a form to fill in for it. If it shows up for everyone, I'm lost. It has to stay off until I ask.

*Sanne's page styles and columns, "read as player X", and "new issue from the last one".* Page styles per block mean a new choice on every paragraph. I only need one look for the whole book. And an "Issue" concept is a second kind of "Book" I don't know.

*Tobi's book looks (old tome, scroll, plain).* I like it least of my worries, but it's a choice on screen. Make it one place, with "plain" as the default. My editor wants white and black.

*Kai's Ctrl+Shift+F focus, Ctrl+\ outline, Ctrl+Alt+I inspector.* Fine as extras. But Kai wants the audience badge always visible beside the title. For me that is one more word I don't understand sitting at the top of my page. It should appear only if I've ever shared something with someone, never on a new book.

#### Defend

*Live as the only layout, no "Source".* Nobody here has argued against it except Ilse, and she can have Source behind a setting. Kai agrees Live should be the default. I'm asking for the default to be the only thing a newcomer sees.

*Calling it "this is Taren", not "Entity link".* Tobi says the same ("type the name of the god and it becomes a link"). Two people who don't know Markdown want the same words. That should settle it.

*The side panel that follows the page (cast and places on this page).* Kai fears "a Notion-style zoo of sidebars". Mine is one panel, on the right, closed unless I ask, and it replaces the buried Details. That makes it fewer sidebars, not more. Kai's inspector is the same thing under a different name, so we agree.

*Export to Word as one visible button.* Ilse needs .docx too. Tobi and Sanne want print. Everyone exports.

#### Concede

I'll accept that "Edition", "Carrier" and "audience" exist, as long as my first screen is one box called "my novel" and the words only show up when I start asking for those features. I'll concede Ilse's restructuring keys, Kai's Ctrl+S and Ctrl+E (I'd press Ctrl+S anyway, from Word habit), and Rafael's alternatives and contradiction marks for people who turn them on. I'll also accept Tobi's Share button, if it replaces "Review and reviewers" for me. I won't concede visible features, visible new words, or anything that shows up unasked on my page.

**Single non-negotiable:** the first-run screen. Nothing else matters if I freeze on "Scene, Chapter, Carrier".

### P2 Dr. Ilse Brandt (expert author)

#### Attacks

**Maren's "Live is the only layout I ever see", and Kai's "make Live the default".** Make it the default, fine. Make it the only layout, no. By the inventory's own description, Live snaps selection to whole paragraphs and renders footnotes, tables and TeX. When a table mis-renders at 1 a.m., I need the source. When I run a regex replace across the Book, I need to see what it matched in the source. Hide Source behind a settings page and "plain text underneath" becomes a slogan. My terms: Live by default, Source one key away and remembered per browser as it is today, never removed. Live must also never normalise what I typed. The bytes I wrote are the bytes stored.

**Kai's outline rail with Move up, Join and Remove in row menus.** A menu is mouse thinking written down. Arrow keys reaching each row is only half of it. Alt+Up/Down reorders, Alt+Left/Right promotes and demotes, and a key joins, all directly on the focused row, and every one of them is also in the palette. On his "one formatting bar that follows the caret": a floating bar sits over the line above the one I'm writing. Give me a way to turn it off.

**Tobi's book looks (parchment, drop caps, "old tome").** As a style applied at Read and export time, yes. As formatting stored in the prose, never, because it pollutes every export I hand to Pandoc. And look what we have: Tobi wants looks, Sanne wants "front page / two columns / notice box", and I want named Word styles such as "Epigraph" and "In-world document". That is **one** feature: named styles on blocks. Each maps to CSS for Read and print, to a Word paragraph style in `.docx` (ideally from a reference file), and to a Pandoc fenced div `::: {.epigraph}` in Markdown. Three personas, one mechanism. Don't build it three times.

**Sanne's live in-world date.** The text stops being the text. A Markdown export then has to freeze the value or emit a placeholder no other tool reads. If it gets built, make it the same mechanism as my cross-reference: a reference by stable ID, resolved at render and export, written out as the resolved text with the ID kept in the manifest. Not a second templating language.

**Rafael's sibling tellings and contradiction marks.** A third telling state is a model change that every user of "shared or independent" has to learn. Detecting that two passages "name different dates for the same event" is guesswork over free prose. It will flag things forever, which is exactly what he says he dreads. What he actually asks for is to *see them side by side*. That is a diff view. Build one compare tool for any two texts: two revisions, two Editions, two tellings. It covers his need without a new kind of telling. His "1 of 3" slot alternatives I find more defensible, but they come after the compare tool, not before it.

#### Defence

- **Cross-references.** The cost is small: typing `[[#` completes Chapter and Scene titles through the existing `[[` completion. The link is stored by ID and renders as the current number from Numbering. Maren never meets it unless she types it. Numbering you cannot refer to is ornament.
- **Citations.** I'll defend pass-through only: `[@key]` survives import, editing and Markdown export untouched, and Pandoc builds the bibliography. Rendering one inside Lorenzo can wait.
- **Round-trip import of the LorenzoScript ZIP.** I won't give this up. It is the folder importer plus the manifest, so it is cheap. An export that can't be read back in is lock-in with a door painted on the wall.
- **Tracked changes.** Almost nothing new is needed. Word import exists, and the keep-or-take screen exists in Composition updates. Import the returned `.docx` with all changes accepted, diff it against the Edition I sent, and reuse that screen. No parsing of Word's revision markup is needed.

#### What I concede

- A `.scriv` importer. Drop it. Scrivener compiles to a folder of Markdown, so nested folders becoming nested Chapters, plus YAML front matter for the description and notes, is enough.
- Rendering bibliographies, as above.
- Live as the default for new people, as long as Source is one key away.
- Regex can sit behind a toggle. A preview of every hit and a saved revision before a Book-wide replace runs cannot.
- Outline undo as a toast stack instead of a full history, provided it reaches more than one step back.
- Ctrl+S, Ctrl+E and the heading keys are not negotiable. They cost nothing.

### P3 Tobi (player)

#### Attack

*Kai, "zero hue" and Live as the default.* Zero hue is fine for the buttons around my page. But my book's page is not a button. A Treatise on the Drowned Gods in grey on white is a Word document. I asked for parchment, an old font and a drop cap, and none of that is on Kai's list of allowed colour. Kai also wants Live as the default. I'd see the text turn into odd symbols the moment I click a paragraph. Kai says Markdown "fades back", but I would still know it's there. I'd rather type and see a book. Kai also wants the writing column at 720px with iA Writer-style calm. That's lovely, but it's a blog, not a book with pages and a title page.

*Kai's keyboard list.* I won't remember Ctrl+Alt+1, Ctrl+\ or Ctrl+Shift+F. If a feature only exists as a key, it doesn't exist for me. I need a tap or a click for each one.

*Ilse, keyboard-only outline, citations and `[@key]`.* Keys are fine for her. But "BibTeX", "CSL-JSON" and "Pandoc" must never appear on my first screen. If citations ship, I should never see them until I ask. I also don't want a "named revision" step before I can try a find-and-replace. Regex and "preview every hit" sound like a form to fill in. For me, replacing a god's name should be one box.

*Rafael, alternatives and contradiction marks.* "1 of 3" in the margin and grey marks on my text would be a stranger on my page. My book will have a grey mark on every date I got wrong, and I'd feel told off. A beginner will think "1 of 3" means the app has lost two of his paragraphs. Show these only when someone turns them on. I would give up "sibling tellings" completely. I'd be lost in them.

*Sanne, newspaper page styles.* Columns and boxes are a good idea, but "page style per block" is a menu I'd never open. My need is one look for the whole book. If the app puts front page, two columns and notice box beside "old tome", I get a long list and have to choose. I'd also drop her "read as player X" if it's another screen. Rafael wants the same thing, so one "see it as the table sees it" button in the Share button would do for both.

#### Defend

*Book looks cost colour and pixels.* Colour for the app and colour for the page are different things. The app stays near grey. The page is the thing I'm writing, so it can be parchment, like a theme in a word processor. Three looks (old tome, scroll, plain) cost a stylesheet each. The default can be plain. Drop cap, title page and contents are what make a text feel like a book, and they add no clutter to the editing screen.

*"Who has read it".* It's one quiet line in the Share box ("seen by Mira, Joss"), with no dashboard. Ilse and Rafael also want to know who can see what. Without it I never know if the table opened my book.

*Margin comments.* The GM writes "your character couldn't know that" next to the line. I tap the comment and fix the text. That is the one review feature I need. It shows only when a comment exists. No reviewer roles and no review process.

*GM-only marker.* I keep this one firmly. A small label on the paragraph itself ("GM only") beats a panel I have to open. Kai's "audience badge by the title" is the right idea, and it must also appear on the paragraph, because my secret is one paragraph and not the whole book.

#### Concede

- Kai: one formatting bar that follows the caret, and not twenty toolbars. The title edited in place is good too. Rename as a separate button confused me.
- Kai: the same page for Read and Write, switched in an instant. That's what I meant by "what I see is what I get".
- Kai: Save as a quiet status line, with no "Saving…" text. This matches what I asked for.
- Ilse: don't lock my words in. If I can take my book out, I trust it more. Fine, as long as the exit stays in the background.
- Sanne: "no reloads when I move things." Same fear as mine.
- Kai's inspector panel on the right can stay, as long as it opens only when I ask.

### P4 Sanne (newspaper DM)

#### Attacks

**Kai, a 720px single column and zero hue.** A paper is not a manuscript. Four to six short pieces have to sit side by side, or my front page is a scroll of paragraphs and I can't judge it. I'm not asking for a layout engine. I'm asking that the column width be a property of the page style, not a hard rule. Your zero-hue chrome is fine by me, and a hatched rule for "shared" suits the masthead. But "Ctrl+E makes Read the same document with editing off" will fail me at the table. If Read is just the editing column minus controls, my front page comes out as a long scroll. You say Outline and Read are states of one page. Then give that page a state called "Front page", not only "manuscript, read-only".

Kai also wants the audience badge beside the title. That is one badge for one work. I need a small badge on each piece, because the issue is many pieces and each has its own readers. A badge by the title tells me nothing about the smuggler article.

**Maren, "Live only" and nothing visible.** A newspaper needs structure on view. If bylines, audience marks and the masthead's "shared" sign hide until I click, I leak the smuggler piece at the table, which is the very mistake I'm afraid of. "Nothing on screen unless it helps right now" has to give way for the three small labels that stop me showing the wrong thing.

**Rafael, an alternatives slot.** I like the idea. But "1 of 3 versions, one chosen" is a data-model change, and you want it for one night's prep. If it's built, I want to use it for "three headlines for the lead, pick one". If it's too heavy, don't hold up bylines for it. Bylines are cheap and I use them every week.

**Tobi, book looks like "old tome".** Same trap from the other side: one look for the whole work. My look changes per piece, and the notice box differs from the lead. A per-work theme won't do. I want a per-block style. If your "look" picker and my "page style" picker are the same thing, one control can serve both of us.

**Ilse, styles from a reference .docx.** Wrong target for me. My output is print and screen, not Word. I do back your outline keyboard (Alt+arrows) and Ctrl+S, because the drag-then-reload cost me the most flow. But if "named styles" means Word's paragraph styles, don't build a layout engine for that.

#### Defences

*Page styles and columns.* I'm not asking for an engine. I want four named styles, "front page", "two columns", "notice box" and "plain", chosen per piece and respected by Print. That's CSS columns and a class on a block. If Live shows one column and Print shows two, I'll rebuild it by hand every week, and that is the real cost.

*Bylines and the live date.* A byline is a field on a piece, and the live date is a value pulled from the calendar entry. Both change the data. But a typed byline is text I can't filter or restyle, and a typed date goes stale when I change "today". I would take a typed-text fallback first (an `author:` line in the description) if the real field has to wait.

*Issues as a series.* "New issue from the last one" is a copy with the masthead still shared. It is not a new concept. The masthead as a shared telling already works.

#### Concessions

- I'll give up the idea of Read as a separate screen if the front-page state exists inside the one-page model Kai wants.
- I accept keyboard-first structure (Ilse's Alt+arrows, Ctrl+S) and no reloads.
- I accept one formatting bar that follows the caret, since twenty toolbars is my own dread.
- "Read as player X" can come after bylines and page styles.
- I'll skip any gossip-column "contradiction" flag. Orlea is meant to lie.

### P5 Kai (designer)

#### Attacks

- **Maren's always-on right panel of cast and places.** A 260px rail, a 720px column and a third pane that refills on every paragraph add up to 1,300px of chrome that keeps changing. Below 1100px it has nowhere to go, and at 430px it doesn't exist at all. It is ambient noise. The same need is met by the link itself. Tap, Enter or focus on Taren's name opens a small card with his eye colour. A hover may preview the card, but it never carries the function alone (principle 4). The inspector's "On this page" list is there for when she asks for it.
- **Maren's "Live as the only layout".** Live is the default, yes. "Only" breaks principle 6, power is added and never required, and it leaves Ilse with nothing. Source stays, but as a palette action and a setting, not a Layout menu in the page head. Split goes.
- **Tobi's parchment looks.** A texture behind body text fails contrast at its darker spots, and a "tome" blackletter at 18px fails legibility. Neither may touch the chrome. **"Who has read it"** is a read receipt inside a gaming group. That is a privacy change to the model with its own ADR, and I'd turn it down.
- **Sanne's columns and page styles in the editor.** The caret jumping between columns while she types is a broken editor, and columns collapse to one at 430px anyway. Page styles are a property of print and the reading view. In the editor a piece shows one quiet label ("Notice box") and stays in one column.
- **Ilse's citations (`[@key]`, BibTeX, CSL) and tracked-changes Word import.** These are syntax and import features, each needing its own ADR. They are not part of reworking the app's interface. I support her **keyboard-driven outline** completely. **Whole-Book find and replace** gets a proper full-page view with its hits listed, not another dialog.
- **Rafael's side-by-side siblings.** Three 720px columns are 2,160px. At 1440px I can give him two, and on a tablet or phone it's one telling with a swipe between them. **Contradiction marks** are exactly the "smart helper popping up uninvited" I dread. A heuristic that compares dates in prose will produce false positives in the margin of every chapter. Make it an on-demand "Compare tellings" view, never a margin mark that is always on. **"1 of 3"** I like: it's a slot with no mode to enter. On a phone it's a 44px segmented control, and it needs a model ADR.

#### Defence

- **Zero hue vs. book looks.** The chrome has zero hue, and the book can have a look. A look is a typographic preset for Read and print: serif, drop cap, title page, margins, all monochrome and checked for AA. Tobi gets "old tome" without a single beige pixel in the editor.
- **Grip on focus only vs. discoverability.** "Focus" includes the caret being in a block, so the block you're in always shows its grip. That makes exactly one grip, never twenty, and never only on hover. Right-click, long press, Shift+F10 and the palette reach the same menu. A beginner sees one handle beside their own paragraph, which is discoverable.
- **The status-bar popover.** D18 already lists it as an idea, and I'm asking the maintainer, not taking it. If the answer is no, clicking the count opens the inspector's Count section instead. The shell stays untouched either way.
- **Budgets vs. the API.** Most of it needs no API change. That means reading in parallel instead of serially, cache-first opening, and rendering only the visible blocks in a 100,000-word Edition. Those are client-side. The one API change I ask for is batched word counts.

#### Concessions

- Optimistic changes only where the client can know the outcome, such as reordering. Split, Make a Chapter and anything that might be "refused when it would widen readers" show a pending state in place within 100ms and settle when the server answers. No lying, no reload.
- Tobi's **Share**: my audience badge beside the title becomes the button itself. It says "Who can see: the table" in words, with an icon. Sanne's per-piece limits appear as that same neutral badge on the rail rows (D10), so the whole issue is visible at a glance.
- Rafael's and Sanne's **Read as…** is essential, costs no colour, and belongs in Read.
- If testing shows Maren never finds the inspector, it opens by default at 1440px and up, remembered per browser. It still never opens by default on a tablet or phone.

### P6 Rafael (power-user DM)

#### Attacks

**Maren, "the advanced features stay hidden until I ask."** I'm fine with hiding Carriers and Editions from the Start menu. Audience is different. Maren wants it out of sight, and today it already sits in the Details drawer, which is exactly how my diary leaks to the whole table. Hide the *controls* if you like, but who-can-read-this has to show on the page the whole time. Kai's always-visible badge beside the title is correct, and I'd want one on every part that differs from its parent. A beginner who never shares anything only sees "Only you" and never thinks about it again.

**Sanne, the "live" in-world date.** Issue 13 is printed and in the players' hands. If I move the campaign's "today", a live date line rewrites issue 13 to match issue 14, and now the archive lies about itself. In-world documents are written *on* a date. Pull the date in once when the issue is created, then freeze it, with an explicit "update date" action. My Chronicle has the same problem: a dated text that follows the campaign clock is no longer a historical source.

**Kai, "inspector only when asked."** My alternatives counter ("1 of 3") and my contradiction marks can't live behind Ctrl+Alt+I. At the table I don't open inspectors. They belong in the margin, quiet grey, beside the passage they're about. Your 720px column is right for one text. But when I open a sibling the page has to give way to two columns, not squeeze both into 720.

**Ilse, the `.scriv` importer and citations as priorities.** You'd use a Scrivener importer once. Folder import with front matter gets you 90% of the way at a fraction of the cost. BibTeX for in-world scholars is a niche inside a niche. Your stable cross-references, though, I need too: my siblings and slots have to point at Scenes by identity, not by title.

**Tobi, "who has read it."** That's a new store of reading events, and at my table it turns into "Mira read the diary, so she knows". It's surveillance at a game table. If it exists, only the author sees it, and players can switch it off.

#### Defence

*"Sibling tellings change the model."* Barely. Make independent already remembers the original, because Composition updates compare against it. Siblings are just "the other independent copies of the same Scene". The model change is one query, and the UI change is a column. No merge, no new kind.

*"An alternatives slot changes the model."* Yes, and it's the one change I'm asking for. Keep it small. Chapters already have kinds (Contents, Index, Glossary), so add an "Alternatives" kind whose children are Scenes, with one marked chosen. Read and every audience get the chosen one only. That's one flag, not a branching system.

*"Contradiction detection is nagging magic."* I never asked it to parse prose. Maren's eye-colour check would need that, and that really is magic. Mine compares only *structured* facts between siblings: the periods and world references the app already records. It shows a grey mark, never a pop-up, and once I mark something "intentional" it's silent forever.

*"Read-as needs permission simulation."* The API decides every permission. A client-side guess that's wrong is worse than nothing, because it gives me false confidence. So either the API answers "what can this account read in this Edition" (it already does this for reviewers), or there's no preview at all.

#### What I concede

- No scroll-sync between siblings. A side column I scroll myself is enough.
- Contradiction detection can wait. The first version is just a mark I set myself, "intentional, because…", on a sibling group. Detection comes later.
- If an exact Read-as can't ship, I'll take Sanne's at-a-glance audience labels on every part instead. They're honest and they're cheap.
- Live as the default layout, and Kai's chroma budget. Grey works for me.
- At the table I don't need a special mode. Read in big type, with the slot switchable by a tap, is enough.

## Round 3: Rework

Each agent received the attacks aimed at it in Round 2 and reworked its proposal: what changed, what it still refuses to give up and why.

### P1 Maren (amateur author)

#### What changed

I was too absolute. The rest of you showed me my fears can be met without removing things from people who need them.

- Live is the default, not the only layout. Source stays, but I never meet it. It isn't in a menu on my page. Ilse can reach it with one key or a setting.
- I dropped my always-on right panel. Kai is right that it's a lot of shifting chrome, and it can't exist on a phone. Tapping Taren's name opens a small card with his eyes and what I wrote about him. That is all I wanted.
- I accept the "Only you" / "Who can see this" label. I was wrong to want it hidden. Rafael and Sanne are right that hiding it is how leaks happen. A label that says nothing scary is fine.
- I accept the alternatives and mismatch marks, Ilse's keys, and Tobi's Share button, as long as I never have to turn on or off anything I didn't ask for.

#### What I still refuse to give up

- **The first screen.** If my first minute is "Scene, Chapter, Carrier", I close the tab. This is my one non-negotiable.
- **No new words on my page unasked.** "Edition", "Telling", "1 of 3" and "intentional" show up only when I've done something that needs them.
- **Dragging and right-click must work.** A key-only feature doesn't exist for me.
- **Undo, and plain words about my text being safe.**
- **One look for my whole book.** Plain white, black text. No per-paragraph style choices.

#### Reworked proposal

1. **First screen.** One big button, "Write a book". It makes a book called "My novel" with Chapter 1 open and the cursor in it, and my title at the top. If I've written before, I land on the last page I wrote, cursor where I stopped, and the shelf is a quiet "All my writing" link. The words Scene, Carrier, Edition and Telling don't show up until I ask for something that needs them.
2. **The writing page.** A white page with my title edited in place. On the left, a quiet list of my chapters, like Word's Navigation pane, that opens and closes. Select words and I get Bold, Italic and "This is a person or place". Only one grip, beside the paragraph I'm in. The word count is at the bottom, and I click it for goal and timer. Ctrl+S works, because I press it anyway. Save is silent unless something is wrong, and then it says so in plain words. Ctrl+E flips between writing and reading, and there is one visible Table of Contents button.
3. **Finding facts about characters.** I type a name and the app offers him, like autocomplete in Word. The button says "This is Taren". A tap on his name opens a small card. There is no "On this page" list unless I ask for it. If I write "green eyes" and his sheet says grey, I get a quiet nudge I can dismiss, never an error. It appears only if I turn on "Check my facts".
4. **Reorganising.** Drag a chapter in the list, or right-click for Move, Split and Delete. Ctrl+Z undoes it, and a message says "Your text is safe." The page does not reload. Extract, Join and Numbering sit in the right-click menu in plain words. For the keyboard people, Alt+arrows do the same.
5. **Sharing.** One Share button beside the title. It says "Only you" until I share, then names who can read it, for example "The table". Choosing people is a few ticked names, not a "review process". A GM-only paragraph gets a small label on the paragraph itself. Export to Word is one visible button.
6. **What I never see.** Source or Split layouts, Markdown, "Edition", "Carrier", "Telling", "Audience", "Composition updates", conflict messages in technical words, BibTeX or citations, regex, page styles per block, or "1 of 3" marks. They are there for Ilse, Rafael and Sanne to switch on. None are on my page until I do.

### P2 Dr. Ilse Brandt (expert author)

#### What changed

- **Citations leave this rework entirely.** Kai is right that `[@key]` is syntax, and Rafael is right that it is a niche. What remains is a promise in a syntax ADR that the text survives untouched. There will be no button, no menu item, and none of the words BibTeX, CSL or Pandoc anywhere in the interface. Maren and Tobi will never see it.
- **No "named revision" step before a replace.** Tobi is right about this. Replace all saves a revision automatically and silently, names it itself ("Before replacing 'Aldric' with 'Aldric Venn'"), and offers Undo in a toast. A person can name a revision afterwards, in the history view, if they want to.
- **Regex goes under "More options"**, next to match case and whole words. By default find and replace is one box. Kai's full-page view with every hit listed replaces my own idea of a preview step.
- **Keys are never the only way.** Maren's rule is fair. Every key I ask for sits next to a drag, a right-click entry and a palette entry, and the menus show the key beside each entry, so the keys can be learned there.
- **Source never shows to a beginner.** It is not in the page head and has no Layout menu. It is a setting, a palette action and a keystroke.
- **Styles from a reference .docx are dropped.** Sanne is right that print and screen are the main targets. Each named style maps first to CSS for Read and print. The Word style of the same name comes for free in `.docx`; a reference file does not.
- **Tracked-changes import goes to its own ADR**, as an extension of the Word import.

#### What I still refuse to give up, and why

- **Source stays reachable with one key, and Live never normalises what I typed.** When a table mis-renders, the source is the only truth I have. A test checks that the stored text is byte-for-byte what I typed.
- **A keyboard-driven outline, with no reloads and more than one undo.** Reordering five chapters at 1 a.m. must not mean five reloads with one undo.
- **Ctrl+S, Ctrl+E, Ctrl+Alt+1 to 3 and Ctrl+P.** They cost nothing, and a writing app without Ctrl+S is not a writing app.
- **Round-trip import of my own export.** If I cannot import my own export, the export is a door painted on a wall.
- **Cross-references by stable identity.** Rafael needs them too. Numbering that nothing can refer to is only decoration.
- **One mechanism for named styles.** Tobi's look for a whole work and Sanne's style for each piece are two levels of the same thing: a class, not three features.

#### Reworked proposal

#### This interface rework, in priority order

1. **Structural actions without reloads.** The outline rail takes keyboard focus. Alt+Up/Down reorders, Alt+Left/Right promotes and demotes, and a key joins after the same confirmation as today. Drag and the row menu do the same things. Undo is a toast stack that goes back several steps.
2. **Build the keys that WR12 names but nobody built**, each shown beside its menu entry: Ctrl+S, Ctrl+E, Ctrl+Alt+1 to 3, Ctrl+P.
3. **Live by default, Source as a setting, a palette action and a key.** Split goes. The byte-preservation test ships with it.
4. **Find and replace over a whole work as a full-page view.** One box, hits listed with their context, Replace all, an automatic revision and an Undo toast. Regex sits under More options.
5. **Revision history as a full-page place.** Revisions get optional names. Any two revisions can be compared word by word, inline or side by side, and a single passage can be restored. The same compare view takes two Editions or two independent tellings, which meets Rafael's need to see them side by side without a new kind of telling. It works on the client, from reads the API already serves.
6. **Export never refuses a 120,000-word novel.** The limit gets checked, and raised if needed.

#### Each needs its own syntax, import or API ADR first, in priority order

- **A. Named block styles:** a class on a block. It renders as CSS in Read and print, as a Word paragraph style in `.docx`, and as a fenced div in Markdown. A look for the whole work is a preset of these styles. In the editor a styled block shows a quiet label, and the style is chosen from the block menu.
- **B. Cross-references** `[[#…]]`: stored by ID, shown with the current number from Numbering, offered by the existing completion. Sanne's in-world date could later reuse the same resolution, frozen when the issue is made, as Rafael asks.
- **C. Import:** my LorenzoScript ZIP read back in, nested folders as nested Chapters, and YAML front matter as the description and notes.
- **D. A Word file returned with changes:** imported with the changes accepted, compared with the Edition I sent, and shown on the existing keep-or-take screen.
- **E. Citations pass through untouched.** No interface at all, and last in line.

### P3 Tobi (player)

#### What changed

- Kai is right about the parchment. A texture behind the words fails contrast, and old-style lettering is hard to read at 18px. A look is now only a plain-ink-on-paper preset for reading and printing, meaning serif type, a drop cap, a title page, margins and a contents list. It uses no texture and no blackletter.
- "Old tome" will be an off-white page that I'm told passes the contrast check. I'll take that.
- Ilse is right that a look must not live in my text. It is applied when the book is read or exported, and nothing is stored in my words. I'll also take her "one mechanism". Looks, Sanne's newspaper styles and Ilse's Word styles are all "named styles", so I'm happy to share her list.
- The default is plain, as Maren wants, and it stays a choice on screen.
- "Who has read it" is dropped. Kai and Rafael are right that at a game table it turns into "Mira read the diary, so she knows". I can ask my table out loud.
- Sanne is right that one look for the whole book isn't enough for her. I'll accept one control that can set the look for a whole book or for a single piece. I only ever use the whole-book setting.
- I will not memorise keys. Every key has to be a tap or a click as well.

#### What I still refuse to give up

1. **A way to look like a book.** Without a title page, a drop cap and a contents list, it's a Word document, and I stay in Google Docs.
2. **The "GM only" label on the paragraph itself.** My secret is one paragraph, not the whole book. A badge beside the title isn't enough, and a side panel is the thing I'd forget to open. I'm afraid of sharing the wrong thing, so this one stays.
3. **A margin comment from the GM.** It shows up only when someone writes one. I tap it, fix the line and resolve it. I don't want a "review process" or reviewer roles for this.
4. **A first screen that says "Write a book".** No "Scene" or "Edition" on the first screen.

#### Reworked proposal

- **The first time.** I follow the GM's link and my book is there as pages, or there's one big button, "Write a book". I click anywhere and type. No "Scene", "Chapter" or "Edition" is shown.
- **On the phone.** There is no "Saving…". It stays silent when all is well and speaks only when something is wrong. One bar sits above the keyboard with big tap targets for bold, italic, a link and "GM only". It follows my cursor, so there aren't twenty toolbars. Typing a god's name offers to make it a link, and one tap does it.
- **The book's look.**
  - A single "Look" control offers plain, old tome and scroll, in monochrome and legible, with plain as the default.
  - It applies when I read or print, and shows the change at once.
  - The editing screen stays calm and near-grey.
  - The title page and contents list come with the look, so I don't build them.
- **The GM-only part.**
  - I select a paragraph or footnote and tap "Who can see this".
  - A small "GM only" label sits on that paragraph, and in the book's list of parts.
  - "See it as the table sees it" is one button, so I can check nothing leaks.
  - If the app can't say exactly what a reader gets, I'd rather have the labels than a wrong preview.
- **Sharing.** There is one Share button, which says in words "Who can see: the table" or "only the GM". That is Kai's badge turned into the button. There is no receipt of who has read it. Taking my book out as a file stays available in the background.
- **The GM's comments.** A margin comment appears only once the GM writes one. I tap it, fix the text and mark it done. Nothing else shows until then.

### P4 Sanne (newspaper DM)

#### What changed

- **Columns in the editor.** Kai is right: a caret jumping between columns while I type is a broken editor. My pieces stay in one column while I write. Each piece gets one quiet label, such as "Notice box". Columns exist only in the front-page view and in print. That also covers 430px, where they collapse to one column anyway.
- **A style menu per block.** Maren and Tobi are right that nobody opens it. I drop the per-block menu. A piece gets its style once, when I create it (lead, short piece, notice, gossip), and I never touch it again. The style is a name on the piece. Ilse's one mechanism, named styles, serves Tobi's "old tome", my "notice box" and her "Epigraph". I'll share that one mechanism and not build my own.
- **The date.** I accept Ilse's rule and Rafael's rule together. A date is a stable reference to the calendar entry, and I don't want a second templating language. It is frozen when the issue is created. An explicit "Update date" action refreshes it. Issue 13 stays 13 in the players' hands, so the archive doesn't lie about itself. The stored text is the resolved date, because a text that depends on the live campaign clock is not a historical source.
- **"Issue" as a second kind of Book.** I drop that word as a concept. An issue is an Edition of "The Harbour Crier", made by "New from the last one", which already exists as an independent copy. I want no new type.

#### What I still refuse to give up

1. **Labels on each piece, always visible.** The smuggler article is the one piece that must not reach the table. A badge by the title says nothing about it. Each piece shows a byline label and a "Who can see" label, in words, in neutral grey. Maren may keep her empty page, because on a new book with nothing shared these labels say "Only you" and take no attention. Tobi wants the same thing for his GM-only paragraph. Kai already agrees, with his badge on the rail rows.
2. **A front-page view that is not a manuscript.** It is the same document, switched by key, with no chapter numbers or contents. It is full screen, shows the pieces in their columns, and goes to page 2 with one tap. Print must match it exactly. If the view and the print differ, I rebuild the paper by hand every week.
3. **Bylines as data.** Typed text cannot be filtered or restyled. I'll use the `author:` line fallback only if the field has to wait.

#### Reworked proposal

- **Starting issue 14.** "New from the last one" copies issue 13 as an Edition. The masthead stays a shared Scene and the column slots stay in place. The date is frozen at creation, with the "Update date" action.
- **Bylines.** One optional field on a piece, linked to a world entry such as Orlea Vint. It shows as a quiet label, and I can filter and restyle by it. It never becomes a Carrier.
- **The date.** A stable reference to the calendar entry, resolved and frozen at creation. Exports contain the resolved text.
- **Layout while writing.** One column per piece, with one quiet style label. Writing stays in the one caret-following bar, and I want no toolbar per block.
- **Layout on the table and in print.** The named style decides the columns, the headline size and the notice box. The front-page view and Print use the same CSS. A piece with no style gets "plain", which I accept as the default for everyone else.
- **Limited pieces.** The audience label shows on each piece and on its rail row. A "Read as…" preview comes after bylines and styles. If the API can't answer "what can this account read", there is no preview, and the labels alone must do the job. A client-side guess is worse than nothing.
- **At the table.** Ctrl+E switches to the front-page view, which is chrome-free and full screen. I move between pages by tap or arrow key. Nothing reloads, and no controls show.

**Order I'd build in:** bylines, then styles and the front-page view, then the frozen date. I'd put "Read as…" last. I'd drop the gossip-column contradiction idea, because Orlea is meant to lie.

### P5 Kai (designer)

#### What changed

- **Tobi:** I split the chroma budget in two. The chrome stays zero-hue. The book gets a *Look*, and the Look shows in the editor as well as in Read. Every key now has a click or tap path, either in the page head or behind its "⋯" menu.
- **Sanne:** the column width belongs to the Look and to block styles, not to me. Read gets states, one of them Pages, which is her front page. Audience marks go on every piece.
- **Rafael:** alternatives and comments sit in the margin, not in the inspector. Compare gives the page two columns.
- **Ilse:** rail actions run on the focused row by key and from the palette. The row menu stays only because touch needs one. The formatting bar can be switched off, and Source is one key away.
- **Maren:** the audience badge is now the **Share** button. On a new book it reads "Only you · Share". Those are words she knows.

#### What I still refuse

- Raster parchment and blackletter body text. Both fail AA.
- Columns while typing, because the caret jumps between them.
- Read receipts. That is a privacy change needing an ADR.
- Contradiction detection that is always on.
- A permanent cast panel.
- A floating bubble on a phone.
- An inspector that opens by default on a tablet or phone.

#### Regions

- **1440:**
  - Outline rail, 260px, Compact rows.
  - A left gutter of 56px for the grip.
  - The page, with a 720px default measure; the Look may set 640 to 820px.
  - A right gutter of 56px for marks.
  - The inspector, 340px, on demand.
  - Compare collapses the rail to a 48px strip, closes the inspector and shows two 600px tellings.
- **834:**
  - The page fills the width.
  - The rail is a left sheet (Outline button or Ctrl+\).
  - The inspector is a right sheet.
  - Compare shows one telling with a segmented switch.
- **430:**
  - The head holds title, Share and "⋯".
  - Formatting is docked above the keyboard with 44px targets.
  - Marks become chips at the start of each block.
  - The rail is a left sheet and the inspector a bottom sheet.

#### Always visible

- The title, edited in place.
- Share, with the audience in words.
- A Write/Read switch.
- The text.
- The focused block's grip.
- Marks, but only where they exist.
- The shell's status bar.

#### On demand

- The rail. It is pinned by default from 1100px for structured works, remembered per browser.
- The inspector.
- Whole-Book find, as a full page.
- Revisions, as a full page.
- Numbering, Contents and coverage, as D21 settings pages.

**Chroma.** The chrome uses Archive Blue only on the caret, the selection (D11), the focus ring and the one primary action. Conflict and access go to the state strip with icon, word and pattern.

The Look owns the page surface:

- typefaces, drop cap, title page and measure,
- one flat paper tone and one ink tone, at least 4.5:1, checked when the Look is built.

There are four Looks: Plain (the default), Book, Tome and Scroll. Sanne's styles (front page, two columns, notice box, pull-quote) are the same mechanism as Ilse's named styles. The editor shows them as a quiet label in the margin.

**Formatting bar.** One bar, with a setting in "⋯" and the palette: *on selection* (the default), *docked under the head*, or *off*. It holds Bold, Italic, Heading, List, "This is…", Comment and Style. On a phone it is always docked.

**Grip.** Only the focused block shows one. Right-click, long press, Shift+F10 and the palette open the same menu.

**Audience marks.** Share states the work's audience. A block or rail row carries a neutral badge with icon and words ("GM only") only where it differs from its parent, so a new book shows none. A shared telling gets a hatched left rule with an icon and a word. The alternatives counter ("1 of 3") appears only where a slot exists.

**Inspector.** It opens with Ctrl+Alt+I, from "⋯ › Details", or by tapping a mark. Its sections are This text, On this page, Count and goals, and Copies.

**Read.** It is the same page with editing off, in under 100ms. It has three states:

- **Continuous:** the numbered manuscript with contents.
- **Pages:** the Look applied, with title page and drop caps. Sanne's front page shows columns from 834px.
- **At the table:** big type, no controls, swipe or arrows to turn pages, and the slot switch.

"Read as…" ships only if the API answers it.

**Keys.** Each one is also in the palette.

| Key | Does |
| --- | --- |
| Ctrl+S | Save now |
| Ctrl+E | Write / Read |
| Ctrl+Alt+1 to 3 | Headings |
| Ctrl+/ | Source, remembered per browser |
| Ctrl+\ | Rail |
| Ctrl+Alt+I | Inspector |
| Ctrl+Shift+F | Focus |
| Ctrl+K | Link |
| Ctrl+Shift+K | Palette |
| Ctrl+[ and Ctrl+] | Switch alternative |

On rail rows:

- the arrows move between rows,
- Alt+Up/Down reorders,
- Alt+Right nests and Alt+Left promotes,
- Ctrl+J joins, after a confirmation.

Ctrl+Z undoes several structural steps back.

**Motion.**

- 150 to 220ms for small changes, 220 to 320ms for sheets and rails.
- Structural moves animate into place (FLIP).
- Anything the server must approve shows as pending in place within 100ms and is never reloaded.
- With reduced motion on, nothing moves.

**Budgets.**

| Moment | Budget |
| --- | --- |
| Keystroke to paint | p95 under 50ms on a 100k-word Edition; only visible blocks rendered |
| Open a work | Under 300ms from the cache; under 1s from the network, reads in parallel |
| Switching view or Read state | Under 100ms |
| Outline word counts | One batched read (the one API change I ask for) |

### P6 Rafael (power-user DM)

Sunday again, same coffee. I've read the attacks, and most of them land.

#### What changed

- **Sibling tellings are gone as a third state.** Ilse is right that a new state is something everyone who meets "shared or independent" would have to learn. What I want is to *see* the three nights next to each other, and her compare tool for any two texts does that. Siblings become an entry point into it ("Compare with another copy of this Scene"), not a new kind of telling.
- **Contradiction marks are gone from the margin.** Kai calls them uninvited helpers, and that's fair. Comparing happens when I ask for it, in "Compare tellings". My "on purpose: the court backdated it" goes into the Scene's notes, which already exist. That needs no new mark, no detection and no form.
- **Layout follows Kai.** Two columns at 1440px, one with a swipe below that. I scroll each column myself.
- **"1 of 3" never shows up unasked.** I'm not adding a setting, because a setting is a mode. The counter appears only on a slot that someone created with "Add an alternative". Maren and Tobi will never see it unless they make one.
- **Sanne goes first.** Her bylines and audience labels are cheaper and are used every week, so they don't wait on my slot. Her "three headlines, pick one" is exactly my slot, because a headline is a Scene.

#### What I still refuse to give up, and why

- **"Chosen" is a fact the server holds, not something the interface hides.** I could fake it today: three Scenes in the session Chapter, with the two unused ones set to "Only me". But then switching at the table means two audience saves while the players watch. If one save fails, the lieutenant's gloating speech goes out to the table. The API decides every permission, and that includes which alternative counts.
- **Who can read each part is shown on the page, all the time.** That means a neutral badge on every part whose readers differ from its parent's.
- **Read-as comes from the API or doesn't exist.** A wrong guess made in the browser is worse than having no preview.
- **Switching the slot at the table takes one tap**, with no reload and no menu.

#### Reworked proposal, in priority order

#### The interface on today's model

1. **Audience badges** on outline rows and on each part, in words ("Only Mira's player"), shared with Sanne, Kai and Tobi. No colour.
2. **Compare** (Ilse's tool). It compares any two texts: revisions, Editions, or copies of the same Scene. You open it from a part's menu and the palette, and it lists other copies made from the same original first, because Make independent already remembers the original. It reads only and is never on unless opened.
3. **"Intentional, because…"** is just the Scene's existing notes.
4. **No reloads.** Kai's optimistic and in-place structure work also covers the table moment: open the session, tap, read in big type.
5. **Stable references to Scenes by identity** (Ilse's `[[#`). Compare and the slot both need them.

#### Needs an ADR (in order)

A. **Alternatives slot, kept as small as possible.** Chapters already have kinds, so add one more, "Alternatives", plus one `chosen` reference to one of its child Scenes. The server makes sure Read, export, review and every audience other than the author get only the chosen child. The others stay where they are, and the author sees them as "not used". Picking a different one is a single write, so nothing can half-fail. There are no branches, no merge and no new history, since Saved revisions already covers that. In the interface it's a segmented "1 of 3" (44px on a tablet), Alt+[ and Alt+] to switch, and "Add an alternative" in a block's menu.

B. **Read-as.** The API answers "what would this account read in this Edition", following the precedent already set for reviewers. It comes after the badges. If it never ships, the badges are honest enough.

C. **Listing the copies of one original.** This is only needed if the API can't already list them. It's a read, not a change to the model.

That's my whole ask: one kind of Chapter, one reference, and one read. Everything else is the interface getting out of the way.

## Round 4: Second discussion

The moderator listed the conflicts that remained after Round 3 (reproduced below); each agent attacked and defended once more on those, and ended with what it can live with.

> 1. **The first screen.** "Write a book" (a Book with Chapter 1, returning people straight to their last page) against today's "Start writing" (an untitled Scene, the shelf as Home, WR12 A1).
> 2. **Read as one state or three** (Kai's Continuous, Pages, At the table).
> 3. **The Look in the editor**: chroma creep, or WYSIWYG for Tobi?
> 4. **Invisible versus discoverable**: will Maren find "This is Taren", dragging, the goals?
> 5. **Audience marks** everywhere or only where a part differs; is a paragraph-level "GM only" a model change?
> 6. **What enters this rework versus its own ADR**: named styles, cross-references, round-trip import, the Word-with-changes diff, the alternatives slot, Read-as, bylines, a frozen date, margin comments, "Check my facts", batched word counts.
> 7. **Undo**: several structural steps back, against the server's one-time undo that refuses when anything changed, and the editor's own Ctrl+Z.

### P1 Maren (amateur author)

**1. First screen.** My position is that nothing else is allowed to come first. The big button says "Write a book". It makes the book, Chapter 1, and the cursor in it. If I've written before, I land on my last page. Rafael and Sanne are wrong to say "Start writing" must open an untitled Scene. A Scene is a word I never chose. They would hand me an unnamed piece that belongs to nothing. The first Tuesday I can't tell where it went, and I close the tab. A Scene is still exactly what a Chapter is to me. The shelf is already one quiet link, "All my writing", so they lose nothing. I would accept a small "More…" beside the button with Scene, Carrier and Biography, plus a setting where Rafael chooses "Start writing makes a Scene". The default is for the person who has never been here. Rafael is the expert who can change it.

**2. Read.** Kai, three states are three modes with nicer names. I want one Read. I would accept one Read page with a quiet "Layout" choice inside it. It would offer "Scroll" and "Pages", and Sanne's columns and Rafael's at-the-table view would sit as extras there, shown only if I open the choice. I never get asked, and nothing blocks me from reading. Ctrl+E flips and I'm in Read looking at my page. Rafael's slot switch only appears when there are slots, and I have none.

**3. Look in the editor.** Kai, a paper tone while I type is the one place I say no. It's chroma creep dressed up as WYSIWYG. I would accept the typeface, the drop cap and the measure, all very much "Book". The page behind my text stays plain white. A tone could be shown only in Read, or in Tobi's view if he turns it on. Ilse and I want calm while typing. Tobi can see his look in Read, one Ctrl+E away.

**4. Invisible versus discoverable.** This is the one where I'm afraid you win by hiding things. I will never find "This is Taren" by selecting words if I don't know I should select words. Nothing in Word hides its toolbar. I want these things visible from the first second:

- a faint bar with Bold, Italic and "This is a person or place" on the page itself while the cursor is in the text, not only on selection (it can fade after I've typed a while);
- the chapter list open on my first book;
- the word count at the bottom, with its goal showing as a hint, "Click for a goal";
- a plain-words "Move" in the right-click menu, because I can't guess a grip.

Kai, "closed by default" is fine for the inspector. It is wrong for the three things I do every day. After I've used something, hide it.

**7. Undo.** One Ctrl+Z, always the last thing I did, in the order I did it. That includes a chapter I moved, even if it was five steps ago. The server's "refuses if anything changed" is a technical excuse. It would say "I can't undo that" at the worst moment. If a split can't be fully undone, the message must say what it can do ("Chapter 3 is back, your edits are kept"), not a refusal. Typing inside a block and moving chapters can be separate lists under the hood, but I should never see two. I would accept Ilse's "Undo structure" menu entry beside Ctrl+Z, as long as plain Ctrl+Z works first.

I can live with: "Write a book" as the first button and the first screen (Scene and the rest behind "More…"), one Read with a quiet Layout choice, a plain white editor with Book typefaces, a bar that stays visible until I've used it, and one Ctrl+Z that never says "refused".

### P2 Dr. Ilse Brandt (expert author)

#### 3. The Look in the editor

My position: the editor stays uniform. The Look belongs to Read and print, and Read is Ctrl+E away in under 100ms. Kai's case for showing it while writing fails on his own design. In Live, the paragraph I click turns into source. So the drop cap, the Tome typeface and the paper tone disappear on exactly the line where my caret is. WYSIWYG everywhere except the sentence you are writing is not WYSIWYG. It is a flicker. The paper tone also costs us his own chroma rule: the selection, the focus ring and the conflict strip were all checked against one surface, and now they need checking against four. What I'd accept: the editor may take the Look's measure and body typeface, which is harmless and gives Tobi a book-shaped column. The paper tone, the drop cap and the title page show only in Read and print. One "Show the look while writing" setting, off by default, if Tobi insists.

#### 4. Invisible versus discoverable

Maren is right, and Kai has hidden too much. From the first second Maren must see four things: the title, the text, Share, and the word count in the status bar, which is clickable and opens goals and the timer. For anything with chapters, the rail must be pinned. I'd lower Kai's threshold from "structured works from 1100px" to "any Book, at any width where it fits". The rows are where she drags, so they must be on screen. "This is Taren" belongs in the on-selection bar, and `[[` completion offers it while she types. Experts are found in a different way: every menu entry prints its key. That is how I learned Word, and it costs Maren nothing.

Kai's key table also moves the palette to Ctrl+Shift+K. The shell's keyboard model is out of scope. Ctrl+K stays the palette, and Link takes another key.

#### 6. My cut line

#### Ships with the rework

- No reloads.
- The keyboard outline with multi-step undo.
- Ctrl+S, Ctrl+E, Ctrl+Alt+1 to 3 and Ctrl+P.
- Live by default, Source on a key, and the byte-preservation test.
- Whole-work find and replace.
- Revisions as a page.
- Compare for any two texts (client-side).
- The export limit checked and raised.
- **Batched word counts for the outline.** This is the one API change that must come with it. The timer-driven counts are part of the sluggishness we were asked to remove.

#### Follows, each with its own ADR, in this order

1. Round-trip import of the ZIP and nested folders. Small, and it is the no-lock-in guarantee. Give it a dated milestone, not a someday.
2. Named block styles, with Looks as presets of them. Looks ship *with* styles and are never stored some other way first. Otherwise we build it twice.
3. Cross-references by identity.
4. Bylines as data.
5. Margin comments (C2).
6. The Word-with-changes diff, which reuses Compare.
7. The alternatives slot.
8. The frozen date, which reuses the cross-reference resolution.
9. Read-as.
10. "Check my facts".

#### 7. Undo

Kai's "Ctrl+Z undoes several structural steps back" leaves the real question open: which stack? One mixed stack is wrong, because Ctrl+Z in chapter 30 would quietly undo a reorder in chapter 4. My rule: **Ctrl+Z undoes the last thing done where focus is.**

- Inside a block, it is the text editor's own undo.
- On the rail, or right after a structural action before any typing, it is the structure stack.
- Moves, reorders and promotions reverse by issuing the opposite move. They stack freely and need no server undo.
- Split, extract and join use the server's one-time undo. When the server refuses because something changed, the toast says so in words and offers "Restore 'Before join'". That revision exists already, because restructuring always leaves one.

So undo stays honest and goes several steps back.

#### Simple against powerful

Power lives in keys, the palette and menus that print their keys, never in modes or panels. If an expert feature costs Maren a pixel she didn't ask for, it is badly designed. If it costs me a reload, it is badly built.

I can live with: a uniform editor with the Look in Read, undo that follows focus, and the import round-trip as the first ADR after the rework rather than inside it.

### P3 Tobi (player)

#### 1. The first screen

- **Position:** The first button says "Write a book". It makes a Book with Chapter 1 and the cursor in it. I follow the GM's link on a Friday evening and I want to type, not pick a noun.
- **Who I think is wrong:** Sanne and Rafael, who want "Start writing" to open an untitled Scene. A Scene is a floating piece that belongs to no book. I'd write a page, look for my book, and find nothing. "Decided in November" is a reason to check the decision again, not to keep it.
- **What they have right:** Scenes matter to people who reuse text. They don't matter to someone who has never seen the word.
- **I would accept:** "Write a book" is the one filled button. A small "Something else…" beside it lists Scene, Chapter, Carrier and Biography for those who know the words. Returning people land on the last page they wrote, and the shelf is a quiet "All my writing" link. A Scene started inside a book is a section of it, and I never have to call it a Scene.

#### 3. The Look in the editor

- **Position:** Yes, the Look shows in the editor. If what I see isn't what I get, I'm in a text box again. That is the whole reason I'd stay out of Google Docs.
- **Who I think is wrong:** Ilse and Maren, if they argue the editor must be uniform. They set Plain and see exactly what they see today. Plain is white and black, so a calm editor stays the default for them and costs them nothing.
- **Is a paper tone chroma creep?** I don't think so, and I've already given up the beige. It is one flat off-white and one ink, checked at 4.5:1. It is a page, not decoration.
- **I would accept:** Plain is the default and has no paper tone. Choosing Book, Tome or Scroll changes typeface, measure, drop cap and one flat tone in the editor. The chrome stays grey. The drop cap and title page can look plain in the editor and be fully dressed in Read, if that is the price.

#### 5. Audience marks

- **Position:** A "GM only" label on the paragraph itself is non-negotiable.
- **Who I think is wrong:** Maren and Sanne, but from opposite sides. A mark on every paragraph, which Sanne would give me, is noise and I'd stop reading it. Maren's "nothing on a new book" is right, and so is Kai's "only where it differs from its parent". Sanne's label on every piece is fine for a paper of short pieces. It is wrong for a book.
- **Is a paragraph-level audience a model change?** I don't know and I don't care, as long as I never see the seam. If the model only knows parts, then selecting a paragraph and tapping "Who can see this" can quietly make that paragraph its own part. The result on screen is the same: a label on the paragraph and a row in the book's list. If it truly can't be done, I'd rather hear "a paragraph can't be secret, a footnote or a page can" than get a fake label that doesn't protect anything.
- **I would accept:** a neutral badge only where a part differs from its parent. The Share button covers the whole book ("Only you" on a new one). "See it as the table sees it" is one button, or no preview at all. The labels must be true.

#### 2. Read as one state or three

- **Position:** Three states is three modes with better names. I asked for no modes.
- **Who I think is wrong:** Kai's Continuous, Pages and At the table switch.
- **The smallest thing that serves everyone:** Read is one place. What it looks like comes from the Look, and the Look is already a choice I make once.
  - Plain is the continuous manuscript.
  - Book and Tome are pages with a title page.
  - Sanne's "front page" is a style her pieces carry, so the columns come from the Look and style, not from a Read switch.
  - Rafael's "at the table" is a Full screen button plus the slot switch. It is a button on the page, not a state.
- **I would accept:** Ctrl+E flips Write and Read, and there is one Full screen button. No third picker.

#### 4. Visible from the first second

- Share, in words, and the formatting bar with "This is…" and "GM only" on a selection. I can find those. The rest can wait.

**I can live with:** "Write a book" as the first button, with a quiet "Something else…" beside it; a Look that shows in the editor with Plain as the white default; "GM only" labels on the paragraph where it differs; and Read as one place with a Look and a Full screen button.

### P4 Sanne (newspaper DM)

**1. First screen.**
Position: I live in Scenes and Editions, so "Write a book" as the only first move is wrong for me. Every Tuesday I open issue 14 from issue 13, not a blank Book.
Against Maren and Tobi: skipping the shelf for returning people is fine, but "last page you wrote" breaks on production night. I write the lead, then jump to the notice box, then fix the byline on page 2. "Last page" is a guess, and a wrong guess is a flash of the wrong piece at the table.
Accept: "Start writing" opens an untitled Scene (as decided in November) and the menu beside it lists Book, Chapter, Carrier, Biography. A person who has a work open lands in it, at the caret where they stopped, with the rail showing the other pieces. "New from the last one" sits on the shelf card and in the palette. A first-time visitor sees exactly one button, so Maren is served.

**2. Read: one state or three.**
Position: three named states are three modes in disguise, because Tobi will have to pick one. I need exactly one thing: a Read where the **Look decides the layout**. Columns, headline size and notice box come from the named style on each piece, and they show up when it is wide enough.
Against Kai: "Continuous, Pages, At the table" is a menu of nouns. Drop the menu. Read is one state. Pages is just Read at 834px or wider with a Look that has columns. "At the table" is Read plus a full-screen key (F), which hides the controls. Rafael's slot switch shows when a slot exists. That is one state plus one fullscreen toggle.
Accept: Print and Read use the same CSS, so I never rebuild the paper by hand. Contents and chapter numbers show only for works that have chapters, which keeps Maren's and Tobi's view free of newspaper machinery.

**5. Audience marks.**
Position: I'll move partway. Kai and Rafael's rule, a badge wherever a part differs from its parent, keeps a new book clean.
Against that rule: it fails on the one piece I am afraid of. If the smuggler article differs, it gets a badge. If all six pieces inherit "the table", none of them says so, and I can't tell at a glance that the whole issue is open to everyone. That is how things leak.
Accept: differs-only badges on pieces and rail rows, plus one standing line at the top of Read and the front page: "Everyone at the table can read this issue", in words, from Share. Where an issue is shared wider than the author expects, that line is the warning. Nothing shows on a new book, since it reads "Only you".
Tobi's paragraph-level "GM only": this is a model change. Part-level audience is the model. I'd say no for this rework. Tobi can split the paragraph into a Scene, which is the same thing today. A paragraph mark is its own ADR.

**6. What enters now.**
Must ship, because the rework feels wrong without them:

- named styles, including front page and notice box,
- bylines as an optional field linked to a world entry (with the `author:` line as fallback),
- Print matching Read.

Can follow: the frozen date (the stored value is the resolved text, and it is cheap once cross-references exist), the alternatives slot (my "three headlines" use is real but not weekly), Read-as (only from the API), "Check my facts", ZIP round-trip, the Word diff, and the batched word counts.
Against Ilse and Rafael: round-trip import and the alternatives slot are good but each needs its own ADR. They shouldn't hold up bylines and styles.

**7. Undo.**
Position: one Ctrl+Z. Inside a focused block it is the text's own. With focus on a rail row or a grip it undoes structure, several steps back.
Against the server's one-shot "refuse if anything changed" undo: it fails the moment I fix a headline between a join and the undo. It refuses and says nothing. If the server can't undo, the toast must say why and offer "Open revisions".
Accept: the toast carries the Undo button, and the refusal is in words.

I can live with: "Start writing" opens a Scene, Read is one state with a full-screen key, differs-only badges plus one audience line at the top of Read, and named styles and bylines shipping first.

### P5 Kai (designer)

The others are right about two things in my Round 3 system: Read with three states, and the Look in the editor. I'm taking both back.

**2. Read: one state, not three.** Maren is right that it was three modes with a single key. My revision: **Read is one state.** The Look decides how it is laid out. Plain is the numbered manuscript with its contents. Book adds pages, a title page and drop caps. Sanne's "front page" is a Look she sets once on the Harbour Crier, and its columns come from that Look, not from a separate view. "At the table" is Read plus Focus (Ctrl+Shift+F, or "⋯ › Focus"), with the type one step larger. The slot switch shows wherever a slot exists. Sanne is wrong to want "a front-page view switched by key". That is a second Read with a second print path. One Read and one stylesheet is how her print matches what the table sees. *Final:* Ctrl+E goes between Write and Read, and nothing else is a view.

**3. The Look in the editor: I was wrong.** A paper tone in the editor is chroma creep. Every state colour would also have to pass on four surfaces: the 12% Archive Blue selection, the focus ring, the hatched rule and the badges. That is four contrast audits for every state, forever. Tobi is wrong that what-you-see-is-what-you-get means a tinted desk. Read is under 100 ms away, and picking a Look shows it in Read straight away. *Final:* the editor is always ink on white. It takes the Look's typeface and measure, because that is type, not colour. Paper tone, drop cap and title page appear only in Read and print.

**4. Invisible against discoverable.** Ilse wants the formatting bar off and Maren wants everything hidden. Both get it wrong in the same way: Principle 1 needs one clear next step on screen. These are visible from the first second:

- the title,
- Share ("Only you · Share"),
- Write/Read,
- an **Outline** button in the page head, even when the rail is closed,
- the focused block's grip,
- the status bar count.

An empty Chapter 1 says in its empty state: "Start typing. Select words to format them." There are no coach marks. Rail rows drag from anywhere on the row, so they need no extra grip. "This is Taren" comes first in the selection bar whenever the selected words match an entry. It is offered where it applies and never pops up. *Final:* the formatting bar is on selection on desktop and docked on phones. Maren's "Write a book" makes a structured work, so it gets a pinned rail from 1100px.

**7. Undo: one Ctrl+Z, one timeline, as in Word.** Whatever happened last comes back first:

- **Text edits** are undone by the editor inside the block.
- **Reorders and nesting** are undone in the browser, as many steps as you like. A move is its own inverse.
- **Split, extract and join** call the server's undo.

Ilse is half wrong to expect unlimited structural undo for free. The server undoes once and refuses after *any* save since, so the stack is a lie once you type a word. I'm asking for one small API ADR: the server refuses only when the *content* now differs. When it does refuse, a toast says so in words ("The Chapter has changed since the split. Your text from before it is in History") and links to the revision. It never fails silently.

**1. First screen.** A shelf with nothing on it shows one filled button. It makes a Book with Chapter 1, and the menu beside it still offers a Scene, a Chapter, a Carrier or a Biography, for Rafael and Sanne. I'd keep the shelf as Home. Skipping it would break `/`. Instead, "Continue with…" becomes the top row, opens on Enter and paints from the cache in under 300 ms. That gets Maren to her page with no friction.

**5. Audience marks.** Tobi's "GM only" on a paragraph changes the model. He gets the same thing without that change: "Who can see this" on a selection turns those words into their own part, shown as pending in place within 100 ms and then badged. There is no paragraph-level audience.

**6. Ship with the rework:** no reloads, the keys, Compare, Looks for a whole work, batched counts and the undo ADR. **Follow later:** block styles, cross-references, round-trip import, the Word diff, the slot, Read-as, bylines, the frozen date, margin comments and "Check my facts".

I can live with: one Read shaped by the Look, a white editor, a short list of things always visible, and one Ctrl+Z that says plainly when it can't go further.

### P6 Rafael (power-user DM)

Wednesday, prep night. The rework is close. Here is where I still push.

**1. The first screen.** Maren is right about the button, and I'll give it to her: "Write a book" makes a Book, its first Edition and Chapter 1, with the cursor in it. The word "Edition" never appears. Her "skip the shelf" is wrong for anyone with forty works, though. The last thing I wrote on Sunday was the canon fix. On Wednesday I need the session Chapter. *Final answer:* a first visit with no works shows the empty state, which is that one button. A returning person lands on the last page they wrote, with "Your writing" always in the page head, one click or Escape away. The menu beside the button keeps the other kinds, each in plain words: "a single scene", "an in-world document", "a character's account".

**2. Read.** Kai's three states are three modes in disguise. Continuous versus Pages is just the Look: Plain reads continuously, and Book or Sanne's front-page style lays out pages and columns. "At the table" is Read plus the Focus we already have, with Ctrl+plus for big type. *Smallest thing:* one Read. The Look decides the layout, Focus makes it full screen, and arrows or a swipe turn the page in full screen. My slot switch shows wherever a slot exists, in Write and in Read alike, and only for the author. Hiding it inside a third state means I'd have to enter a mode at the table while the players wait.

**5. Audience marks.** Sanne and Tobi are wrong to want a label on every piece. If six pieces all say "The table", the eye learns to skip that label, and then it skips the smuggler piece too. The difference from the parent is the signal, so that badge has to stand alone. Sanne's smuggler article differs from the issue, so it gets its badge, and so does its rail row. Tobi's "GM only" paragraph doesn't need a model change if the interface does what Make a Scene already does: "Who can see this" on a selection makes that paragraph its own part with its own audience, as one server operation. A footnote-level audience *is* a model change. It gets its own ADR, or it doesn't happen.

**6. My cut line.** If a change only reads data or rearranges what exists, it ships with the rework. If it changes stored syntax or the model, it follows with its own ADR. The rework still reserves the right gutter, so later marks drop in without anyone redesigning the page.

- *Ships:* no reloads, the badges, Compare (client-side), multi-step undo, and batched word counts (one read, and the outline feels slow without it).
- *Follows, in this order:* named styles and bylines (Sanne uses them weekly, and Tobi's Look rides on named styles), then my alternatives slot, then margin comments (C2), cross-references, Read-as, ZIP and nested-folder import, the frozen date, and the Word-with-changes diff.
- *Out of this RFC:* "Check my facts". We all rejected guessing over prose. Calling the guess opt-in doesn't change that.

**7. Undo.** Ilse and Maren are right about several steps back. They'd be wrong if that means the client fakes undo by replaying inverse moves past the server's checks. That refusal exists because someone else edited, or because the move would widen who can read. *Final answer:* one timeline per page, in the order I did things, the way Word does it. If my last act was typing, Ctrl+Z undoes the typing. If it was a split, Ctrl+Z undoes the split, wherever the caret is. Each structural step keeps its server undo, and when the server refuses, it says so in words: "Can't undo the split: Chapter 3 changed since. Your text is safe; the version from before is in history", with an Open button. One caveat: if undoing step N changes the version stamp and that makes step N−1 refuse, the API needs a small fix, and that fix goes through an ADR. Switching my slot back isn't an undo. It's another single write.

I can live with: "Write a book" first, one Read shaped by the Look, badges only where a part differs, and my slot coming right after styles and bylines, as long as "chosen" lives on the server and switching at the table is one tap.

## The brief every agent received

> You are one of six personas in a moderated design debate about reworking **Lorenzo Writing** (`apps/writing`), a web app for writing stories, books and game lore inside Lorenzo, a tabletop/worldbuilding campaign manager.
>
> **The goal.** Writing works, but it feels like a sluggish 2000s web application. The application itself is redone: its pages, regions, editor chrome, navigation inside the app, and interactions. The web shell (header, tab bar, status bar, palette, keyboard model, toasts, dialogs, page templates, states) stays. Target feeling: Word with a few upgrades, or Obsidian with nice plugins; minimal to no chroma; an invisible, smart interface; context-dependent views and helpers with no mode switches; fast, with no spinner-first screens, no full-page reloads, no modal chains, and writing that never waits for the network.
>
> **Constraints.** The text is LorenzoScript, a Markdown dialect with `[[Name]]` links, footnotes, tables and TeX maths, edited in a text area with a Live layout; no code-editor engine. The data model and API stay unless a feature truly needs a change. No live co-editing.
>
> **What exists today:** the Phase 0 inventory in RFC 0058. Stay in character, be specific (named features, named moments in a writing session), under 600 words.

Each persona's description, and the per-round instructions, were added to this brief in each agent's prompt.
