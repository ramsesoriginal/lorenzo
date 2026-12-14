# 0563 - Scene appearances publish; `kinds` is an ordered set

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

A scene appearance names its session ([ADR 0317](0317-sessions-scenes-and-collaborative-planning.md)), and a session is
play, not content, so a scene appearance could not be published. Separately, clients have read an entry's first kind as
if it were its only one.

## Decision

- **A scene appearance's session is optional** (nullable). A scene may appear without a session. A published copy omits
  the session; the session stays play only.
- **`kinds` in a response is a set returned in one documented order**, the order of `_KINDS` in
  `routers/entities.py`: `item`, `item_instance`, `being`, `character`, `fact`, `calendar`, `clock`, `calendar_period`,
  `event`, `observance`, `book`, `carrier`, `edition`, `chapter`, `scene_telling`, `scene`, `scene_appearance`, `session`,
  `location`, `map`, `connection`, `relationship`, `social_web`, `feature`, `feature_instance`.
- **Clients show every kind, never only the first.**
- **Widening the `Kind` path parameter (`entity_kinds.py`) or any response enum is an API change** and goes through the
  breaking-change process: an entry in `openapi-breaking-accepted.txt` and a `!` commit or `BREAKING CHANGE` footer.

## Consequences

- A new kind is appended to `_KINDS`; the order is stable for existing ones.

## Addendum (2026-12-14)

Decided with the maintainer while building the routes:

- **The kind route and `POST /entities` make an appearance from a `scene_id`**, with no session, position 0 and
  `planned`.
- **One without a session is content:** it combines with any kind, its own audience decides who sees it, and an Author
  reaches it as they reach a Scene.
- **One with a session stays play** and combines with nothing.
- **A copy carries the Scene only:** position, sharing and play state start fresh.
- **An appearance without a session has position 0**, and no route reorders it.
- **No route moves an appearance into or out of a Session.**
- **Audience:** a new appearance alone starts restricted; one added to an entry keeps its audience.
- **A Scene that still appears is not deleted.**
- **The migration's downgrade deletes appearances without a session.**
- **A source that adds or removes the kind after a copy is carried by updates** with its Scene
  (`scene_appearance_scene`), as for Edition and Scene telling (ADR 0560's addendum).
- **`kinds` in every response follows `_KINDS` order.**
