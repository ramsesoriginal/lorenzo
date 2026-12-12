# Kinds

An **entry** is one thing in a library or repository; its **kind** says what it is. An entry can have several kinds at once: a sentient sword is an item and a being, a being turned to stone is a being and an item. The product words are in [identity §14.3](../brand/identity.md#143-terminology).

| Kind | What it is | Worked on in |
| --- | --- | --- |
| Item | An object, as a catalog item; an inventory item is one that exists in play | [Inventory](../../apps/inventory-web/README.md), [Bench](../../apps/bench/README.md) |
| Being | Anything that acts; a Character is a being tracked as an individual | [Beings](../../apps/beings/README.md) |
| Fact | A true statement about the world, with its own audience ([ADR 0305](../adr/0305-facts-and-entry-audiences.md)) | [Calendars](../../apps/calendars/README.md), [Beings](../../apps/beings/README.md) |
| Event | Something that happened, ordered by explicit assertions ([ADR 0312](../adr/0312-explicit-event-order-and-causality.md)) | [Calendars](../../apps/calendars/README.md) |
| Calendar | A world's months, festivals, weeks and moons ([ADR 0308](../adr/0308-authored-calendars-and-calculation.md)) | [Calendars](../../apps/calendars/README.md) |
| Clock | A ticking or timeless clock ([ADR 0320](../adr/0320-explicit-clocks-readings-and-reckonings.md)) | [Calendars](../../apps/calendars/README.md) |
| Location | A place, part of at most one other ([ADR 0330](../adr/0330-locations-the-kind-and-the-part-of-tree.md)) | [Maps](../../apps/maps/README.md) |
| Map | A drawing of entries on a sheet ([ADR 0336](../adr/0336-maps-the-kind-its-system-and-its-placements.md)) | [Maps](../../apps/maps/README.md) |
| Connection | A road, portal or stair joining two entries ([ADR 0363](../adr/0363-connections-the-kind-and-its-two-ends.md)) | [Maps](../../apps/maps/README.md) |
| Relationship | A tie between two entries: parent of, ally of, a standing with a group ([ADR 0399](../adr/0399-relationships-the-kind-and-its-two-ends.md)) | [Lorenzo Social](../guides/social.md); a being's page and Bench show them read only |
| Social web | A saved view of relationships: the entries it shows, a layout, hand placements ([ADR 0406](../adr/0406-the-social-web.md)) | [Lorenzo Social](../guides/social.md) |
| Feature | Something an entry can have: a spell, a feat, a boon, a playbook move ([ADR 0454](../adr/0454-features-two-kinds-and-what-a-holder-has.md)) | [Command line](../../apps/cli/README.md#features-and-grants) |
| Feature instance | What a holder has of a feature, with its own state such as uses spent; made by awarding the feature, never directly ([ADR 0454](../adr/0454-features-two-kinds-and-what-a-holder-has.md)) | [Command line](../../apps/cli/README.md#features-and-grants) |
| Scene | A reusable piece of a story ([ADR 0317](../adr/0317-sessions-scenes-and-collaborative-planning.md)) | [Sessions](../../apps/sessions/README.md) |
| Session | One sitting of a campaign ([ADR 0317](../adr/0317-sessions-scenes-and-collaborative-planning.md)) | [Sessions](../../apps/sessions/README.md) |
| Book, Edition, Chapter, Scene telling, Carrier | The parts of a manuscript, see [Writing](writing.md) | [Writing](../../apps/writing/README.md) |

Some kinds exist only as a part of another: a calendar period (a day, month or year of a calendar, [ADR 0309](../adr/0309-calendar-periods-events-and-date-associations.md)), a recurring observance ([ADR 0310](../adr/0310-recurring-calendar-observances.md)) and a Scene appearance (a Scene inside one Session).

## Combining kinds

Decided ([RFC 0059](../rfcs/0059-any-kind-on-any-entry.md), [ADR 0557](../adr/0557-any-kind-on-any-entry.md)); the implementation follows the RFC's slices. An entry may hold any set of kinds. Only what cannot be sound is refused: a kind without the data it needs (a Map's system, a Connection's or Relationship's two ends, an Edition's Book and the like), a Character that is not a being, an inventory item that is also a catalog item, an entry that is not also an item or a being as a container of physical things, and a Relationship as the end of a Relationship. A Feature instance is made only by awarding a Feature. Gaining a Fact, Event or Clock kind keeps the entry's audience, and a restricted entry that is also an item or a being is hidden whole from those outside it ([ADR 0561](../adr/0561-audience-of-a-gained-kind.md)).

Built so far: the kinds that need no data of their own (Fact, Event, Clock, Scene, Book, Carrier, Chapter, and Feature beside an item) go on and come off any entry through `PUT` and `DELETE /tenants/{tenant}/entities/{id}/kinds/{kind}`, and a new entry may be made with all of them at once, with Item, Being, Location and Map (with its system) beside them. An entry that is also an item or a being holds things, whatever else it is. An entry that gains one keeps its audience: one that had no audience row gets an open one, while a new Fact or Event entry still starts restricted. A kind comes off whenever what is left stays sound: not while something still refers to the entry as that kind (an Event's participants, a Clock's readings, a Book's Editions, a Scene's appearances, a manuscript's placements), and the audience row stays while any kind remains. Connections, Relationships and Social webs, and the kinds that need a parent (calendar periods, observances, Editions, Scene tellings) or a definition (a Calendar), are still made by their own routes; a Session and a Scene appearance stay part of play. Publishing a repository still takes only the combinations already proven.
