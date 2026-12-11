# 0548 - A knower's confidence

Status: accepted, 2026-12-08, decided with the maintainer. [RFC 0029](../rfcs/0029-epistemic-status-of-information.md) BL5, BL6 and Br4, with open question O1 decided. It amends Br4's read path: the knower list of [ADR 0109](0109-player-knowers-knower-listing-and-information-list.md) already exists and carries the value.

## Context

A `knowledge` row joins a knower (a character, a group or a player) to an `information` row. Two characters can hold the same rumour with different certainty, so certainty belongs on that row, not on the information. ADR 0109 already says a confidence field would be "one more nullable field on the same row".

Today the knower `PUT` is authorized against the information's entry ([ADR 0038](0038-information-payload-knowledge-crud-api.md), [ADR 0101](0101-editable-information-and-description-payloads.md)). A player with no standing over the Duke therefore cannot say how sure their own character is about a rumour concerning the Duke.

## Decision

**`knowledge.confidence`**, `smallint NULL CHECK (confidence BETWEEN 0 AND 100)`:

- NULL means "not stated". It never means 50, and it never means "believes what the row says".
- Each knower row holds its own value. Values are never combined, averaged or COALESCEd, and there is no "effective" number.
- The author's or GM's own belief has no column. It is a GM-only information row linked by a verdict or a derivation ([ADR 0549](0549-verdicts-and-derivations.md)).

**Writing it.** The existing knower `PUT` and player-knower `PUT` take an optional body `{confidence}`. A call without a body behaves exactly as today, and the response is unchanged (`InformationOut`).

- *Creating* a knower row keeps today's gate.
- *Changing the confidence on a knower row that already exists* is allowed to whoever passes today's gate, and also to a caller who may act as that knower (their own character, a group they act for, or their own player row) or has GM-tier sight of the information's entry.

So a player can set their own character's certainty about a GM's rumour, but cannot grant the rumour to anyone.

**Reading it.**

- `KnowerOut` in `GET …/information/{id}/knowers` gains `confidence`. That list stays gated like editing (ADR 0109).
- `GET …/information/{id}/knowers/{knower_entity_id}` returns that one row, with `confidence`, to a caller who may act as that knower or has GM-tier sight. Anyone else gets 404. It does not reveal who else knows.

**Public rows.** A knower's confidence in a public rumour sits on an explicit knowledge row on the public row. That is already legal and changes no visibility.

**Not logged.** Confidence is descriptive content ([ADR 0084](0084-activity-log-coverage-and-member-removal-notice.md)).

## Consequences

- The additions are additive under the OpenAPI check: an optional body, one response field, one new route.
- Clients show confidence in the same collapsed section as the kind, empty until set. Display bands ("doubts", "suspects", "sure") are the client's words.
- Filtering by `known_by` and confidence comes with the list filters, in a later ADR.

## Addendum (2026-12-11): a player sets their character's confidence where they read the note

Decided with the maintainer. A player mostly holds a GM's rumour they can only read, so a confidence offered only in the edit form would miss most of what it is for.

- The "Kind and certainty" section also appears where a note is read. There the kind is shown as text, and the confidence of the reader's own character can be changed.
- It offers only characters the reader plays that already know the note. A character that does not know it gets nothing, and no knower is added from here.
- With one such character, the section uses that character without asking. With several, the reader picks which character first.
- The section reads each character's row only when it is opened, one `GET …/knowers/{knower_entity_id}` per character the reader plays; a 404 means that character does not know the note.
- Players only for now. A GM setting a confidence for any knower belongs in the note's knower list, which is a later change.
