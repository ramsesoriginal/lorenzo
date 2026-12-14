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

## Addendum (2026-12-14)

Decided with the maintainer while building the routes:

- **`POST /entities` takes the same data**, so an entry can have any of these kinds from the start.
- **Adding one uses the same check as adding any kind**, plus write access on the named calendar for a calendar
  period or an observance, as the calendar's own routes ask.
- **A social web's `layout` is required**, though `POST /social-webs` defaults it.
- **Only the data the kind rests on is taken.** The rest is set through each kind's own routes.
- **Data sent for a kind the entry already has is ignored**, as for a Map's system.
- **A reference to an entry of the wrong kind is a 404**, as one the writer cannot see is.
- **An Edition of itself is refused.** A telling of its own Scene, and a period or observance of its own calendar, are
  allowed.
- **A member of a social web may itself be a web or a relationship.**
- **A kind is not removed while something rests on it:** a calendar's periods and observances, a period's child
  periods and dated entries, a Book's Editions, a Scene's tellings, and an Edition's or telling's manuscript placements.
- **A source that adds or removes a calendar period, observance, Edition or Scene telling after a copy is carried by
  updates.** The snapshot names what each rests on (`calendar_period`: calendar, year, segment, day, parent;
  `observance_calendar`; `edition_book`; `scene_telling_scene`) by origin, as connection ends are. The library's own copy
  of that entry is used, and the kind is skipped with the reason until it is there. A changed Book or Scene follows; a
  period's date and an observance's calendar are changed in the library itself. A snapshot taken before these keys, on an
  entry that already had the kind, treats the missing key as unknown and offers no change. A released row hashed without
  the keys is still released, so older releases neither show as edited nor fail to be made current again. The release
  document format does not change.
