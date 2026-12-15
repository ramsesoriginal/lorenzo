# 0571 - A document is a file or a folder

Status: accepted (2026-12-15), decided with the maintainer, not built. Slices W4 and W9 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Extends [ADR 0498](0498-the-library-document.md), whose "Not in scope" left out other formats and merging documents.

## Context

A world of hundreds of entries and a manuscript does not read well in one TOML file, and long prose does not belong in a TOML string. Writers keep text in Markdown, and front matter is how Markdown tools carry fields.

## Decision

- **`PATH` is one TOML file or a folder.** One file is what it was.
- **A folder is one document.** `library.toml` at its top holds `format`, `name`, `requires` and `[system]`, and may hold tables. Every other `*.toml` below it holds tables only. The files are read in path order and that order means nothing: a name may be defined in any of them. Names starting with a dot are skipped.
- **The same row twice is refused**, naming both files. There is no merging of two halves of an entry.
- **`file = "…"`** stands for `text` wherever a text is allowed. The path is relative to the file that names it, must stay inside the folder (after links are followed), and is read as UTF-8. A file named by two rows is allowed.
- **A text is LorenzoScript, stored as written**, apart from line ends and one final newline. Other Markdown dialects are converted by Writing's import ([ADR 0521](0521-markdown-in-and-out.md)), not here.
- **TOML is the default**, for reading, for `export` and in the guide.

### Markdown with front matter

- **A `*.md` file that begins with `---` is one entry.** Its front matter is YAML with the fields of `[[entry]]` under the same names, checked by the same model. `title` is read as `name`, so files from other tools work; giving both is refused.
- **YAML 1.2**, so that `no`, `on` and `yes` are words and not booleans. Only plain data is read: a tag or a custom type is refused.
- **The body is the entry's text**: the manuscript of a chapter or a telling, the description of anything else. Giving `text` or `description` in the front matter as well is refused.
- **A heading with a key starts a note**, except in a chapter or a telling, whose headings are its own: `## The ledger is false {#ledger}` begins the note `ledger`, up to the next heading with a key. Its other fields stand under `notes.ledger` in the front matter. A note may also be given there whole.
- **Vocabulary, formulas, templates and campaigns stay in TOML.**
- **A `*.md` file without front matter** is a text if a row names it. If none does, it is listed as left out and nothing else happens, so a `README.md` can stand in the folder.
- **`export world --markdown`** writes one Markdown file for each entry and the rest as TOML. TOML and Markdown may stand side by side, and the same entry written either way gives the same plan.
- **Messages name the file and line** for a syntax error, and the file and row for anything else.

## Consequences

- A change to one entry is a change to one small file, and prose is reviewed as prose.
- Rows refer to one another across files, so a file can't be checked alone; `plan` reads the whole folder.
- The CLI gains a YAML dependency, loaded only when a Markdown file is read.
- A folder can be opened in a Markdown editor. It is not a sync: a file that disappears removes nothing.
