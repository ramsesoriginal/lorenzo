# 0555 - A Scene says where it is told

Status: accepted, 2026-12-11, at the maintainer's request. Builds on [ADR 0342](0342-scene-tellings-and-writing-references.md) (Scene tellings) and [ADR 0552](0552-a-scene-stands-in-the-text-where-it-is-told.md) (Scenes in the text).

## Context

A reusable Scene is prepared in Sessions and told in Writing. Each use in a book is a telling: its own entry, placed in an Edition or a Chapter, that reads the Scene's manuscript or, once made independent, keeps a text of its own (ADR 0342). On the Scene's page in Sessions, nothing shows that a book tells it, so a book's own version of the Scene can't be found from there. Changing the Scene's manuscript also changes every telling that shares it, and the page doesn't show that either. No read in the API lists a Scene's tellings.

## Decision

- **`GET /tenants/{tenant_id}/writing/scenes/{scene_id}/tellings`** lists the tellings of a Scene that the reader can see, by name. For each telling it gives:
  - whether it has its own text (`own_text`) or reads the Scene's;
  - its viewpoint, when the reader can see it;
  - `within`: the parts it stands in, outermost first (the Book, its Edition, the Chapters).
- **Visibility:**
  - A Scene the reader can't see is 404, as for every other read of it.
  - A telling the reader can't see isn't listed.
  - `within` names only parts the reader can see, and it stops below one they can't.
- **The Scene's page in Sessions has a "Told in" part:**
  - Each telling is a link to it in Writing, through the `manuscript` app link ([ADR 0273](0273-app-links-registry.md)).
  - Under it is a line such as "In River journeys › Night · the Scene's text · from The ferryman's viewpoint".
  - An Edition named as its Book is named once.
  - A Scene told nowhere says so.
- **Checked** by an API test (placement in an Edition and in a Chapter, an unplaced independent telling, a viewpoint, a reader who can't see the Scene) and by a Sessions end-to-end test with an accessibility scan.

## Consequences

- The read is a list without pages: a Scene is told a handful of times, not hundreds.
- The panel only reads. Making a telling independent, choosing its viewpoint or placing it stays in Writing, where the text is.
