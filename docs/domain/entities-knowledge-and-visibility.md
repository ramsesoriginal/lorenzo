# Entities, knowledge, and visibility

## Everything is an entity, and everything has text

There's no tier of "important" things that get full treatment while everything else doesn't. A unique legendary artifact and a random unnamed goblin ("goblin #17") both get the same kind of record: identity, state, and text. So does a plane, a pantheon, an organization, a shop and its inventory, a disease, a wildlife population, a town.

**Beings can be items, and items can act like beings** — the model doesn't force a hard split between "creature" and "object." A sword can be sentient. A summoned creature can be tracked like inventory. Treating these as one overlapping concept rather than two exclusive categories is deliberate.

In the product an entity is an **entry**, and what it is (an item, a being, a place, a clock and others, see [kinds](kinds.md)) is its **kind**: a sentient sword is one entry of two kinds, not two things. See [identity §14.3](../brand/identity.md#143-terminology).

## State is game-system-specific

The same entity can carry different stats/state depending on which game system is looking at it — a character might have D&D stats in one campaign and Warhammer Wrath & Glory stats in another, because one library can hold several game systems side by side, each campaign naming the one it plays (below; repositories are not tied to one system either, see [repositories](repositories.md)).

A library can hold the vocabulary of several game systems side by side, each with its own stats, and a campaign names the one it plays ([RFC 0052](../rfcs/0052-game-systems-in-one-library.md)). A template says how an entry is read as a sheet: which stats and notes, in what order, optionally for one kind and for the entries under one ancestor. A feature is an entry that something can have, such as a spell, a feat or a playbook move; rules say which an entry is granted and what it may choose ([RFC 0054](../rfcs/0054-features-grants-and-choices.md)). A stat can also hold dice ([RFC 0056](../rfcs/0056-dice-values.md)). [Modelling a game system](../guides/modelling-a-game-system.md) says how to set one up.

## Text is always split by audience

Information — lore, notes and descriptions — is split by audience, not stored as one blob:

- **GM-only** — never shown to players.
- **Visible to everyone** in the game.
- **Visible to a subset** of players (e.g. only the character who discovered something).
- **Player-authored** — written by players themselves, not the GM.

This split is what lets one entity have a public description, a GM's secret notes, and a player's personal journal entry about it, all attached to the same underlying thing. The current stat vocabulary and effective stat values are readable by participants; information's audience rules do not make an individual stat value secret.

## Knowledge is tracked, not assumed

"Everyone in the room knows X" isn't good enough. Lorenzo needs to track **who knows what, and as of when** — including who has met whom, and what they learned about each other at that meeting. Knowledge is a fact about a specific character at a specific point in the story's timeline, not a global flag on the piece of lore itself.

The current system records which characters, players or groups may read a piece of information, alongside public and GM-only audiences ([ADR 0028](../adr/0028-knowledge-and-group-membership.md), [ADR 0109](../adr/0109-player-knowers-knower-listing-and-information-list.md)). Optional learning records can associate a being with particular Information at an Event ([ADR 0314](../adr/0314-optional-event-learning-records.md)). These authored records do not grant access or reconstruct a historical access ledger. The broader temporal model remains proposed in [RFC 0028](../rfcs/0028-time-causality-and-calendars.md).

A piece of information can also say what kind of claim it is, in the author's own words: a rumour, a guess, an omen, a memory ([ADR 0547](../adr/0547-epistemic-kind-on-information.md)). The kind is optional and describes how the text presents itself to whoever can read it. It is not the truth. Each knower can also hold the claim with its own confidence, 0 to 100, which nothing combines with another knower's; a player may state it for their own character ([ADR 0548](../adr/0548-a-knowers-confidence.md)). Whether a claim turned out true is another piece of information linked to it as a verdict: it confirms, refutes, partly confirms or moots the claim, and a later verdict can supersede an earlier one. A retelling can be linked to the information it retells. A link shows only to someone who can see both pieces, so a claim can be settled for the GM and still open for a player who knows only the rumour ([ADR 0549](../adr/0549-verdicts-and-derivations.md)). Lists of information can be filtered by kind, by that outcome as the reader sees it, by who knows it and how sure they are, and by who wrote it, across one entry or the whole library ([ADR 0551](../adr/0551-a-tenant-wide-information-list-and-epistemic-filters.md)).

## Canonical facts are information anchors

A canonical fact is a true statement about the world, kept as an entry of its own rather than
belonging to one campaign. It can hold descriptions, notes and pictures, and LorenzoScript can
link to it and from it. Its optional **About** relations say explicitly which other entries it
concerns: a lich, a weapon, both, or none. Those subjects do not replace ordinary text links.

A fact can conceal its existence and name together. Its audience and each piece of information's
audience are set separately: a character must be allowed through both to read that part.
Sharing a note never silently reveals its containing fact. Current group membership can grant
access; it does not establish a permanent memory or a story-time learning event.

## Collaborative Events and Facts

Authors and GMs manage Events and Facts throughout a library; a GM grant in any campaign is
sufficient. Players can create Events and Facts, edit their own entries and add their own notes
to entries they can see. Entry creation does not grant editing of causal assertions or learning
records. A creator cannot read or change someone else's private Information through authorship
of the containing entry alone ([ADR 0316](../adr/0316-collaborative-events-facts-and-participant-audiences.md)).

An Event and each of its Information bundles can independently be shared with current
participants, reached through the beings a player controls. Participation changes affect that
present access, without creating learning or permanent memory. Facts have no participants.

Groups can contain any being, including untracked NPCs. Player control and roster seats still
require Characters. Group knowledge follows direct current membership; it does not propagate
through nested groups. GMs and Authors can create an ordinary group from an Event's current
participants. The preview makes clear that the group's member list is readable by library
participants. The group is a snapshot, not a live alias for the Event's participants, and creating
it does not open the Event or its notes. Removing Character tracking preserves group membership;
deleting the Being removes it.

## Writing and Sessions

Prose in a [manuscript](writing.md) is read through its own entry's audience, like any text. An Edition's reviewers read that Edition and comment on its passages, seeing only the threads they started; reviewing gives no access to anything else.

People see the Sessions they GM or play in. A player can keep a note visible to its author and the Session's GMs, or share it with the Session's participants. A reusable Scene's notes stay separate from notes on one appearance of it, so another group using the same Scene never receives them. GMs prepare an outline and explicitly record what was played ([ADR 0317](../adr/0317-sessions-scenes-and-collaborative-planning.md)).
