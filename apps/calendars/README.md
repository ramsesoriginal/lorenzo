# Lorenzo Calendars

Calendar authoring and browsing for a library or repository: static Astro and plain TypeScript, the shared brand, Authgear PKCE and the typed API client. [ADR 0311](../../docs/adr/0311-calendar-documents-import-and-app.md) records it; [the calendar file guide](../../docs/guides/calendar-file-format.md) covers CLI import and the offline donjon converter.

## Using it

Choose a library and open a calendar and year. Use the Month and Whole year tabs to show one segment (a month or festival) or every segment in definition order. Both views use the same day renderer and content cache. The view stays selected when changing years and is included in the URL. On phones, selecting a date in the whole year opens its detail panel with a Back to calendar control. A year contains the authored months and festivals, weekday readings, moon phases and the recurring observances available to the reader. Month cells show permitted day-note snippets, dated entry names and recurring observances, with the brand atlas’s moon-phase symbols ([ADR 0326](../../docs/adr/0326-moon-phases-in-the-icon-atlas.md); names and phases on hover, in the date’s accessible description, and in the selected-day panel). Saved-day content is loaded only for displayed months or festivals, in one period-summaries request for each ([ADR 0324](../../docs/adr/0324-bulk-reads-for-calendar-periods-and-day-content.md)), and cached while switching views or months. A calendar can have a current date: a writer makes a day today with **Make this day today** and takes it away with **Clear today** ([ADR 0530](../../docs/adr/0530-a-calendars-current-date-and-where-events-are-dated.md)). Browsing does not create period entries. Year, month/festival and day notes are separate: broader notes do not silently apply to every day.

An author can create a calendar with ordered months/festivals, independent week advancement and simple periodic leap segments. Week and moon rules are optional expandable sections. New calendars start from an empty authored segment, without setting data. Preview validates the definition before saving. Stable segment identities survive renames and moves. The API refuses edits that invalidate existing periods or observance rules.

Definition edits carry the saved version. A concurrent change retains the draft and shows the current saved definition; the author must review it and preview again before retrying. Repository copies remain local, with upstream definition changes using the existing explicit update review. Calendar rules do not follow prototype graphs.

Opening a date offers Information on that one period, a new Fact or Event, an association to an existing Fact/Event, or a recurring observance. Explicit authoring materializes only the required period and its structural parents. Events and Facts remain separate kinds; date associations establish neither causal nor lived order. A recurring observance keeps a rule, skips absent dates and never pre-creates its occurrences. Existing source and target visibility remain required for date associations.

The entry page reuses the shared text/image bundle editor, LorenzoScript, authorship and independent audience controls. An entry's existence/name gate and each Information audience are separate; a visible event need not expose its private Information. Missing and hidden LorenzoScript links both remain plain text. External images embedded in text are not fetched; authored image payloads use the authenticated file loader. Names, link names, observance rules and existing date associations can be edited here. Fact About relations are shown independently of date associations and LorenzoScript links.

Readers can open **Order and causes** on an Event they can see ([ADR 0315](../../docs/adr/0315-reader-scoped-event-order-and-sharing.md)). Their view uses explicitly shared relationships whose two Events are visible to them. Compare Events shows a permitted recorded causal chain, recorded ordering, or an explicitly linearized display order with no visible recorded path. Hidden Events and private relationships influence neither that reader's order nor its explanations, counts or pagination. Different readers may receive different linearized display orders; dates do not create assertions.

Authors, GMs and full-visibility Owners/Organizers can also add/remove assertions and use **Share relationship** or **Make relationship private** on each relationship. Existing and newly created assertions start private. Sharing does not open either Event or its Information. Happened before and Caused on the same pair have independent sharing choices. Conflicting edits retain the selection and require refreshing saved relationships before retrying. Ordering edits remain unavailable to players and administrators using an opt-out.

Import is through `lorenzo import calendar`; this app has no import UI. Event creation and date association are two API writes. A failed association keeps the form and identifies the created entry so it can be completed without deliberately making another event. Calendar placement/inheritance, full historical knowledge and time travel are not built.

The **Events** page creates undated Events, searches their names, and offers Authors/GM participant filters, and all readers permitted causal filters and story order ([ADR 0313](../../docs/adr/0313-event-participation-browsing-and-calendar-addresses.md)).
Causal filters follow causes in either direction from one Event; branches remain independent.
Story order derives the authorized graph before name/causal filters and pagination, and labels unconstrained positions as
linearized. Full-visibility staff retains the complete canonical graph. Event pages add/remove participating beings with version checks. Participation
records neither knowledge nor lived order and grants no visibility. Readers may browse permitted Event names, shared order and shared causal relationships. Managers and Event creators can edit participation.

Calendar, period and Event link names use the existing entry editor. Calendars URLs accept
UUIDs or slugs and prefer an entry's defined slug; internal identities stay UUIDs. An explicit
`slug` parameter handles UUID-shaped link names. Library links also prefer the library slug.
LorenzoScript supports `[[calendar/reckoning]]`, `[[event/arrival]]`,
`[[calendar_period/first-day]]` and computed dates such as `{{cal reckoning 3286/Quirm/16}}`
or `{{cal reckoning 3286/6/16}}`. A year or month alone works too. Numbers count every
segment in authored order, including festivals and absent leap segments. Names are matched
uniquely after Unicode normalization and case folding. Use `key:segment-6` or `name:123`
for an explicit key or a numeric name, and percent-encode `/` inside a name. Computed links
create no period and disclose no hidden period or Information. Existing apps share these
calendar links through the app registry.

In-app links keep a bounded session-memory cache and revalidate the account, library role
and Event-order capability before a protected view is drawn. Full-visibility staff can reuse
recent responses (10 seconds; the cache limits are in [`packages/read-cache`](../../packages/read-cache/README.md)).
Other readers deduplicate simultaneous requests but fetch private content afresh on entering
a view. Slug lookups always stay fresh; cache identities use resolved UUIDs. Writes invalidate
reads before and after the request, and late reads cannot repopulate an invalidated cache.
Sign-out, denied reads, scope changes and full-page history restores clear private state.
No private Information is stored in localStorage or available as an offline fallback.

Hovering or focusing a calendar, date or entry can prefetch its visible details. Small
calendars also prefetch the next year's first pages. Prefetch uses at most two requests at
once, eight queued and sixteen distinct intentions per view; it respects the full-visibility
check, does not change the selected date and never authors periods. Visible month
content loads through the same summary request. In-app navigation uses Astro's built-in
client router; every new page remounts behind its fresh session check.

Appearance (light, dark or the system's) is chosen in the account menu's Appearance dialog, which the shell keeps; a visitor who is not signed in has the system's.

The app is drawn in the web shell ([ADR 0440](../../docs/adr/0440-calendars-moves-into-the-web-shell.md)): Calendar, Events and Clocks tabs, a Home of calendar cards with Continue, the month with a strip of segments and a day panel (a bottom sheet below 1100px), the Whole year as squares, and an Events list with the date and participants on each row and a time filter over a year (`@lorenzo/time-filter`, which Maps' date lens uses too). The arrows beside the title step the month; the year's field reaches any year.

## Development and checks

Use Node from the root `mise.toml` and the workspace pnpm version. Copy `.env.example` to `.env` and set this app's Authgear endpoint/client; register the slash-suffixed callback. The API must allow the local origin through CORS.

```bash
mise run //apps/calendars:dev        # http://127.0.0.1:4325
mise run //apps/calendars:lint
mise run //apps/calendars:test
mise run //apps/calendars:build
mise run //apps/calendars:test-e2e
```

Browser tests use the real API and PostgreSQL plus a fake Authgear on ports of their own (`tests/e2e/support/env.ts`). They recreate only their own database, or an explicitly supplied `E2E_DATABASE` ending in `_e2e`. Start the local Postgres from `infra/docker-compose.yml` on port 55432; overrides are `E2E_POSTGRES_URL` and `E2E_APP_POSTGRES_URL`. Chromium's headless shell must be installed (`pnpm exec playwright install chromium-headless-shell`). CI runs this suite separately and includes it in the required summary.

The browser fixtures import the supplied nineteen-segment, 387-day calendar structure with invented notes. They cover no-write browsing, explicit period and event creation, information, reader visibility, stale-definition review, phone layout and PKCE. Unit checks cover permission-filtered links and safe text rendering.

## Hosting

The production app is at [lorenzo-calendars.pages.dev](https://lorenzo-calendars.pages.dev/); [calendars-setup.md](../../docs/operations/calendars-setup.md) records its setup procedure. Other app addresses come from `GET /app-links`; the API's optional `CALENDARS_URL` overrides the default Pages address.

## Optional learning records

Authors, GMs and full-visibility Owners and Organizers can open **Learning** on an Event page ([ADR 0314](../../docs/adr/0314-optional-event-learning-records.md)). Add the being as a participant first, refresh saved learning if needed, then choose the participant, find an entry and select its specific Information bundle. **Record learning** creates an explicit story association without sharing either the Information or its entry. Public Information needs no Knowledge grant for this association.

The Event lists its recorded learning. Following the being link opens its recorded learning occasions in Calendars; Information cards offer **Recorded learning** on demand. These lists are associations, not a claimed lived or causal sequence. Readers outside the full-visibility capability receive no learning controls or background reads. Conflicting writes keep the selection and require **Refresh saved learning** before retrying.

Removing a learning record corrects provenance; it does not revoke access, mean forgetting or remove participation. Remove dependent learning records before removing a participation or deleting its Information/entry. Records follow Information identity through wording edits and do not snapshot the earlier text. An empty list means no learning history is recorded, not that nobody knew. Existing audience grants and untimed workflows remain unchanged.

Sharing a relationship through an Event that is hidden from a reader does not reveal a path through that Event. To disclose only that Arrival happened before Departure, record and share that direct ordering assertion. The reader is never told a hidden intermediary exists. Participation and learning records keep their full-visibility staff restriction in this slice; viewing an Event or its shared causes grants neither of those records.

## Event and Fact collaboration

Authors and GMs manage Events and Facts throughout the library, including private Event
ordering assertions and learning records (ADR 0316). A GM grant in any campaign is sufficient;
this does not widen access to unrelated inventory or beings' private Information. Learning
sources still require their own visibility. Players can create Events and Facts from Events,
edit their own entries, and add/edit their own notes on entries they can see. Entry creation
does not grant ordering or learning editing. A private note by another author remains private
to its permitted readers. The app asks the API for entry-specific editing capabilities.
Private response retention remains limited to full-visibility administrators.

Event creation offers Restricted, Participants and Everyone in this library, saved atomically
with the entry. Event pages have a quick visibility selector plus the full explicit audience
control; individual grants remain additive. Information on an Event has its own Participants
checkbox. These live audiences follow current participating beings controlled through player
seats; removing participation removes this route to access, without recording learning or
permanent memory. Facts have no Participants audience. Copies retain the flags locally and
release documents preserve them (since release format 10); older releases default false.

Event managers can open Create group from event participants, review the current beings and
choose a group name. Creation takes a versioned snapshot, including untracked NPCs. It never
promotes a being to Character and later participant changes do not change the group. Ordinary
groups expose their member list to library participants, explained before confirmation; this
action does not open the source Event or its notes. Stable request identities make a lost-response
retry return the existing group without restoring membership or renaming it. General group APIs
also accept all beings through their existing member fields; roster/player control still needs
Character, and group knowledge remains direct rather than inherited through nested groups.

## Page frame

The header, palette, apps sheet, status bar and account menu come from [`@lorenzo/app-shell`](../../packages/app-shell/README.md) over the shared brand ([ADR 0440](../../docs/adr/0440-calendars-moves-into-the-web-shell.md); [ADR 0322](../../docs/adr/0322-calendars-and-sessions-share-a-header-and-the-brand-base.md) records the brand base); `src/layouts/Base.astro` sets the `list-detail` template and names the product, its tabs (Calendar, Events and Clocks) and its welcome text. The page styles itself with the brand’s classes and tokens; `src/styles/app.css` holds only the month grid, a day, the year view and the day panel, and `tests/css.test.ts` fails on an undefined token, a literal colour, font, shadow or breakpoint, or `!important`. The end-to-end suite also runs axe on the main pages at desktop and phone width in both themes, checks nothing scrolls sideways at 390px and that what is pressed is at least 44px tall.

## Optional clocks and readings

**Browse clocks** opens independently authored Clock entries (ADR 0320). Create a ticking
clock or declare it timeless; calendars continue to work without either. Clock entries reuse
names, link names, Information and outer audiences. Authors, GMs and full-visibility
administrators manage structured records; players retain their existing Event capabilities.

On a ticking Clock, open **Clock and calendar reckonings**, choose a calendar and pair the
start of one date with an exact Clock reading. A clock can have several reckonings. On an
Event, **Clock readings** accepts an exact value, a range, or a calendar day through a permitted
reckoning. Whole days remain half-open ranges. Numbers accept fractions such as `1/3` and use
exact arithmetic. These are entered coordinates, never causal, lived or play-order evidence.

Readings and reckonings start private. Sharing requires visible endpoints and opens no
Information. Refresh saved records reviews current values while keeping a conflicting draft.
Calendar edits that change an existing reckoning's day mapping require resolving the reckoning
first. A timeless Clock has no readings or reckonings; referenced clocks cannot become timeless
or be deleted until dependencies are resolved. Browsing creates no periods or readings.

Repository copies remap clock dependencies, retain local values and preserve sharing choices.
Entered records participate in release digests and explicit three-way update review. Missing
clock dependencies are reported in copy plans. Release documents since format 15 carry clock relationships and keep earlier formats readable. Ratios and automatic conversion are described next ([ADR 0321](../../docs/adr/0321-constant-clock-ratios-and-reader-conversion.md)).

On a ticking Clock, **Clock relationships and conversion** pairs it with another Clock using
an exact ratio and, optionally, two anchor readings (ADR 0321). Preview before saving;
relationships stay private until explicitly shared. Without anchors, only durations convert.
Negative ratios are supported, including reversed range endpoints. The converter reports
inconsistent permitted relationships and work limits instead of choosing an arbitrary path.

On an Event, **Read this Event on another clock** derives a fresh reading from the explicit
readings and relationships the reader can see. It shows permitted paths and keeps any entered
target reading when declarations disagree. Conversion never creates an Event reading, changes
its dates, or changes causal, lived or play order. Version conflicts retain the draft and offer
an explicit refresh of saved relationships.
