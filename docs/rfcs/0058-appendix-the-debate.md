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

**Things I'd never find or understand**
- "Edition", "Telling", "Composition updates", "Repository comparison", "Make independent". I don't know any of these words.
- "Audience", "viewpoint", "Period lookup" and "Carriers" sit in the Details drawer.
- Settings like "Numbering" and "Contents". I want a Table of Contents button, as in Word.
- Session goal, timer and targets are useful to me, but they're tucked away. I'd like a small word count at the bottom that I can click to open them.

**What I dread**
- Losing text. Your "conflict", "Keep my draft / Use saved" and "unsent draft" messages frighten me. I just want it to save, and to be told in plain words if something is wrong.
- Pages that reload or spin after I split a chapter. Word doesn't do that.
- Having to choose a "layout" or learn "modes".

**My ideal**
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

**Screen by screen**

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

**What I would copy, and from where**

- **Word's navigation pane** for the outline rail: familiar from the first second.
- **iA Writer's** quiet column, and its focus mode, which dims everything except the current paragraph instead of hiding the UI.
- **Obsidian's** live preview, which we already have. Make Live the default.
- **Bear's** markup that fades back.
- **Google Docs' version history** for Saved revisions: a full-screen place, with dates down the side.
- **Notion's** block handle, but shown on focus rather than on hover.
- **Craft** is the model for discipline, not for its card stacks.

**What I dread**

- "Smart" helpers popping up uninvited.
- A Notion-style zoo of sidebars.
- `[[links]]` drawn in blue.
- A floating selection bubble on a phone, where it fights the operating system's own menu.

**Chroma budget**

The app's own chrome uses zero hue. Archive Blue is allowed in exactly four places:

- the caret,
- the selection (D11),
- the focus ring,
- the one primary action on a screen.

Links to entries get a dotted underline in ink. A shared telling is marked by a hatched left rule plus an icon and a word, not by a tint. Conflict and access problems go to the state strip (D13).

**Density**

- The writing column is 720px. Text uses the Reading role, 18 to 20px Newsreader.
- The outline rail is 260px and uses Compact rows.
- On a large screen the inspector is a third pane. Below 1100px it is a side sheet.
- Nothing in the chrome is set below 13px.

**Motion**

- Small changes take 150 to 220ms. Rails and sheets take 220 to 320ms.
- A structural action (split, move, make a Chapter) animates the block into its new place (FLIP), then offers Undo in a toast instead of the current one-time Undo button.
- With reduced motion on, blocks jump instantly, and they still never reload.

**Phone at 430px**

- The outline is a sheet that comes in from the left edge.
- Formatting sits in a bar just above the keyboard, with 44px targets.
- Long press on a block opens its menu, which is a bottom sheet.
- Focus mode hides everything except the text and the status bar.

**Keyboard**

- Ctrl+S saves now.
- Ctrl+Alt+1 to 3 set headings.
- Ctrl+E switches between Write and Read.
- Ctrl+\ shows or hides the outline.
- Ctrl+Shift+F turns Focus on and off.
- Ctrl+K stays as link and Ctrl+Shift+K as the palette (D25).
- Alt+arrows move blocks, as they do now.
- Every row in the rail can be reached with the arrow keys.

**Performance budgets**

| Moment | Budget |
| --- | --- |
| Keystroke to paint | One frame (16ms). p95 under 50ms on a 100,000-word Edition in Live, so only the visible blocks are rendered |
| Open a work | Text shows from the local cache or draft in under 300ms; network-first in under 1s. No serial chain: `/me`, the entry and the drafts are read in parallel, and the rail fills in behind |
| Switching views | Under 100ms, no network |
| Structural action | Optimistic, under 100ms, reconciled in the background |
| Outline word counts | One batched read. If the API cannot do that, it is the one API change I would argue for |

**My ideal**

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

**Attack**

*Ilse's citations syntax `[@key]`, her BibTeX file, and her "regex find and replace with a preview of every hit".* I don't know what any of that is. If it becomes visible, with a cursor in a book and a "Bibliography" something appearing, I'd think I broke the thing. Ilse says she hates twenty toolbars, so I trust she won't want these in my face. Fine, but then they must not be in the menus I see. Also her "Source layout" and her "plain text underneath" are exactly what I dread. I'm not saying take Source away. I'm saying I should never meet it. If I open a chapter and see her raw text, I'll think the app is broken.

*Ilse's Alt+arrow outline keys and Ctrl+Alt headings.* I'd never find them. The shortcut is not the problem. The problem is that if shortcuts are the only way, I'm stuck. Dragging and right-click must stay primary.

*Rafael's "1 of 3" alternatives slot with a "chosen" marker and "not used" pile.* It's clever, and it frightens me. A margin mark on my page that says "1 of 3" would make me ask what I did wrong. The grey "contradiction" mark with "intentional" and a private reason is the same: Kai wants no uninvited helpers, and I asked for a quiet nudge on eye colour, but I never want a form to fill in for it. If it shows up for everyone, I'm lost. It has to stay off until I ask.

*Sanne's page styles and columns, "read as player X", and "new issue from the last one".* Page styles per block mean a new choice on every paragraph. I only need one look for the whole book. And an "Issue" concept is a second kind of "Book" I don't know.

*Tobi's book looks (old tome, scroll, plain).* I like it least of my worries, but it's a choice on screen. Make it one place, with "plain" as the default. My editor wants white and black.

*Kai's Ctrl+Shift+F focus, Ctrl+\ outline, Ctrl+Alt+I inspector.* Fine as extras. But Kai wants the audience badge always visible beside the title. For me that is one more word I don't understand sitting at the top of my page. It should appear only if I've ever shared something with someone, never on a new book.

**Defend**

*Live as the only layout, no "Source".* Nobody here has argued against it except Ilse, and she can have Source behind a setting. Kai agrees Live should be the default. I'm asking for the default to be the only thing a newcomer sees.

*Calling it "this is Taren", not "Entity link".* Tobi says the same ("type the name of the god and it becomes a link"). Two people who don't know Markdown want the same words. That should settle it.

*The side panel that follows the page (cast and places on this page).* Kai fears "a Notion-style zoo of sidebars". Mine is one panel, on the right, closed unless I ask, and it replaces the buried Details. That makes it fewer sidebars, not more. Kai's inspector is the same thing under a different name, so we agree.

*Export to Word as one visible button.* Ilse needs .docx too. Tobi and Sanne want print. Everyone exports.

**Concede**

I'll accept that "Edition", "Carrier" and "audience" exist, as long as my first screen is one box called "my novel" and the words only show up when I start asking for those features. I'll concede Ilse's restructuring keys, Kai's Ctrl+S and Ctrl+E (I'd press Ctrl+S anyway, from Word habit), and Rafael's alternatives and contradiction marks for people who turn them on. I'll also accept Tobi's Share button, if it replaces "Review and reviewers" for me. I won't concede visible features, visible new words, or anything that shows up unasked on my page.

**Single non-negotiable:** the first-run screen. Nothing else matters if I freeze on "Scene, Chapter, Carrier".

### P2 Dr. Ilse Brandt (expert author)

**Attacks**

**Maren's "Live is the only layout I ever see", and Kai's "make Live the default".** Make it the default, fine. Make it the only layout, no. By the inventory's own description, Live snaps selection to whole paragraphs and renders footnotes, tables and TeX. When a table mis-renders at 1 a.m., I need the source. When I run a regex replace across the Book, I need to see what it matched in the source. Hide Source behind a settings page and "plain text underneath" becomes a slogan. My terms: Live by default, Source one key away and remembered per browser as it is today, never removed. Live must also never normalise what I typed. The bytes I wrote are the bytes stored.

**Kai's outline rail with Move up, Join and Remove in row menus.** A menu is mouse thinking written down. Arrow keys reaching each row is only half of it. Alt+Up/Down reorders, Alt+Left/Right promotes and demotes, and a key joins, all directly on the focused row, and every one of them is also in the palette. On his "one formatting bar that follows the caret": a floating bar sits over the line above the one I'm writing. Give me a way to turn it off.

**Tobi's book looks (parchment, drop caps, "old tome").** As a style applied at Read and export time, yes. As formatting stored in the prose, never, because it pollutes every export I hand to Pandoc. And look what we have: Tobi wants looks, Sanne wants "front page / two columns / notice box", and I want named Word styles such as "Epigraph" and "In-world document". That is **one** feature: named styles on blocks. Each maps to CSS for Read and print, to a Word paragraph style in `.docx` (ideally from a reference file), and to a Pandoc fenced div `::: {.epigraph}` in Markdown. Three personas, one mechanism. Don't build it three times.

**Sanne's live in-world date.** The text stops being the text. A Markdown export then has to freeze the value or emit a placeholder no other tool reads. If it gets built, make it the same mechanism as my cross-reference: a reference by stable ID, resolved at render and export, written out as the resolved text with the ID kept in the manifest. Not a second templating language.

**Rafael's sibling tellings and contradiction marks.** A third telling state is a model change that every user of "shared or independent" has to learn. Detecting that two passages "name different dates for the same event" is guesswork over free prose. It will flag things forever, which is exactly what he says he dreads. What he actually asks for is to *see them side by side*. That is a diff view. Build one compare tool for any two texts: two revisions, two Editions, two tellings. It covers his need without a new kind of telling. His "1 of 3" slot alternatives I find more defensible, but they come after the compare tool, not before it.

**Defence**

- **Cross-references.** The cost is small: typing `[[#` completes Chapter and Scene titles through the existing `[[` completion. The link is stored by ID and renders as the current number from Numbering. Maren never meets it unless she types it. Numbering you cannot refer to is ornament.
- **Citations.** I'll defend pass-through only: `[@key]` survives import, editing and Markdown export untouched, and Pandoc builds the bibliography. Rendering one inside Lorenzo can wait.
- **Round-trip import of the LorenzoScript ZIP.** I won't give this up. It is the folder importer plus the manifest, so it is cheap. An export that can't be read back in is lock-in with a door painted on the wall.
- **Tracked changes.** Almost nothing new is needed. Word import exists, and the keep-or-take screen exists in Composition updates. Import the returned `.docx` with all changes accepted, diff it against the Edition I sent, and reuse that screen. No parsing of Word's revision markup is needed.

**What I concede**

- A `.scriv` importer. Drop it. Scrivener compiles to a folder of Markdown, so nested folders becoming nested Chapters, plus YAML front matter for the description and notes, is enough.
- Rendering bibliographies, as above.
- Live as the default for new people, as long as Source is one key away.
- Regex can sit behind a toggle. A preview of every hit and a saved revision before a Book-wide replace runs cannot.
- Outline undo as a toast stack instead of a full history, provided it reaches more than one step back.
- Ctrl+S, Ctrl+E and the heading keys are not negotiable. They cost nothing.

### P3 Tobi (player)

**Attack**

*Kai, "zero hue" and Live as the default.* Zero hue is fine for the buttons around my page. But my book's page is not a button. A Treatise on the Drowned Gods in grey on white is a Word document. I asked for parchment, an old font and a drop cap, and none of that is on Kai's list of allowed colour. Kai also wants Live as the default. I'd see the text turn into odd symbols the moment I click a paragraph. Kai says Markdown "fades back", but I would still know it's there. I'd rather type and see a book. Kai also wants the writing column at 720px with iA Writer-style calm. That's lovely, but it's a blog, not a book with pages and a title page.

*Kai's keyboard list.* I won't remember Ctrl+Alt+1, Ctrl+\ or Ctrl+Shift+F. If a feature only exists as a key, it doesn't exist for me. I need a tap or a click for each one.

*Ilse, keyboard-only outline, citations and `[@key]`.* Keys are fine for her. But "BibTeX", "CSL-JSON" and "Pandoc" must never appear on my first screen. If citations ship, I should never see them until I ask. I also don't want a "named revision" step before I can try a find-and-replace. Regex and "preview every hit" sound like a form to fill in. For me, replacing a god's name should be one box.

*Rafael, alternatives and contradiction marks.* "1 of 3" in the margin and grey marks on my text would be a stranger on my page. My book will have a grey mark on every date I got wrong, and I'd feel told off. A beginner will think "1 of 3" means the app has lost two of his paragraphs. Show these only when someone turns them on. I would give up "sibling tellings" completely. I'd be lost in them.

*Sanne, newspaper page styles.* Columns and boxes are a good idea, but "page style per block" is a menu I'd never open. My need is one look for the whole book. If the app puts front page, two columns and notice box beside "old tome", I get a long list and have to choose. I'd also drop her "read as player X" if it's another screen. Rafael wants the same thing, so one "see it as the table sees it" button in the Share button would do for both.

**Defend**

*Book looks cost colour and pixels.* Colour for the app and colour for the page are different things. The app stays near grey. The page is the thing I'm writing, so it can be parchment, like a theme in a word processor. Three looks (old tome, scroll, plain) cost a stylesheet each. The default can be plain. Drop cap, title page and contents are what make a text feel like a book, and they add no clutter to the editing screen.

*"Who has read it".* It's one quiet line in the Share box ("seen by Mira, Joss"), with no dashboard. Ilse and Rafael also want to know who can see what. Without it I never know if the table opened my book.

*Margin comments.* The GM writes "your character couldn't know that" next to the line. I tap the comment and fix the text. That is the one review feature I need. It shows only when a comment exists. No reviewer roles and no review process.

*GM-only marker.* I keep this one firmly. A small label on the paragraph itself ("GM only") beats a panel I have to open. Kai's "audience badge by the title" is the right idea, and it must also appear on the paragraph, because my secret is one paragraph and not the whole book.

**Concede**

- Kai: one formatting bar that follows the caret, and not twenty toolbars. The title edited in place is good too. Rename as a separate button confused me.
- Kai: the same page for Read and Write, switched in an instant. That's what I meant by "what I see is what I get".
- Kai: Save as a quiet status line, with no "Saving…" text. This matches what I asked for.
- Ilse: don't lock my words in. If I can take my book out, I trust it more. Fine, as long as the exit stays in the background.
- Sanne: "no reloads when I move things." Same fear as mine.
- Kai's inspector panel on the right can stay, as long as it opens only when I ask.

### P4 Sanne (newspaper DM)

**Attacks**

**Kai, a 720px single column and zero hue.** A paper is not a manuscript. Four to six short pieces have to sit side by side, or my front page is a scroll of paragraphs and I can't judge it. I'm not asking for a layout engine. I'm asking that the column width be a property of the page style, not a hard rule. Your zero-hue chrome is fine by me, and a hatched rule for "shared" suits the masthead. But "Ctrl+E makes Read the same document with editing off" will fail me at the table. If Read is just the editing column minus controls, my front page comes out as a long scroll. You say Outline and Read are states of one page. Then give that page a state called "Front page", not only "manuscript, read-only".

Kai also wants the audience badge beside the title. That is one badge for one work. I need a small badge on each piece, because the issue is many pieces and each has its own readers. A badge by the title tells me nothing about the smuggler article.

**Maren, "Live only" and nothing visible.** A newspaper needs structure on view. If bylines, audience marks and the masthead's "shared" sign hide until I click, I leak the smuggler piece at the table, which is the very mistake I'm afraid of. "Nothing on screen unless it helps right now" has to give way for the three small labels that stop me showing the wrong thing.

**Rafael, an alternatives slot.** I like the idea. But "1 of 3 versions, one chosen" is a data-model change, and you want it for one night's prep. If it's built, I want to use it for "three headlines for the lead, pick one". If it's too heavy, don't hold up bylines for it. Bylines are cheap and I use them every week.

**Tobi, book looks like "old tome".** Same trap from the other side: one look for the whole work. My look changes per piece, and the notice box differs from the lead. A per-work theme won't do. I want a per-block style. If your "look" picker and my "page style" picker are the same thing, one control can serve both of us.

**Ilse, styles from a reference .docx.** Wrong target for me. My output is print and screen, not Word. I do back your outline keyboard (Alt+arrows) and Ctrl+S, because the drag-then-reload cost me the most flow. But if "named styles" means Word's paragraph styles, don't build a layout engine for that.

**Defences**

*Page styles and columns.* I'm not asking for an engine. I want four named styles, "front page", "two columns", "notice box" and "plain", chosen per piece and respected by Print. That's CSS columns and a class on a block. If Live shows one column and Print shows two, I'll rebuild it by hand every week, and that is the real cost.

*Bylines and the live date.* A byline is a field on a piece, and the live date is a value pulled from the calendar entry. Both change the data. But a typed byline is text I can't filter or restyle, and a typed date goes stale when I change "today". I would take a typed-text fallback first (an `author:` line in the description) if the real field has to wait.

*Issues as a series.* "New issue from the last one" is a copy with the masthead still shared. It is not a new concept. The masthead as a shared telling already works.

**Concessions**

- I'll give up the idea of Read as a separate screen if the front-page state exists inside the one-page model Kai wants.
- I accept keyboard-first structure (Ilse's Alt+arrows, Ctrl+S) and no reloads.
- I accept one formatting bar that follows the caret, since twenty toolbars is my own dread.
- "Read as player X" can come after bylines and page styles.
- I'll skip any gossip-column "contradiction" flag. Orlea is meant to lie.

### P5 Kai (designer)

**Attacks**

- **Maren's always-on right panel of cast and places.** A 260px rail, a 720px column and a third pane that refills on every paragraph add up to 1,300px of chrome that keeps changing. Below 1100px it has nowhere to go, and at 430px it doesn't exist at all. It is ambient noise. The same need is met by the link itself. Tap, Enter or focus on Taren's name opens a small card with his eye colour. A hover may preview the card, but it never carries the function alone (principle 4). The inspector's "On this page" list is there for when she asks for it.
- **Maren's "Live as the only layout".** Live is the default, yes. "Only" breaks principle 6, power is added and never required, and it leaves Ilse with nothing. Source stays, but as a palette action and a setting, not a Layout menu in the page head. Split goes.
- **Tobi's parchment looks.** A texture behind body text fails contrast at its darker spots, and a "tome" blackletter at 18px fails legibility. Neither may touch the chrome. **"Who has read it"** is a read receipt inside a gaming group. That is a privacy change to the model with its own ADR, and I'd turn it down.
- **Sanne's columns and page styles in the editor.** The caret jumping between columns while she types is a broken editor, and columns collapse to one at 430px anyway. Page styles are a property of print and the reading view. In the editor a piece shows one quiet label ("Notice box") and stays in one column.
- **Ilse's citations (`[@key]`, BibTeX, CSL) and tracked-changes Word import.** These are syntax and import features, each needing its own ADR. They are not part of reworking the app's interface. I support her **keyboard-driven outline** completely. **Whole-Book find and replace** gets a proper full-page view with its hits listed, not another dialog.
- **Rafael's side-by-side siblings.** Three 720px columns are 2,160px. At 1440px I can give him two, and on a tablet or phone it's one telling with a swipe between them. **Contradiction marks** are exactly the "smart helper popping up uninvited" I dread. A heuristic that compares dates in prose will produce false positives in the margin of every chapter. Make it an on-demand "Compare tellings" view, never a margin mark that is always on. **"1 of 3"** I like: it's a slot with no mode to enter. On a phone it's a 44px segmented control, and it needs a model ADR.

**Defence**

- **Zero hue vs. book looks.** The chrome has zero hue, and the book can have a look. A look is a typographic preset for Read and print: serif, drop cap, title page, margins, all monochrome and checked for AA. Tobi gets "old tome" without a single beige pixel in the editor.
- **Grip on focus only vs. discoverability.** "Focus" includes the caret being in a block, so the block you're in always shows its grip. That makes exactly one grip, never twenty, and never only on hover. Right-click, long press, Shift+F10 and the palette reach the same menu. A beginner sees one handle beside their own paragraph, which is discoverable.
- **The status-bar popover.** D18 already lists it as an idea, and I'm asking the maintainer, not taking it. If the answer is no, clicking the count opens the inspector's Count section instead. The shell stays untouched either way.
- **Budgets vs. the API.** Most of it needs no API change. That means reading in parallel instead of serially, cache-first opening, and rendering only the visible blocks in a 100,000-word Edition. Those are client-side. The one API change I ask for is batched word counts.

**Concessions**

- Optimistic changes only where the client can know the outcome, such as reordering. Split, Make a Chapter and anything that might be "refused when it would widen readers" show a pending state in place within 100ms and settle when the server answers. No lying, no reload.
- Tobi's **Share**: my audience badge beside the title becomes the button itself. It says "Who can see: the table" in words, with an icon. Sanne's per-piece limits appear as that same neutral badge on the rail rows (D10), so the whole issue is visible at a glance.
- Rafael's and Sanne's **Read as…** is essential, costs no colour, and belongs in Read.
- If testing shows Maren never finds the inspector, it opens by default at 1440px and up, remembered per browser. It still never opens by default on a tablet or phone.

### P6 Rafael (power-user DM)

**Attacks**

**Maren, "the advanced features stay hidden until I ask."** I'm fine with hiding Carriers and Editions from the Start menu. Audience is different. Maren wants it out of sight, and today it already sits in the Details drawer, which is exactly how my diary leaks to the whole table. Hide the *controls* if you like, but who-can-read-this has to show on the page the whole time. Kai's always-visible badge beside the title is correct, and I'd want one on every part that differs from its parent. A beginner who never shares anything only sees "Only you" and never thinks about it again.

**Sanne, the "live" in-world date.** Issue 13 is printed and in the players' hands. If I move the campaign's "today", a live date line rewrites issue 13 to match issue 14, and now the archive lies about itself. In-world documents are written *on* a date. Pull the date in once when the issue is created, then freeze it, with an explicit "update date" action. My Chronicle has the same problem: a dated text that follows the campaign clock is no longer a historical source.

**Kai, "inspector only when asked."** My alternatives counter ("1 of 3") and my contradiction marks can't live behind Ctrl+Alt+I. At the table I don't open inspectors. They belong in the margin, quiet grey, beside the passage they're about. Your 720px column is right for one text. But when I open a sibling the page has to give way to two columns, not squeeze both into 720.

**Ilse, the `.scriv` importer and citations as priorities.** You'd use a Scrivener importer once. Folder import with front matter gets you 90% of the way at a fraction of the cost. BibTeX for in-world scholars is a niche inside a niche. Your stable cross-references, though, I need too: my siblings and slots have to point at Scenes by identity, not by title.

**Tobi, "who has read it."** That's a new store of reading events, and at my table it turns into "Mira read the diary, so she knows". It's surveillance at a game table. If it exists, only the author sees it, and players can switch it off.

**Defence**

*"Sibling tellings change the model."* Barely. Make independent already remembers the original, because Composition updates compare against it. Siblings are just "the other independent copies of the same Scene". The model change is one query, and the UI change is a column. No merge, no new kind.

*"An alternatives slot changes the model."* Yes, and it's the one change I'm asking for. Keep it small. Chapters already have kinds (Contents, Index, Glossary), so add an "Alternatives" kind whose children are Scenes, with one marked chosen. Read and every audience get the chosen one only. That's one flag, not a branching system.

*"Contradiction detection is nagging magic."* I never asked it to parse prose. Maren's eye-colour check would need that, and that really is magic. Mine compares only *structured* facts between siblings: the periods and world references the app already records. It shows a grey mark, never a pop-up, and once I mark something "intentional" it's silent forever.

*"Read-as needs permission simulation."* The API decides every permission. A client-side guess that's wrong is worse than nothing, because it gives me false confidence. So either the API answers "what can this account read in this Edition" (it already does this for reviewers), or there's no preview at all.

**What I concede**

- No scroll-sync between siblings. A side column I scroll myself is enough.
- Contradiction detection can wait. The first version is just a mark I set myself, "intentional, because…", on a sibling group. Detection comes later.
- If an exact Read-as can't ship, I'll take Sanne's at-a-glance audience labels on every part instead. They're honest and they're cheap.
- Live as the default layout, and Kai's chroma budget. Grey works for me.
- At the table I don't need a special mode. Read in big type, with the slot switchable by a tap, is enough.
