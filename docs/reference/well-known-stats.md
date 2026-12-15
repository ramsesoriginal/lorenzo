# Well-known stats

Stats are tenant data: a tenant defines its own stat groups and stat definitions, and the API doesn't hardcode a game system ([ADR 0014](../adr/0014-stats.md)). A few stats are special anyway. The API reads them by **role** ([ADR 0449](../adr/0449-roles-the-api-reads-a-stat-by-what-it-is-for.md)): a stat or a group holds a role from a closed list (the names in the table below are the roles), one holder per library, and the holder may have any name. A stat or group created with a role's name and no `role` takes it when it is free, so a tenant that names one that way gets the behavior that goes with it, and one that doesn't hold the role simply doesn't. A role-holder belongs to no game system.

This page lists them, and the recipes built on formulas ([ADR 0104](../adr/0104-computed-stats.md)) that make them useful. [RFC 0030](../rfcs/0030-carrying-holding-binding-and-capacity.md) adds more names as its slices land.

## Names the API reads

| Name | Where | Type | What reads it |
| --- | --- | --- | --- |
| `is_container` | the `tags` stat group | `bool` | Item and item-instance responses' `is_container` field ([ADR 0066](../adr/0066-is-container-computed-field.md)): `true` or `false` when set, `true` when unset but something is inside, otherwise `null`. Clients use it to offer something as a container. |
| `weight` | items | number | What `carry_capacity` adds up ([ADR 0128](../adr/0128-capacity-and-moving-anyway.md)), `× quantity` for a stack. |
| `size` | items | number | What `containment_capacity` adds up, and what `max_item_size` compares. |
| `carry_capacity` | a container or a being | number | A move may not make `Σ weight × quantity` of what's directly inside grow past it, checked on the container moved into and every container above it. |
| `containment_capacity` | a container | number | A move may not make `Σ size × quantity` of what's directly inside grow past it. |
| `max_item_size` | a container | number | Nothing whose `size` is over it goes in. |
| `binding` | items | `enum`: `on_pickup`, `on_equip`, `on_own`, `none` | Binds the item to its owner, when the owner is a being ([ADR 0129](../adr/0129-binding-and-lifting-it.md)). `on_own`: bound while a being owns it, and once it's carried it can't leave what the owner carries. `on_pickup`: bound while its owner carries it, and can't leave what the owner carries. `on_equip`: bound while its owner has it equipped, and can't leave the owner. A bound item's owner can't change. `none` is "not this one", under a prototype that binds. |
| `height`, `price`, `rarity`, `hp`, `armor` | items | number | Named fields of the same name on item and item-instance responses next to `weight` ([ADR 0141](../adr/0141-fractional-weights-in-the-named-columns.md)): the resolved value, integer or fractional, or `null` when the item has none. Nothing in the API acts on them. |

Each is read as resolved, so a formula counts, and something without a `weight` or `size` counts as 0. A GM can move anyway ([ADR 0128](../adr/0128-capacity-and-moving-anyway.md)), and lift a binding ([ADR 0129](../adr/0129-binding-and-lifting-it.md)). A weight can be fractional (a `float` stat): the item lists and boards show it as it is stored ([ADR 0141](../adr/0141-fractional-weights-in-the-named-columns.md)).

## Groups the API reads

A stat group holds one of five roles, one holder per library ([the modelling guide](../guides/modelling-a-game-system.md)). The role of a group says which list of an item or item-instance response its stats fill.

| Role | List on the response |
| --- | --- |
| `physical` | `physical_stats` |
| `economic` | `economic_stats` |
| `destroyable` | `destroyable_stats` |
| `damaging` | `damaging_stats` |
| `tags` | `tags`, the `bool` stats of the group |

## Names the entry cards show

The hover card of an entry ([ADR 0264](../adr/0264-link-previews.md)) picks stats by name, ignoring case, in this order, skipping any the entry has no value for. Tags are left out.

| Kind of entry | Stats shown, at most |
| --- | --- |
| item | `damage`, `armor`, `weight`, `price`, `rarity` (4) |
| item instance | `damage`, `armor`, `weight`, `price`, `rarity`, `hp` (4) |
| character | `hp`, `armor`, `height` (3) |
| being | `hp`, `armor`, `height`, `rarity` (3) |

Locations, Maps, connections, relationships, social webs, features and feature instances show no numbers. A library that does not define one of these names simply shows a shorter card.

`is_magical` and `is_cursed` used to be read by name too. They aren't anymore: a tenant's own tags by those names are just tags.

## Recipe: weight that adds up

A container weighs its own weight plus what's inside it, unless it's something like a bag of holding. With `sum` ([ADR 0126](../adr/0126-sum-formulas.md)) and `contents` ([ADR 0127](../adr/0127-contents-formulas.md)) formulas, that's data on a tenant's base prototypes, defined once:

| Where | Stat | Formula |
| --- | --- | --- |
| the base item prototype | `contents_weight` | `contents(weight)` |
| the base item prototype | `weight` | `sum(own_weight, contents_weight)` |
| a dagger | `own_weight` | `1`, a direct value |
| a Bag of Holding | `weight` | `15`, a direct value: its contents don't weigh on its carrier |
| the base character prototype | `carried_weight` | `contents(weight)` |
| the base character prototype | `carry_capacity` | `linear(strength × 15)` |
| the base character prototype | `worn_ac_bonus` | `contents(ac_bonus)`: only what's directly on the being, meaning equipped |

How it resolves:

- **A direct value beats an inherited formula**, so the Bag of Holding's `weight` of 15 wins over the base prototype's `sum` ([ADR 0037](../adr/0037-effective-stat-resolution.md)).
- **Something without a weight counts as 0** inside a container. An item without `own_weight` has no `weight`, and the container around it still adds up.
- **Stacks count by quantity**: 20 arrows weigh 20 times one arrow.
- **Everything inside counts**, including what a reader can't see.
- **A being is its own Equipped** (RFC 0030 §2): what's contained directly by a character is what it carries in hand, so `carried_weight` over the character is what it's carrying, containers and all.
- **Only what's contained counts.** Something a character owns that sits in no container is shown with its owner ([ADR 0123](../adr/0123-held-by-listing-and-the-equipped-column.md)), but it isn't physically on them, so it isn't in `carried_weight`.

A repository ([RFC 0024](../rfcs/0024-repositories.md)) can ship the recipe for its tenants to copy.
