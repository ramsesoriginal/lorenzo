# Lorenzo Social

The relationships between the entries of a library: who knows whom, which way each tie goes, what it
holds (a standing, a Concordance) and who may see it. A static Astro app in plain TypeScript, on the
shared page frame and brand ([ADR 0408](../../docs/adr/0408-lorenzo-social-the-app.md),
[RFC 0049](../../docs/rfcs/0049-lorenzo-social-relationships-and-social-webs.md)). Every read and write
goes through [`apps/api`](../api); the app holds no durable private cache and no secret.

## What it does

- **Relationships**: a searchable list of what the person may see, and for those
  who write relationships (Owners, Organizers, Authors and GMs, and a player for a being they control) a dialog that makes one from two ends,
  a direction, an optional type and an audience (restricted unless opened).
- One relationship's page: the sentence that says it, what it is of, what it holds, and the changes a
  writer may make (swap the ends, one way or both, who may see it, delete).
- Notes on a relationship and on a web, as on every entry: LorenzoScript text and pictures, each note
  with its own audience.
- A relationship is shown only with both ends visible to the reader; the API decides, the page only
  words what it is told.
- **Types**: a screen for relationship types and standings, with their scales, and a starter set of types
  offered to an empty library.
- **Webs** (Home is the webs of the library you work in, with Continue, and a new web, rename and delete): a saved view of relationships (the entries it shows, the types it is limited to and a layout),
  drawn as a graph with circle, radial, stress, ForceAtlas2, manual or layered layouts by
  [`@lorenzo/graph-renderer`](../../packages/graph-renderer), and read through a calendar date or as an
  Event's participants read it.
- **The matrix**: a view of the web (Graph, Matrix, List; Standings on a phone), its entries on both sides
  with a standing in every cell (number, bar and word), edited where the cell is with the keyboard and saved
  in batches.
- **One web, one page**: the drawing fills the page with a vertical bar of switches (Labels, Focus, the date
  lens, as read by, Types, Members, Connect, Notes) and a panel; the old `/matrix/` address carries on to it, and `/webs/` stays the library's list of webs
  ([ADR 0527](../../docs/adr/0527-social-moves-into-the-web-shell.md#addendum-2026-12-16-webs-stays-the-list-of-webs)).
- **Problems** for staff (chains whose ends do not meet, doubled relationships) and **an entry's page**
  (`/entry/`): its relationships by type, with standings written in place, and a group's members.

## Running it

```bash
cp .env.example .env     # an Authgear SPA client of its own, see docs/operations/social-setup.md
mise run //apps/social:dev   # http://127.0.0.1:4329
```

The API has to allow the app's origin in `CORS_ALLOWED_ORIGINS`.

## Checks

`mise run //apps/social:lint` is Biome, `astro check` and Prettier for `.astro`; `:test` is Vitest (the
words a page uses, and the stylesheet's tokens-only rule); `:test-e2e` is Playwright against the real
API and a fake Authgear, with ports and a database of its own: a GM making a relationship, a player
seeing only what they may, axe in light and dark, and the phone width.

## Hosting

[docs/operations/social-setup.md](../../docs/operations/social-setup.md).
