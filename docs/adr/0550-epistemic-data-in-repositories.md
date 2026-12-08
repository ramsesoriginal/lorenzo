# 0550 - Kinds, confidence, verdicts and derivations travel with repositories

Status: accepted, 2026-12-08, decided with the maintainer. Completes [RFC 0029](../rfcs/0029-epistemic-status-of-information.md) for repositories ([ADR 0118](0118-repository-tenants-subscriptions-and-a-gated-read.md) and the release, copy, update and digest decisions that followed).

## Context

`information` and `knowledge` are repository content in `copyable_tables.py`. The release document carries information rows and knowledge as id pairs. [ADR 0547](0547-epistemic-kind-on-information.md), [ADR 0548](0548-a-knowers-confidence.md) and [ADR 0549](0549-verdicts-and-derivations.md) add a column to each, plus two tables.

## Decision

**They travel exactly as information does today.**

- `epistemic_kind` travels on the information record, and `confidence` on the knowledge record.
- Verdicts and derivations are content. Each gets a registry line after `information` and is copied as rows.
- A GM-only row travels with its verdicts and derivations. Visibility is applied when the copy is read, by the both-ends rule of ADR 0549, as it already is for the rows themselves. No new per-table rule applies to public releases.

**The release document format** goes up by one for each slice that adds content.

- Each new reader fills older documents with defaults: no kind, no confidence, no verdicts, no derivations.
- Copy, update and digest handle the new fields and tables in the same slice that adds them.

## Consequences

- A repository's release carries a GM's verdicts the same way it carries that GM's GM-only rows: whoever may read both ends after the copy sees the link.
- Each content slice raises the format number, and the readers chain as before.
