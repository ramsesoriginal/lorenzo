# @lorenzo/web-auth

Sign-in, sign-out and the access token of a Lorenzo web app, on Authgear's refresh-token session. Each app calls `createAuth({ endpoint, clientId, onSignedIn?, onSignedOut? })` once, in its own `lib/auth.ts`, and re-exports what it returns; the two hooks are where an app forgets what an earlier person left (its read cache, its last library).

It ships its TypeScript source, so there is no build.
