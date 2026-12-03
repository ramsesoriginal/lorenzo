"""What a library card on the account hub counts (ADR 0535).

Every count is read in the tenant's own row-level-security context, one tenant at a time: the
policies of a campaign, a player or a repository copy filter on `app.tenant_id`, and `GET /tenants`
spans many tenants, so none is ever read across them. A page of tenants is small, and each read is
one grouped query, never one per row inside a tenant.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import distinct, exists, func, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.dependencies import set_tenant_rls_context
from lorenzo_api.models import (
    Campaign,
    CampaignGm,
    Membership,
    MembershipRole,
    Player,
    RepositoryCopy,
    RepositorySubscription,
    Tenant,
)


@dataclass(frozen=True)
class TenantCounts:
    campaigns: int
    # An admin's number: it is the roster, which only an Owner or an Organizer reads.
    people: int | None
    # A member's numbers: the repositories the library holds, and those it copied with news.
    repositories: int | None
    updates_waiting: int | None


async def tenant_counts(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID, role: str
) -> TenantCounts:
    """The counts for one tenant, for a caller whose standing in it is `role` (owner, orga,
    author or participant). Hidden things are never counted: a secret campaign is counted only
    for its own GM and for an admin, exactly as the campaign list shows it."""
    await set_tenant_rls_context(session, tenant_id)
    admin = role in (MembershipRole.OWNER.value, MembershipRole.ORGA.value)
    member = role != "participant"

    campaigns = select(func.count()).select_from(Campaign).where(Campaign.tenant_id == tenant_id)
    if not admin:
        campaigns = campaigns.where(
            (~Campaign.secret)
            | exists().where(
                CampaignGm.campaign_id == Campaign.id,
                CampaignGm.tenant_id == tenant_id,
                CampaignGm.user_id == user_id,
            )
        )
    campaign_count = int(await session.scalar(campaigns) or 0)

    people: int | None = None
    if admin:
        everyone = union(
            select(Membership.user_id).where(Membership.tenant_id == tenant_id),
            select(Player.user_id).where(Player.tenant_id == tenant_id),
            select(CampaignGm.user_id).where(CampaignGm.tenant_id == tenant_id),
        ).subquery()
        people = int(await session.scalar(select(func.count(distinct(everyone.c.user_id)))) or 0)

    repositories: int | None = None
    updates_waiting: int | None = None
    if member:
        granted = set(
            await session.scalars(
                select(RepositorySubscription.repository_tenant_id).where(
                    RepositorySubscription.subscriber_tenant_id == tenant_id
                )
            )
        )
        copies = {
            c.repository_tenant_id: c
            for c in await session.scalars(
                select(RepositoryCopy).where(RepositoryCopy.tenant_id == tenant_id)
            )
        }
        repositories = len(granted | set(copies))
        # The same test as Shelf's "update announced": still offered, published and not delisted,
        # copied, and published since the last update (copying is the first update).
        offered = {
            r.id: r
            for r in await session.scalars(
                select(Tenant).where(Tenant.id.in_(granted & set(copies)))
            )
        }
        updates_waiting = sum(
            1
            for repository_id, held in copies.items()
            if (r := offered.get(repository_id)) is not None
            and r.published_at is not None
            and r.delisted_at is None
            and r.published_at > held.synced_at
        )
    return TenantCounts(campaign_count, people, repositories, updates_waiting)
