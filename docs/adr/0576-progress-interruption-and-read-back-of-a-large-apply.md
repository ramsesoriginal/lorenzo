# 0576 - Progress, interruption and read-back of a large apply

Status: accepted (2026-12-16), decided with the maintainer, built (2026-12-16). Slice W2 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Amends [ADR 0495](0495-the-clis-output-and-machine-contract.md) (one plain line for a waiting step) and adds to [ADR 0496](0496-one-write-contract-for-every-cli-command.md).

## Context

An apply of a few thousand rows runs for most of a minute locally and longer over a network. The bar counts writes without saying of what, a log gets one line for the whole run, an interrupted run prints nothing about what it wrote, and nothing checks at the end that the library holds what was sent.

## Decision

- **One bar for the run.** It counts rows, not requests, and names the level at work: `Relationships 212 of 400 · 1,310 of 3,000 · 0:41`. It is never reset and never goes back. No remaining time is shown, because the levels cost different amounts.
- **Without animation** (no terminal, `NO_COLOR`, `--no-progress`), each level writes one plain line to stderr when it ends: `Relationships: 400 written, 0:12`. `--quiet` and `--json` write none. This amends ADR 0495's one line per waiting step, for levels of a plan only.
- **Reading the library** before the plan shows what is read and how much (`Reading the library · 1,500 of 2,300 entries`).
- **Interruption.** The first Ctrl-C (or a termination signal) starts no new request, waits for those in flight, prints the summary and exits 130. A second one stops at once and says that up to four requests have an unknown outcome. Running again continues in either case.
- **The summary is the same after success, failure and interruption**: for each kind of row the number created, changed, kept, refused and not reached, then each refused row with the API's message. With `--json` it is the result document, with `"interrupted": true` when it was.
- **The read-back.** After its last level, a run reads the rows it wrote and compares them with the document by the plan's own comparison. `The library matches the files` or each difference, and then exit 1. It covers what was written, not the whole library: `lorenzo plan` does that.
- **Order.** The lines of the result follow the plan, whatever finished first (ADR 0497).

## Consequences

- A log of a large run shows where it was and how long each part took.
- A run costs some more reads at its end. They are few beside the writes, and they are what makes "done" mean checked.
- Exit code 130 joins 0, 1 and 2, only for an interrupted run.

## As built (slice W2)

- **The levels a reader sees** are System, Groups, Stats, Stat details, Changes, Entries, Kinds, Later changes, Values and texts, Root and Removals. The depths entries are made in are one level, Entries.
- **`--json`** has in `result`, beside `done`, `failed` (refused) and `skipped` (not reached): `interrupted`, `unknown` (sent without an answer), `by_kind` (the summary) and `differences`, which is `null` when nothing was read back. `interrupted` is always there, true or false.
- **The read-back** runs when every row was written, and not after a failure or an interruption. It reads the library's entry export once more, and the details of the rows that were written. What `--keep` left is not a difference. If the read fails, the run says so and exits 1.
- **A Ctrl-C while it reads back** leaves the writes and exits 130 without the comparison. One before the first write ends the command as any other.
- **A row refused as `changed since the plan`** counts as refused.
- `lorenzo system create` writes through the same code for its one row, without levels or a read-back.
