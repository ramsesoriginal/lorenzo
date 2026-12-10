# 0552 - A Scene stands in the text where it is told

Status: accepted, 2026-12-10, at the maintainer's request (below). It follows [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) and its prototype (`docs/design/web/writing/rework`), where a Scene is a block in the text with a quiet note beside it ("Scene, shared"). It changes how Writing shows the tellings of [ADR 0342](0342-scene-tellings-and-writing-references.md) and the Scenes made by [ADR 0378](0378-extract-writing-into-a-scene.md). It adds one setting to the model.

## Context

The maintainer, after using Writing (2026-12-10):

> - I want the option to include a scene without a title
> - somehow i would like to see some metadata about the scenes (related entities for example) somewhere
> - in the prototype, a scene is displayed without name and in it's full text with a note on the side, this is more what i would like
> - the same scene should be able to be included in different books, or chapters, or even multiple times in the same chapter, with different texts (imagine one chapter written from the perspective of one person, and another from another, but the same scene - or similar)
> - scenes should be able to be part of the text, and not just a sub-chapter at the end.

What the model holds already:

- **A Scene can stand anywhere in the text.** A telling is placed in an Edition or a Chapter before a block of its parent's text, or at the end (ADR 0341, ADR 0342). Read, print and export already draw it there.
- **One Scene can be used many times.** Every use of a Scene is a telling of its own, so a Scene can be told in several Books, in several Chapters, or twice in one Chapter. A telling either shares the Scene's text or has its own: a copy made by Make independent, or an empty text from the start (ADR 0342).
- **What a Scene is about is recorded.** Its viewpoint, its Facts, Events and Beings, and its period are kept on the Scene and its tellings (ADR 0317, ADR 0342, ADR 0397).

What Writing does today:

- **A Scene is a row below the text.** The page of a Chapter shows the Chapter's own text, then its Scenes as rows, each opening on a page of its own. A Scene made from blocks with Make a Scene leaves the text, even though the outline keeps it in the same place.
- **A Scene always has a heading.** Every entry has a name, and Read, print and export put a telling's name in a heading above its text. Nothing lets a Scene be part of the flow of a Chapter without one.
- **What a Scene is about is hard to reach.** Viewpoint, references and period are in the Details panel of the telling's own page.
- **Using a Scene again puts it at the end and shares its text.** "A Scene from elsewhere…" offers no other text and no other place.

## Decision

### The model: whether a telling shows its title

**A telling gains `shows_title`, a boolean on `scene_telling`.** It says whether its name is printed above its text where it is told. The name stays the entry's name, used in the rail, search, Home, links and every list.

- **Existing tellings** keep their headings: the column defaults to true, and so does `POST …/writing/tellings` when the request leaves it out.
- **New tellings from Writing** are created without one: Writing sends `shows_title: false` from Make a Scene and from "A Scene from elsewhere…". Scene extraction (ADR 0378) takes the same field.
- **`PUT …/writing/tellings/{id}/title`** changes it, with the telling's version in `If-Match`, the same way as the viewpoint route. Only Authors call it.
- **Reads:** `GET …/writing/entries/{id}` and the export snapshot (ADR 0478) give `shows_title` for a telling. It is true for every other kind.
- **Where the title is left out:** Read, print, export (Markdown, Word, LorenzoScript ZIP) and the reviewer's page draw no heading for a telling whose title isn't shown. They still put an anchor at its place, so that links and Contents land there. Contents and numbering are unchanged: they list Chapters, not Scenes.
- **Copies:** copying an Edition, a repository copy, a release and repository updates (ADR 0438) carry it with the telling's other settings. The release format gains a version. Older documents upgrade with `shows_title: true`.

No other model change is made. Several uses of one Scene, in one part or several, and a use with a text of its own were already possible.

### In Writing

**A Scene with no name.** Make a Scene asks for a name but doesn't need one.

- **Left blank,** Writing names the Scene from the first words of its text: up to six words, without markup, with "…" when it cuts them short, or "Untitled Scene" when there's no text. The rail and search then list it by those words.
- **"Show its title in the text"** sits under the name, off by default. It sets `shows_title`.

**A Scene stands in the text, in full.** On the page of an Edition or a Chapter, each Scene is drawn where its outline places it, between the blocks around it, with all of its text.

- **Editing:** its text is edited there with the page's editor, as a passage's is (ADR 0546). It is saved to the text it reads: the Scene's own when it shares it, the telling's when it has its own.
- **The note in the margin:** a quiet mark beside it, with the Scene icon, says "Scene, shared" or "Scene, own text". A shared Scene also has the hatched left rule of RFC 0058's chroma budget.
- **Its title:** shown above it only when `shows_title` is on.
- **An empty text of its own** says so in its place ("A text of its own, empty so far: write it here.") until something is written in it.
- **Moving it:** the Scene has a grip like any block. Alt+↑ and Alt+↓ move it past the block before or after it; dragging it moves it among the blocks; its menu has Move up, Move down and Remove from here. Each move rewrites the composition (ADR 0341) and is one step of the page's history (ADR 0540).
- **Make a Scene** leaves the text in its place, now marked as a Scene, as the prototype says ("It stays here, and can now be used in other places").
- **Passages inside a shared Scene** (ADR 0546) are drawn in their place, to their readers. They are edited on the Scene's own page.
- **Chapters** are still rows below the text. The rail still lists every part, Scenes included, by name.
- **Readers outside a Scene** see the page as if it weren't there. The API already leaves it out of the outline for them.

**The Scene's details are in a card.** The mark in the margin opens a card beside the Scene, like the entry card. It shows:

- the Scene's name, and whether the text is shared ("Edits here change every place that uses this Scene") or its own;
- the viewpoint;
- the Beings, Facts and Events the Scene refers to, each a link that opens its entry card;
- its period.

Its actions are Show the title in the text (on or off), Make an independent copy (when shared), Rename…, Open the Scene, Details… (the full editor of viewpoint and references), and Remove from here. Removing a Scene from a part keeps the telling and its notes (ADR 0342). The card opens and closes like the entry card, and Escape returns the focus to the mark.

**Using a Scene again.** The Scene goes where the writer asks for it:

- **From an Add:** "A Scene from elsewhere…" in the Add between two blocks places it there, and in the Add after the last block, at the end.
- **After the caret:** a text block's menu has "Use a Scene after this paragraph…". The block is split where the next paragraph starts, as Split at the cursor splits it, and the Scene is placed between the two. Undo takes the Scene out and joins the block again. When the caret is in the block's last paragraph, nothing is split and the Scene goes after the block.

After the Scene is chosen, the dialog asks which text to use:

- **"Its text, shared":** edits change every place that uses it;
- **"A copy to rewrite":** its current text, now this place's own (a shared telling, then Make independent);
- **"A new text of the same moment":** an empty text of its own, for the same Scene told by someone else.

The same Scene can be chosen again in the same part, and as often as the writer likes.

### Slices

| #   | Slice                                                                                                                  | Lands in                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| N1  | `shows_title` in the model, its route and every read; Read, print, export and review leave the heading out             | `apps/api`, `@lorenzo/api-client`, `apps/writing` |
| N2  | Scenes drawn in place in the text, edited there, marked, moved like blocks; Make a Scene keeps them in place, nameless | `apps/writing`                                    |
| N3  | The Scene's card from its mark                                                                                         | `apps/writing`                                    |
| N4  | Using a Scene again where it is asked for: at an Add, or after the caret, with the choice of text                      | `apps/writing`                                    |

## Consequences

- A Chapter reads on its page as it reads in Read: its own text and its Scenes, in one order.
- A Scene told twice from two viewpoints is two tellings of one Scene, each with its own text, and Compare (M14) can set them side by side.
- A Scene's name may be words Writing chose. The writer renames it from the card or the rail.
- The release format gains a version, as each model slice does. A stack open at the same time that also bumps it has to renumber when the second one merges.
- What stays as it is: a Scene's own page, Details, Make independent, and the structural operations with their checks and refusals.
