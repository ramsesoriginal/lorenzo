# 0556 - Writing answers at once

Status: accepted, 2026-12-11, at the maintainer's request ("it should feel snappy and instant… operations should be done locally in parallel to firing the request, and if the server answers that it doesn't work, just snap to the correct state locally"). Builds on [ADR 0325](0325-one-read-cache-and-what-it-may-hold.md) (one read cache), [ADR 0536](0536-the-writing-page-the-margin.md) (the Writing page), [ADR 0540](0540-one-undo-history-for-the-writing-page.md) (one undo history) and [ADR 0542](0542-one-read-for-an-outlines-texts.md) (one read for an outline's texts).

## Context

Moving a Scene before a paragraph takes about two seconds before anything moves, and opening a work takes long enough to watch. Measured on the local stack on 2026-12-11, with no network latency, on a Book of five Chapters of twenty paragraphs and three Scenes:

| What | Until it shows | Requests |
| --- | --- | --- |
| Open a Chapter | 1.4 s | 27, in about six waves, each waiting for the one before |
| Move a Scene with Alt+↓ | 1.3 s | one read, the move (420 ms), then the whole page read again in three waves |
| Open another Chapter from the rail | 0.4 s | 9, in four waves |

Production adds a round trip to every wave. There are three causes:

- **The server does library-wide work for one part.**
  - An outline read runs 69 statements, and a composition write runs 208.
  - Who-sees-what is worked out two to six times per request.
  - Each outline built reads every Scene telling, Scene, item and fact in the library, so the cost grows with the library, not with the book.
- **The page reads in a chain.**
  - The way up to the top of the work is read one level at a time.
  - Each Scene placed in the text is then read for its entry, its entity and its editor, after the part.
- **A write throws the page away.**
  - Every write forgets every kept read (`shared-read.ts` keeps answers for two seconds).
  - Every structural change re-reads the rail and redraws the part from scratch.
  - Nothing moves on the page until the server has answered and the page has been read again.

## Decision

Writing shows the result of what the writer does at once and lets the server confirm it. Four slices, each tested end to end and measured against the table above:

1. **The server does work for the part, not for the library.**
   - Who-sees-what is resolved once per request and kept on the request's database session.
   - An outline read and a composition write look up only the entries they hold (their children, Scenes and tellings) instead of listing the library's.
   - A statement-count test, as for item reads ([ADR 0285](0285-api-reads-that-cost-what-they-read.md)), keeps an outline read and a composition write within their measured counts.
   - Who may see what is unchanged, and the existing visibility tests stand.
2. **A move shows at once.**
   - Moving a Scene or a paragraph (by keys, menu or drag) and reordering a Chapter on the rail are applied to the page immediately. The request is sent at the same moment.
   - The server's answer (the outline the composition write already returns) is adopted without reading the page again.
   - A refusal (a version conflict, no permission, a failed request) puts the page back as the server has it and says why in a toast.
   - Undo of a move works the same way. The page's one history (ADR 0540) records the step when it is shown, not when it is confirmed.
3. **A part is read in one round.**
   - An entry read says the way up to its work (`path`: each ancestor's id, kind and name), so the page no longer climbs one read at a time.
   - The reads a part needs (its outline, its texts, numbering, its Scenes' entries) start together.
   - The rail and the part share them.
4. **What was read is kept and shown at once.**
   - Writing's reads go through `@lorenzo/read-cache` (ADR 0325): memory only, in the viewer's and the library's scope, stale-while-revalidate.
   - A part opened before is drawn from what is kept at once and checked in the background. It is redrawn only where the answer differs, and never under the writer's caret.
   - A write updates what is kept from the server's answer instead of forgetting everything. A refusal, sign-out, another library or a different viewer forgets it.

Typing is not part of this: it already shows at once and is saved behind the writer.

## Consequences

- A move can show for a moment and then go back, when the server refuses it. The writer is told why, and nothing they typed is lost: the text being written is saved before a move, as now.
- The page holds a copy of what it last read, in memory only. ADR 0325's rule applies: what it holds is never authorization, and the API decides every write.
- The statement-count tests fail when library-wide work comes back into an outline read or a composition write.
- Each slice is measured with the same Book. The aim is for a move to show within one frame of the key or the drop, and for a part opened before to show within a frame of the click.
