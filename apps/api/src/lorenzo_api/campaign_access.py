"""RFC 0002's campaign access rule, as a plain, directly-testable helper -
see ADR 0026. Wrapped by the get_campaign_context dependency in
dependencies.py. Lives outside dependencies.py on purpose - this is a
domain-access-rule predicate with no HTTP-specific concerns, kept here rather
than duplicated there.
"""

import uuid
from collections.abc import Iterable
from typing import Any

from sqlalchemy import ColumnElement, exists, func, literal, or_, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.db import hold
from lorenzo_api.entity_access import (
    containing_ancestors_ids,
    controlled_character_entity_ids,
    group_ids_for_characters,
    reachable_entity_ids,
)
from lorenzo_api.models import (
    Being,
    Campaign,
    CampaignGm,
    CharacterPlayer,
    Entity,
    GroupMember,
    Item,
    Membership,
    MembershipRole,
    Player,
    Tenant,
    TenantAdminCampaignOptOut,
    TenantKind,
)


async def membership_of(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> Membership | None:
    """The user's Membership of the tenant, kept for the rest of the request: its dependencies and
    each access check ask for it, and used to ask the database each time (ADR 0285)."""
    membership = await session.get(Membership, (tenant_id, user_id))
    hold(session, membership)
    return membership


async def is_tenant_orga(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Whether a user holds the tenant-wide ORGA role specifically - RFC
    0002/ADR 0022. Split out since `information_visibility.py` needs the
    identical check but has no single campaign_id to test an opt-out
    against (unlike `can_access_campaign` below) - see that module's own
    docstring for why it handles the opt-out side differently instead of
    sharing that part too. Deliberately narrower than `is_tenant_admin`
    below: information *visibility* stays ORGA-only per RFC 0009's
    "administrative access != automatic character/GM knowledge" principle,
    even though campaign *reachability* now admits OWNER too.
    """
    membership = await membership_of(session, tenant_id=tenant_id, user_id=user_id)
    return membership is not None and membership.role is MembershipRole.ORGA


async def is_tenant_admin(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Whether a user holds either tenant-wide role (OWNER or ORGA) - ADR
    0030/RFC 0003. Widens `can_access_campaign`'s blanket-bypass branch
    from ORGA-only to both; see that function's own docstring for why this
    doesn't widen information visibility too.
    """
    membership = await membership_of(session, tenant_id=tenant_id, user_id=user_id)
    return membership is not None and membership.role in (MembershipRole.OWNER, MembershipRole.ORGA)


async def is_tenant_owner(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Whether a user holds the tenant-wide OWNER role - what managing
    memberships (ADR 0036) and a repository's grants and publishing (ADR
    0118) require."""
    membership = await membership_of(session, tenant_id=tenant_id, user_id=user_id)
    return membership is not None and membership.role is MembershipRole.OWNER


async def membership_role_of(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> MembershipRole | None:
    """The role a user holds in a tenant, or None without a membership."""
    membership = await membership_of(session, tenant_id=tenant_id, user_id=user_id)
    return membership.role if membership is not None else None


async def is_tenant_author(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Whether a user may edit the content of a tenant: an OWNER, an ORGA or an AUTHOR
    (RFC 0040, ADR 0219). `is_tenant_admin` is the narrower predicate, and still the one
    that decides who runs a tenant: an AUTHOR is not an administrator anywhere it is used.
    """
    role = await membership_role_of(session, tenant_id=tenant_id, user_id=user_id)
    return role in (MembershipRole.OWNER, MembershipRole.ORGA, MembershipRole.AUTHOR)


async def entry_in_author_reach(
    session: AsyncSession, *, tenant_id: uuid.UUID, entity_id: uuid.UUID
) -> bool:
    """Whether an Author's role reaches this entry (ADR 0219): every entry of a repository,
    which has no campaigns, players or owners of entries; in a library, the catalog, the
    entries that are items. Beings, item instances and what a campaign owns stay with the
    library's administrators and GMs. On an entry with several kinds the strictest decides
    (ADR 0562): an item that is also a being is not an Author's. One statement for all kinds.
    """
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        return False
    if tenant.kind is TenantKind.REPOSITORY:
        return (
            await session.scalar(
                select(Entity.id).where(Entity.id == entity_id, Entity.tenant_id == tenant_id)
            )
            is not None
        )
    from lorenzo_api.models import (
        Book,
        Calendar,
        CalendarObservance,
        CalendarPeriod,
        Carrier,
        Chapter,
        Character,
        Clock,
        Connection,
        Edition,
        Fact,
        Feature,
        FeatureInstance,
        ItemInstance,
        Location,
        Map,
        Relationship,
        Scene,
        SceneAppearance,
        SceneTelling,
        SocialWeb,
        StoryEvent,
        StorySession,
        WritingBiography,
    )

    reachable = (
        Item,
        Fact,
        Feature,
        Calendar,
        Clock,
        Location,
        Map,
        Connection,
        Relationship,
        SocialWeb,
        CalendarPeriod,
        StoryEvent,
        CalendarObservance,
        Scene,
        Book,
        Carrier,
        Chapter,
        SceneTelling,
        WritingBiography,
        Edition,
    )
    # The kinds an Author does not reach in a library: an entry with any of them is not theirs,
    # whatever else it is (ADR 0562, the strictest kind decides).
    # A scene appearance is the one or the other by its Session (ADR 0563): without one it is
    # content and reached as a Scene is, in one it is play.
    # A Writing biography is a being by construction (ADR 0342): being one does not put it out of
    # reach, only another strict kind beside it does.
    biography = await session.get(WritingBiography, entity_id) is not None
    beyond = tuple(
        model
        for model in (Being, Character, ItemInstance, FeatureInstance, StorySession)
        if not (biography and model is Being)
    )
    kinds: list[tuple[bool, Any]] = [(True, model) for model in reachable] + [
        (False, model) for model in beyond
    ]
    reached = (
        await session.scalars(
            union_all(
                *(
                    select(literal(flag).label("reached")).where(
                        model.entity_id == entity_id, model.tenant_id == tenant_id
                    )
                    for flag, model in kinds
                ),
                select((SceneAppearance.session_entity_id.is_(None)).label("reached")).where(
                    SceneAppearance.entity_id == entity_id,
                    SceneAppearance.tenant_id == tenant_id,
                ),
            )
        )
    ).all()
    return bool(reached) and all(reached)


async def can_author_entry(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID, entity_id: uuid.UUID
) -> bool:
    """Whether the caller may write to an entry nobody owns because they author content here:
    a member who may edit (`is_tenant_author`) and an entry in an Author's reach. What the
    unowned-entity fallbacks of entities.py, entity_stats.py and item_instances.py accept
    next to `can_manage_any_campaign_in_tenant`, which keeps its meaning (an administrator,
    or someone holding a GM grant).
    """
    if not await is_tenant_author(session, tenant_id=tenant_id, user_id=user_id):
        return False
    return await entry_in_author_reach(session, tenant_id=tenant_id, entity_id=entity_id)


async def is_tenant_participant(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID
) -> bool:
    """Whether a user has *any* relationship to a tenant at all - a
    Membership row (any role), a Player row, or a CampaignGm row, anywhere
    in it (ADR 0030/RFC 0003). Gates `GET /tenants/{id}/campaigns`: an
    ordinary participant should be able to browse the tenant's campaign
    catalog even with zero tenant-wide Membership rows, which ADR 0022
    already established as a legitimate, non-error state. Same
    three-short-circuiting-existence-checks shape as `can_access_campaign`,
    just tenant-wide rather than scoped to one campaign.
    """
    if await membership_of(session, tenant_id=tenant_id, user_id=user_id) is not None:
        return True

    player_stmt = select(Player.id).where(Player.user_id == user_id, Player.tenant_id == tenant_id)
    if (await session.execute(player_stmt)).first() is not None:
        return True

    gm_stmt = select(CampaignGm.campaign_id).where(
        CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
    )
    return (await session.execute(gm_stmt)).first() is not None


async def is_tenant_gm(session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    """Whether a user holds a CampaignGm row anywhere in the tenant: what makes
    someone a GM for the reads that are open to GMs with no membership (ADR
    0152, ADR 0173), whatever else they are.
    """
    gm_stmt = select(CampaignGm.campaign_id).where(
        CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
    )
    return (await session.execute(gm_stmt.limit(1))).first() is not None


async def can_access_campaign(
    session: AsyncSession, *, user_id: uuid.UUID, campaign_id: uuid.UUID, tenant_id: uuid.UUID
) -> bool:
    """RFC 0002's access rule, checked in the exact order it states them -
    a player row, a campaign_gm row, or a tenant admin without an opt-out.
    Short-circuits: the common case (an ordinary player) resolves after
    just the first query.

    Bypass revised from ORGA-only to `is_tenant_admin` (OWNER or ORGA) by
    ADR 0030/RFC 0003 - deliberately narrower in effect than it sounds:
    this only widens campaign *reachability* (can this user GET this
    campaign at all), not information *visibility* (which secrets they see
    once inside it, still gated by `is_tenant_orga` alone in
    information_visibility.py). An OWNER can now reach a campaign's
    metadata/roster the same way an ORGA already could; they still see no
    more of its GM-only secrets than a plain participant would.

    The opt-out mechanism (TenantAdminCampaignOptOut, renamed from
    OrgaCampaignOptOut) widens symmetrically - it now applies to whichever
    of OWNER/ORGA the caller holds, not just ORGA.
    """
    player_stmt = select(Player.id).where(
        Player.user_id == user_id, Player.campaign_id == campaign_id
    )
    if (await session.execute(player_stmt)).first() is not None:
        return True

    if await session.get(CampaignGm, (tenant_id, user_id, campaign_id)) is not None:
        return True

    if not await is_tenant_admin(session, tenant_id=tenant_id, user_id=user_id):
        return False

    opted_out = await session.get(TenantAdminCampaignOptOut, (tenant_id, user_id, campaign_id))
    return opted_out is None


async def can_manage_campaign(
    session: AsyncSession, *, user_id: uuid.UUID, campaign_id: uuid.UUID, tenant_id: uuid.UUID
) -> bool:
    """A CampaignGm row, OR tenant-wide OWNER/ORGA - regardless of any
    TenantAdminCampaignOptOut for this campaign (RFC 0006). Deliberately
    does not reuse can_access_campaign wholesale: that predicate is about
    *play* visibility (a tenant admin's opt-out exists so they can play an
    ordinary character without their admin access bleeding in), while
    administrative capability over the campaign as an object is a
    different axis, tied to who can administer the tenant at all (ADR
    0010: "ownership transfer is just changing which membership row has
    role=owner") - an opt-out shouldn't strip that. A plain player is
    never a manager. Pulled forward into this ADR (0032) rather than
    waiting for campaign CRUD's own ADR (0034), since RFC 0005's
    item-instance authorization needs it too - both RFCs consume this one
    predicate, neither owns it exclusively.
    """
    if await session.get(CampaignGm, (tenant_id, user_id, campaign_id)) is not None:
        return True
    return await is_tenant_admin(session, tenant_id=tenant_id, user_id=user_id)


async def can_manage_any_campaign_in_tenant(
    session: AsyncSession, *, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> bool:
    """Whether the caller can_manage_campaign on *at least one* campaign in
    this tenant - RFC 0005's fallback for ownerless item-instance creation
    (no character to resolve a specific campaign from). Narrower than
    is_tenant_participant: a plain player with no GM standing anywhere
    doesn't qualify just by being a tenant member, matching RFC 0005's own
    "populating the world with unclaimed items reads closer to authoring
    than to ordinary play" reasoning.
    """
    if await is_tenant_admin(session, tenant_id=tenant_id, user_id=user_id):
        return True
    gm_stmt = (
        select(CampaignGm.campaign_id)
        .where(CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id)
        .limit(1)
    )
    return (await session.execute(gm_stmt)).first() is not None


async def campaign_ids_for_character(
    session: AsyncSession, *, character_entity_id: uuid.UUID, tenant_id: uuid.UUID
) -> frozenset[uuid.UUID]:
    """Every campaign a character is currently rostered into, via its
    CharacterPlayer -> Player -> campaign_id chain - RFC 0005's "assigning
    to someone else's character" check needs this to test can_manage_campaign
    against the *specific* campaign(s) that character belongs to, not every
    campaign in the tenant.
    """
    stmt = (
        select(Player.campaign_id)
        .join(CharacterPlayer, CharacterPlayer.player_id == Player.id)
        .where(
            CharacterPlayer.character_entity_id == character_entity_id,
            Player.tenant_id == tenant_id,
        )
    )
    return frozenset((await session.execute(stmt)).scalars().all())


async def campaign_ids_for_owner(
    session: AsyncSession, *, owner_entity_id: uuid.UUID, tenant_id: uuid.UUID
) -> frozenset[uuid.UUID]:
    """The campaigns whose GMs manage what owner_entity_id owns (ADR 0124):
    a character's own campaigns, or, for a group, every campaign one of its
    members plays in. Anything else owns nothing a campaign's GM manages.
    """
    members = select(GroupMember.character_entity_id).where(
        GroupMember.group_entity_id == owner_entity_id, GroupMember.tenant_id == tenant_id
    )
    stmt = (
        select(Player.campaign_id)
        .join(CharacterPlayer, CharacterPlayer.player_id == Player.id)
        .where(
            or_(
                CharacterPlayer.character_entity_id == owner_entity_id,
                CharacterPlayer.character_entity_id.in_(members),
            ),
            Player.tenant_id == tenant_id,
        )
    )
    return frozenset((await session.execute(stmt)).scalars().all())


async def campaignless_holders_for(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    among: Iterable[uuid.UUID] | None = None,
) -> frozenset[uuid.UUID]:
    """The beings and groups in no campaign that a GM has standing over, for
    both reading and acting (ADR 0152): `among`, if given, narrows the answer
    to those entities, so a check on one owner and a listing of all of them
    are one query.

    Only a caller who holds a CampaignGm row in the tenant is a GM here;
    anyone else gets nothing, whatever else they are. "In no campaign" is
    campaign_ids_for_owner coming back empty (ADR 0151): a being nobody has a
    seat for, or a group none of whose members has one - so a being with a
    campaign never appears, and neither does anything that is not a being or
    a group.

    With the tenant's `npcs_shared_with_gms` on (the default), every such
    being is the GM's. With it off, only those authored (`entity.created_by`)
    by the caller or by a co-GM: someone who GMs at least one campaign the
    caller GMs. A being nobody authored (a deleted account) is nobody's then.
    """
    gm_campaigns = select(CampaignGm.campaign_id).where(
        CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
    )
    if (await session.execute(gm_campaigns.limit(1))).first() is None:
        return frozenset()

    seated = (
        select(CharacterPlayer.character_entity_id)
        .join(Player, Player.id == CharacterPlayer.player_id)
        .where(Player.tenant_id == tenant_id)
    )
    seated_group = (
        select(GroupMember.group_entity_id)
        .join(
            CharacterPlayer, CharacterPlayer.character_entity_id == GroupMember.character_entity_id
        )
        .where(GroupMember.tenant_id == tenant_id)
    )
    is_group = exists().where(
        GroupMember.group_entity_id == Entity.id, GroupMember.tenant_id == tenant_id
    )
    is_being = exists().where(Being.entity_id == Entity.id, Being.tenant_id == tenant_id)
    stmt = select(Entity.id).where(
        Entity.tenant_id == tenant_id,
        or_(is_being, is_group),
        Entity.id.not_in(seated),
        Entity.id.not_in(seated_group),
    )
    if among is not None:
        stmt = stmt.where(Entity.id.in_(set(among)))

    authored = await _authored_by_my_tables(session, user_id=user_id, tenant_id=tenant_id)
    if authored is not None:
        stmt = stmt.where(authored)
    return frozenset((await session.execute(stmt)).scalars().all())


async def _authored_by_my_tables(
    session: AsyncSession, *, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> ColumnElement[bool] | None:
    """What narrows a GM's standing over entries no campaign owns when the
    tenant does not share them (ADR 0152): authored by the caller or a co-GM,
    someone who GMs at least one campaign the caller GMs. None when the tenant
    shares them, and so no narrowing.
    """
    tenant = await session.get(Tenant, tenant_id)
    if tenant is not None and tenant.npcs_shared_with_gms:
        return None
    gm_campaigns = select(CampaignGm.campaign_id).where(
        CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
    )
    co_gms = select(CampaignGm.user_id).where(
        CampaignGm.campaign_id.in_(gm_campaigns), CampaignGm.tenant_id == tenant_id
    )
    return Entity.created_by.in_(co_gms)


async def campaign_owned_entity_ids(
    session: AsyncSession, *, tenant_id: uuid.UUID
) -> frozenset[uuid.UUID]:
    """Every entry some campaign owns (ADR 0200): what a campaign's GM reaches
    from the campaign's own seats (ADR 0035, 0046, 0124), taken over every
    campaign in the library at once. The roots are each character with a seat,
    every entry that transitively contains one (the room it stands in), each
    group one belongs to, and the entry each campaign carries for itself (ADR
    0030); the set is those, what they own, and what is contained in any of
    that at any depth.
    """
    campaign_entries = frozenset(
        (await session.execute(select(Campaign.entity_id).where(Campaign.tenant_id == tenant_id)))
        .scalars()
        .all()
    )
    seated = frozenset(
        (
            await session.execute(
                select(CharacterPlayer.character_entity_id)
                .join(Player, Player.id == CharacterPlayer.player_id)
                .where(Player.tenant_id == tenant_id)
            )
        )
        .scalars()
        .all()
    )
    roots = (
        campaign_entries
        | seated
        | await containing_ancestors_ids(session, entity_ids=seated, tenant_id=tenant_id)
        | await group_ids_for_characters(session, character_ids=seated, tenant_id=tenant_id)
    )
    return await reachable_entity_ids(session, root_entity_ids=roots, tenant_id=tenant_id)


async def unowned_entry_reach_for(
    session: AsyncSession, *, user_id: uuid.UUID, tenant_id: uuid.UUID
) -> frozenset[uuid.UUID]:
    """The entries no campaign owns that a GM reads (ADR 0200), whatever their
    kind: a catalog item a copy brought, a place, an inventory item no
    character holds, a being in no campaign.

    Only a caller who holds a CampaignGm row in the tenant gets any. With the
    tenant's `npcs_shared_with_gms` on (the default) it is every entry of the
    library that campaign_owned_entity_ids does not hold. With it off it is
    those the caller or a co-GM authored, and what they own and contain, minus
    what a campaign owns: the walk from an entry can arrive at a campaign's
    things (a being no campaign has, carrying what a player character holds)
    and those never come with it, so a GM gains nothing about what another
    campaign's characters own.
    """
    is_gm = select(CampaignGm.campaign_id).where(
        CampaignGm.user_id == user_id, CampaignGm.tenant_id == tenant_id
    )
    if (await session.execute(is_gm.limit(1))).first() is None:
        return frozenset()

    owned = await campaign_owned_entity_ids(session, tenant_id=tenant_id)
    entries = select(Entity.id).where(Entity.tenant_id == tenant_id)
    authored = await _authored_by_my_tables(session, user_id=user_id, tenant_id=tenant_id)
    if authored is None:
        return frozenset((await session.execute(entries)).scalars().all()) - owned
    roots = frozenset((await session.execute(entries.where(authored))).scalars().all()) - owned
    if not roots:
        return frozenset()
    return await reachable_entity_ids(session, root_entity_ids=roots, tenant_id=tenant_id) - owned


async def self_service_standing(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    character_entity_id: uuid.UUID,
) -> bool | None:
    """Whether the caller may make their own item instances for a character
    they control (RFC 0034, ADR 0186), through the seats that are theirs:

    - `None`: none of the caller's own seats plays that character, so they
      don't control it and self-service doesn't come into it.
    - `True`: at least one of those seats is enabled - the player's own
      `self_service` if set, else the campaign's `player_self_service`. A
      character in several campaigns is the tenant's: one yes is enough, and
      no seat of anyone else's counts, nor does a `False` veto a `True`.
    - `False`: they play it, and every such seat is switched off.
    """
    stmt = (
        select(func.coalesce(Player.self_service, Campaign.player_self_service))
        .select_from(Player)
        .join(
            CharacterPlayer,
            (CharacterPlayer.player_id == Player.id)
            & (CharacterPlayer.tenant_id == Player.tenant_id),
        )
        .join(
            Campaign,
            (Campaign.id == Player.campaign_id) & (Campaign.tenant_id == Player.tenant_id),
        )
        .where(
            Player.user_id == user_id,
            Player.tenant_id == tenant_id,
            CharacterPlayer.character_entity_id == character_entity_id,
        )
    )
    effective = (await session.execute(stmt)).scalars().all()
    if not effective:
        return None
    return any(effective)


async def can_manage_owner(
    session: AsyncSession, *, user_id: uuid.UUID, owner_entity_id: uuid.UUID, tenant_id: uuid.UUID
) -> bool:
    """Whether the caller may act as a GM for what `owner_entity_id` holds:
    a GM of a campaign it plays in (ADR 0124), a group's being its members'.

    A being or a group in no campaign (an NPC, a character with no player
    seat) has no such GM, so a tenant administrator stands in for it, and a GM
    when the tenant shares such beings with its GMs, or when they authored it
    or are a co-GM of its author (ADR 0151, 0152). Anything else - an item, a
    place - has nobody with standing.
    """
    campaign_ids = await campaign_ids_for_owner(
        session, owner_entity_id=owner_entity_id, tenant_id=tenant_id
    )
    if campaign_ids:
        return await can_manage_any_of_campaigns(
            session, user_id=user_id, campaign_ids=campaign_ids, tenant_id=tenant_id
        )
    is_being = await session.scalar(
        select(Being.entity_id).where(
            Being.entity_id == owner_entity_id, Being.tenant_id == tenant_id
        )
    )
    is_group = await session.scalar(
        select(GroupMember.group_entity_id)
        .where(GroupMember.group_entity_id == owner_entity_id, GroupMember.tenant_id == tenant_id)
        .limit(1)
    )
    if is_being is None and is_group is None:
        return False
    if await is_tenant_admin(session, tenant_id=tenant_id, user_id=user_id):
        return True
    return owner_entity_id in await campaignless_holders_for(
        session, user_id=user_id, tenant_id=tenant_id, among={owner_entity_id}
    )


async def can_manage_any_of_campaigns(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    campaign_ids: frozenset[uuid.UUID],
    tenant_id: uuid.UUID,
) -> bool:
    """can_manage_campaign on at least one of campaign_ids - RFC 0005's "any
    one is enough" rule for assigning an item instance to someone else's
    character: that character's inventory is already shared uniformly
    across every campaign it's rostered into (ADR 0025), so one campaign's
    GM oversight is enough.
    """
    return any(
        [
            await can_manage_campaign(
                session, user_id=user_id, campaign_id=campaign_id, tenant_id=tenant_id
            )
            for campaign_id in campaign_ids
        ]
    )


async def can_manage_character(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    tenant_id: uuid.UUID,
    character_entity_id: uuid.UUID,
) -> bool:
    """Self-control OR can-manage-any-one-of-its-campaigns OR (rostered
    into no campaign at all) can-manage-any-campaign-in-tenant - the "any
    one is enough" authorization shape routers/characters.py's own PATCH
    rename path first established (ADR 0036/RFC 0007), promoted here so a
    second call site (group-scoped notifications, ADR 0059) doesn't need
    its own copy of the same three-way check.
    """
    controlled = await controlled_character_entity_ids(
        session, user_id=user_id, tenant_id=tenant_id
    )
    if character_entity_id in controlled:
        return True
    campaign_ids = await campaign_ids_for_character(
        session, character_entity_id=character_entity_id, tenant_id=tenant_id
    )
    if campaign_ids:
        return await can_manage_any_of_campaigns(
            session, user_id=user_id, campaign_ids=campaign_ids, tenant_id=tenant_id
        )
    return await can_manage_any_campaign_in_tenant(session, user_id=user_id, tenant_id=tenant_id)


async def can_manage_every_campaign(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    campaign_ids: frozenset[uuid.UUID],
    tenant_id: uuid.UUID,
) -> bool:
    """can_manage_campaign on *every* one of campaign_ids - the "all, not
    any" counterpart to can_manage_any_of_campaigns above, added for RFC
    0007's character authorization. Two of that RFC's three "managed" tiers
    need this, not just DELETE /characters/{id}'s own "every campaign the
    character currently belongs to" (demotion ends its presence everywhere
    at once, so every campaign needs to consent, not just one): the
    roster-link tier (adding/removing/reassigning a *specific* set of
    Player rows - CharacterCreate's player_ids, an owner reassignment, or
    the roster sub-resource PUT/DELETE) also needs "no more and no less"
    standing - exactly the campaigns of the Player row(s) actually being
    touched, all of them, not just one - which is this same "all" shape
    applied to a (usually much smaller, often single-element) set rather
    than a character's full current roster. An empty campaign_ids is
    vacuously true (`all([])`) - callers passing an empty set here are
    expected to have already handled "nothing to scope the check to at
    all" via their own tenant-wide fallback (mirroring
    can_manage_any_of_campaigns' identical non-handling of the empty case,
    and RFC 0005/RFC 0007's own explicit ownerless-creation fallback).
    """
    return all(
        [
            await can_manage_campaign(
                session, user_id=user_id, campaign_id=campaign_id, tenant_id=tenant_id
            )
            for campaign_id in campaign_ids
        ]
    )


async def campaign_ids_for_players(
    session: AsyncSession, *, player_ids: frozenset[uuid.UUID], tenant_id: uuid.UUID
) -> frozenset[uuid.UUID]:
    """Every campaign a given set of Player rows belongs to - RFC 0007's own
    "specific campaign(s) of the Player row(s) actually being touched" set
    for a roster-link write, resolved directly from Player rows rather than
    campaign_ids_for_character's CharacterPlayer walk: a character being
    created or promoted doesn't exist yet for that walk to start from, and
    a reassignment/roster-sub-resource write only ever touches one or a
    few specific Player rows, not a character's whole existing roster. No
    empty-set short-circuit here (unlike routers/characters.py's own
    _require_players_exist, which already guards its only call site) -
    SQLAlchemy's in_() already handles an empty collection safely, and its
    one caller never actually calls this with one.
    """
    stmt = select(Player.campaign_id).where(
        Player.id.in_(player_ids), Player.tenant_id == tenant_id
    )
    return frozenset((await session.execute(stmt)).scalars().all())
