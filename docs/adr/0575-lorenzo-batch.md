# 0575 - `lorenzo batch`: many requests from a file

Status: accepted (2026-12-15), decided with the maintainer, not built. Slice W11 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Extends [ADR 0161](0161-lorenzo-api-passthrough.md) from one request to many.

## Context

`lorenzo api` reaches every route, one process and about 250 ms a request. A script that sends thousands of requests with it is slow, waits in silence, and starts over after a failure. The library document ([ADR 0570](0570-the-library-document-holds-a-world.md)) covers most of a world but never every route.

## Decision

`lorenzo batch FILE|- -t LIBRARY [--journal FILE] [--dry-run] [--yes] [--json]` sends the requests of a JSON Lines file. Each line is one object; blank lines and lines starting with `#` are skipped.

- **`method`, `path`, `query`, `data`**: as for `lorenzo api`. The path starts with `/`, never names a host, and `{library}` in it is the library of `-t`.
- **`as`**: a name for the answer. A later line uses `${name.field}` in its path, query or data; `${slug:the-gull}` is the id of that entry. A name must be given before it is used, which is checked before anything is sent.
- **`if_match`**: an ETag, or `{ "read": "/path" }`, which is read just before the write and its ETag sent. Not every write takes the version of its own address, so the path is stated.
- **`file`** and `file_type`: the bytes of a file as the upload, for a picture.
- **`together`**: neighbouring lines with the same value here may run at the same time, four at once. Every other line waits for the one before it.
- **The plan** is the count of requests by method and route, with the first line of each. It can't say what would change: that needs knowledge of each route, which the document has and this does not. The output says so.
- **The journal** (`FILE.journal` unless named; required when reading stdin) records each finished line by its content, its answer's named fields, the API's address and the library. A second run skips the lines that are finished and unchanged, and refuses a journal of another API or library. It holds ids and no token.
- **A lost answer.** A `POST` whose connection dropped is not sent again unless its data has an `id`, which makes it safe to repeat ([ADR 0577](0577-a-create-replays-its-id-and-a-taken-name-is-a-409.md)). Otherwise the run stops and names the line, and the next run asks for `--retry LINE` or `--skip LINE`.
- **A refusal stops the run** after the requests in flight. The line, the status and the API's message are printed.
- **Writing, progress, exit codes and interruption** follow [ADR 0496](0496-one-write-contract-for-every-cli-command.md) and [ADR 0576](0576-progress-interruption-and-read-back-of-a-large-apply.md). There is no read-back.
- `lorenzo schema batch` prints the line's JSON Schema.

## Not in scope

Conditions, loops and calculation in the file: a script writes the lines. A typed command for what it sends: a surface used often earns a field in the document.

## Consequences

- Any route can be scripted in one process, resumed and followed.
- Files for it hold API paths and bodies and change with the API. The document stays the recommended way for everything it has.
- Deleting the journal and running again repeats every request that is not safe to repeat; the README says so.
