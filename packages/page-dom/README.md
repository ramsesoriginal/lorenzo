# @lorenzo/page-dom

The small DOM builders that pages draw with. The root exports are `el`, `message`, `field`, `select`, `submit`, `link`, `linkButton`, `actions`, `statusLine`, `say`, `empty`, `sectionHead`, `groupTitle`, `card`, `pageHead`, `suspendControls` and `claim`.

What draws an atlas icon, or a state of a region, needs where the brand's `icons.svg` is served from, so an app calls `createDom(BRANDING_CSS_URL)` once in its own `lib/dom.ts` and re-exports what it returns, next to the page links that are its own: `icon`, `button`, `backLink`, `panel`, `audienceBadge`, `metaLine`, `errorPage` and the three region states `loading`, `errorNotice` and `emptyRegion`.

It ships its TypeScript source, so there is no build.
