# 0560 - Structural kinds take their parent in the kind route

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

Some kinds cannot exist without data that names another entry or a definition. They were made only by their own routes,
so an existing entry could not gain them.

## Decision

- **`PUT /entities/{id}/kinds/{kind}` takes what the kind requires in the body:**
  - `calendar_period`: its calendar, year and parent period;
  - `observance`: its calendar and rule;
  - `edition`: its book;
  - `scene_telling`: its scene;
  - `calendar`: its definition;
  - `social_web`: its layout;
  - `map`: its system.
  Missing data is a 422.
- **Book, Carrier and Chapter combine freely.** A chapter alone is a chapter of no book.
- **`feature_instance` stays made by awarding a feature only** ([ADR 0454](0454-features-two-kinds-and-what-a-holder-has.md)).

## Consequences

- Every kind but `feature_instance` can be given to an existing entry.
