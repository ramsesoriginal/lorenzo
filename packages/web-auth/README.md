# @lorenzo/web-auth

Sign-in, sign-out and the access token of a Lorenzo web app, on Authgear's refresh-token session. Each app calls `createAuth({ endpoint, clientId, onSignedIn?, onSignedOut? })` once, in its own `lib/auth.ts`, and re-exports what it returns; the two hooks are where an app forgets what an earlier person left (its read cache, its last library).

`@lorenzo/web-auth/lastTenant` is the remembered library alone, for code that must not load the sign-in SDK (a test, say). `startPage` is the start of a page (shell, registry, sign-in state, bell, library switcher). It also keeps the library last used in this browser (`rememberTenant`, `currentTenant`, `forgetTenant`), so a page reached without `?tenant=` opens that one.

It ships its TypeScript source, so there is no build.
