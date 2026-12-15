# @lorenzo/api-client

The typed client for [`apps/api`](../../apps/api) that every TypeScript app talking to it shares. See [ADR 0122](../../docs/adr/0122-api-client-package.md) for why it exists and what it deliberately leaves out.

## What's in it

- `paths`, `components`, and `Schema<Name>`: the types generated from `apps/api`'s OpenAPI schema, in `src/schema.d.ts`.
- `createLorenzoClient({ baseUrl, getAccessToken?, fetch? })`: an [`openapi-fetch`](https://openapi-ts.dev/openapi-fetch/) client. With `getAccessToken`, every request carries the token, and a request without one is refused before it's sent. Without it, pass `Authorization` per request.
- `LorenzoApiError`, `toLorenzoApiError()`, and `unwrap()`: one error type for every failed call, carrying the API's own message and the whole problem body.
- `fetchAllPages()`, `MAX_PAGE_SIZE`, `Page<T>`: paging (ADR 0020).
- `etagOf()`: a response's `ETag`, for a later `If-Match` (ADR 0042).
- `getAppLinks()`, `clearAppLinksCache()`, `fill()`, `AppLinks`: the registry of app links (`GET /app-links`), fetched once per page load, and the filling of its URL templates (ADR 0273).
- `calendarDateLinks()`, `calendarEntryHref()`, `isCalendarKind()`, `CalendarLink`: the addresses of calendar entries and dates, for links in texts.

- `createViewer(client)`: what a page knows of the person looking, from `GET /me` (asked once per page), such as the campaigns they GM in.
- `createLibraryDirectory(client)`: the names of the person's libraries and what they may write in them; `forget()` empties it on sign-out.
- `createTenantReads(client)`: the list of libraries a person can open, and one with its details.
- `accountPreferences(client)` and `savedViewStore(client, tenantId, app, list)`: the calls the web shell's appearance dialog and saved-views control need, in the account ([ADR 0532](../../docs/adr/0532-preferences-and-saved-views-in-the-account.md)).
- `showBell(client, shell, hub)`, `showLibraries(client, shell, current, onChange)` and `pollDelay()`: fill the web shell's bell (the unread count, polled) and library switcher from the API.
- `gmWords()`, `gmWordsOfRoster()`, `DEFAULT_GM_WORDS`: what a campaign calls its game master ([ADR 0294](../../docs/adr/0294-the-gms-title-per-campaign.md)).
- `errorMessage(error)`: what an error says, for showing to the person.

What it doesn't hold: rules (the API decides what's allowed; what these reads return only decides what is shown) and presentation beyond the calls the web shell makes of it.

```ts
import { createLorenzoClient, unwrap } from '@lorenzo/api-client';

const client = createLorenzoClient({ baseUrl, getAccessToken });
const me = await unwrap(await client.GET('/me'));
```

## Regenerating the schema

After any change to `apps/api`'s routes or schemas:

```bash
mise run //apps/api:openapi-schema               # dumps apps/api/openapi.json (gitignored)
mise run //packages/api-client:generate-schema   # rewrites src/schema.d.ts
```

Commit the result. CI's `client-drift` job (`mise run //packages/api-client:check-schema`) fails while it's stale.

## Using it

It ships TypeScript source, like `@lorenzo/lorenzoscript`, so there's nothing to build. The Astro apps' Vite builds compile it. loot-bot's `tsup` bundles it (`noExternal`), since loot-bot runs on Node from its own `dist/`.
