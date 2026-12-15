"""Read-time resolution of "what can this user see" for Information rows -
ADR 0028's own named-but-deferred follow-up. Mirrors campaign_access.py's
precedent: a plain, directly-testable domain-rule module with no
HTTP-specific concerns, not folded into dependencies.py - kept a plain
function rather than a FastAPI dependency since, like can_access_campaign,
nothing here needs request-scoped caching beyond what each router already
does by resolving it once per request itself.

Deliberately campaign-independent for the knower_entity_id half only: a
Being has no single fixed campaign (roster reuse, ADR 0025/RFC 0002), and
Knowledge.knower_entity_id references the character/group entity directly
with no per-campaign qualifier - a character's knowledge holds regardless
of which campaign session is active, exactly like its inventory.

gm_reachable_entity_ids (RFC 0009/ADR 0035) is the opposite shape: GM
sight is per-campaign-grant, not tenant-wide - a CampaignGm row only ever
extends visibility to that one campaign's own reachable entities, unioned
across every campaign the caller GMs. Computed by reusing entity_access.
reachable_entity_ids (ADR 0032's shared ownership/containment walk, built
anticipating exactly this use) rooted at each GM'd campaign's own
CharacterPlayer roster, rather than reimplementing that traversal here.

The knower_player_id half is NOT campaign-independent in that same sense -
Player is UniqueConstraint(campaign_id, user_id): a user gets a fresh
Player row per campaign, on purpose, which is exactly why character_player
had to exist as its own separate roster-reuse mechanism. Unioning
player_ids across every campaign in the tenant here is a deliberate
widening this route's total lack of a campaign parameter forces, not
something structurally proven safe the way the character side is - see
ADR 0028's addendum. It can let a player-level fact meant for one campaign
surface while viewing an entity shared with an unrelated campaign in the
same tenant; accepted as a named, residual limitation.

Resolved via plain column-scoped select() statements against id columns
only, matching can_access_campaign's own idiom - never by loading
Player/Being/CharacterPlayer/GroupMember as ORM objects, since only their
ids are needed here.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from typing import Protocol

from sqlalchemy import ColumnElement, event, exists, false, or_, select, true, union_all
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import ORMExecuteState, Session

from lorenzo_api.campaign_access import (
    campaignless_holders_for,
    is_tenant_admin,
    is_tenant_orga,
    membership_role_of,
    unowned_entry_reach_for,
)
from lorenzo_api.entity_access import (
    containing_ancestors_ids,
    entity_id_among,
    group_ids_for_characters,
    reachable_entity_ids,
)
from lorenzo_api.models import (
    Calendar,
    CalendarObservance,
    CalendarPeriod,
    CampaignGm,
    Character,
    CharacterPlayer,
    Connection,
    EntityAudience,
    EventParticipant,
    Fact,
    Feature,
    GroupMember,
    Information,
    Item,
    Knowledge,
    Location,
    Map,
    MembershipRole,
    Player,
    Relationship,
    SocialWeb,
    StoryEvent,
    Tenant,
    TenantAdminCampaignOptOut,
    TenantKind,
)


@dataclass(frozen=True, slots=True)
class InformationVisibility:
    """What one user can see in one tenant, outside any specific campaign.
    Pure Python, no DB access - can_see is directly unit-testable against
    hand-built Information/Knowledge objects with no session at all.
    """

    is_orga: bool
    is_admin: bool
    player_ids: frozenset[uuid.UUID]
    knower_entity_ids: frozenset[uuid.UUID]
    gm_reachable_entity_ids: frozenset[uuid.UUID]
    # An Author (RFC 0040, ADR 0219) reads every note on the entries in their reach: all of a
    # repository (`author_sees_all`), the catalog items of a library (`author_entry_ids`).
    # Neither is an administrator's bypass, so what an Author reads never widens past it.
    author_sees_all: bool = False
    author_entry_ids: frozenset[uuid.UUID] = frozenset()

    hidden_entry_ids: frozenset[uuid.UUID] = frozenset()
    participant_event_ids: frozenset[uuid.UUID] = frozenset()
    manages_events: bool = False
    own_entry_ids: frozenset[uuid.UUID] = frozenset()
    event_fact_ids: frozenset[uuid.UUID] = frozenset()
    user_id: uuid.UUID | None = None
    session_entry_ids: frozenset[uuid.UUID] = frozenset()
    session_reader_ids: frozenset[uuid.UUID] = frozenset()
    # Whether the tenant hides any entry from everyone (ADR 0437): the gate then asks of every entry
    # whether the repository it came with hides it, and an administrator is not let past it.
    hides_entries: bool = False
    # The entries the audiences alone hide from this reader, that is `hidden_entry_ids` without
    # what only the repository an entry came with hides. None where the two are the same (a tenant
    # that hides nothing, and a hand-built visibility). What an entry gives the entries below it
    # reads through the first and not the second (ADR 0437): a hidden entry is not listed, searched
    # or opened, and its texts are still inherited.
    audience_hidden_entry_ids: frozenset[uuid.UUID] | None = None
    # The alternatives this reader can't read because they aren't used, and the Scenes told only as
    # them (ADR 0566): every slot whose work the reader may not write. Never for an administrator
    # or an Author, who may write every work, and so no bypass skips it.
    unused_alternative_ids: frozenset[uuid.UUID] = frozenset()

    def has_gm_sight(self, entity_id: uuid.UUID) -> bool:
        """GM-tier sight of an entry (RFC 0029 Br3, ADR 0548): a tenant administrator, or a GM whose
        campaigns reach it. Not a reason to read a hidden entry."""
        return self.can_see_entry(entity_id) and (
            self.is_admin or entity_id in self.gm_reachable_entity_ids
        )

    def can_see_entry(self, entity_id: uuid.UUID) -> bool:
        return entity_id not in self.hidden_entry_ids

    def is_hidden_by_source(self, entity_id: uuid.UUID) -> bool:
        """Whether the entry is hidden from this reader only because of the repository it came
        with, and so is not named to them but still gives what it holds to the entries below it."""
        return (
            self.audience_hidden_entry_ids is not None
            and entity_id in self.hidden_entry_ids
            and entity_id not in self.audience_hidden_entry_ids
        )

    @property
    def audience_hidden(self) -> frozenset[uuid.UUID]:
        """What the audiences hide from this reader. A restricted physical entry is hidden whole
        (ADR 0561): its contents with it, and its share of its containers' aggregates."""
        if self.audience_hidden_entry_ids is None:
            return self.hidden_entry_ids
        return self.audience_hidden_entry_ids

    def can_see(self, info: Information) -> bool:
        """info.knowledge_links must already be eager-loaded (raise_on_sql,
        ADR 0018). Reads only the plain knower_entity_id/knower_player_id
        FK columns off each Knowledge row, never the knower_entity/
        knower_player relationship objects - so no further eager-load
        chain is needed beyond selectinload(knowledge_links) itself.
        Several distinct Knowledge rows can legitimately share the same
        information_id (the "visible to a subset" case), so this checks
        all of them, not just the first.

        is_admin is the blanket bypass for *information*: a tenant OWNER
        or ORGA sees everything (ADR 0096 widened it from ORGA-only). It
        is deliberately a different flag from is_orga, which stays
        ORGA-only for ADR 0040's item-instance inventory tier - the two
        are separate decisions.

        gm_reachable_entity_ids is a second, differently-shaped bypass
        from is_admin (RFC 0009/ADR 0035): a set rather than a single bit,
        checked against info.entity_id directly - already a plain, always-
        loaded column, no eager-load chain needed for this check the way
        knowledge_links needs one.
        """
        if info.entity_id in self.hidden_entry_ids:
            return False
        return self._visible(info)

    def can_see_inherited(self, info: Information) -> bool:
        """`can_see` for a row an entry inherits from an ancestor (its descriptions and pictures,
        ADR 0111): the ancestor may be hidden by the repository it came with, which is a reason to
        leave it out of every list and not to withhold what it gives (ADR 0437). An audience that
        hides it still does. The reader is told the entry is not named (`is_hidden_by_source`)."""
        hidden = (
            self.hidden_entry_ids
            if self.audience_hidden_entry_ids is None
            else self.audience_hidden_entry_ids
        )
        if info.entity_id in hidden:
            return False
        return self._visible(info)

    def _visible(self, info: Information) -> bool:
        if info.shared_with_participants and info.entity_id in self.participant_event_ids:
            return True
        if info.entity_id in self.session_entry_ids and info.created_by == self.user_id:
            return True
        if info.entity_id in self.event_fact_ids and info.created_by == self.user_id:
            return True
        if self.is_admin or self.author_sees_all or info.is_public:
            return True
        if info.entity_id in self.gm_reachable_entity_ids:
            return True
        if info.entity_id in self.author_entry_ids:
            return True
        return any(
            link.knower_player_id in self.player_ids
            or link.knower_entity_id in self.knower_entity_ids
            for link in info.knowledge_links
        )


@dataclass(frozen=True, slots=True)
class ReadAsVisibility(InformationVisibility):
    """What a reader of a work gets, for someone who may write it (ADR 0569): the reader's own
    visibility, built by the same gate as when they sign in, and never more than the caller's.

    `ways` are the ways the reader reads a row: one of them must hold, and a way holds when each
    visibility in it reads the row. A player, a character and everyone read one way; a group
    reads what names it, or what every one of its members reads. `caller` is who asks. Its fields
    are those of the first way's first visibility, with the entries hidden from the reader."""

    ways: tuple[tuple[InformationVisibility, ...], ...] = ()
    caller: InformationVisibility | None = None

    def _visible(self, info: Information) -> bool:
        if self.caller is not None and not self.caller._visible(info):
            return False
        return any(all(v._visible(info) for v in way) for way in self.ways)


class InformationReader(Protocol):
    """What a read needs of the caller's sight: whether they may read one Information row.
    InformationVisibility is one; SeesEverything is the cheap one for a read whose rows are
    public or whose caller is an admin (resolve_information_reader, ADR 0285)."""

    def can_see(self, info: Information) -> bool: ...

    def can_see_inherited(self, info: Information) -> bool: ...

    def can_see_entry(self, entity_id: uuid.UUID) -> bool: ...

    def is_hidden_by_source(self, entity_id: uuid.UUID) -> bool: ...


@dataclass(frozen=True, slots=True)
class SeesEverything:
    """A reader of rows that nothing hides from them: an admin's, or any caller's of rows that
    are all public. It is not InformationVisibility's `is_admin=True`: it carries none of the sets
    (the GM's reach, the knowers) that a read of the inventory tier or an export uses."""

    def can_see_entry(self, entity_id: uuid.UUID) -> bool:
        return True

    def is_hidden_by_source(self, entity_id: uuid.UUID) -> bool:
        return False

    def can_see(self, info: Information) -> bool:
        return True

    def can_see_inherited(self, info: Information) -> bool:
        return True


SEES_EVERYTHING = SeesEverything()


def visible_information_clause(vis: InformationVisibility) -> ColumnElement[bool]:
    """The SQL form of InformationVisibility.can_see, for a WHERE over
    `information` - see ADR 0109. A paginated list has to filter before
    pagination (RFC 0029's BL10): filtering in Python afterwards returns
    short pages and leaks how many hidden rows exist.

    Built from the same resolved sets as can_see, in the same order; the
    two must stay one definition, which tests/test_information_list.py's
    parity test enforces over a fixed matrix of callers and rows.
    """
    if isinstance(vis, ReadAsVisibility):
        # No list reads as a reader (ADR 0569); should one, it gets only what is public.
        return Information.is_public.is_(True) & ~entity_id_among(
            Information.entity_id, vis.hidden_entry_ids
        )
    if vis.is_admin or vis.author_sees_all:
        if not vis.hides_entries:
            return true()
        from lorenzo_api.entry_visibility import visible_entry_clause

        return visible_entry_clause(vis, Information.entity_id)
    knower_matches = []
    if vis.player_ids:
        knower_matches.append(Knowledge.knower_player_id.in_(vis.player_ids))
    if vis.knower_entity_ids:
        knower_matches.append(Knowledge.knower_entity_id.in_(vis.knower_entity_ids))
    clauses: list[ColumnElement[bool]] = [Information.is_public.is_(True)]
    if vis.user_id is not None and vis.session_entry_ids:
        clauses.append(
            (Information.created_by == vis.user_id)
            & entity_id_among(Information.entity_id, vis.session_entry_ids)
        )
    if vis.participant_event_ids:
        clauses.append(
            Information.shared_with_participants.is_(True)
            & entity_id_among(Information.entity_id, vis.participant_event_ids)
        )
    if vis.user_id is not None and vis.event_fact_ids:
        clauses.append(
            (Information.created_by == vis.user_id)
            & entity_id_among(Information.entity_id, vis.event_fact_ids)
        )
    if vis.gm_reachable_entity_ids:
        clauses.append(entity_id_among(Information.entity_id, vis.gm_reachable_entity_ids))
    if vis.author_entry_ids:
        clauses.append(entity_id_among(Information.entity_id, vis.author_entry_ids))
    if knower_matches:
        clauses.append(
            exists().where(Knowledge.information_id == Information.id, or_(*knower_matches))
        )
    from lorenzo_api.entry_visibility import visible_entry_clause

    return or_(false(), *clauses) & visible_entry_clause(vis, Information.entity_id)


async def _administrative_tier(
    session: AsyncSession, *, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> tuple[bool, bool]:
    """`(is_orga, is_admin)`: the tenant-wide Membership tiers (ADR 0096, ADR 0040), both
    suppressed by any active TenantAdminCampaignOptOut row in the tenant."""
    is_orga = await is_tenant_orga(session, tenant_id=tenant_id, user_id=user_id)
    is_admin = await is_tenant_admin(session, tenant_id=tenant_id, user_id=user_id)
    if is_orga or is_admin:
        has_opt_out = (
            await session.execute(
                select(TenantAdminCampaignOptOut.campaign_id)
                .where(
                    TenantAdminCampaignOptOut.tenant_id == tenant_id,
                    TenantAdminCampaignOptOut.user_id == user_id,
                )
                .limit(1)
            )
        ).first() is not None
        is_orga = is_orga and not has_opt_out
        is_admin = is_admin and not has_opt_out
    return is_orga, is_admin


async def resolve_information_reader(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    information: Iterable[Information],
    entry_ids: Iterable[uuid.UUID] = (),
) -> InformationReader:
    """Who may read these Information rows, resolved with as little as `can_see` needs (ADR
    0285): for a read that asks nothing of the caller but `can_see` over the rows it has loaded.

    Nothing is resolved when every row is public (`can_see` is true of a public row for anyone),
    and for a caller who is an admin (`can_see` is true of every row for them) only their tier is.
    Anyone else, with a row that is not public among them, gets the full
    resolve_information_visibility. A read that also uses the sets it resolves (the GM's reach,
    for the inventory tier of item instances, ADR 0040) asks for that one instead.

    The rows are those whose `can_see` the caller will ask: an item's own and its ancestors'.
    """
    reading_as: ReadAsVisibility | None = session.info.get(_READ_AS, {}).get((user_id, tenant_id))
    if reading_as is not None:
        return reading_as
    rows = list(information)
    ids = set(entry_ids) | {row.entity_id for row in rows}
    if not ids:
        return SEES_EVERYTHING
    # One statement answers both questions: is one of the rows gated by an audience, and does the
    # tenant hide entries (ADR 0437), which lets nobody past the gate, so nothing is skipped.
    gate_row = (
        await session.execute(
            select(
                exists().where(
                    EntityAudience.entity_id.in_(ids),
                    EntityAudience.tenant_id == tenant_id,
                    EntityAudience.is_public.is_(False),
                ),
                select(Tenant.hides_entries).where(Tenant.id == tenant_id).scalar_subquery(),
            )
        )
    ).one()
    hiding = bool(gate_row[1])
    gated = hiding or bool(gate_row[0])
    if not gated and all(row.is_public for row in rows):
        return SEES_EVERYTHING
    tier = await _administrative_tier(session, user_id=user_id, tenant_id=tenant_id)
    if tier[1] and not hiding:
        return SEES_EVERYTHING
    return await resolve_information_visibility(
        session, user_id=user_id, tenant_id=tenant_id, tier=tier
    )


_MEMO = "information_visibility"
# The reader a request reads as (ADR 0569), for the caller it was installed for. Kept apart from
# the memo, which a write forgets: a read as someone writes nothing, and nothing forgets it.
_READ_AS = "information_visibility_read_as"


def read_as(
    session: AsyncSession, *, user_id: uuid.UUID, tenant_id: uuid.UUID, vis: ReadAsVisibility
) -> None:
    """Every read in this request asks the gate for `user_id` and gets `vis` instead."""
    session.info.setdefault(_READ_AS, {})[(user_id, tenant_id)] = vis
    session.info.setdefault("audience_hidden", {})[(tenant_id, user_id)] = vis.audience_hidden


def _forget(session: Session, *_: object) -> None:
    session.info.pop(_MEMO, None)


def _forget_on_write(state: ORMExecuteState) -> None:
    if not state.is_select:
        _forget(state.session)


# What a user sees is worked out once per request (ADR 0556): kept on the request's session and
# forgotten as soon as the session writes anything, so a read after a write sees the write.
for _name in ("after_flush", "after_commit", "after_rollback", "after_soft_rollback"):
    event.listen(Session, _name, _forget)
event.listen(Session, "do_orm_execute", _forget_on_write)


async def resolve_information_visibility(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    tier: tuple[bool, bool] | None = None,
) -> InformationVisibility:
    """`_resolve_information_visibility`, once per session for each user, library and tier until
    the session writes (ADR 0556)."""
    reading_as: ReadAsVisibility | None = session.info.get(_READ_AS, {}).get((user_id, tenant_id))
    if reading_as is not None:
        return reading_as
    memo: dict[object, InformationVisibility] = session.info.setdefault(_MEMO, {})
    key = (user_id, tenant_id, tier)
    found = memo.get(key)
    if found is None:
        found = await _resolve_information_visibility(
            session, user_id=user_id, tenant_id=tenant_id, tier=tier
        )
        session.info.setdefault(_MEMO, {})[key] = found
    return found


async def _resolve_information_visibility(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    tier: tuple[bool, bool] | None = None,
    as_reader: bool = False,
) -> InformationVisibility:
    """Three short-circuiting queries: every Player row this user holds in
    this tenant (Player.tenant_id is denormalized - ADR 0024 - so this
    skips a join through campaign); every character (Being.entity_id) one
    of those players controls (CharacterPlayer's roster-reuse join, ADR
    0025); every group one of those characters belongs to (GroupMember,
    ADR 0028 - one level only, the schema's bipartite shape forecloses
    multi-hop cycles, so no recursion is needed). Each step is skipped
    once its input set is empty, mirroring can_access_campaign's own
    short-circuiting order.

    is_admin (OWNER or ORGA, ADR 0096) and is_orga (ORGA only, ADR 0040's
    inventory tier) are both suppressed if the user has any active
    TenantAdminCampaignOptOut row anywhere in this tenant - coarser than
    that row's own per-campaign shape, forced by this route having no
    campaign parameter to check against; see the module docstring and ADR
    0028's addendum. is_admin governs information visibility; is_orga
    stays ORGA-only for item-instance ownership narrowing, a separate
    decision (ADR 0040) - see campaign_access.can_access_campaign's own
    docstring for why campaign reachability and information visibility
    are different questions.

    gm_reachable_entity_ids (RFC 0009/ADR 0035): every CampaignGm row the
    caller holds in this tenant, resolved to that campaign's own
    CharacterPlayer roster (via Player.campaign_id, the same join
    character_ids above already does per-player), unioned across every
    campaign GM'd, widened to also include every entity that transitively
    contains one of those characters (entity_access.containing_ancestors_ids
    - the room a PC is standing in, and so on up the containment chain,
    ADR 0046), then walked once through entity_access.reachable_entity_ids -
    not once per campaign, since that walk's own root set already accepts a
    union of roots and produces the same result either way. The roots also
    include every being and group in no campaign this GM has standing over
    (campaign_access.campaignless_holders_for, ADR 0152): all of them when the
    tenant shares them with its GMs, else those authored by the caller or a
    co-GM. And the set takes in every other entry no campaign owns, of any
    kind (campaign_access.unowned_entry_reach_for, ADR 0200: a catalog item a
    copy brought), the same way, minus whatever any campaign owns - so a GM
    gains nothing about another campaign's characters. Tenant OWNER is
    still not folded into this GM-reachable set - it does not need to be:
    as of ADR 0096 an OWNER already bypasses everything through is_admin
    (until they opt out, in which case they see what any non-admin sees).
    """
    player_ids: set[uuid.UUID] = set(
        (
            await session.execute(
                select(Player.id).where(Player.user_id == user_id, Player.tenant_id == tenant_id)
            )
        )
        .scalars()
        .all()
    )

    character_ids: set[uuid.UUID] = set()
    if player_ids:
        character_ids = set(
            (
                await session.execute(
                    select(CharacterPlayer.character_entity_id).where(
                        CharacterPlayer.player_id.in_(player_ids),
                        CharacterPlayer.tenant_id == tenant_id,
                    )
                )
            )
            .scalars()
            .all()
        )

    group_ids: set[uuid.UUID] = set()
    if character_ids:
        group_ids = set(
            (
                await session.execute(
                    select(GroupMember.group_entity_id).where(
                        GroupMember.character_entity_id.in_(character_ids),
                        GroupMember.tenant_id == tenant_id,
                    )
                )
            )
            .scalars()
            .all()
        )

    is_orga, is_admin = (
        tier
        if tier is not None
        else await _administrative_tier(session, user_id=user_id, tenant_id=tenant_id)
    )

    gm_campaign_ids: set[uuid.UUID] = set(
        (
            await session.execute(
                select(CampaignGm.campaign_id).where(
                    CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
                )
            )
        )
        .scalars()
        .all()
    )

    gm_character_ids: set[uuid.UUID] = set()
    if gm_campaign_ids:
        gm_character_ids = set(
            (
                await session.execute(
                    select(CharacterPlayer.character_entity_id)
                    .join(Player, Player.id == CharacterPlayer.player_id)
                    .where(
                        Player.campaign_id.in_(gm_campaign_ids),
                        Player.tenant_id == tenant_id,
                    )
                )
            )
            .scalars()
            .all()
        )

    gm_root_ids: frozenset[uuid.UUID] = frozenset()
    if gm_character_ids:
        # ADR 0046: rooted not just at the campaign's own characters (what
        # they own/carry, downward only) but also at every entity that
        # transitively contains one of them (the room a PC is standing in,
        # the building that room is in, ...) - reachable_entity_ids' own
        # existing downward walk from those extra roots then naturally
        # pulls in the room itself and everything else in it. And at every
        # group one of them belongs to, so the party's own things are in
        # reach too (ADR 0124).
        gm_root_ids = (
            frozenset(gm_character_ids)
            | await containing_ancestors_ids(
                session, entity_ids=frozenset(gm_character_ids), tenant_id=tenant_id
            )
            | await group_ids_for_characters(
                session, character_ids=frozenset(gm_character_ids), tenant_id=tenant_id
            )
        )
    # ADR 0152: and at every being or group in no campaign this GM has standing
    # over - all of them when the tenant shares them, else the ones their
    # co-GMs authored - so they and what they hold are in reach wherever they
    # stand. Nothing is added for a caller who is not a GM.
    gm_root_ids |= await campaignless_holders_for(session, user_id=user_id, tenant_id=tenant_id)
    gm_reachable_ids: frozenset[uuid.UUID] = frozenset()
    if gm_root_ids:
        gm_reachable_ids = await reachable_entity_ids(
            session, root_entity_ids=gm_root_ids, tenant_id=tenant_id
        )
    # ADR 0200: and every other entry no campaign owns, minus what a campaign owns,
    # so a copy's GM-only text is read by the library's GMs and nothing of another
    # campaign's characters is.
    if gm_campaign_ids:
        gm_reachable_ids |= await unowned_entry_reach_for(
            session, user_id=user_id, tenant_id=tenant_id
        )

    author_sees_all = False
    author_entry_ids: frozenset[uuid.UUID] = frozenset()
    # Read as a reader (ADR 0569), an account never has an Author's tier.
    is_author = (
        not as_reader
        and await membership_role_of(session, tenant_id=tenant_id, user_id=user_id)
        is MembershipRole.AUTHOR
    )
    if is_author:
        tenant = await session.get(Tenant, tenant_id)
        if tenant is not None and tenant.kind is TenantKind.REPOSITORY:
            author_sees_all = True
        else:
            author_entry_ids = frozenset(
                (
                    await session.execute(
                        union_all(
                            select(Item.entity_id).where(Item.tenant_id == tenant_id),
                            select(Fact.entity_id).where(Fact.tenant_id == tenant_id),
                            select(Feature.entity_id).where(Feature.tenant_id == tenant_id),
                            select(Location.entity_id).where(Location.tenant_id == tenant_id),
                            select(Map.entity_id).where(Map.tenant_id == tenant_id),
                            select(Connection.entity_id).where(Connection.tenant_id == tenant_id),
                            select(Relationship.entity_id).where(
                                Relationship.tenant_id == tenant_id
                            ),
                            select(SocialWeb.entity_id).where(SocialWeb.tenant_id == tenant_id),
                            select(Calendar.entity_id).where(Calendar.tenant_id == tenant_id),
                            select(CalendarObservance.entity_id).where(
                                CalendarObservance.tenant_id == tenant_id
                            ),
                            select(CalendarPeriod.entity_id).where(
                                CalendarPeriod.tenant_id == tenant_id
                            ),
                            select(StoryEvent.entity_id).where(StoryEvent.tenant_id == tenant_id),
                        )
                    )
                )
                .scalars()
                .all()
            )

    from lorenzo_api.event_fact_access import manages_events
    from lorenzo_api.models import Entity

    event_fact_ids = frozenset(
        await session.scalars(
            union_all(
                select(Fact.entity_id).where(Fact.tenant_id == tenant_id),
                select(StoryEvent.entity_id).where(StoryEvent.tenant_id == tenant_id),
            )
        )
    )
    own_entry_ids = (
        frozenset(
            await session.scalars(
                select(Entity.id).where(
                    Entity.tenant_id == tenant_id,
                    Entity.created_by == user_id,
                    Entity.id.in_(event_fact_ids),
                )
            )
        )
        if event_fact_ids
        else frozenset()
    )
    # A player's own characters are theirs to see whoever else may not (ADR 0529): the ones they
    # pilot and the ones they own.
    owned = (
        frozenset(
            await session.scalars(
                select(Character.entity_id).where(
                    Character.tenant_id == tenant_id, Character.owner_player_id.in_(player_ids)
                )
            )
        )
        if player_ids
        else frozenset()
    )
    own_entry_ids = own_entry_ids | frozenset(character_ids) | owned
    event_manager = await manages_events(session, tenant_id=tenant_id, user_id=user_id)
    if event_manager:
        from lorenzo_api.models import Being, Clock, ItemInstance

        # Facts, Events, Clocks and Locations are authored world content in the library GMs'
        # reach (ADR 0330). What a Location is part of, and what is at it, never widens this set.
        # On an entry that is also a being or an item, these markers add nothing: it keeps only
        # the reach its physical side gives (ADR 0562).
        world = union_all(
            select(Fact.entity_id).where(Fact.tenant_id == tenant_id),
            select(StoryEvent.entity_id).where(StoryEvent.tenant_id == tenant_id),
            select(Clock.entity_id).where(Clock.tenant_id == tenant_id),
            select(Location.entity_id).where(Location.tenant_id == tenant_id),
            select(Map.entity_id).where(Map.tenant_id == tenant_id),
            select(Connection.entity_id).where(Connection.tenant_id == tenant_id),
            select(Relationship.entity_id).where(Relationship.tenant_id == tenant_id),
            select(SocialWeb.entity_id).where(SocialWeb.tenant_id == tenant_id),
        ).subquery()
        physical = union_all(
            select(Being.entity_id).where(Being.tenant_id == tenant_id),
            select(Item.entity_id).where(Item.tenant_id == tenant_id),
            select(ItemInstance.entity_id).where(ItemInstance.tenant_id == tenant_id),
        )
        gm_reachable_ids |= frozenset(
            await session.scalars(
                select(world.c.entity_id).where(world.c.entity_id.not_in(physical))
            )
        )
    participant_event_ids = (
        frozenset(
            await session.scalars(
                select(EventParticipant.event_entity_id).where(
                    EventParticipant.tenant_id == tenant_id,
                    EventParticipant.being_entity_id.in_(character_ids),
                )
            )
        )
        if character_ids
        else frozenset()
    )
    from lorenzo_api.models import (
        Book,
        Carrier,
        Chapter,
        Edition,
        Scene,
        SceneAppearance,
        SceneTelling,
        WritingBiography,
    )
    from lorenzo_api.session_access import session_scope

    scope = await session_scope(session, tenant_id, user_id)
    gm_reachable_ids = (gm_reachable_ids - scope.entries) | scope.managers
    author_entry_ids -= scope.entries
    if author_sees_all or is_author:
        author_entry_ids |= frozenset(
            await session.scalars(select(Scene.entity_id).where(Scene.tenant_id == tenant_id))
        )
        # A scene appearance without a Session, as a Scene (ADR 0563).
        author_entry_ids |= frozenset(
            await session.scalars(
                select(SceneAppearance.entity_id).where(
                    SceneAppearance.tenant_id == tenant_id,
                    SceneAppearance.session_entity_id.is_(None),
                )
            )
        )
    if author_sees_all or is_author:
        for model in (Book, Carrier, Chapter, Edition, SceneTelling, WritingBiography):
            author_entry_ids |= frozenset(
                await session.scalars(select(model.entity_id).where(model.tenant_id == tenant_id))
            )
    if author_entry_ids and not author_sees_all:
        # An Author's reach follows the strictest kind (ADR 0562): an entry that is also a being,
        # a character, an instance, a session or an appearance is not theirs in a library.
        # A Writing biography is a being by construction (ADR 0342), so being one alone keeps it
        # in reach; a biography that is also a character does not.
        from lorenzo_api.models import (
            Being,
            FeatureInstance,
            ItemInstance,
            SceneAppearance,
            StorySession,
        )

        author_entry_ids -= frozenset(
            await session.scalars(
                union_all(
                    select(Being.entity_id).where(
                        Being.tenant_id == tenant_id,
                        Being.entity_id.not_in(
                            select(WritingBiography.entity_id).where(
                                WritingBiography.tenant_id == tenant_id
                            )
                        ),
                    ),
                    *(
                        select(model.entity_id).where(model.tenant_id == tenant_id)
                        for model in (
                            Character,
                            ItemInstance,
                            FeatureInstance,
                            StorySession,
                        )
                    ),
                    # One without a Session is content, reached as a Scene is (ADR 0563).
                    select(SceneAppearance.entity_id).where(
                        SceneAppearance.tenant_id == tenant_id,
                        SceneAppearance.session_entity_id.is_not(None),
                    ),
                )
            )
        )
    vis = InformationVisibility(
        session_entry_ids=scope.entries,
        session_reader_ids=scope.readers,
        is_orga=is_orga,
        is_admin=is_admin,
        player_ids=frozenset(player_ids),
        knower_entity_ids=frozenset(character_ids | group_ids),
        gm_reachable_entity_ids=gm_reachable_ids,
        author_sees_all=author_sees_all,
        author_entry_ids=author_entry_ids,
        manages_events=event_manager,
        participant_event_ids=participant_event_ids,
        own_entry_ids=own_entry_ids,
        event_fact_ids=event_fact_ids,
        user_id=user_id,
    )
    vis = await _gated(session, tenant_id, vis, user_id)
    # What a contents formula leaves out for this reader (ADR 0561), kept for the reads below it
    # in the same request, so an aggregate costs no second resolution.
    session.info.setdefault("audience_hidden", {})[(tenant_id, user_id)] = vis.audience_hidden
    return vis


async def _gated(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    vis: InformationVisibility,
    user_id: uuid.UUID | None,
) -> InformationVisibility:
    """`vis` with the entries hidden from it: what the audiences hide, what the repository an
    entry came with hides (ADR 0437), and the alternatives that aren't used (ADR 0566) unless
    `user_id` may write their work."""
    from sqlalchemy.orm import aliased

    from lorenzo_api.entry_visibility import (
        hidden_by_source_ids,
        hides_entries,
        visible_entry_clause,
    )

    hides = await hides_entries(session, tenant_id)
    if hides:
        vis = replace(vis, hides_entries=True)
    from lorenzo_api.manuscript_alternatives import unused_alternatives

    unused = await unused_alternatives(session, tenant_id=tenant_id, user_id=user_id)
    if unused:
        vis = replace(vis, unused_alternative_ids=unused)
    gates = aliased(EntityAudience)
    hidden: frozenset[uuid.UUID] = frozenset()
    audience_hidden: frozenset[uuid.UUID] | None = None
    if hides or not (vis.is_admin or vis.author_sees_all):
        hidden = frozenset(
            await session.scalars(
                select(gates.entity_id).where(
                    gates.tenant_id == tenant_id,
                    ~visible_entry_clause(vis, gates.entity_id),
                )
            )
        )
    if hides:
        # What the repository an entry came with hides is hidden from everyone, and the ties that
        # reach a hidden end are hidden with it (ADR 0437; ADR 0399 for a relationship). What the
        # audiences alone hide is kept apart: an inherited text is withheld for that and not for
        # this. The audiences' share is the gate asked as it is for a tenant that hides nothing.
        audience_only = replace(vis, hides_entries=False)
        if audience_only.is_admin or audience_only.author_sees_all:
            audience_hidden = frozenset()
        else:
            audience_hidden = frozenset(
                await session.scalars(
                    select(gates.entity_id).where(
                        gates.tenant_id == tenant_id,
                        ~visible_entry_clause(audience_only, gates.entity_id),
                    )
                )
            )
        hidden |= await hidden_by_source_ids(session, tenant_id)
    hidden |= unused
    if audience_hidden is not None:
        audience_hidden |= unused
    return replace(vis, hidden_entry_ids=hidden, audience_hidden_entry_ids=audience_hidden)


async def reader_visibility(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    player_ids: frozenset[uuid.UUID] = frozenset(),
    knower_entity_ids: frozenset[uuid.UUID] = frozenset(),
    own_entry_ids: frozenset[uuid.UUID] = frozenset(),
) -> InformationVisibility:
    """What a reader without an account in this read gets (ADR 0569): a player's row, a
    character, a group, or everyone with none of these. What is public, and what names one of
    them, through the same gate as an account's. No tier, no GM's reach, no Author's."""
    vis = InformationVisibility(
        is_orga=False,
        is_admin=False,
        player_ids=player_ids,
        knower_entity_ids=knower_entity_ids,
        gm_reachable_entity_ids=frozenset(),
        own_entry_ids=own_entry_ids,
    )
    return await _gated(session, tenant_id, vis, None)


async def account_reader_visibility(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> InformationVisibility:
    """What a player's account reads when it signs in (ADR 0569), without an administrator's
    tier or an Author's, whatever the account holds."""
    return await _resolve_information_visibility(
        session, user_id=user_id, tenant_id=tenant_id, tier=(False, False), as_reader=True
    )


def reading_as(
    ways: tuple[tuple[InformationVisibility, ...], ...], caller: InformationVisibility
) -> ReadAsVisibility:
    """The reader who reads one of `ways`, never more than `caller` reads (ADR 0569)."""
    from dataclasses import fields

    def hidden_by(
        pick: Callable[[InformationVisibility], frozenset[uuid.UUID]],
    ) -> frozenset[uuid.UUID]:
        hidden = frozenset.intersection(
            *(frozenset().union(*(pick(v) for v in way)) for way in ways)
        )
        return hidden | pick(caller)

    first = ways[0][0]
    return ReadAsVisibility(
        **{f.name: getattr(first, f.name) for f in fields(InformationVisibility)}
        | {
            "hidden_entry_ids": hidden_by(lambda v: v.hidden_entry_ids),
            "audience_hidden_entry_ids": hidden_by(lambda v: v.audience_hidden),
        },
        ways=ways,
        caller=caller,
    )
