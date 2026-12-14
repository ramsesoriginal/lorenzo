# 0558 - Proof by footprint, not by a matrix of combinations

Status: accepted, decided with the maintainer on 2026-12-11. [RFC 0059](../rfcs/0059-any-kind-on-any-entry.md).

## Context

The publish gate of [ADR 0217](0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md) allows only the
combinations listed in `PUBLISHABLE_KIND_COMBINATIONS` (46 rows), each proved by a round trip. With any set of kinds
allowed ([ADR 0557](0557-any-kind-on-any-entry.md)) a list of combinations cannot keep up. A copy is table by table
([ADR 0119](0119-copying-a-repository-into-a-tenant.md)), so two kinds compose safely when what they write does not
overlap.

## Decision

- **Each line of `copyable_tables.py` names its kind owner**, or `entity` for a table every entry shares.
- **A footprint test** proves each kind's tables, snapshot keys and update fields disjoint from every other kind's. A field
  two kinds share is declared explicitly.
- **Each kind alone, and each pair that shares state, is proved** by a generated round trip. The 46 current
  `PUBLISHABLE_KIND_COMBINATIONS` rows stay as a golden subset.
- **The publish gate narrows** to one refusal: a kind with no owner in the registry.

## Consequences

- A new kind adds its registry lines with an owner; the footprint test fails until it does.
- Composition proves copy, update and snapshot soundness only. Visibility, reach and client behaviour cannot be proved by
  composition and keep their own tests.

## Addendum (2026-12-14)

- **The gate is `copyable_tables.content_kinds()`**: the owners of the content tables. `PUBLISHABLE_KIND_COMBINATIONS` is
  gone; its 46 rows live on as `MATRIX` in `tests/test_kind_matrix.py`, the golden subset.
- **The refusal keeps its problem type**, `repository-has-unproven-kinds`; only its wording changed.
- **CI shard weights** are regenerated from a CI run's durations once these slices are merged.
