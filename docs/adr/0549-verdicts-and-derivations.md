# 0549 - Verdicts and derivations between information rows

Status: accepted, 2026-12-08, decided with the maintainer. [RFC 0029](../rfcs/0029-epistemic-status-of-information.md) BL7, Br1 to Br3 and the converged schema, with its disagreements D1 to D3 and open questions O2 to O4 decided.

## Context

A rumour gets confirmed or refuted, a prophecy is fulfilled, a story changes as it is retold. Relabelling the claim would tell every reader at once and erase that it was ever uncertain. Under [ADR 0028](0028-knowledge-and-group-membership.md) the truth is just another authored row with its own readers, so what is needed is a link between two rows.

## Decision

**Two closed, append-only tables**, each with `tenant_id`, forced row-level security, same-tenant composite keys ([ADR 0117](0117-same-tenant-references-by-composite-foreign-keys.md), `db.same_tenant_fk` against the existing `UNIQUE (id, tenant_id)` on `information`), and a line in `copyable_tables.py`. Rows are created and deleted, never updated, and have no `updated_at`.

- **`information_verdict`** has `claim_information_id`, `evidence_information_id`, `verdict` in (`confirms`, `refutes`, `partial`, `moot`), an optional `supersedes_verdict_id`, and `created_by` and `created_at`.
  - Both information keys are `ON DELETE CASCADE`.
  - The supersede key is `(supersedes_verdict_id, claim_information_id)`, referencing `(id, claim_information_id)` with `ON DELETE CASCADE`, so a verdict can only supersede one on the same claim.
  - `UNIQUE (supersedes_verdict_id)` means a chain has no forks.
  - A partial unique index on `(claim, evidence, verdict) WHERE supersedes_verdict_id IS NULL` stops a duplicate root.
- **`information_derivation`** has `from_information_id` (the retelling), `to_information_id` (its source), and `created_by` and `created_at`. Both keys are `ON DELETE CASCADE`, and `UNIQUE (from, to)` applies.
  - It has no note (D1). Lineage prose goes in a GM-only row linked by its own derivation. A note column can be added later without a break.
  - Cycles are allowed (O3). Every read is one hop.

**A link is visible only when the caller can see both rows**, by the existing `can_see`. Creating or deleting a link changes neither row's `updated_at`, so no ETag moves.

**The outcome** of a claim is derived per caller and never stored:

- For each chain, the head is the last verdict the caller can see.
- `supersedes_verdict_id` is shown as the nearest visible ancestor, or null.
- If all visible heads agree, the outcome is their verdict (`confirmed`, `refuted`, `partial`, `moot`). If they disagree, it is `contested`. If there is none, it is `unresolved`.
- Nothing is ordered by `created_at`.
- Clients must not cache an outcome across users.

**Writing a verdict.** The caller must pass the edit gate of [ADR 0101](0101-editable-information-and-description-payloads.md) on both rows, and at least one of the following must hold:

- (i) GM-tier sight of the claim's entry (tenant administrator, or campaign-GM reach);
- (ii) the caller wrote the claim;
- (iii) the evidence row is not public.

Further rules:

- If the caller can see a head on the claim, a new verdict must supersede it, otherwise the answer is `409 verdict_exists`.
- Superseding needs sight of the superseded verdict, otherwise the answer is 404.
- Two writers superseding the same head collide on the unique key, and the second gets `409 verdict_exists`.
- Because of the edit gate, a player can only resolve claims on entries they have standing over, such as their own character's diary (O2). A player's belief about someone else's rumour is their confidence ([ADR 0548](0548-a-knowers-confidence.md)).
- The evidence must already exist. Creating a verdict does not also create its evidence (O4).

**Making evidence public.** A `PATCH` or audience change that makes a row public while it is evidence for a verdict must meet (i) or (ii) for each such verdict, or it gets `409 verdict_visibility_widening`.

**Derivations** need the edit gate on both rows. Deleting a verdict or a derivation uses the same gate as creating it.

**Deleting never destroys or reveals what the caller cannot see** (D2, D3). Both refusals give one generic `409 epistemic_link_in_use`, with no id and no count, whether or not the caller can see what is in the way:

- A verdict that any other verdict supersedes cannot be deleted. Verdicts come off the top of the stack.
- An `information` delete that would cascade away any verdict the caller cannot see is refused. If every verdict it would remove is visible to the caller, the delete cascades as usual.
- Deleting an entry follows the same rule for the verdicts on all of its information rows.
- When a manuscript join, extraction or block move puts text on a new information row, the new row gets a copy of each verdict on the source row, as claim and as evidence, with its supersession chain. The source row keeps its own verdicts.

**Activity log.** Creating or deleting a verdict or a derivation writes an entry with the ids and the verdict value only ([ADR 0084](0084-activity-log-coverage-and-member-removal-notice.md)).

**Routes**, all additive:

- `GET …/information/{id}/links` returns the verdicts and derivations in both directions, plus this caller's outcome.
- `POST …/information/{claim_id}/verdicts` and `DELETE …/information-verdicts/{id}`.
- `POST …/information/{id}/derivations` and `DELETE …/information-derivations/{id}`.
- Nothing is embedded on entry, item or information reads.

## Consequences

- The outcome is the API's first value derived per caller from other rows' visibility. Two players can receive different, honest outcomes for the same claim.
- A player cannot erase a GM's hidden verdicts by deleting their own note. Their delete is refused until a GM removes those verdicts.
- Kind words and families never gain behaviour. A new verdict value needs a migration.

## Addendum (2026-12-11): verdicts and retellings in the apps

The apps show and edit these links in the same collapsed "Kind and certainty" section as the kind and confidence ([ADR 0548](0548-a-knowers-confidence.md), addendum of 2026-12-11).

- **Reading.** When the section is opened, one `GET …/links` gives the outcome for this reader ("Unresolved", "Confirmed", "Refuted", "Partly true", "Moot", "Contested") and the verdicts and retellings the reader can see, each naming the other note and its entry. Nothing is read before the section is opened.
- **Writing.** The controls to add or remove a link appear only where the app already lets the reader edit the note, since that is the edit gate the routes check first. The API still decides; a refusal is shown as a message and changes nothing.
- **Choosing the other note.** A picker offers the notes on the same entry, then the library-wide list newest first, narrowed by kind. There is no title search; one would need its own API change.
- **Superseding.** When the reader can see a verdict on the claim, adding one replaces it: the new verdict supersedes the head, as the route requires.
- **Filters.** The list filters of [ADR 0551](0551-a-tenant-wide-information-list-and-epistemic-filters.md) stay in the API and the CLI for now; no app shows them.
