# 0059 - Any kind on any entry

Status: accepted, decided with the maintainer on 2026-12-11, as [ADR 0557](../adr/0557-any-kind-on-any-entry.md) to
[ADR 0563](../adr/0563-scene-appearances-publish-and-kinds-in-responses.md). Narrows the combination rules of
[RFC 0041](0041-entity-kinds-and-author-freedom.md), [RFC 0048](0048-locations-maps-connections-and-optional-dates.md) and
the RFCs that added kinds since. Built in the slices in [Slices](#slices).

## Purpose

An entry's kinds are marker rows ([ADR 0012](../adr/0012-entity-table.md), [ADR 0217](../adr/0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md)).
The schema has always allowed any set of them, but each kind was added with its own "combines with no other kind" or "in
this slice" guard, and the publish gate holds a fixed list of 46 combinations. An author who wants an item that becomes
sentient, a being that turns to stone, a Location that is also a Clock or a relationship that is also a connection stops
at a guard, not at anything the data cannot hold. This RFC replaces the guards with one rule: the API refuses only what is
structurally unsound, and proves soundness by each kind's footprint rather than by a list of pairs.

## Decided inputs

- Authors, GMs, worldbuilders and agents are trusted. A combination means something in the world; the API does not judge
  whether it is sensible, only whether it is sound.
- Kinds stay marker tables; no discriminator column, no new table per combination.
- The copyable-table registry (`copyable_tables.py`, [ADR 0218](../adr/0218-the-copyable-table-registry.md)) stays the one
  list a copy goes through.
- A kind change after a first publish stays a breaking row in a release ([ADR 0217](../adr/0217-entity-kinds-the-routes-the-updates-and-the-publish-check.md)).
- Visibility, reach and client behaviour are proved by their own tests, not by composition.

## Design

- **Any set of kinds** ([ADR 0557](../adr/0557-any-kind-on-any-entry.md)). Refused only: missing required data, the
  character to being cascade, an inventory item that is also `item`, an entry with no physical kind as a physical container,
  and a relationship end that is a relationship. Removing a kind is allowed while what remains is sound; the audience row
  stays while any kind remains.
- **Proof by footprint** ([ADR 0558](../adr/0558-proof-by-footprint-not-matrix.md)). Each registry line names its kind owner;
  a test proves each kind's tables, snapshot keys and update fields disjoint, shared fields declared. The publish gate then
  refuses only a kind with no owner.
- **Connections and relationships combine** ([ADR 0559](../adr/0559-connections-and-relationships-combine.md)); the kind
  route takes the two ends.
- **Structural kinds take their parent in the kind route** ([ADR 0560](../adr/0560-structural-kinds-take-their-parent-in-the-kind-route.md)).
- **A gained kind keeps the entry's audience; a restricted physical entry is hidden whole**
  ([ADR 0561](../adr/0561-audience-of-a-gained-kind.md)).
- **Reach follows the kinds** ([ADR 0562](../adr/0562-reach-follows-the-kinds.md)): a marker widens a GM's reach only on
  an entry with no being or item marker; an Author's reach follows the strictest kind.
- **Scene appearances publish, `kinds` is an ordered set**
  ([ADR 0563](../adr/0563-scene-appearances-publish-and-kinds-in-responses.md)).

## Slices

Each slice is tested end to end and lands on its own.

- **S0, latent defects** (its own PR, `fix/kind-latent-defects`): the item and item-instance routes apply the entry
  audience gate; the audience row is kept when one of several kinds is removed; `KIND_WORDS` covers every kind;
  `starts_inactive` is read per marker; `map` is in the update path's `_MARKER_MODELS`.
- **S1, registry owner and footprint test**: every `copyable_tables.py` line names its kind owner or `entity`; the
  footprint test fails on a deliberately broken marker.
- **S2, generated proof**: each kind alone, each pair that shares state, and the 46 current
  `PUBLISHABLE_KIND_COMBINATIONS` rows as a golden subset. The gate is narrowed in S9.
- **S3, the free kinds**: the guards lift for every kind with no structural data, Fact, Event and Clock included, with the
  audience tests of ADR 0561 and the removal rules of ADR 0557.
- **S4, reach and hidden physical entries**: ADR 0562, and the whole-entry hiding of ADR 0561.
- **S5, connections and relationships** with ends in the kind route (ADR 0559).
- **S6, structural kinds** with their parent in the kind route (ADR 0560).
- **S7, scene appearances** without a session, and their publishing (ADR 0563).
- **S8, client sweep**: the CLI library export and document; Bench `EDITABLE_KINDS` and its fact rule; Writing's shelf and
  mention links; Social's web view; Beings' `entityLinks` and appearances; the Maps outliner; Sessions notes; the words of
  `packages/entry-preview`; `link_previews`; the repository browse kinds. Each shows every kind of an entry.
- **S9, the narrowed publish gate** (ADR 0558).

The 46 combinations published today keep their meaning and their copy behaviour. Loot-bot and the mobile apps read no
kinds and do not change.

## Not in scope

- A discriminator column, or a primary kind.
- Making a `feature_instance` other than by awarding a feature.
- New kinds.
- Rules that judge whether a combination is sensible in a setting.

## Open questions

None at acceptance.
