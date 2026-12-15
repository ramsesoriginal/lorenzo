# 0579 - Pictures in a document

Status: accepted (2026-12-16), decided with the maintainer that pictures are part of these slices; the rules below are under review; not built. Slices A4 and W13 of [RFC 0060](../rfcs/0060-a-world-from-files.md). Builds on [ADR 0237](0237-api-pictures-and-information-order.md), [ADR 0360](0360-pictures-a-stored-fingerprint-svg-and-when-to-leave-postgres.md) and [ADR 0361](0361-map-layers.md).

## Context

A world has portraits, handouts and scanned maps. An entry has one main picture, a note any number, and a map is drawn over the picture of a note. `lorenzo api` sends only JSON, so no command can upload one. The API stores the SHA-256 of every picture but gives it only for the layers of a map, so a client that wants to know whether a picture is the one it has must download it.

## Decision

- **An entry's `picture`** is its main picture: a file name, or `{ file, public }`. It is private unless it says `public = true`, as everything an author writes is.
- **A note's `pictures`** is a list of file names, in order. They are seen by whoever sees the note.
- **A map's `map.layers`** is the list of pictures it is drawn over, bottom first: `{ note, opacity, calibration }`, with `note` as `entry#key` and the rest as the API takes it. The list is set whole, like `contents`. Applying it says that the picture has been looked at against the places (`reviewed`), because the file that names both is the review.
- **A picture inside a text** needs nothing: `![alt](slug)` shows the main picture of that entry ([ADR 0239](0239-bench-pictures-in-text.md)).
- **The file** stands in the document's folder, under the rules of `file` in [ADR 0571](0571-a-document-is-a-file-or-a-folder.md). Its type comes from its ending (PNG, JPEG, WebP, GIF, SVG), and its first bytes must agree. Size, an SVG's content and a repository's total are the API's to judge; the plan shows the size of each new picture and their sum.
- **Identity is the content.** A main picture is found by being the one. A note's picture gets a version 5 UUID from the note's id and the file's SHA-256, so the same file is the same picture and a file may be renamed. A changed file is a new picture, and the old one is then extra in the library, which a list keeps and `--prune` removes ([ADR 0573](0573-the-document-wins.md)).
- **The API says a picture's `sha256`** wherever it gives a picture of an entry's information, as it does for a layer. The plan compares it with the file and downloads nothing.
- **Pictures are written last**, after every text and link, so that an interrupted run has the words first. They count as rows in the progress bar.
- **`export world`** writes them to `pictures/`, named by the entry's slug and the note's key, and downloads only those whose file is missing or differs.

## Not in scope

The picture of a campaign, a library or a person, which are set in the apps; documents and other files on a note; resizing or converting.

## Consequences

- A picture is reviewed and versioned beside the entry it belongs to. Large ones make a large git repository, which is the author's to manage.
- A repository holds 20 MB of pictures in all and 10 MB in one by default (`repository_max_picture_bytes`, `repository_picture_max_bytes`). A world meant for one has to fit, or the deployment raises the limit.
- The fingerprint is one more field in the API's answers. It tells a reader nothing the bytes do not.
