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
