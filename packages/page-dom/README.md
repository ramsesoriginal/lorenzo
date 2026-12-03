# @lorenzo/page-dom

The small DOM builders the pages of Maps, Sessions and Social draw with: `el`, `field`, `select`, `button`, `submit`, `link`, `linkButton`, `backLink`, `actions`, `statusLine`, `say`, `loading`, `empty`, `sectionHead`, `groupTitle`, `panel`, `card`, `pageHead`, `metaLine`, `audienceBadge`, `suspendControls`, `errorNotice`, `claim`. What draws an atlas icon needs where the brand's `icons.svg` is served from, so an app calls `createDom(BRANDING_CSS_URL)` once in its own `lib/dom.ts` and re-exports what it returns (`icon`, `button`, `backLink`, `panel`, `audienceBadge`, `metaLine`, `errorPage`), next to the page links that are its own.

It ships its TypeScript source, so there is no build.
