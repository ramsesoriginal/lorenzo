import uuid
from functools import lru_cache
from typing import Annotated, Any

import httpx
import jwt
import structlog
from fastapi import BackgroundTasks, Depends, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi_pagination import Params
from jwt import PyJWKClient
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api import gravatar
from lorenzo_api.campaign_access import (
    can_access_campaign,
    is_tenant_admin,
    is_tenant_participant,
    membership_of,
)
from lorenzo_api.config import get_settings
from lorenzo_api.db import get_db_session, hold
from lorenzo_api.exceptions import (
    AccountSuspendedError,
    CampaignNotFoundError,
    EntityNotFoundError,
    InvalidTokenError,
    PersonalTokenForbiddenError,
    PlatformOperatorRoleRequiredError,
    TenantAdminRequiredError,
    TenantCreationForbiddenError,
    TenantNotFoundError,
)
from lorenzo_api.models import Campaign, Entity, RepositoryCopyLinkEntity, Tenant, User
from lorenzo_api.personal_tokens import find_live_token, is_personal_token, touch_last_used

__all__ = [
    "CurrentUser",
    "InteractiveUser",
    "OptionalUser",
    "ParamsDep",
    "PublicReader",
    "SessionDep",
    "get_campaign_context",
    "get_current_user",
    "get_entity_or_404",
    "get_jwks_client",
    "get_optional_user",
    "get_public_reader",
    "get_tenant_admin_context",
    "get_tenant_context",
    "get_tenant_or_404",
    "get_userinfo_url",
    "require_platform_operator_role",
    "require_tenant_creator_role",
    "require_tenant_participant",
    "set_tenant_rls_context",
    "verify_token",
]

# Authgear's own claim name for a user's assigned roles - see ADR
# 0033/RFC 0012. Authgear's docs don't list `roles` among the JWT access token's
# default claims (it appears once a user has a role assigned); confirmed against
# a real Authgear Cloud project (ADR 0033's addendum).
_AUTHGEAR_ROLES_CLAIM = "https://authgear.com/claims/user/roles"

# verify_token's stand-in "claims" for a personal access token (ADR 0268).
_PERSONAL_TOKEN_CLAIM = "_personal_access_token"

# A tenant id nobody has: the tenant context of a request that is not in one.
NO_TENANT = uuid.UUID(int=0)

SessionDep = Annotated[AsyncSession, Depends(get_db_session)]
ParamsDep = Annotated[Params, Depends()]

logger = structlog.get_logger(__name__)

_bearer_scheme = HTTPBearer()
BearerCredentialsDep = Annotated[HTTPAuthorizationCredentials, Depends(_bearer_scheme)]


@lru_cache
def get_jwks_client() -> PyJWKClient:
    """A singleton, mirroring get_settings()'s own @lru_cache - PyJWKClient
    caches the whole JWKS response internally (5 minutes by default);
    building a fresh one per request would throw that away and pay a
    blocking fetch on every single request. Its own dependency specifically
    so tests can override it to point at a fake JWKS server - see ADR 0023.
    """
    return PyJWKClient(get_settings().authgear_jwks_url)


JwksClientDep = Annotated[PyJWKClient, Depends(get_jwks_client)]


def get_userinfo_url() -> str:
    """Authgear's UserInfo endpoint (ADR 0075) - its own dependency, not a
    bare Settings read, specifically so tests can point it at a fake server
    via app.dependency_overrides, the same pattern get_jwks_client already
    established.
    """
    return get_settings().authgear_userinfo_url


UserinfoUrlDep = Annotated[str, Depends(get_userinfo_url)]


async def verify_token(
    credentials: BearerCredentialsDep, jwks_client: JwksClientDep
) -> dict[str, Any]:
    """Verifies an Authgear-issued access token against its JWKS - see ADR
    0023. Both PyJWKClient's key lookup and jwt.decode are synchronous
    (stdlib urllib, no async support) - run off the event loop via
    run_in_threadpool, or an occasional blocking JWKS fetch would freeze it
    for every concurrent request.
    """
    settings = get_settings()
    token = credentials.credentials
    if is_personal_token(token):
        # Not a JWT (ADR 0268): get_current_user resolves it against the token table instead.
        return {_PERSONAL_TOKEN_CLAIM: True}
    try:
        signing_key = await run_in_threadpool(jwks_client.get_signing_key_from_jwt, token)
        claims: dict[str, Any] = await run_in_threadpool(
            jwt.decode,
            token,
            signing_key.key,
            algorithms=["RS256"],
            audience=settings.authgear_audience,
            issuer=settings.authgear_issuer,
        )
    except jwt.PyJWTError as exc:
        logger.info("token_verification_failed", error=str(exc))
        raise InvalidTokenError(detail="Invalid or expired authentication token") from exc
    return claims


TokenClaimsDep = Annotated[dict[str, Any], Depends(verify_token)]


async def _fetch_userinfo_email(userinfo_url: str, access_token: str) -> tuple[str | None, object]:
    """Calls Authgear's UserInfo endpoint with the caller's own access
    token as Bearer credential - see ADR 0075. The access token this app
    verifies carries no email claim by default (confirmed against
    Authgear's own docs; only a project-console JWT-hook config would add
    one), so this is the actual source `_sync_email_from_claims` needs.
    Any failure (network error, non-2xx, unexpected body) is treated
    exactly like an absent claim - returned as `(None, None)`, never
    raised, matching this module's existing "never fail the login over an
    email-sync hiccup" posture.
    """
    try:
        async with httpx.AsyncClient(timeout=5.0) as http_client:
            response = await http_client.get(
                userinfo_url, headers={"Authorization": f"Bearer {access_token}"}
            )
            response.raise_for_status()
            body = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.info("userinfo_fetch_failed", error=str(exc))
        return None, None
    email = body.get("email") if isinstance(body, dict) else None
    return (email if isinstance(email, str) else None), (
        body.get("email_verified") if isinstance(body, dict) else None
    )


async def _sync_email_from_claims(
    session: AsyncSession,
    *,
    user: User,
    claims: dict[str, Any],
    userinfo_url: str,
    access_token: str,
) -> None:
    """See ADR 0054/0075 - email is a read-only cache of Authgear's own
    verified claim, never written anywhere else. Only a *verified* email is
    ever trusted: an absent claim, or `email_verified` anything other than
    literal `True`, leaves `user.email` untouched.

    Checks the decoded access token's own claims first (forward-compatible
    with a future Authgear JWT-hook config that puts `email` there
    directly, and what every existing test already exercises), falling
    through to a UserInfo call (ADR 0075) only when those are missing and
    `user.email` isn't already set - so this real network round-trip
    happens at most once per user, not on every request.

    Runs in its own SAVEPOINT (`begin_nested`), not the outer transaction -
    a collision with a different user's already-taken email (a genuinely
    rare edge, e.g. Authgear letting an email move between identities) must
    never fail the login itself. On conflict, the savepoint alone rolls
    back and the whole `user` object is refreshed from the database - not
    just `email` - because a failed flush leaves SQLAlchemy treating every
    attribute on the instance as expired, and `get_current_user` still
    needs a working `user.id` right after this returns (confirmed the hard
    way: refreshing only `email` left `id` expired, and reading it
    synchronously afterwards crashed with MissingGreenlet).

    Commits on success, unlike every other helper in this module that
    leaves committing to its caller - a bare `flush()` inside the savepoint
    only makes the write visible within *this* transaction; without an
    explicit commit here, the update is silently lost the moment the
    request ends without anyone else committing this session, which a
    second request would then wrongly see as never having happened (caught
    by test_colliding_verified_email_does_not_fail_the_login: a second
    subject's would-be-colliding email was accepted instead of conflicting,
    because the first subject's own email was never actually persisted).
    """
    email = claims.get("email")
    email_verified = claims.get("email_verified")
    if (
        not isinstance(email, str) or not email or email_verified is not True
    ) and user.email is None:
        email, email_verified = await _fetch_userinfo_email(userinfo_url, access_token)
    if not isinstance(email, str) or not email or email_verified is not True:
        return
    if user.email == email:
        return
    # Captured before the flush is even attempted: a failed flush leaves
    # SQLAlchemy treating this instance's attributes as expired, so reading
    # `user.id` afterwards (e.g. in the log call below) would attempt a
    # synchronous reload and crash with MissingGreenlet outside of an
    # `await` - confirmed the hard way, not assumed.
    user_id = user.id
    first_cache = user.email is None
    try:
        async with session.begin_nested():
            user.email = email
            await session.flush()
        await session.commit()
    except IntegrityError:
        await session.refresh(user)
        logger.warning("email_sync_conflict", user_id=str(user_id), email=email)
        return
    if first_cache:
        # The one-time Gravatar copy (ADR 0439): only when the email is first cached, never raises.
        await gravatar.copy_once(session, user)


async def get_current_user(
    claims: TokenClaimsDep,
    session: SessionDep,
    credentials: BearerCredentialsDep,
    userinfo_url: UserinfoUrlDep,
    background_tasks: BackgroundTasks,
) -> User:
    """The caller, as `_current_user` finds them, and then a sweep of the announcements that
    stopped half way, after the response, if this process has not swept in the last minute
    (ADR 0301). Only here: a request that is not authenticated, a health check, costs nothing.
    """
    user = await _current_user(claims, session, credentials, userinfo_url)
    # Imported here: the sweep writes through `set_tenant_rls_context`, which is in this module.
    from lorenzo_api.release_fanout import schedule_sweep

    schedule_sweep(background_tasks)
    return user


async def _current_user(
    claims: TokenClaimsDep,
    session: SessionDep,
    credentials: BearerCredentialsDep,
    userinfo_url: UserinfoUrlDep,
) -> User:
    """Maps the verified `sub` claim to an app_user row, auto-provisioning
    one on a subject's first-ever request. Atomic upsert, not
    check-then-insert - two concurrent first-requests from a brand-new
    subject would otherwise race each other on the UNIQUE constraint. See
    ADR 0023 for why this dependency commits the upsert itself.

    Also sets app.user_id on this session - membership's RLS policy uses
    it to let a caller see their own Membership rows across every tenant
    (GET /me is deliberately not tenant-scoped, so there's no single
    app.tenant_id to set for that query - see ADR 0023). Set *after* the
    commit above, not before: set_config(..., is_local=true) only lasts
    for the current transaction, and the commit ends the one the upsert
    itself ran in.

    Also attaches user.authgear_roles (ADR 0033/RFC 0012) - a plain,
    non-persisted attribute (see models.User's own docstring on it), read
    by require_tenant_creator_role below. Defaults to an empty frozenset if
    the claim is absent entirely - no role granted, no access, the
    closed-by-default behavior this whole mechanism exists for.

    Also syncs `user.email` from a verified `email` claim - or, since the
    access token itself never actually carries one (ADR 0075), from
    Authgear's UserInfo endpoint instead - via `_sync_email_from_claims`
    (ADR 0054/0075) - after the upsert's own commit, same reasoning as
    app.user_id below: it needs its own settled transaction to run its
    conflict-guarded SAVEPOINT in.

    Also rejects a suspended account outright (ADR 0057), before anything
    else below runs - a fresh auto-provisioned user is never suspended by
    construction, so this can't interfere with first-login provisioning.
    """
    if claims.get(_PERSONAL_TOKEN_CLAIM):
        return await _personal_token_user(session, credentials.credentials)

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject:
        raise InvalidTokenError(detail="Token has no subject claim")

    roles_claim = claims.get(_AUTHGEAR_ROLES_CLAIM)
    last_seen_roles = (
        sorted({r for r in roles_claim if isinstance(r, str)})
        if isinstance(roles_claim, list)
        else []
    )
    stmt = (
        pg_insert(User)
        .values(authgear_subject_id=subject, last_seen_roles=last_seen_roles)
        .on_conflict_do_update(
            index_elements=[User.authgear_subject_id],
            set_={"authgear_subject_id": subject, "last_seen_roles": last_seen_roles},
        )
        .returning(User)
    )
    user = (await session.scalars(stmt)).one()
    await session.commit()

    if user.suspended_at is not None:
        reason = f": {user.suspension_reason}" if user.suspension_reason else ""
        raise AccountSuspendedError(detail=f"User {user.id} is suspended{reason}")

    await _sync_email_from_claims(
        session,
        user=user,
        claims=claims,
        userinfo_url=userinfo_url,
        access_token=credentials.credentials,
    )

    await session.execute(text("SELECT set_config('app.user_id', :u, true)"), {"u": str(user.id)})
    roles = claims.get(_AUTHGEAR_ROLES_CLAIM)
    session.info["entry_reader_user_id"] = user.id
    user.authgear_roles = frozenset(roles) if isinstance(roles, list) else frozenset()
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_optional_user(
    request: Request,
    session: SessionDep,
    jwks_client: JwksClientDep,
    userinfo_url: UserinfoUrlDep,
) -> User | None:
    """The caller if the request carries a bearer token, `None` if it carries none (ADR 0300).

    For the one kind of route whose answer depends on whether someone is signed in, not on who:
    a picture that is open for some tenants and for a signed-in user only for others. A token that
    is there is checked exactly as `get_current_user` checks it, so a bad, expired or revoked one
    is the usual 401 and a suspended account the usual 403, whatever the route would have said.
    Read from the header and not through `HTTPBearer`, so that it adds nothing to the route in
    the OpenAPI document: the route asks for nothing, it only accepts a token.
    """
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    token = token.strip()
    if scheme.lower() != "bearer" or not token:
        return None
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    claims = await verify_token(credentials, jwks_client)
    return await _current_user(claims, session, credentials, userinfo_url)


OptionalUser = Annotated[User | None, Depends(get_optional_user)]


async def _personal_token_user(session: AsyncSession, secret: str) -> User:
    """Resolves a `lor_pat_` bearer token to its user (ADR 0268): the same user, so the same
    memberships and permissions, as that user's interactive session - with two differences. The
    platform-operator role is never carried (admin needs a signed-in session), and the
    tenant-creator role is the one the user's latest interactive token had. A revoked, expired or
    unknown token is the usual 401, with one message for all three; so is a suspended account's
    (403, like the interactive path).
    """
    token = await find_live_token(session, secret)
    if token is None:
        raise InvalidTokenError(detail="Invalid or expired authentication token")
    user = await session.get(User, token.user_id)
    if user is None:
        raise InvalidTokenError(detail="Invalid or expired authentication token")
    if user.suspended_at is not None:
        reason = f": {user.suspension_reason}" if user.suspension_reason else ""
        raise AccountSuspendedError(detail=f"User {user.id} is suspended{reason}")
    await touch_last_used(session, token.id)
    await session.execute(text("SELECT set_config('app.user_id', :u, true)"), {"u": str(user.id)})
    creator_key = get_settings().tenant_creator_role_key
    user.authgear_roles = frozenset(r for r in user.last_seen_roles if r == creator_key)
    session.info["entry_reader_user_id"] = user.id
    user.via_personal_token = token
    return user


async def require_interactive_session(user: CurrentUser) -> User:
    """Gates what a personal access token must not do (ADR 0268): approve, list or revoke
    tokens, and delete the account. A leaked token then cannot make itself permanent.
    """
    if user.via_personal_token is not None:
        raise PersonalTokenForbiddenError(
            detail="Sign in to the account hub to do this; a personal access token cannot."
        )
    return user


InteractiveUser = Annotated[User, Depends(require_interactive_session)]


def can_create_tenant(user: User) -> bool:
    """Whether the caller's token carries the tenant-creator role: the one
    check behind both POST /tenants' gate below and GET /me's
    `capabilities.create_tenant` (ADR 0175), so what a client is told and
    what the gate does cannot drift.
    """
    return get_settings().tenant_creator_role_key in user.authgear_roles


async def require_tenant_creator_role(user: CurrentUser) -> None:
    """Gates POST /tenants (ADR 0033/RFC 0012) - a platform-level check,
    independent of any tenant, since none exists yet for a tenant-scoped
    dependency like get_tenant_context to check against. Reads the role
    claim get_current_user already attached to `user` rather than
    re-verifying the token itself - see that function's own docstring for
    why (the `client` test fixture's get_current_user override has no real
    token to re-verify).

    403, not 404: there's no existence to hide here - POST /tenants is the
    one endpoint with nothing tenant-scoped to leak - the caller just lacks
    a specific, nameable platform privilege, same reasoning RFC 0005
    already established for "can read, can't write."
    """
    if not can_create_tenant(user):
        raise TenantCreationForbiddenError(
            detail="Missing the platform permission to create libraries or repositories"
        )


async def require_platform_operator_role(user: CurrentUser) -> None:
    """Gates every /admin/* route (ADR 0057) - exact mirror of
    require_tenant_creator_role above, a platform-wide capability
    orthogonal to tenant membership entirely.
    """
    if get_settings().platform_operator_role_key not in user.authgear_roles:
        raise PlatformOperatorRoleRequiredError(
            detail="Missing the platform's platform-operator role"
        )


async def set_tenant_rls_context(session: AsyncSession, tenant_id: uuid.UUID) -> None:
    """set_config(..., is_local=true) only lasts for the current
    transaction (see get_current_user's identical note on app.user_id) -
    get_tenant_context/get_tenant_or_404 set this once at dependency
    resolution, before a route handler's own body runs, which is enough
    for every read-only route (never commits, so the setting survives for
    the whole request). A write route that commits mid-request (ADR
    0032/RFC 0005 onward) ends that same transaction, silently losing
    app.tenant_id for anything it queries afterward (e.g. re-reading its
    own row through a security_invoker view to build the response) - such
    a route must call this again itself, right after its own commit,
    before its own post-commit read.
    """
    await session.execute(
        text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant_id)}
    )


async def get_tenant_context(
    tenant_id: uuid.UUID, session: SessionDep, user: CurrentUser, request: Request
) -> uuid.UUID:
    """Validates tenant_id is real *and* the caller actually has a
    Membership in it, of any role: an Owner, an Organizer or an Author (ADR 0219;
    `get_tenant_admin_context` is the one for the first two), then sets
    app.tenant_id on this same request-scoped session, which RLS policies now
    actually filter on, since the app connects as a restricted, non-superuser role
    (ADR 0002/0021) - see ADR 0020/0022/0023. Every route must still filter its own queries by
    tenant_id explicitly regardless; RLS is defense in depth for a missed
    filter, not a replacement for filtering deliberately (ADR 0002).

    "Tenant doesn't exist" and "tenant exists but you're not a member"
    raise the exact same TenantNotFoundError - same class, same body - so
    a non-member can't distinguish the two (ADR 0023).
    """
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    hold(session, tenant)
    if await membership_of(session, tenant_id=tenant_id, user_id=user.id) is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    await set_tenant_rls_context(session, tenant_id)
    await refuse_hidden_entries(request, session, tenant)
    return tenant_id


async def get_public_reader(session: SessionDep, user: CurrentUser) -> User:
    """A signed-in user with no library, for the routes that read what is public (ADR 0287).
    RLS policies cast `app.tenant_id` to a uuid, so it is set to an id no tenant has: nothing of
    any tenant is visible, and a public repository is read through `reading_repository` as
    ever."""
    await set_tenant_rls_context(session, NO_TENANT)
    return user


PublicReader = Annotated[User, Depends(get_public_reader)]


async def get_tenant_admin_context(
    tenant_id: Annotated[uuid.UUID, Depends(get_tenant_context)],
    session: SessionDep,
    user: CurrentUser,
) -> uuid.UUID:
    """A membership, as `get_tenant_context` asks for, and a role that runs the tenant: an Owner
    or an Organizer (ADR 0219). An Author is a member who is refused with a 403. Every route
    behind a bare `get_tenant_context` is open to an Author, which tests/test_author_route_audit.py
    makes each route choose.
    """
    if not await is_tenant_admin(session, tenant_id=tenant_id, user_id=user.id):
        raise TenantAdminRequiredError(detail="Only an Owner or an Organizer can do this")
    return tenant_id


async def get_tenant_or_404(
    tenant_id: uuid.UUID, session: SessionDep, user: CurrentUser, request: Request
) -> uuid.UUID:
    """Existence-only - no Membership check, unlike get_tenant_context. See
    ADR 0030/RFC 0003: which RLS partition a query runs against is a
    scoping decision, not an authorization one - get_campaign_context (or a
    route's own explicit predicate, e.g. is_tenant_participant) layers
    authorization on top of this rather than folding it in here, the same
    division get_tenant_context/can_access_campaign already keep separate.

    `user: CurrentUser` is unused below - it exists purely to force
    dependency ordering, a real bug found and fixed while building ADR
    0038: get_current_user performs its own internal commit (the
    auto-provisioning upsert, ADR 0023), which ends whatever transaction
    was active - including one this function's own set_tenant_rls_context
    call below just started. Without an explicit dependency on `user`
    here, FastAPI has no reason to resolve get_current_user before this
    function's body runs, and when it resolves it *after* instead (which
    it did, deterministically, for every router using this as a bare
    router-level dependency with no `user` parameter of its own -
    routers/item_instances.py, characters.py, entity_stats.py, campaigns.py
    via get_campaign_context, entities.py, information.py), the
    just-set app.tenant_id is silently lost before any query in this
    request ever uses it. Confirmed via a real end-to-end test using a
    genuine verified token (`raw_client`), not the test suite's normal
    `client` fixture, whose fake get_current_user override never commits
    and so could never have surfaced this. get_tenant_context above has
    never had this problem, purely incidentally - it already took `user`
    for its own membership check.
    """
    tenant = await session.get(Tenant, tenant_id)
    if tenant is None:
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")
    hold(session, tenant)
    await set_tenant_rls_context(session, tenant_id)
    await refuse_hidden_entries(request, session, tenant)
    return tenant_id


TenantOrNotFound = Annotated[uuid.UUID, Depends(get_tenant_or_404)]


async def require_tenant_participant(
    session: SessionDep, *, tenant_id: uuid.UUID, user: CurrentUser
) -> None:
    """Broader than get_tenant_context's Membership requirement (a Player or
    CampaignGm row also qualifies, ADR 0022), narrower than wide open (an
    unrelated authenticated user with zero standing in this tenant still
    can't reach whatever this gates). Non-enumerable 404, same as every
    other tenant-scoped check in this API.

    Extracted here (rather than kept as each router's own private
    `_require_participant` helper) because it had been copy-pasted
    verbatim into routers/entities.py, routers/groups.py, and
    routers/item_instances.py, plus inlined a fourth time in
    routers/campaigns.py's list_campaigns - four identical copies of the
    same two-line check, not four independently-reasoned ones.
    """
    if not await is_tenant_participant(session, tenant_id=tenant_id, user_id=user.id):
        raise TenantNotFoundError(detail=f"No library or repository with id {tenant_id}")


async def get_campaign_context(
    tenant_id: TenantOrNotFound, campaign_id: uuid.UUID, session: SessionDep, user: CurrentUser
) -> uuid.UUID:
    """Tenant must exist (get_tenant_or_404 - depended on directly, not just
    called, so FastAPI's per-request dependency caching means a router that
    also depends on get_tenant_or_404 itself doesn't pay for a second
    query), campaign must exist and belong to that tenant, and
    can_access_campaign(...) must be true - all three failures raise the
    *same* CampaignNotFoundError, extending get_tenant_context's existing
    "can't distinguish doesn't-exist from not-a-member" rule (ADR 0023)
    from two cases to three. Returns just campaign_id, mirroring
    get_tenant_context's own return shape - routes needing the full
    Campaign row re-query with their own eager-load chain, the same
    division of labor entities.py's get_entity already uses relative to
    get_entity_or_404. See ADR 0030/RFC 0003.
    """
    not_found = CampaignNotFoundError(
        detail=f"No campaign with id {campaign_id} in library {tenant_id}"
    )
    stmt = select(Campaign.id).where(Campaign.id == campaign_id, Campaign.tenant_id == tenant_id)
    if (await session.execute(stmt)).first() is None:
        raise not_found
    if not await can_access_campaign(
        session, user_id=user.id, campaign_id=campaign_id, tenant_id=tenant_id
    ):
        raise not_found
    return campaign_id


async def get_entity_or_404(
    session: AsyncSession, entity_id: uuid.UUID, tenant_id: uuid.UUID
) -> Entity:
    # WHERE tenant_id = ... in the query itself, not a Python-level check
    # after a plain session.get() - ADR 0020's own explicit rule, matching
    # every route's own eager-loaded lookup.
    from lorenzo_api.entry_visibility import require_visible_entry

    await require_visible_entry(session, entity_id=entity_id, tenant_id=tenant_id)
    stmt = select(Entity).where(Entity.id == entity_id, Entity.tenant_id == tenant_id)
    entity = (await session.execute(stmt)).scalar_one_or_none()
    if entity is None:
        raise EntityNotFoundError(
            detail=f"No entity with id {entity_id} in library or repository {tenant_id}"
        )
    return entity


async def refuse_hidden_entries(request: Request, session: AsyncSession, tenant: Tenant) -> None:
    """`404` for a route whose path names an entry the tenant hides (ADR 0437), for everyone: an
    entry is addressed by an id in the path (`entity_id`, `being_id`, `location_id`, ...) and
    nothing a library hides is read or written by its address. One place for every route under
    `/tenants/{tenant_id}`, so a route added later cannot forget it. A tenant that hides nothing
    (`tenant.hides_entries`, a column of the row it already holds) asks nothing."""
    if not tenant.hides_entries:
        return
    named: list[uuid.UUID] = []
    for key, value in request.path_params.items():
        if key == "tenant_id":
            continue
        try:
            named.append(uuid.UUID(str(value)))
        except ValueError:
            continue
    if not named:
        return
    found = await session.scalar(
        select(RepositoryCopyLinkEntity.entity_id)
        .where(
            RepositoryCopyLinkEntity.tenant_id == tenant.id,
            RepositoryCopyLinkEntity.entity_id.in_(named),
            RepositoryCopyLinkEntity.hidden.is_(True),
        )
        .limit(1)
    )
    if found is not None:
        raise EntityNotFoundError(
            detail=f"No entity with id {found} in library or repository {tenant.id}"
        )
