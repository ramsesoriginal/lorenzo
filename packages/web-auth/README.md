# @lorenzo/web-auth

Sign-in, sign-out and the access token of a Lorenzo web app, on Authgear's refresh-token session. Each app calls `createAuth({ endpoint, clientId, onSignedIn?, onSignedOut? })` once, in its own `lib/auth.ts`, and re-exports what it returns; the two hooks are where an app forgets what an earlier person left (its read cache, its last library).

`createPageApi({ apiBaseUrl, getAccessToken, reads })` is the API of one app's pages: the typed client reading through the app's cache from [`@lorenzo/read-cache`](../read-cache), and `loadFile` for a picture or a file behind the token. It also ties what a page holds to the page: leaving it (a swap, a sign-out, the page cache) drops what was read for the person and the files made for it, and a page restored from the back-forward cache is loaded again.

`startPage` is the start of a page (shell, registry, sign-in state, bell, library switcher).

The package also keeps the library last used in this browser (`rememberTenant`, `currentTenant`, `forgetTenant`), so a page reached without `?tenant=` opens that one. `@lorenzo/web-auth/lastTenant` is the remembered library alone, for code that must not load the sign-in SDK (a test, say).

It ships its TypeScript source, so there is no build.
