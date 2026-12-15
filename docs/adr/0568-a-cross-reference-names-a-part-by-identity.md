# 0568 - A cross-reference names a part by its identity

Status: accepted, 2026-12-14, with the maintainer's answer to its question (at the end). [RFC 0058](../rfcs/0058-the-writing-app-reworked.md) S9, after comments ([ADR 0567](0567-a-comment-sits-on-a-passage.md)). The RFC asks for "a syntax ADR". It adds one form of link to LorenzoScript ([RFC 0027](../rfcs/0027-lorenzoscript.md), `packages/lorenzoscript/SPEC.md`) and says how Writing shows it.

## Context

RFC 0058's row for S9:

> **Cross-references** to Chapters and Scenes by identity (`[[#`), shown with the current number

Dr. Ilse Brandt, the expert author, asked for it in the debate ([appendix](../rfcs/0058-appendix-the-debate.md), Round 1): "In chapter 30 I write 'as the Archivist admitted in Chapter 14'. Then I insert a chapter, and it's wrong. … I need a cross-reference by stable identity, never by title or position, that renders as the current number from Numbering, the way `\ref` does." Rafael needs the same for his slots, and L2 of the RFC, an in-world date as a frozen reference, plans to reuse the same resolution.

What there is today:

- **`[[Name]]` links to an entry by name** (ADR 0105). The resolver decides where it leads, with the reader's own permissions. A reference it doesn't resolve is plain text, and something missing and something hidden look alike.
- **A name is not an identity.** Two Scenes can share a name, and a rename breaks `[[Name]]`.
- **Numbers are presentation** (ADR 0380). A Chapter's number is worked out from the reader's own tree and the work's numbering, and printed as a label before its title: "3", "II.4", "B". Numbering has no word such as "Chapter" of its own. Tellings and Scenes have no number.
- **`[[#…]]` has no meaning of its own.** `[[#east-gate]]` is read today as a link by the name "#east-gate", whose slug is `east-gate`.

## Decision

### The syntax

**`[[#id]]` is a cross-reference** when `id` is an id in its canonical form: 36 characters, lowercase hexadecimal and hyphens. `[[#id|words]]` shows `words` instead.

- **Anything else stays as it is.** `[[#east-gate]]` and other `[[#…]]` that aren't an id remain links by name, so no text written before changes meaning.
- **`references()` lists a cross-reference** as `{"kind": "part", "id": "…"}`, in order of first use, once each, as it lists entities.
- **The same rules as a link by name otherwise.** No cross-reference inside code, maths or another link, and the nesting limit holds. The SPEC gains its examples, and the TypeScript package and the API's Python parser are held to them.

**The resolver decides what it shows**, as it does for `[[Name]]`. The package draws a resolved cross-reference as a link with the resolver's text and target, and the class `ls-part`. One it doesn't resolve is plain text: its `words` when it has them, and `??` when it doesn't. That's the mark LaTeX prints for a missing reference, which writers who know it will read at once.

### What it shows

**A cross-reference shows its part's number, as the work prints it** (answer 1): "3", "II.4". A part with no number shows its title instead: a Scene, a telling, or a Chapter where numbering is off or the Chapter is unnumbered. The writer writes the word around it, so that "see Chapter [[#…]]" reads "see Chapter 3".

- **It follows the work.** Moving, renumbering or renaming a part changes every cross-reference to it the next time it is drawn. Nothing is stored but the id.
- **Its own words win.** `[[#…|the gate scene]]` always shows "the gate scene", and still links to the part.

**What a cross-reference can name:** a Chapter, a telling or a Scene of the same work, that is, in the tree of the work's top entry. Any other id, a part that has been removed, and a part the reader can't read are all unresolved, so a reader learns nothing from it that their own copy doesn't tell them. Numbers are those of the reader's own tree (ADR 0380), so a hidden Chapter changes no number they see.

**A slot of alternatives** (ADR 0566) has no number of its own. A cross-reference to its chosen telling shows that telling's title. One to an unused alternative is unresolved for anyone who doesn't read it.

### Where it is resolved

**Every place that draws a work resolves cross-references the same way:** Live in Write, Read, print, the review page (ADR 0343), and every export.

- **Write and Read** resolve against the outline the page already holds. Opening a cross-reference goes to the part, as a click on a part in the rail does.
- **Word, Markdown and print** get the number or title as plain text, with a link inside the document where the format has one.
- **The LorenzoScript archive** (ADR 0565) keeps `[[#id]]` as written. Its import gives every part a new id, and it rewrites each cross-reference to the new id of the part it named. A cross-reference to a part that isn't in the archive is kept, and stays unresolved.
- **Copies and releases** keep the ids of a work's parts where they keep its structure, so the cross-references still resolve. Where a copy gives new ids, it rewrites them, as the archive's import does.

### In Writing

- **Typing `[[#`** opens the completion of [ADR 0514](0514-lorenzoscript-editor-name-completion.md), listing the work's Chapters and Scenes in reading order, each with its number and title. Choosing one writes `[[#id]]`.
- **"Link to a part…"** in the formatting bar's link menu and in the palette does the same for the selected words, and writes `[[#id|words]]`.
- **Live shows the result,** not the id. The source shows when the caret is in it, as it does for every other link.
- **An unresolved one is marked in Write.** It is underlined in the state strip's warning pattern, and its tip says "This part isn't in this work". Read shows `??` without a mark, as print will.

### The stack

1. **X1, packages and API:** the SPEC's examples, `packages/lorenzoscript` and the API's Python parser, the resolver hook for a part, and the export routes resolving against the work's numbering. The archive's import and copies rewrite the ids.
2. **X2, Writing:** the completion, "Link to a part…", Live, Read, print and the review page resolving, the mark on an unresolved one, and the Word and Markdown exports.

## Not in scope

- **"What links here" for parts.** Cross-references are not recorded in `content_reference` (ADR 0110). A later ADR can add it.
- **References to a heading, a footnote or a block.** Only parts have identities a reader can be sent to.
- **References between works.** A cross-reference names a part of its own work. A link to another work is an entry link, `[[Name]]`.
- **Numbers with a word,** such as "Chapter" or "Part". Numbering doesn't hold one, so the writer writes it.

## Consequences

- "See Chapter [[#…]]" never goes stale: moving a Chapter changes the number it shows.
- Old texts keep their meaning, because only an id after `#` is new.
- A reader who can't read a part gets `??` or the writer's own words. That's the same as for a part that doesn't exist.
- L2's frozen in-world date can reuse the same resolver hook.

## The maintainer's answer (2026-12-14)

1. **What a cross-reference shows:** "Its number as printed": the number with the work's numbering, the title for a part with no number, and the writer's own words with `|`. The question gave "Chapter 3" as its example. Numbering has no word of its own (ADR 0380), so the number prints as "3", and the writer writes "Chapter" before it. A word for each level of numbering would be a change to ADR 0380, and is not part of this ADR.
