import re
import uuid
from collections.abc import Sequence
from typing import Annotated, cast

import structlog
from fastapi import APIRouter, Depends, Header, Request, Response, UploadFile
from fastapi_pagination import Page, paginate
from fastapi_pagination.ext.sqlalchemy import apaginate
from fastapi_problem.error import Problem
from sqlalchemy import delete, exists, func, select
from sqlalchemy.orm import selectinload

from lorenzo_api.activity_log import record_activity
from lorenzo_api.campaign_access import is_tenant_owner
from lorenzo_api.dependencies import (
    CurrentUser,
    ParamsDep,
    SessionDep,
    get_tenant_admin_context,
    get_tenant_context,
    get_tenant_or_404,
    require_tenant_creator_role,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.etag import check_if_match, etag_for
from lorenzo_api.exceptions import (
    InvalidRelationshipTypeStatError,
    InvalidSheetSettingError,
    InvalidUserError,
    LastOwnerError,
    MembershipAlreadyExistsError,
    MembershipManagementForbiddenError,
    MembershipNotFoundError,
    RepositoryStillGrantedError,
    SlugConflictError,
    TenantDeletionForbiddenError,
    TenantNotFoundError,
)
from lorenzo_api.models import (
    Being,
    Campaign,
    CampaignGm,
    Character,
    CharacterPlayer,
    EventPresentation,
    Membership,
    MembershipRole,
    Player,
    RepositoryProfile,
    RepositorySubscription,
    SceneAppearance,
    StatDefinition,
    StatGroup,
    StatValueType,
    StorySession,
    Tenant,
    TenantKind,
    User,
)
from lorenzo_api.notifications import (
    create_tenant_deleted_notifications,
    create_tenant_notification,
)
from lorenzo_api.profile_pictures import (
    delete_tenant_profile_picture,
    read_and_validate_upload,
    upsert_tenant_profile_picture,
)
from lorenzo_api.repository_profiles import delete_repository_cover
from lorenzo_api.role_names import role_label, role_phrase, tenant_word
from lorenzo_api.schemas.common import ProblemOut
from lorenzo_api.schemas.notifications import NotificationCreate, NotificationOut
from lorenzo_api.schemas.tenants import (
    BulkMembershipResultItem,
    GmRosterEntryOut,
    MembershipCreate,
    MembershipRosterEntryOut,
    MembershipUpdate,
    PlayerRosterEntryOut,
    TenantCreate,
    TenantOut,
    TenantRole,
    TenantRosterEntryOut,
    TenantSummaryOut,
    TenantUpdate,
)
from lorenzo_api.tenant_counts import tenant_counts

router = APIRouter(prefix="/tenants", tags=["tenants"])
log = structlog.get_logger(__name__)

_SLUG_COLLAPSE_RE = re.compile(r"[^a-z0-9]+")


def _slugify(name: str) -> str:
    """Lowercased, non-alphanumeric runs collapsed to a single '-', leading/
    trailing '-' stripped - RFC 0012's own auto-derivation rule. A name with
    no alphanumeric characters at all collapses to '' - falls back to
    "tenant", so _unique_slug_for below still has a real base to suffix
    rather than ever considering an empty slug.
    """
    return _SLUG_COLLAPSE_RE.sub("-", name.strip().lower()).strip("-") or "tenant"


async def _slug_taken(
    session: SessionDep, slug: str, *, exclude_tenant_id: uuid.UUID | None
) -> bool:
    stmt = select(Tenant.id).where(Tenant.slug == slug).limit(1)
    if exclude_tenant_id is not None:
        stmt = stmt.where(Tenant.id != exclude_tenant_id)
    return (await session.execute(stmt)).first() is not None


async def _unique_slug_for(session: SessionDep, name: str) -> str:
    """Auto-suffixed on collision (my-world, my-world-2, my-world-3, ...) -
    creating a tenant never fails just because someone else already picked
    a similar name. Only reached when the caller omitted slug entirely; an
    explicit slug goes through _resolve_create_slug's hard-conflict path
    instead. `tenant.slug` has no tenant_id to scope uniqueness by - it's
    global (ADR 0022) - so this checks across every tenant, not just the
    caller's own.
    """
    base = _slugify(name)
    candidate = base
    suffix = 2
    while await _slug_taken(session, candidate, exclude_tenant_id=None):
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


async def _resolve_create_slug(session: SessionDep, requested_slug: str | None, name: str) -> str:
    if requested_slug is None:
        return await _unique_slug_for(session, name)
    if await _slug_taken(session, requested_slug, exclude_tenant_id=None):
        raise SlugConflictError(detail=f"Slug '{requested_slug}' is already in use")
    return requested_slug


async def _check_slug_available_for_update(
    session: SessionDep, tenant_id: uuid.UUID, requested_slug: str
) -> None:
    if await _slug_taken(session, requested_slug, exclude_tenant_id=tenant_id):
        raise SlugConflictError(detail=f"Slug '{requested_slug}' is already in use")


@router.get("")
async def list_tenants(
    user: CurrentUser,
    session: SessionDep,
    params: ParamsDep,
    kind: TenantKind | None = None,
) -> Page[TenantSummaryOut]:
    """Every tenant the caller belongs to in *any* capacity - a Membership
    row, a Player row, or a CampaignGm row, anywhere in it (ADR 0030/RFC
    0003). Filtered directly in SQL via EXISTS (not combined in Python the
    way information_visibility.resolve_information_visibility does it) so
    real pagination works over an arbitrarily large tenant list - unlike
    that module's use case, this one needs Page[...]/apaginate's LIMIT/
    OFFSET to operate on one real query, not a small in-memory id set.
    """
    stmt = (
        select(Tenant)
        .where(
            exists().where(Membership.tenant_id == Tenant.id, Membership.user_id == user.id)
            | exists().where(Player.tenant_id == Tenant.id, Player.user_id == user.id)
            | exists().where(CampaignGm.tenant_id == Tenant.id, CampaignGm.user_id == user.id)
        )
        .order_by(Tenant.name, Tenant.id)
    )
    # ADR 0118: a client picking where to run a game asks for `play` only.
    if kind is not None:
        stmt = stmt.where(Tenant.kind == kind)
    # Resolved once per request, not once per row - mirrors
    # resolve_information_visibility's own precedent. A user's own
    # Membership rows are small in practice, so this doesn't need scoping
    # down to just the current page first. Its role directly says owner/
    # orga; absence means "participant" (reachable only via Player/
    # CampaignGm), which ADR 0022 already established as legitimate, not a
    # gap.
    memberships = await session.execute(
        select(Membership.tenant_id, Membership.role).where(Membership.user_id == user.id)
    )
    role_by_tenant_id: dict[uuid.UUID, TenantRole] = {
        tenant_id: role.value for tenant_id, role in memberships
    }

    async def _tenants_out(tenants: Sequence[Tenant]) -> list[TenantSummaryOut]:
        out: list[TenantSummaryOut] = []
        for t in tenants:
            role = role_by_tenant_id.get(t.id, "participant")
            counts = await tenant_counts(session, tenant_id=t.id, user_id=user.id, role=role)
            out.append(
                TenantSummaryOut.from_tenant(
                    t,
                    role=role,
                    campaigns_count=counts.campaigns,
                    people_count=counts.people,
                    repositories_count=counts.repositories,
                    updates_waiting=counts.updates_waiting,
                )
            )
        return out

    # apaginate is typed to return Any (fastapi_pagination's own signature) -
    # cast rather than suppress, the declared return type is otherwise exact.
    return cast(
        Page[TenantSummaryOut], await apaginate(session, stmt, params, transformer=_tenants_out)
    )


@router.get("/{tenant_id}")
async def get_tenant(
    response: Response,
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_or_404)],
    session: SessionDep,
    user: CurrentUser,
) -> TenantOut:
    # get_tenant_or_404 + an explicit require_tenant_participant check here
    # (not get_tenant_context, which this route used until this fix) - the
    # same list-vs-detail gap ADR 0030 already closed for GET .../campaigns,
    # GET .../entities, and item-instance reads (routers/campaigns.py,
    # entities.py, item_instances.py, groups.py, all via this same
    # require_tenant_participant helper). GET /tenants already includes any
    # tenant reached via a Membership, a Player, or a CampaignGm row
    # (list_tenants above) - a caller reachable only through a Player row
    # (an ordinary invited player with no tenant-wide Membership, ADR 0022's
    # own legitimate non-error state) could see a tenant in that list but
    # then get a 404 clicking into its own detail, since get_tenant_context
    # requires a Membership row specifically. Found via a real report: a
    # player who'd only been added to a campaign (never given tenant-wide
    # Membership) got exactly this 404 from apps/inventory-web's board page,
    # despite their own GM being able to see their character fine.
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    tenant = await session.get_one(Tenant, tenant_id)
    response.headers["ETag"] = etag_for(tenant.updated_at)
    return TenantOut.model_validate(tenant)


# ADR 0400: what each relationship-type setting must be - a bool tag, then two text stats.
_RELATIONSHIP_TYPE_STATS = {
    "relationship_directed_stat_id": StatValueType.BOOL,
    "relationship_reads_as_stat_id": StatValueType.TEXT,
    "relationship_reads_as_back_stat_id": StatValueType.TEXT,
    "relationship_membership_stat_id": StatValueType.BOOL,
}


async def _tenant_out(tenant_id: uuid.UUID, session: SessionDep) -> TenantOut:
    # Callers that already confirmed tenant_id is real (get_tenant_context/
    # get_tenant_or_404, or POST/PATCH below re-reading the row they just
    # wrote) still get a real 404 here rather than an unchecked None - same
    # "re-query for the real row, dependency already did the 404 check"
    # division of labor as get_entity_or_404; raising is dead code in
    # practice for either of those two dependency cases (tenant_id can't
    # disappear mid-transaction), just what lets mypy narrow tenant to
    # non-None below.
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    return TenantOut.model_validate(tenant)


@router.post("", status_code=201, dependencies=[Depends(require_tenant_creator_role)])
async def create_tenant(
    body: TenantCreate,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> TenantOut:
    """Gated by require_tenant_creator_role (ADR 0033/RFC 0012), not
    get_tenant_context - nothing tenant-scoped can exist before the tenant
    itself does, so there's no tenant-scoped privilege to check yet; this
    is a platform-level gate instead. One transaction creates the Tenant
    row and a Membership(role=OWNER) for the caller - they become the new
    tenant's owner atomically, the same "create the whole coherent unit in
    one commit" precedent every other CRUD RFC here already follows.

    Deliberately not recorded in the activity log (ADR 0084): the log is
    per-tenant and its RLS needs `app.tenant_id` set, which this route
    runs before - `tenant.created_by` and the OWNER membership already say
    who created it.
    """
    slug = await _resolve_create_slug(session, body.slug, body.name)
    tenant = Tenant(
        name=body.name,
        slug=slug,
        kind=body.kind or TenantKind.PLAY,
        created_by=user.id,
        updated_by=user.id,
    )
    if body.description is not None:
        tenant.description = body.description
    session.add(tenant)
    await session.flush()
    session.add(Membership(tenant_id=tenant.id, user_id=user.id, role=MembershipRole.OWNER))
    if tenant.kind is TenantKind.REPOSITORY:
        # A repository says what it is about from the start: private, and nothing else (ADR 0213).
        await session.flush()
        await set_tenant_rls_context(session, tenant.id)
        session.add(RepositoryProfile(tenant_id=tenant.id, updated_by=user.id))
    await session.commit()
    # tenant itself carries no RLS policy (it *is* the RLS boundary, ADR
    # 0002/0022) - re-reading it below needs no scoping. Still follows ADR
    # 0032's established commit-then-read convention for consistency with
    # every other write route, in case TenantOut's shape ever grows to pull
    # in RLS-scoped data.
    await set_tenant_rls_context(session, tenant.id)
    response.headers["Location"] = str(request.url_for("get_tenant", tenant_id=tenant.id))
    return await _tenant_out(tenant.id, session)


@router.patch("/{tenant_id}")
async def update_tenant(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_admin_context)],
    body: TenantUpdate,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> TenantOut:
    """Unchanged get_tenant_context gate, not narrowed to OWNER-only -
    renaming/re-describing the world is squarely tenant-wide administrative
    access, exactly what ORGA already means (ADR 0010), not something to
    reserve for OWNER alone (ADR 0033/RFC 0012). Renaming never regenerates
    slug; changing slug here goes through the same explicit-collision-check
    path POST uses, no auto-suffix.
    """
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    check_if_match(if_match, updated_at=tenant.updated_at)

    update = body.model_dump(exclude_unset=True)
    if update.get("slug") is not None:
        await _check_slug_available_for_update(session, tenant_id, update["slug"])

    changed_fields: list[str] = []
    for field in (
        "name",
        "slug",
        "description",
        "npcs_shared_with_gms",
        "controllers_award_features",
    ):
        if update.get(field) is not None:
            setattr(tenant, field, update[field])
            changed_fields.append(field)
    # ADR 0281/0296: these settings can be cleared, so an explicit null counts.
    for field in ("being_stat_group_id", "weapon_stat_group_id", "ability_information_type"):
        if field not in update or update[field] == getattr(tenant, field):
            continue
        if field in ("being_stat_group_id", "weapon_stat_group_id") and update[field] is not None:
            found = await session.scalar(
                select(StatGroup.id).where(
                    StatGroup.id == update[field], StatGroup.tenant_id == tenant_id
                )
            )
            if found is None:
                raise InvalidSheetSettingError(
                    detail=f"No stat group with id {update[field]} in this library or repository"
                )
        setattr(tenant, field, update[field])
        changed_fields.append(field)
    # ADR 0400: the three relationship-type stats - a bool tag, then two text stats.
    for field, wanted in _RELATIONSHIP_TYPE_STATS.items():
        if field not in update or update[field] == getattr(tenant, field):
            continue
        if update[field] is not None:
            found_type = await session.scalar(
                select(StatDefinition.value_type).where(
                    StatDefinition.id == update[field], StatDefinition.tenant_id == tenant_id
                )
            )
            if found_type is None:
                raise InvalidRelationshipTypeStatError(
                    detail=f"No stat definition with id {update[field]} in this library or "
                    "repository"
                )
            if found_type is not wanted:
                raise InvalidRelationshipTypeStatError(
                    detail=f"{field} must be a {wanted.value} stat, not {found_type.value}"
                )
        setattr(tenant, field, update[field])
        changed_fields.append(field)
    if changed_fields:
        tenant.updated_by = user.id
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="tenant.updated",
            target_type="tenant",
            target_id=tenant_id,
            detail=f"fields={','.join(changed_fields)}",
        )

    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _tenant_out(tenant_id, session)


@router.delete("/{tenant_id}", status_code=204, dependencies=[Depends(require_tenant_creator_role)])
async def delete_tenant(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    session: SessionDep,
    user: CurrentUser,
) -> None:
    """Deletes a tenant and everything in it (ADR 0184). Gated twice: the
    platform tenant-creator role, which also gates creating one, and the
    tenant's own OWNER role. A non-member gets the usual 404, so nothing is
    revealed; a member who isn't an owner gets 403.

    Refused with 409 while the tenant is a repository other tenants still
    hold a grant on. Every table that carries a `tenant_id` cascades from
    the tenant row (ADR 0018), so one DELETE takes everything; the
    campaigns go first because `campaign.entity_id` is the one reference to
    `entity` that restricts rather than cascades, and a cascade doesn't
    promise an order; the Sessions go before them, because a Session's
    reference to its campaign does not cascade either.

    Nothing records this in the tenant's own activity log, which goes with
    it. The people with a stake in it are told (platform-scope
    notifications, which outlive it) and it is logged by the application.
    """
    if not await is_tenant_owner(session, tenant_id=tenant_id, user_id=user.id):
        raise TenantDeletionForbiddenError(
            detail="Only an Owner of this library or repository can delete it"
        )
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    grants = await session.scalar(
        select(func.count()).where(RepositorySubscription.repository_tenant_id == tenant_id)
    )
    if grants:
        public = await session.scalar(
            select(func.count()).where(
                RepositorySubscription.repository_tenant_id == tenant_id,
                RepositorySubscription.source.in_(("public", "protected")),
            )
        )
        raise RepositoryStillGrantedError(
            detail=f"Repository {tenant_id} is still granted to {grants} "
            + ("library" if grants == 1 else "libraries")
            + (
                f", {public} of them by copying it while it was public or through another "
                "repository: make it private first, which revokes those grants (ADR 0290)"
                if public
                else ""
            )
        )

    # A repository's cover is a row of the blob table, which the tenant's deletion does not reach.
    await delete_repository_cover(session, tenant_id=tenant_id)

    name, slug = tenant.name, tenant.slug
    await create_tenant_deleted_notifications(
        session, tenant_id=tenant_id, tenant_name=name, deleted_by=user.id
    )
    # A Session names its campaign without cascading (ADR 0317), and its Scene appearances and the
    # Events presented in them name the Session the same way, so they go first, innermost out.
    for model in (EventPresentation, SceneAppearance, StorySession):
        await session.execute(delete(model).where(model.tenant_id == tenant_id))
    await session.execute(delete(Campaign).where(Campaign.tenant_id == tenant_id))
    await session.execute(delete(Tenant).where(Tenant.id == tenant_id))
    await session.commit()
    log.info("tenant_deleted", tenant_id=str(tenant_id), slug=slug, deleted_by=str(user.id))


@router.put("/{tenant_id}/picture", status_code=204)
async def upload_tenant_picture(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_admin_context)],
    session: SessionDep,
    file: UploadFile,
) -> None:
    """Same gate `update_tenant` uses (ADR 0056) - ORGA+, not OWNER-only:
    a tenant's picture is day-to-day tenant administration, not a
    membership-management decision.
    """
    data, file_type = await read_and_validate_upload(file)
    await upsert_tenant_profile_picture(
        session, tenant_id=tenant_id, data=data, file_type=file_type
    )
    await session.commit()


@router.delete("/{tenant_id}/picture", status_code=204)
async def delete_tenant_picture(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_admin_context)], session: SessionDep
) -> None:
    await delete_tenant_profile_picture(session, tenant_id=tenant_id)
    await session.commit()


@router.get("/{tenant_id}/memberships")
async def list_tenant_roster(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_admin_context)],
    session: SessionDep,
    params: ParamsDep,
) -> Page[TenantRosterEntryOut]:
    """Broadened from a pure membership list to the tenant's full roster -
    every user with *any* standing in this tenant, not just its tenant-wide
    admins (ADR 0031/RFC 0004). One row per relationship, not per user - a
    user who is ORGA, GMs one campaign, and plays in another appears three
    times. Still gated by get_tenant_context, unchanged: an ordinary player
    doesn't need this to find their own standing, `/me` already covers that.

    Combined in Python from three separate queries (mirroring
    resolve_information_visibility's own precedent), not one SQL UNION -
    the three row shapes are genuinely heterogeneous, and this is
    tenant-admin-only, so the data is bounded by how many people administer
    one world, not by total tenant traffic - paginating the already-fetched
    list, not the query, is a reasonable trade at that scale.
    """
    memberships = (
        (await session.execute(select(Membership).where(Membership.tenant_id == tenant_id)))
        .scalars()
        .all()
    )
    players = (
        (
            await session.execute(
                select(Player)
                .where(Player.tenant_id == tenant_id)
                .options(
                    selectinload(Player.character_links)
                    .selectinload(CharacterPlayer.character)
                    .selectinload(Character.being)
                    .selectinload(Being.entity)
                )
            )
        )
        .scalars()
        .all()
    )
    campaign_gms = (
        (await session.execute(select(CampaignGm).where(CampaignGm.tenant_id == tenant_id)))
        .scalars()
        .all()
    )

    # One extra query for every user_id appearing above, not a join per
    # row/table (ADR 0054) - keeps each of the three source queries
    # unchanged and matches this function's own "combined in Python, not a
    # SQL UNION" precedent already given below. Widened to display_name/
    # user_color (ADR 0060) in the same query - no new round trip.
    user_ids = (
        {m.user_id for m in memberships}
        | {p.user_id for p in players}
        | {g.user_id for g in campaign_gms}
    )
    profile_rows = await session.execute(
        select(User.id, User.nickname, User.display_name, User.user_color).where(
            User.id.in_(user_ids)
        )
    )
    nickname_by_user_id: dict[uuid.UUID, str | None] = {}
    display_name_by_user_id: dict[uuid.UUID, str | None] = {}
    user_color_by_user_id: dict[uuid.UUID, str | None] = {}
    for row in profile_rows:
        nickname_by_user_id[row.id] = row.nickname
        display_name_by_user_id[row.id] = row.display_name
        user_color_by_user_id[row.id] = row.user_color

    entries: list[TenantRosterEntryOut] = [
        *(
            MembershipRosterEntryOut.from_membership(
                m,
                nickname=nickname_by_user_id.get(m.user_id),
                display_name=display_name_by_user_id.get(m.user_id),
                user_color=user_color_by_user_id.get(m.user_id),
            )
            for m in memberships
        ),
        *(
            PlayerRosterEntryOut.from_player(
                p,
                nickname=nickname_by_user_id.get(p.user_id),
                display_name=display_name_by_user_id.get(p.user_id),
                user_color=user_color_by_user_id.get(p.user_id),
            )
            for p in players
        ),
        *(
            GmRosterEntryOut.from_campaign_gm(
                g,
                nickname=nickname_by_user_id.get(g.user_id),
                display_name=display_name_by_user_id.get(g.user_id),
                user_color=user_color_by_user_id.get(g.user_id),
            )
            for g in campaign_gms
        ),
    ]
    entries.sort(key=lambda entry: entry.user_id)
    # paginate is typed to return Any (fastapi_pagination's own signature) -
    # cast rather than suppress, the declared return type is otherwise exact.
    return cast(Page[TenantRosterEntryOut], paginate(entries, params))


# --- Membership invite/role-change/revoke (ADR 0036/RFC 0007) ------------
#
# OWNER-only, not ORGA - a deliberate narrowing this RFC introduces:
# granting/revoking tenant-wide administrative access is more sensitive
# than day-to-day tenant administration (which ORGA already covers
# everywhere else, e.g. update_tenant above). PATCH/DELETE both guard
# against removing the tenant's last OWNER (409 LastOwnerError) - the same
# structural concern DELETE /me (routers/users.py) guards for the
# "removing yourself" path, expressed here for "someone else removes/
# demotes you."


async def _require_owner(session: SessionDep, *, tenant_id: uuid.UUID, user_id: uuid.UUID) -> None:
    """membership is None should be unreachable here in practice - every
    caller already cleared get_tenant_context, which itself already
    requires a Membership row. Kept as the real check anyway, the same
    dead-but-documented-intent shape get_tenant's own re-fetch and
    routers/campaigns.py's is_tenant_admin check already use.
    """
    if not await is_tenant_owner(session, tenant_id=tenant_id, user_id=user_id):
        raise MembershipManagementForbiddenError(
            detail=f"Not authorized to manage people in library or repository {tenant_id}"
        )


async def _is_sole_owner(session: SessionDep, *, tenant_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    stmt = select(Membership.user_id).where(
        Membership.tenant_id == tenant_id, Membership.role == MembershipRole.OWNER
    )
    owner_ids = (await session.execute(stmt)).scalars().all()
    return owner_ids == [user_id]


async def _membership_out(
    tenant_id: uuid.UUID, user_id: uuid.UUID, session: SessionDep
) -> MembershipRosterEntryOut:
    membership = await session.get(Membership, (tenant_id, user_id))
    if membership is None:
        raise MembershipNotFoundError(
            detail=f"User {user_id} has no role in library or repository {tenant_id}"
        )
    user = await session.get(User, user_id)
    return MembershipRosterEntryOut.from_membership(
        membership,
        nickname=user.nickname if user is not None else None,
        display_name=user.display_name if user is not None else None,
        user_color=user.user_color if user is not None else None,
    )


async def _create_membership_core(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    tenant: Tenant,
    body: MembershipCreate,
    user: CurrentUser,
) -> None:
    """Core mechanics only - no auth-gate check (the caller already ran
    `_require_owner` once, up front - see ADR 0062 for why that's correct
    here, unlike `bulk_assign_item_instances`'s own per-item re-check), no
    commit. Shared by `create_membership` and `bulk_create_memberships` so
    the two can't drift - the same `_perform_split`/`_perform_set_owner`
    shape (`routers/item_instances.py`, ADR 0044).

    Also creates a `scope="tenant", type="tenant_invite"` notification for
    the new member (ADR 0058) and an activity-log entry (ADR 0063), both
    in the same transaction.
    """
    if await session.get(User, body.user_id) is None:
        raise InvalidUserError(detail=f"{body.user_id} is not an existing user")
    if await session.get(Membership, (tenant_id, body.user_id)) is not None:
        raise MembershipAlreadyExistsError(
            detail=f"User {body.user_id} already has a role in library or repository {tenant_id}"
        )

    role = MembershipRole(body.role)
    session.add(
        Membership(
            tenant_id=tenant_id,
            user_id=body.user_id,
            role=role,
            created_by=user.id,
            updated_by=user.id,
        )
    )
    await create_tenant_notification(
        session,
        tenant_id=tenant_id,
        recipient_user_id=body.user_id,
        type="tenant_invite",
        title=f"You were added to {tenant.name} as {role_phrase(role)}",
        body=f"You are now {role_phrase(role)} of the {tenant_word(tenant.kind)} {tenant.name}.",
        created_by=user.id,
    )
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="membership.created",
        target_type="membership",
        target_id=body.user_id,
        detail=f"role={body.role}",
    )


@router.post("/{tenant_id}/memberships", status_code=201)
async def create_membership(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    body: MembershipCreate,
    session: SessionDep,
    user: CurrentUser,
) -> MembershipRosterEntryOut:
    """No Location header - unlike every other POST in this codebase,
    there is no single-resource GET .../memberships/{user_id} route to
    point one at (only the broadened roster list above); RFC 0007's own
    endpoint table doesn't add one either. Deliberately not making one up.
    """
    await _require_owner(session, tenant_id=tenant_id, user_id=user.id)
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")

    await _create_membership_core(session, tenant_id=tenant_id, tenant=tenant, body=body, user=user)
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _membership_out(tenant_id, body.user_id, session)


@router.post("/{tenant_id}/memberships/bulk", status_code=201)
async def bulk_create_memberships(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    body: list[MembershipCreate],
    session: SessionDep,
    user: CurrentUser,
) -> list[BulkMembershipResultItem]:
    """Invites several people into a tenant in one call (ADR 0062). Gated
    by `_require_owner` **once**, up front - unlike `bulk_assign_item_
    instances`'s per-item re-check (item-instance ownership varies per
    item; "is the caller OWNER of this tenant" doesn't, it's the same fact
    for every entry in the batch).

    Never all-or-nothing: each item runs inside its own `session.
    begin_nested()` (a SQL SAVEPOINT), so one item's failure rolls back
    only that item - a caught `fastapi_problem.error.Problem` becomes that
    item's own "error" entry (via the identical `.marshal()` shape a real
    single-item error response would have), everything else already
    applied by earlier items in the batch proceeds to the one shared
    commit at the end. The exact `bulk_assign_item_instances` pattern
    (ADR 0044), applied to membership invites.
    """
    await _require_owner(session, tenant_id=tenant_id, user_id=user.id)
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")

    results: list[BulkMembershipResultItem] = []
    for item in body:
        try:
            async with session.begin_nested():
                await _create_membership_core(
                    session, tenant_id=tenant_id, tenant=tenant, body=item, user=user
                )
        except Problem as exc:
            results.append(
                BulkMembershipResultItem(
                    user_id=item.user_id,
                    status="error",
                    membership=None,
                    problem=ProblemOut(**exc.marshal()),
                )
            )
            continue
        membership_out = await _membership_out(tenant_id, item.user_id, session)
        results.append(
            BulkMembershipResultItem(
                user_id=item.user_id, status="ok", membership=membership_out, problem=None
            )
        )

    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return results


@router.patch("/{tenant_id}/memberships/{user_id}")
async def update_membership(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    user_id: uuid.UUID,
    body: MembershipUpdate,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> MembershipRosterEntryOut:
    await _require_owner(session, tenant_id=tenant_id, user_id=user.id)
    membership = await session.get(Membership, (tenant_id, user_id))
    if membership is None:
        raise MembershipNotFoundError(
            detail=f"User {user_id} has no role in library or repository {tenant_id}"
        )
    check_if_match(if_match, updated_at=membership.updated_at)

    new_role = MembershipRole(body.role)
    if (
        membership.role is MembershipRole.OWNER
        and new_role is not MembershipRole.OWNER
        and await _is_sole_owner(session, tenant_id=tenant_id, user_id=user_id)
    ):
        raise LastOwnerError(detail=f"User {user_id} is the sole OWNER of tenant {tenant_id}")

    if membership.role != new_role:
        membership.role = new_role
        membership.updated_by = user.id
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="membership.role_changed",
            target_type="membership",
            target_id=user_id,
            detail=f"role={new_role.value}",
        )
        tenant = await session.get(Tenant, tenant_id)
        if tenant is not None and user_id != user.id:
            await create_tenant_notification(
                session,
                tenant_id=tenant_id,
                recipient_user_id=user_id,
                type="tenant_role_changed",
                title=f"Your role in {tenant.name} is now {role_label(new_role)}",
                body=(
                    f"You are now {role_phrase(new_role)} of the"
                    f" {tenant_word(tenant.kind)} {tenant.name}."
                ),
                created_by=user.id,
            )

    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _membership_out(tenant_id, user_id, session)


@router.delete("/{tenant_id}/memberships/{user_id}", status_code=204)
async def delete_membership(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    user_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> None:
    """OWNER, or removing your own membership (leaving the tenant) - no
    manage permission needed for that self-service half, mirroring
    revoke_campaign_gm's identical self-removal carve-out.
    """
    if user_id != user.id:
        await _require_owner(session, tenant_id=tenant_id, user_id=user.id)

    membership = await session.get(Membership, (tenant_id, user_id))
    if membership is None:
        raise MembershipNotFoundError(
            detail=f"User {user_id} has no role in library or repository {tenant_id}"
        )
    check_if_match(if_match, updated_at=membership.updated_at)

    if membership.role is MembershipRole.OWNER and await _is_sole_owner(
        session, tenant_id=tenant_id, user_id=user_id
    ):
        raise LastOwnerError(detail=f"User {user_id} is the sole OWNER of tenant {tenant_id}")

    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")

    left = user_id == user.id
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="membership.deleted",
        target_type="membership",
        target_id=user_id,
        detail=f"{'left' if left else 'removed'}, role={membership.role.value}",
    )
    # ADR 0084: always tell the departing member, including on a self-service
    # leave. Removal ends only the tenant-wide Membership row - Player/
    # CampaignGm rows reference app_user, not membership, so any campaign
    # seats they hold are untouched, and the text says exactly that rather
    # than implying anything they made was lost. In a library's words, never a
    # tenant's (ADR 0194, 0219).
    await create_tenant_notification(
        session,
        tenant_id=tenant_id,
        recipient_user_id=user_id,
        type="tenant_membership_removed",
        title=f"You left {tenant.name}" if left else f"Your access to {tenant.name} has ended",
        body=(
            f"Your access to {tenant.name} has ended. Nothing you created there was deleted"
            + (
                ", and any campaign seats you hold there, as a player or a GM, are unchanged."
                if tenant.kind is TenantKind.PLAY
                else "."
            )
        ),
        created_by=user.id,
    )
    await session.delete(membership)
    await session.commit()


@router.post("/{tenant_id}/notifications", status_code=201)
async def create_tenant_notification_route(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_admin_context)],
    body: NotificationCreate,
    session: SessionDep,
    user: CurrentUser,
) -> list[NotificationOut]:
    """scope="tenant" - see ADR 0058. Gated by `get_tenant_context`, same as
    `update_tenant` - any tenant-wide member, not OWNER-only (unlike
    membership management above). An omitted `recipient_user_id` broadcasts
    to the tenant's full roster, so this can return more than one row.
    """
    if (
        body.recipient_user_id is not None
        and await session.get(User, body.recipient_user_id) is None
    ):
        raise InvalidUserError(detail=f"{body.recipient_user_id} is not an existing user")

    notifications = await create_tenant_notification(
        session,
        tenant_id=tenant_id,
        recipient_user_id=body.recipient_user_id,
        type=body.type,
        title=body.title,
        body=body.body,
        created_by=user.id,
    )
    await session.commit()
    return [NotificationOut.model_validate(n) for n in notifications]
