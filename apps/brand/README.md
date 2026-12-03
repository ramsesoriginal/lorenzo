# Lorenzo — Brand

Lorenzo's whole shared brand layout package, as a plain static site — no
framework, no build step. Include any file here and get Lorenzo's
opinionated, on-brand defaults: colors, fonts, a reset, base element
styling, structural layout, and reusable components. See
[ADR 0098](../../docs/adr/0098-branding-css-app-and-package.md) for why
this exists and how it fits together with
[`packages/brand`](../../packages/brand), and
[docs/brand/identity.md](../../docs/brand/identity.md) for what the values
themselves mean.

## What it does

Seven hand-edited stylesheets, in the order any consumer should load them,
plus a self-hosted icon sprite:

1. **`normalize.css`** — a minimal modern reset (box-model, spacing, list/media defaults)
2. **`tokens.css`** — colors (identity.md §6), font-family names, spacing, and radius (§5.2/§8.1/§8.3), as custom properties
3. **`fonts.css`** + **`fonts/`** — the actual self-hosted `@font-face` files backing those font-family names (no CDN — same files `apps/inventory-web`/`apps/account-hub` already use)
4. **`base.css`** — sensible defaults for bare elements: `body`, a corrected `h1`/`h2`/`h3` scale (identity.md §5.3 — H1 may use the display face, H2/H3 never do), links, focus rings, a subtle background chip on inline `code`, and `scrollbar-gutter: stable` everywhere so content never shifts width when a page grows past one screen
5. **`layout.css`** — the generic page-shell pieces: `.wrap` (a centered reading-width container), `.with-sidebar`/`.sidebar` (a narrow nav rail beside a wider content column, stacking to one column below 720px; at that width, and for a coarse pointer, the controls you press are at least `--target-min` tall, the page gutter is single and the header wraps, ADR 0195), `.row`/`.row-tight`/`.stack`/`.grid` (the small set of layout primitives — a horizontal row, a tightly-paired icon+label, a vertical stack with consistent gaps, a responsive auto-fit grid), `.stack-tight` (a `.stack` at a tighter rhythm), `.skip-link` (a link that jumps past the header, visible only on keyboard focus), `.visually-hidden` (text for assistive technology only) and `.brand--compact` with `.brand-spark` (the lockup at rest, the spark alone at phone width, identity §12.2) and `.brand-product` (the product's name beside the lockup), `.grow`/`.sticky-top` (a row item that takes the free space; a row that aligns to the top) and `.vertical-window` (a list that scrolls inside the page), `.full-width` (breaks a block out of `.wrap`'s reading column to span the page, for a board or catalog), and sensible bare `section`/`footer` rhythm — domain-specific layout stays in each app
6. **`components.css`** — buttons, form controls (including `textarea`/`select`/checkbox/radio/range/a custom `.switch` toggle), a bare `fieldset`/`legend` (related controls under one question), tabs, chips, a `.combobox` (a field with a list of suggestions under it), badges, status pills, the neutral visibility-badge treatment, a generic `.card`/`.card-body` surface, native `dialog`/`dialog::backdrop` styling, a `.tree` (nested `<details>`/`<summary>`) disclosure pattern, `.editor-toolbar`/`.editor-content` for a custom rich-text-style editor, `.vertical-mask` (fades a scrolling element's edges), `.lineage` (what something inherits from, nested and set apart at its root), `.key-values` (names and values in two aligned columns, one column on a phone), `.outline` (a chain whose links say what they are, a solid rule for a direct relationship and a dashed one for a derived one, ADR 0195), `.gallery` and `.caption` (a wrapping row of pictures, and small print about where one comes from), `.option-group` (a labelled row of choices that line up down a list), and the LorenzoScript editor's panes (`.ls-editor`) and rendered text (`.ls-content`, ADR 0106), all keyed off `tokens.css`'s semantic roles
7. **`motion.css`** — every animation pattern the brand actually uses (identity.md §11): routine `.spinner`/`.skeleton`/`.progress-bar`, the rare branded `.spark-loader`, `.glow-canonical` (Gold's one job, as a literal conic-gradient halo), and a set of opt-in editorial effects (`.typewriter`, `.stat-count` count-up, `.reading-progress` scroll-linked bar, `.stagger` sibling fade-in, `.squircle` corners) — every experimental technique (`corner-shape`, `sibling-index()`, `animation-timeline: scroll()`) is wrapped in `@supports` with a plain, static fallback, and a global `prefers-reduced-motion: reduce` override caps everything else

`preview/index.html` is built from _only_ the first six — no `<style>`
block, no inline `style=""` anywhere in it except the swatch grid's own
color values (showing what an arbitrary token actually looks like has no
substitute for reading that value directly). That's deliberate: it's the
proof that including this package is enough to style a real page, baseline
included, not just a components catalog.

Every preview page loads `preview/preview.css`, the chrome of the previews themselves (`.preview-header`, which was the brand's `.site-header` before UI-H, ADR 0528); the apps never load it. Thirteen further preview pages exercise everything else (the last three, `preview/shell.html`, `preview/pages.html` and `preview/graph.html`, show the web interface parts below): `preview/motion.html`
(every `motion.css` technique, live), `preview/dialogs.html` (a single
modal `<dialog>`, and two non-modal, semi-overlapping dialogs open at
once), `preview/forms.html` (every field type on one form), `preview/trees.html`
(a nested world hierarchy), `preview/outline.html` (`.outline` and the phone rules: narrow the window below 720px), `preview/editors.html` (`.editor-toolbar` +
`.editor-content` composed with `.card`), `preview/full-width.html` (`.full-width`
breaking a sidebar layout and a board out of `.wrap`'s reading column), `preview/scrolling.html` (`.grow`,
`.sticky-top`, `.vertical-window`, `.vertical-mask`), `preview/icons.html` (the whole icon atlas, each icon with the Tabler icon it is drawn from, ADR 0274), `preview/item.html` (`.lineage`, `.key-values`, `.gallery`, `.caption`, `.option-group`, `.stack-tight`), and `preview/content/` — seven
"thematic lorem ipsum" pages (a 1993 tax office, a university research
project, a starship crew, a Renaissance merchant family, a cyberpunk
corporation, a mundane apartment inventory, a traditional fantasy
campaign), each a full mini-page built from nothing but this package's own
classes, proving the style reads well across completely unrelated content,
not just Lorenzo's own domain.

**`icons.svg`** + **`icons.manifest.yaml`** — a self-hosted SVG sprite of
[Tabler Icons](https://tabler.io/icons) (MIT), referenced via `<use>`
(identity.md §17/§15.6), plus Lorenzo's own drawings: the eight moon phases (ADR 0326) and the
Relationship and Social web kinds (ADR 0424). It covers every real icon-worthy action audited
across `apps/inventory-web`/`apps/account-hub` ([issue #178](https://github.com/ramsesoriginal/lorenzo/issues/178)).
Not `<link>`'d like the stylesheets — an SVG sprite isn't a stylesheet, it's
referenced directly wherever an icon is shown. No build step here either:
adding an icon means fetching its real Tabler outline SVG and hand-adding
one `<symbol>` block, same as everything else in this package.

Open `preview/index.html` straight from disk in a browser — there's nothing
to install, run, or build. Edit any file and reload to see the change.

Deploys to Cloudflare Pages via Git integration, same mechanism as
`apps/inventory-web`/`apps/account-hub` (see
[docs/operations/deployment-setup.md](../../docs/operations/deployment-setup.md)).
Once deployed, other apps can point at it at runtime (`PUBLIC_BRANDING_CSS_URL`)
instead of their own bundled copy, for instant cross-app propagation of a
branding change — see ADR 0098 for the tradeoff and why that's opt-in, not
the default.

## The web interface parts

The web design ([docs/design/web](../../docs/design/web/README.md), [RFC 0050](../../docs/rfcs/0050-the-web-interface.md)) adds, to the files above: `--border-control`, the `--fs-*` type roles, `--dur-*`/`--ease` and `--space-2h` (tokens.css); `.shell-container` and `.shell-app` (container-width spacing and density), `.shell-page` widths (layout.css); the control edge on fields and buttons, `.segmented-control`, `.menu`, a dialog that is a bottom sheet on a phone, `.toast-card`, the shell's bars (`.shell-bar`, `.shell-apps`, `.shell-strip`, `.shell-status`, `.shell-tabbar`, `.shell-drawer`), `dialog.palette`, `.state-chip`, `.save-bar`, `.skeleton-row`, `.horizontal-mask`, and the graph and matrix grammar (`.standing`, `.graph-*`, `.lens-line`, `.graph-legend`, `.graph-matrix`, `.time-filter`). The preview pages Dialogs, Shell, Pages and Graph show them.

- **Containers.** An app's root is a `.shell-container` with a `.shell-app` inside it; the shell's bars read that container's width (phone to 720px, desktop from 1100px, large from 1700px), so the same markup works in a pane. Dialogs, menus and toasts follow the window. A dialog closes at once by default; an app that wants the closing fade sets `data-closing`, waits for `animationend`, then calls `close()` (the Dialogs preview shows it).
- **Class names.** `web-classes.json` lists the class names the web design added. `tests/class-clash.test.mjs` fails if another app's stylesheet defines one, and if a listed class is not defined here, so an app is never restyled without asking.
- **Palette commands.** `palette-command.schema.json` is the shape of one command an app declares for the palette (ADR 0414); `tests/palette-command.test.mjs` checks the sample against it and against the icon atlas. An app registers its commands at runtime with `shell.palette({ commands, … })` of [`@lorenzo/app-shell`](../../packages/app-shell/README.md#the-palette-and-the-keys).

## Local development

Nothing to install. Just open `preview/index.html` in a browser.

`mise run //apps/brand:lint` format-checks the CSS/HTML with Prettier (CI runs the latest Prettier, so use `npx prettier@latest`); `mise run //apps/brand:test` runs two small `node --test` checks: the class-clash test (below) and the palette command contract. The browser checks of the web interface parts (Playwright against these previews: the shell at three widths, dialogs and sheets, toasts, the save bar, density, container steps, the graph grammar, contrast in both themes) live in [`packages/brand/tests/e2e`](../../packages/brand/tests/e2e) and run with `mise run //packages/brand:test-e2e`, because this directory has no `package.json` by design (ADR 0098). The `dev`/`build` tasks exist only to satisfy the CI contract every app
under `apps/` shares (see [docs/guides/adding-an-app.md](../../docs/guides/adding-an-app.md)) —
there's no dev server and no build step.

## Mascots

`mascots/` holds the web exports of the mascot images, `ui_<id>.png` (UI-H H5; the list and the rules are in [docs/design/web/mascot-images.md](../../docs/design/web/mascot-images.md)). The apps load them from the brand as `<brand>/mascots/ui_<id>.png`, through `pageState` and `mascotArt` in `@lorenzo/app-shell`; `packages/brand` carries the folder to every app's `public/branding`.
