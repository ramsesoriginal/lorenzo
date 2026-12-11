# 0551 - A tenant-wide information list, and filters by kind, outcome, knower, confidence and author

Status: accepted, 2026-12-08, decided with the maintainer. [RFC 0029](../rfcs/0029-epistemic-status-of-information.md) sub-slice 4 as amended (Decision point 6), with acceptance Q1 to Q4.

## Context

[ADR 0547](0547-epistemic-kind-on-information.md) to [ADR 0549](0549-verdicts-and-derivations.md) give information a kind, each knower a confidence, and claims verdicts. None of it can be asked across rows yet. RFC 0029's four queries ("every rumour I've heard about the crown", "which of my guesses came true", "every unresolved prophecy", "what my character believes with low confidence") need list filters, and two of them span the whole library, which has no information list today. A paged list has to filter in SQL before pagination, with `visible_information_clause` ([ADR 0109](0109-player-knowers-knower-listing-and-information-list.md)), or pages come back short and totals count hidden rows.

## Decision

**A tenant-wide list.** `GET /tenants/{t}/information` returns the information the caller can see, paged, newest first (`created_at`, then `id`). Any tenant participant may call it. Visibility is the same SQL clause as the entry's list.

**Filters**, on that list and on `GET …/entities/{id}/information`, all combined with AND:

- **`?epistemic_kind=`**, repeatable. Matched case-insensitively against `lower(epistemic_kind)`. A row with no kind never matches. An index on `(tenant_id, lower(epistemic_kind)) WHERE epistemic_kind IS NOT NULL` backs it.
- **`?outcome=`**, repeatable: `unresolved`, `confirmed`, `refuted`, `partial`, `moot`, `contested`. It is computed in SQL by the rule of ADR 0549, for this caller:
  - only verdicts where the caller can see both rows count;
  - in each chain, the newest such verdict is the head;
  - one value across the heads gives that outcome, more than one gives `contested`, none gives `unresolved`.
- **`?known_by={entity_id}`**: rows with a knowledge row for that character or group. Who knows what is itself a secret, so this is allowed only for a caller who may act as that knower (their own character, a group they act for) or has GM-tier sight of its entry. Anyone else gets 404, the same as for a knower that does not exist.
- **`?confidence_min=` and `?confidence_max=`** (0 to 100): that knower's stated confidence is in range. They need `known_by`, because confidence belongs to one knower; without it the answer is 422. An unstated confidence never matches.
- **`?authored_by=`**: a user id, or `me`. `created_by` is already on every row, so this reveals nothing new.

**Kind suggestions.** `GET /tenants/{t}/information/epistemic-kinds` returns the kinds over the rows the caller can see, grouped case-insensitively, with a count each, most used first. The spelling shown for each kind is its most used spelling, ties broken alphabetically. Clients use it to offer the words a library already uses.

Nothing else changes: no new column, no stored outcome, no change to `can_see`.

## Consequences

- Q1 to Q4 are answered with kind lists. "In this campaign" (Q3) stays an approximation through `known_by`, as RFC 0029 says.
- The outcome filter is the second place the outcome rule lives, beside `/links`. A test holds the two to the same answers.
- Families ([RFC 0029](../rfcs/0029-epistemic-status-of-information.md) sub-slice 5) add `?epistemic_family=` to these same lists when a client ships a family picker.
