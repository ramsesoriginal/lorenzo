# 0547 - Information can say what kind of claim it is

Status: accepted, 2026-12-08, decided with the maintainer. Accepts [RFC 0029](../rfcs/0029-epistemic-status-of-information.md)'s shared baseline (BL1 to BL13) and its converged design, amended as recorded in the RFC's Decision section. This ADR covers the kind and the scope. Confidence is [ADR 0548](0548-a-knowers-confidence.md), verdicts and lineage are [ADR 0549](0549-verdicts-and-derivations.md), and how they travel in repositories is [ADR 0550](0550-epistemic-data-in-repositories.md).

## Context

An `information` row says what is written and who may read it ([ADR 0017](0017-information-and-payloads.md), [ADR 0028](0028-knowledge-and-group-membership.md)). It cannot say whether that text is a fact, a rumour, a guess, a prophecy or a memory. Several later decisions leave this out and point here: [ADR 0305](0305-facts-and-entry-audiences.md), [ADR 0312](0312-explicit-event-order-and-causality.md), [ADR 0313](0313-event-participation-browsing-and-calendar-addresses.md), [ADR 0314](0314-optional-event-learning-records.md) and [ADR 0405](0405-optional-time-on-a-relationship-and-reading-as-of-an-event.md).

The requirement that overrides everything else: a plain note costs nothing and gains no mandatory field.

## Decision

**`information.epistemic_kind`**, `text NULL`:

- No default and no backfill. Rows with `type = 'rumor'` are not copied into it.
- One CHECK: NULL, or trimmed and 1 to 64 characters.
- The author's casing is kept for display. All matching uses `lower()`.
- It is optional on `InformationCreate` and `InformationUpdate`. `""` is stored as NULL. An omitted key leaves the value unchanged, and an explicit `null` clears it.
- `InformationOut` gains this one key. Any further epistemic field on `InformationOut` has to justify itself as a key every plain note then carries.

**NULL means unclassified.** It never means "fact", and no filter matches it.

**The vocabulary is open.** No word has a catalog row, no word is seeded, and no behaviour depends on a word. Only the closed verdict set of ADR 0549 carries behaviour. A word gets a catalog row only on the day code has to behave differently for it.

**The kind is presentation.** It says how the claim presents itself to whoever can read the row. An in-world resolution is a verdict (ADR 0549), never a relabel. Changing the kind is for correcting mistakes.

**Scope: information rows only.** No other table gains a status. A structured thing that is an entry (a relationship, a Fact, a location, an entry that is two kinds) is said to be rumoured, or is resolved, through information rows anchored on that entry. Those rows carry a kind, knower confidence and verdicts like any other. A renderer draws such a thing dotted or faded ([identity §18](../brand/identity.md)) while its outcome is unresolved, refuted or contested. Causal and order links between Events ([ADR 0312](0312-explicit-event-order-and-causality.md)) are rows, not entries, so they have nothing to anchor on. Saying "it is said" about a cause waits until it is asked for.

**Not logged.** Edits to the kind are descriptive content, like titles, so they write no activity-log entry ([ADR 0084](0084-activity-log-coverage-and-member-removal-notice.md)).

**Clients** show the kind in a collapsed section after the content field, with no preselected value. A blank field sends nothing. loot-bot's `/note` offers it only as its last optional option.

## Consequences

- For a plain note, the only observable change is the response key `"epistemic_kind": null`. Tests pin this:
  - an entry holding only plain notes is read with today's statements (the read statement counts of [ADR 0285](0285-api-reads-that-cost-what-they-read.md));
  - loot-bot's current `/note` body still returns 201.
- Vocabulary can drift by design: "rumour" and "rumor" are two words. Case and whitespace cannot drift.
- Filtering by kind, the suggestions read and the tenant-wide information list come in a later slice with its own ADR.
