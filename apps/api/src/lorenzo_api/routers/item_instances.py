from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Annotated, Any, Literal, cast

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi_pagination import Page
from fastapi_pagination.ext.sqlalchemy import apaginate
from fastapi_problem.error import Problem
from sqlalchemy import ColumnElement, Select, and_, exists, func, or_, select, true
from sqlalchemy.orm import aliased

from lorenzo_api.activity_log import record_activity
from lorenzo_api.binding import (
    BindingCheck,
    attach_bound,
    copy_binding,
    lift_binding,
    refuse_owner_change,
)
from lorenzo_api.campaign_access import (
    can_manage_any_campaign_in_tenant,
    can_manage_owner,
    is_tenant_participant,
    self_service_standing,
)
from lorenzo_api.capacity import CapacityCheck, lock_ahead
from lorenzo_api.change_feed import Change, holders, record_change
from lorenzo_api.controlled import Column, ColumnKind, Holdings, columns, controlled_ids
from lorenzo_api.dependencies import (
    CurrentUser,
    ParamsDep,
    SessionDep,
    get_entity_or_404,
    get_tenant_or_404,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.entity_access import (
    can_self_manage_entity,
    containment_paths,
    controlled_holder_entity_ids,
    entity_id_among,
    group_ids_for_characters,
    reachable_entity_ids,
    recursive_descendants_cte,
    surroundings,
)
from lorenzo_api.entry_visibility import unhidden, visible_entry_clause
from lorenzo_api.etag import check_if_match, etag_for
from lorenzo_api.exceptions import (
    EntityNotFoundError,
    InvalidItemPrototypeError,
    InvalidMergeError,
    InvalidSplitQuantityError,
    ItemInstanceManagementForbiddenError,
    ItemInstanceNotFoundError,
    ItemInstanceSlugConflictError,
    ItemInstanceSlugNotFoundError,
    ItemNotYoursToGiveError,
    OverrideForbiddenError,
    SelfServiceDisabledError,
    StackNeedsContainerError,
)
from lorenzo_api.features import delete_held_features
from lorenzo_api.grants import revoke_by_sources, revoke_orphans
from lorenzo_api.identical import signatures
from lorenzo_api.information_visibility import (
    InformationVisibility,
    resolve_information_reader,
    resolve_information_visibility,
)
from lorenzo_api.inherited_information import ancestors_of, prototype_ancestors
from lorenzo_api.learning import require_no_learning
from lorenzo_api.models import (
    Being,
    Containment,
    Entity,
    EntityPrototype,
    EntitySlug,
    EntityStat,
    EntityStatGroup,
    Fact,
    Item,
    ItemInstance,
    Ownership,
    VItemInstance,
)
from lorenzo_api.notifications import notify_items_sorted
from lorenzo_api.pack_giving import Created, hand_out
from lorenzo_api.routers.items import eager_load_options
from lorenzo_api.schemas.common import EntitySummary
from lorenzo_api.schemas.items import (
    BulkAssignItem,
    BulkAssignResultItem,
    BulkMoveContainerRequest,
    BulkMoveResultItem,
    ContentsResultItem,
    ControlledByResponse,
    ControlledColumnOut,
    ControlledItemInstanceOut,
    GiveContentsRequest,
    GivePackRequest,
    HeldByResponse,
    HeldGroupOut,
    ItemInstanceCreate,
    ItemInstanceOut,
    ItemInstanceUpdate,
    MergeItemInstanceRequest,
    OwnedByResponse,
    OwnedGroupOut,
    PackGivenOut,
    PackItemOut,
    ProblemOut,
    SetContainerRequest,
    SetOwnerRequest,
    SplitItemInstanceRequest,
)
from lorenzo_api.stat_contents import attach_contents

# get_tenant_or_404 here, not get_tenant_context (ADR 0032/RFC 0005,
# mirroring routers/campaigns.py's identical ADR 0030/RFC 0003 precedent):
# neither an ordinary player nor a campaign's own GM implies a tenant-wide
# Membership row (ADR 0022), so gating this whole router on one would lock
# them out of their own inventory entirely. The three GET routes below each
# apply their own explicit require_tenant_participant check instead; the
# write routes use self-or-managed authorization, narrower still.
router = APIRouter(
    prefix="/tenants/{tenant_id}/item-instances",
    tags=["item-instances"],
    dependencies=[Depends(get_tenant_or_404)],
)


def _item_instances_by_container_stmt(
    tenant_id: uuid.UUID,
    container_id: uuid.UUID,
    *,
    recursive: bool,
    hidden: frozenset[uuid.UUID] = frozenset(),
) -> Select[Any]:
    if not recursive:
        # Direct children only.
        return (
            select(VItemInstance)
            .join(Containment, Containment.child_entity_id == VItemInstance.entity_id)
            .where(
                Containment.parent_entity_id == container_id,
                Containment.tenant_id == tenant_id,
                VItemInstance.tenant_id == tenant_id,
            )
            .options(*eager_load_options(VItemInstance.entity))
            .order_by(VItemInstance.entity_id)
        )

    # Generalized, shared version (entity_access.py) - RFC 0005's own
    # flagged follow-up: moved there so this router's own container-filtered
    # listing and RFC 0005/0009's reachability walks share one
    # implementation, not two independent copies of the identical
    # containment traversal.
    # What the reader may not see is not walked through: its contents are hidden with it (ADR
    # 0561).
    cte = recursive_descendants_cte(frozenset({container_id}), tenant_id, excluded=hidden)
    return (
        select(VItemInstance)
        .select_from(cte.join(VItemInstance, VItemInstance.entity_id == cte.c.child_entity_id))
        .where(VItemInstance.tenant_id == tenant_id)
        .options(*eager_load_options(VItemInstance.entity))
        .order_by(VItemInstance.entity_id)
    )


async def _visible_owner_predicate(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    visibility: InformationVisibility,
) -> ColumnElement[bool]:
    """ADR 0040: narrows which *owned* item instances a read route may
    return to whoever can reach the owner - self (the caller's own
    characters, the identical entity_access.reachable_entity_ids shape
    RFC 0005's self-or-managed write authorization already uses),
    GM (visibility.gm_reachable_entity_ids, already resolved once per
    request by every caller of this function), or is_orga.

    Deliberately visibility.is_orga, not campaign_access.is_tenant_admin -
    whether an admin can see that a character owns a hidden item is read
    as a narrative-knowledge question, not an administrative-capability
    one, mirroring RFC 0009's "administrative access != automatic
    character/GM knowledge" principle. is_orga already carries the correct
    per-tenant TenantAdminCampaignOptOut suppression for exactly this
    reason - reused as-is rather than re-derived.

    Ownerless instances are never filtered by this at all (the OR's first
    branch, unconditional) - only instances a character actually owns
    narrow. Not used by _get_v_item_instance_or_404's own default (no
    predicate) path, which the post-write response builders below still
    rely on - a write is already independently authorized via
    _authorize_instance_write/_authorize_create_instance before this
    would ever run, and those checks (can_manage_campaign, in particular)
    are not a subset of this read predicate - a plain tenant OWNER managing
    someone else's item via can_manage_any_of_campaigns, without holding
    ORGA, would otherwise 404 on the very write they just made.
    """
    return (
        _owner_predicate_for(
            await caller_reach(session, tenant_id=tenant_id, user=user, visibility=visibility)
        )
        & await unhidden(session, tenant_id, VItemInstance.entity_id)
        & _visible_instance(visibility)
    )


async def caller_reach(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    visibility: InformationVisibility,
) -> frozenset[uuid.UUID] | None:
    """What the caller reaches for ADR 0040's purposes - their own
    characters' reachable set plus the GM-reachable set - or None for ORGA,
    who reaches everything. Split out of _visible_owner_predicate so held-by
    (ADR 0123) can check its holder against the same set it filters items
    with, without walking twice.
    """
    if visibility.is_orga:
        return None
    self_reachable = await reachable_entity_ids(
        session,
        root_entity_ids=await controlled_holder_entity_ids(
            session, user_id=user.id, tenant_id=tenant_id
        ),
        tenant_id=tenant_id,
    )
    return self_reachable | visibility.gm_reachable_entity_ids


def _visible_instance(visibility: InformationVisibility) -> ColumnElement[bool]:
    """The entry audience gate on an item instance: its own entry, and each of its prototypes,
    since an instance shows its prototype's name and text. An instance of an item the reader
    may not see is not found, the same as the item itself. A prototype is asked only its
    audiences: one its repository hides still gives its text, unnamed, to the entries below it
    (ADR 0437), as `resolve_information_visibility` keeps the audiences' share apart."""
    prototype = aliased(EntityPrototype)
    audience_only = replace(visibility, hides_entries=False)
    return visible_entry_clause(visibility, VItemInstance.entity_id) & ~exists().where(
        prototype.entity_id == VItemInstance.entity_id,
        ~visible_entry_clause(audience_only, prototype.prototype_id),
    )


def _owner_predicate_for(reach: frozenset[uuid.UUID] | None) -> ColumnElement[bool]:
    """ADR 0040's item filter for a caller's reach (see caller_reach)."""
    if reach is None:
        return true()
    return or_(
        VItemInstance.owner_entity_id.is_(None),
        entity_id_among(VItemInstance.entity_id, reach),
    )


@router.get("")
async def list_item_instances(
    tenant_id: uuid.UUID,
    request: Request,
    params: ParamsDep,
    session: SessionDep,
    user: CurrentUser,
    container_id: Annotated[
        uuid.UUID | None,
        Query(description="Only return item instances contained in this entity."),
    ] = None,
    recursive: Annotated[
        bool,
        Query(
            description=(
                "With container_id, also include instances nested arbitrarily deep "
                "inside it, not just its direct contents."
            )
        ),
    ] = False,
    prototype_id: Annotated[
        uuid.UUID | None,
        Query(description="Only return item instances whose direct prototype is this item."),
    ] = None,
) -> Page[ItemInstanceOut]:
    """Every item instance for this tenant, optionally filtered to one
    container's contents (?container_id=&recursive=) or to one item's
    instances (?prototype_id=, ADR 0192: "everything unsorted"). `recursive` defaults
    to false - the costlier, cycle-risk-bearing traversal is explicit
    opt-in, not the default (ADR 0020 / task brief) - consistent with
    owned-by-grouped below also being non-recursive by design. Filtering by
    container is an ordinary query-param filter on this same list, unlike
    the structurally-different owned-by grouping, which is its own
    endpoint (ADR 0020).
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    # Resolved once per request, not once per row - reused by every item
    # instance on the page (ADR 0028's addendum), and now also by
    # _visible_owner_predicate below (ADR 0040) rather than a second query.
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    predicate = await _visible_owner_predicate(
        session, tenant_id=tenant_id, user=user, visibility=visibility
    )
    if container_id is not None:
        # Validate container_id belongs to *this* tenant before anything
        # else - a cross-tenant probe must 404 exactly like an unknown id,
        # with no other response difference either.
        await get_entity_or_404(session, container_id, tenant_id)
        stmt = _item_instances_by_container_stmt(
            tenant_id, container_id, recursive=recursive, hidden=visibility.audience_hidden
        ).where(predicate)
    else:
        stmt = (
            select(VItemInstance)
            .where(VItemInstance.tenant_id == tenant_id)
            .where(predicate)
            .options(*eager_load_options(VItemInstance.entity))
            .order_by(VItemInstance.entity_id)
        )
    if prototype_id is not None:
        stmt = stmt.where(
            VItemInstance.entity_id.in_(
                select(EntityPrototype.entity_id).where(
                    EntityPrototype.prototype_id == prototype_id,
                    EntityPrototype.tenant_id == tenant_id,
                )
            )
        )

    async def _item_instances_out(items: Sequence[VItemInstance]) -> list[ItemInstanceOut]:
        # One ancestor walk for the whole page (ADR 0111), and one load of
        # what contents formulas read (ADR 0127).
        ancestry = await prototype_ancestors(
            session, tenant_id=tenant_id, entity_ids=[item.entity_id for item in items]
        )
        await attach_contents(session, [item.entity for item in items], tenant_id=tenant_id)
        await attach_bound(session, items, tenant_id=tenant_id)
        return [
            ItemInstanceOut.from_v_item_instance(
                item, request, visibility=visibility, ancestors=ancestry[item.entity_id]
            )
            for item in items
        ]

    # apaginate is typed to return Any (fastapi_pagination's own signature) -
    # cast rather than suppress, the declared return type is otherwise
    # exact.
    return cast(
        Page[ItemInstanceOut],
        await apaginate(session, stmt, params, transformer=_item_instances_out),
    )


async def _grouped_by_container_response(
    session: SessionDep,
    request: Request,
    *,
    tenant_id: uuid.UUID,
    owner_predicate: ColumnElement[bool],
    visibility: InformationVisibility,
) -> OwnedByResponse:
    """Shared grouped-by-direct-container response builder for both
    GET .../owned-by/{owner_entity_id} and GET .../unowned (ADR 0077) - the
    only difference between the two is which condition `owner_predicate`
    puts on VItemInstance.owner_entity_id (plus, for owned-by, ADR 0040's
    own reachability narrowing); the container-grouping mechanics below
    live in one place rather than two copies that could drift.
    """
    stmt = (
        select(VItemInstance, Containment.parent_entity_id)
        .outerjoin(Containment, Containment.child_entity_id == VItemInstance.entity_id)
        .where(
            owner_predicate,
            VItemInstance.tenant_id == tenant_id,
            await unhidden(session, tenant_id, VItemInstance.entity_id),
            _visible_instance(visibility),
        )
        .options(*eager_load_options(VItemInstance.entity))
        .order_by(Containment.parent_entity_id, VItemInstance.entity_id)
    )
    # Something contained by its own owner is carried in no container of
    # theirs (ADR 0115): it's listed with the loose things, the None group.
    rows = [
        (view, None if container_id == view.owner_entity_id else container_id)
        for view, container_id in (await session.execute(stmt)).all()
    ]

    container_ids = {container_id for _, container_id in rows if container_id is not None}
    containers: dict[uuid.UUID, Entity] = {}
    if container_ids:
        container_entities = (
            await session.execute(
                select(Entity).where(Entity.id.in_(container_ids), Entity.tenant_id == tenant_id)
            )
        ).scalars()
        containers = {entity.id: entity for entity in container_entities}

    ancestry = await prototype_ancestors(
        session, tenant_id=tenant_id, entity_ids=[view.entity_id for view, _ in rows]
    )
    await attach_contents(session, [view.entity for view, _ in rows], tenant_id=tenant_id)
    await attach_bound(session, [view for view, _ in rows], tenant_id=tenant_id)
    groups: dict[uuid.UUID | None, list[ItemInstanceOut]] = {}
    for view, container_id in rows:
        groups.setdefault(container_id, []).append(
            ItemInstanceOut.from_v_item_instance(
                view, request, visibility=visibility, ancestors=ancestry[view.entity_id]
            )
        )

    return OwnedByResponse(
        groups=[
            OwnedGroupOut(
                container=(
                    EntitySummary.from_entity(containers[container_id])
                    if container_id is not None
                    else None
                ),
                item_instances=instances,
            )
            for container_id, instances in groups.items()
        ]
    )


@router.get("/owned-by/{owner_entity_id}")
async def list_item_instances_owned_by(
    tenant_id: uuid.UUID,
    owner_entity_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
) -> OwnedByResponse:
    """Every item instance owned by owner_entity_id, grouped by *direct*
    container only (a None group for uncontained instances) - a one-level
    grouping, not a recursive container-tree walk. Deliberately not
    paginated - bounded by one owner's inventory (ADR 0020 / task brief).
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    # ADR 0040: an owner_entity_id the caller can't reach (not one of their
    # own characters, not GM-reachable, not is_orga) contributes zero rows
    # below - the response comes back as an empty groups list, identical in
    # shape to "this character owns nothing." No separate existence check
    # needed, and no way to distinguish "doesn't exist" from "hidden from
    # you" from the response alone.
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    predicate = await _visible_owner_predicate(
        session, tenant_id=tenant_id, user=user, visibility=visibility
    )
    return await _grouped_by_container_response(
        session,
        request,
        tenant_id=tenant_id,
        owner_predicate=and_(VItemInstance.owner_entity_id == owner_entity_id, predicate),
        visibility=visibility,
    )


@router.get("/held-by/{entity_id}")
async def list_item_instances_held_by(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
) -> HeldByResponse:
    """Everything entity_id holds (ADR 0123): ADR 0099's relation, which is
    exactly the walk reachable_entity_ids makes from it - what it owns, what's
    contained under it at any depth, and whatever sits inside something it
    owns. Grouped by direct container, its own group (a being's Equipped)
    first and always, then carried containers, then what's held elsewhere.

    The holder itself must be one the caller reaches (ADR 0040's sets);
    otherwise 404, like an entity that doesn't exist - the always-present
    first group would name it. Items are filtered as owned-by filters them.
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await get_entity_or_404(session, entity_id, tenant_id)
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    reach = await caller_reach(session, tenant_id=tenant_id, user=user, visibility=visibility)
    if reach is not None and entity_id not in reach:
        raise EntityNotFoundError(
            detail=f"No entity with id {entity_id} in library or repository {tenant_id}"
        )

    held = await reachable_entity_ids(
        session,
        root_entity_ids=frozenset({entity_id}),
        tenant_id=tenant_id,
        excluded=visibility.audience_hidden,
    )
    stmt = (
        select(VItemInstance, Containment.parent_entity_id)
        .outerjoin(Containment, Containment.child_entity_id == VItemInstance.entity_id)
        .where(
            VItemInstance.entity_id.in_(held - {entity_id}),
            _owner_predicate_for(reach),
            await unhidden(session, tenant_id, VItemInstance.entity_id),
            _visible_instance(visibility),
            VItemInstance.tenant_id == tenant_id,
        )
        .options(*eager_load_options(VItemInstance.entity))
        .order_by(VItemInstance.entity_id)
    )
    # A held item in no container can only be one the holder owns, and an
    # owned item in no container is with its owner (ADR 0115, 0123): it joins
    # what the holder contains directly, in the holder's own group.
    rows = [
        (view, entity_id if container_id is None else container_id)
        for view, container_id in (await session.execute(stmt)).all()
    ]

    container_ids = frozenset(container_id for _, container_id in rows) - {entity_id}
    # Through an owner, for a container in no container of its own (ADR 0123).
    paths = await surroundings(session, entity_ids=container_ids, tenant_id=tenant_id)
    carried: dict[uuid.UUID, bool] = {}
    for container_id, path in paths.items():
        carried[container_id] = entity_id in path
        if carried[container_id]:
            paths[container_id] = path[: path.index(entity_id)]

    owner_ids = {view.owner_entity_id for view, _ in rows if view.owner_entity_id is not None}
    named_ids = (
        {entity_id} | container_ids | owner_ids | {a for path in paths.values() for a in path}
    )
    entities = {
        entity.id: entity
        for entity in (
            await session.execute(
                select(Entity).where(Entity.id.in_(named_ids), Entity.tenant_id == tenant_id)
            )
        ).scalars()
    }
    kind_ids = {entity_id} | container_ids
    being_ids = set(
        (
            await session.execute(
                select(Being.entity_id).where(
                    Being.entity_id.in_(kind_ids), Being.tenant_id == tenant_id
                )
            )
        ).scalars()
    )
    instance_ids = set(
        (
            await session.execute(
                select(ItemInstance.entity_id).where(
                    ItemInstance.entity_id.in_(kind_ids), ItemInstance.tenant_id == tenant_id
                )
            )
        ).scalars()
    )

    def kind(container_id: uuid.UUID) -> Literal["being", "item_instance", "other"]:
        if container_id in being_ids:
            return "being"
        return "item_instance" if container_id in instance_ids else "other"

    def summary(some_id: uuid.UUID) -> EntitySummary:
        return EntitySummary.from_entity(entities[some_id])

    def by_name(some_id: uuid.UUID) -> tuple[str, str]:
        return (entities[some_id].name.casefold(), str(some_id))

    ancestry = await prototype_ancestors(
        session, tenant_id=tenant_id, entity_ids=[view.entity_id for view, _ in rows]
    )
    await attach_contents(session, [view.entity for view, _ in rows], tenant_id=tenant_id)
    await attach_bound(session, [view for view, _ in rows], tenant_id=tenant_id)
    items: dict[uuid.UUID, list[ItemInstanceOut]] = {entity_id: []}
    for view, container_id in rows:
        items.setdefault(container_id, []).append(
            ItemInstanceOut.from_v_item_instance(
                view, request, visibility=visibility, ancestors=ancestry[view.entity_id]
            )
        )

    # Carried containers before those held elsewhere; within each, tree
    # order - a container's outermost surroundings first, so a pouch comes
    # right after the backpack it's in.
    ordered = sorted(
        container_ids,
        key=lambda c: (
            not carried[c],
            [by_name(a) for a in reversed(paths[c])] + [by_name(c)],
        ),
    )
    return HeldByResponse(
        groups=[
            HeldGroupOut(
                container=summary(entity_id),
                container_kind=kind(entity_id),
                path=[],
                carried=True,
                item_instances=items[entity_id],
            ),
            *(
                HeldGroupOut(
                    container=summary(c),
                    container_kind=kind(c),
                    path=[summary(a) for a in paths[c]],
                    carried=carried[c],
                    item_instances=items[c],
                )
                for c in ordered
            ),
        ],
        owners=[summary(o) for o in sorted(owner_ids, key=by_name)],
    )


@router.get("/controlled-by/{entity_id}")
async def list_item_instances_controlled_by(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
) -> ControlledByResponse:
    """What entity_id's board shows (ADR 0130, RFC 0031): a being's or a
    group's Controlled item instances, as columns - Equipped for a being,
    Not carried, every controlled container, and read-only columns for
    whatever else holds something of theirs. controlled.py has the rules;
    this walks, loads, names, and orders.

    Access is held-by's: an entity the caller doesn't reach is a 404, the
    same as one that doesn't exist. Within it, Controlled decides what's
    listed, not ADR 0040's owner reach: what the being doesn't know about
    is visible_to_characters' to hide, once knowledge backs it.
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await get_entity_or_404(session, entity_id, tenant_id)
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    reach = await caller_reach(session, tenant_id=tenant_id, user=user, visibility=visibility)
    if reach is not None and entity_id not in reach:
        raise EntityNotFoundError(
            detail=f"No entity with id {entity_id} in library or repository {tenant_id}"
        )

    holder_is_being = (
        await session.execute(
            select(Being.entity_id).where(
                Being.entity_id == entity_id, Being.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none() is not None
    group_ids = await group_ids_for_characters(
        session, character_ids=frozenset({entity_id}), tenant_id=tenant_id
    )
    # What it and its groups own, and everything under either, at any depth.
    walked = await reachable_entity_ids(
        session,
        root_entity_ids=frozenset({entity_id}) | group_ids,
        tenant_id=tenant_id,
        excluded=visibility.audience_hidden,
    )
    # Every containment row under the walk, and every row into what directly
    # holds something in it - a column says when its container holds more
    # than it lists, and a read-only column's container is outside the walk.
    parents = dict(
        (
            await session.execute(
                select(Containment.child_entity_id, Containment.parent_entity_id).where(
                    Containment.child_entity_id.in_(walked), Containment.tenant_id == tenant_id
                )
            )
        )
        .tuples()
        .all()
    )
    parents |= dict(
        (
            await session.execute(
                select(Containment.child_entity_id, Containment.parent_entity_id).where(
                    Containment.parent_entity_id.in_(set(parents.values()) - walked),
                    Containment.tenant_id == tenant_id,
                )
            )
        )
        .tuples()
        .all()
    )
    views = (
        (
            await session.execute(
                select(VItemInstance)
                .where(
                    VItemInstance.entity_id.in_(walked - {entity_id} - group_ids),
                    VItemInstance.tenant_id == tenant_id,
                    await unhidden(session, tenant_id, VItemInstance.entity_id),
                    _visible_instance(visibility),
                )
                .options(*eager_load_options(VItemInstance.entity))
                .order_by(VItemInstance.entity_id)
            )
        )
        .scalars()
        .all()
    )
    holdings = Holdings(
        holder_id=entity_id,
        holder_is_being=holder_is_being,
        group_ids=group_ids,
        parents=parents,
        owners={view.entity_id: view.owner_entity_id for view in views},
    )
    controlled = controlled_ids(holdings)
    shown = [view for view in views if view.entity_id in controlled]

    ancestry = await prototype_ancestors(
        session, tenant_id=tenant_id, entity_ids=[view.entity_id for view in shown]
    )
    await attach_contents(session, [view.entity for view in shown], tenant_id=tenant_id)
    await attach_bound(session, shown, tenant_id=tenant_id)
    items = {
        view.entity_id: ControlledItemInstanceOut(
            **dict(
                ItemInstanceOut.from_v_item_instance(
                    view, request, visibility=visibility, ancestors=ancestry[view.entity_id]
                )
            ),
            # RFC 0031 §4: nothing can be hidden from the being yet.
            visible_to_characters=True,
        )
        for view in shown
    }
    board = columns(
        holdings, controlled, {i for i, item in items.items() if item.is_container is True}
    )

    container_ids = frozenset(c.container_id for c in board if c.container_id is not None)
    paths = await containment_paths(session, entity_ids=container_ids, tenant_id=tenant_id)
    # The whole way up, before a carried path stops short of the being.
    around = {c: list(path) for c, path in paths.items()}
    carried = {c: entity_id in path for c, path in paths.items()}
    for container_id, path in paths.items():
        if carried[container_id]:
            paths[container_id] = path[: path.index(entity_id)]
    owner_ids = {
        item.owner_entity_id for item in items.values() if item.owner_entity_id is not None
    }
    surrounding_ids = {a for path in around.values() for a in path}
    named_ids = container_ids | owner_ids | surrounding_ids
    entities = {
        entity.id: entity
        for entity in (
            await session.execute(
                select(Entity).where(Entity.id.in_(named_ids), Entity.tenant_id == tenant_id)
            )
        ).scalars()
    }
    being_ids = set(
        (
            await session.execute(
                select(Being.entity_id).where(
                    Being.entity_id.in_(container_ids | surrounding_ids),
                    Being.tenant_id == tenant_id,
                )
            )
        ).scalars()
    )
    # Who carries each container (ADR 0134): the nearest being around it.
    carried_by = {c: next((a for a in path if a in being_ids), None) for c, path in around.items()}
    instance_ids = set(
        (
            await session.execute(
                select(ItemInstance.entity_id).where(
                    ItemInstance.entity_id.in_(container_ids), ItemInstance.tenant_id == tenant_id
                )
            )
        ).scalars()
    )

    def kind(container_id: uuid.UUID) -> Literal["being", "item_instance", "other"]:
        if container_id in being_ids:
            return "being"
        return "item_instance" if container_id in instance_ids else "other"

    def summary(some_id: uuid.UUID) -> EntitySummary:
        return EntitySummary.from_entity(entities[some_id])

    def by_name(some_id: uuid.UUID) -> tuple[str, str]:
        return (entities[some_id].name.casefold(), str(some_id))

    def tree_order(container_id: uuid.UUID) -> list[tuple[str, str]]:
        # A container's outermost surroundings first, so a pouch comes right
        # after the backpack it's in, as in held-by.
        return [by_name(a) for a in reversed(paths[container_id])] + [by_name(container_id)]

    def out(column: Column) -> ControlledColumnOut:
        container_id = column.container_id
        # Equipped is the being itself, and Not carried is nowhere.
        path: list[EntitySummary] = []
        is_carried = column.kind == "equipped"
        if container_id is not None and column.kind != "equipped":
            path = [summary(a) for a in paths[container_id]]
            is_carried = carried[container_id]
        carrier = None if container_id is None else carried_by[container_id]
        return ControlledColumnOut(
            kind=column.kind,
            container=None if container_id is None else summary(container_id),
            container_kind=None if container_id is None else kind(container_id),
            path=path,
            carried=is_carried,
            carried_by=None if carrier is None else summary(carrier),
            contents_hidden=column.contents_hidden,
            item_instances=[items[i] for i in column.item_ids],
        )

    def placed(of: ColumnKind) -> list[tuple[uuid.UUID, Column]]:
        return [(c.container_id, c) for c in board if c.kind == of and c.container_id is not None]

    fixed = [c for c in board if c.kind in ("equipped", "not_carried")]
    containers = sorted(
        placed("container"), key=lambda pair: (not carried[pair[0]], tree_order(pair[0]))
    )
    read_only = sorted(placed("read_only"), key=lambda pair: tree_order(pair[0]))
    return ControlledByResponse(
        columns=[out(c) for c in [*fixed, *(c for _, c in containers), *(c for _, c in read_only)]],
        owners=[summary(o) for o in sorted(owner_ids, key=by_name)],
    )


@router.get("/unowned")
async def list_unowned_item_instances(
    tenant_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
) -> OwnedByResponse:
    """Item instances with no owner at all, grouped by direct container the
    same way owned-by/{owner_entity_id} is - the unowned counterpart a GM
    needs to browse unclaimed loot before assigning it (ADR 0077/issue
    #95), returning the identical OwnedByResponse shape so
    apps/inventory-web's existing owner-board rendering works unmodified
    for this case too, with zero client-side reshaping.

    No ADR 0040 predicate needed: ownerless instances are unconditionally
    visible to any tenant participant already (_visible_owner_predicate's
    own first OR-branch) - there's no owner to reach or hide behind.
    Deliberately not paginated, matching owned-by's own precedent.

    Registered after /owned-by/{owner_entity_id} and /by-slug/{slug}, and
    before /{entity_id} below, for the identical wildcard-shadowing reason
    those routes are already ordered that way.
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    return await _grouped_by_container_response(
        session,
        request,
        tenant_id=tenant_id,
        owner_predicate=VItemInstance.owner_entity_id.is_(None),
        visibility=visibility,
    )


@router.get("/by-slug/{slug}")
async def get_item_instance_by_slug(
    tenant_id: uuid.UUID,
    slug: str,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> ItemInstanceOut:
    """ADR 0043. Registered *before* /{entity_id} below, for the identical
    routing-order reason that route's own docstring already documents for
    /owned-by/{owner_entity_id} - a wildcard entity_id segment registered
    first would otherwise greedily match "by-slug" as an id and shadow this
    route entirely.

    Applies the same ADR 0040 read-visibility predicate as GET
    /{entity_id} - a slug is just an alternate way to name an instance, not
    a separate, unfiltered lookup path into someone else's hidden
    inventory.
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    predicate = await _visible_owner_predicate(
        session, tenant_id=tenant_id, user=user, visibility=visibility
    )
    stmt = (
        select(VItemInstance)
        .where(
            VItemInstance.tenant_id == tenant_id,
            VItemInstance.slug == slug,
            predicate,
        )
        .options(*eager_load_options(VItemInstance.entity))
    )
    view = (await session.execute(stmt)).scalar_one_or_none()
    if view is None:
        raise ItemInstanceSlugNotFoundError(
            detail=f"No item instance with slug {slug!r} in library or repository {tenant_id}"
        )
    await attach_contents(session, [view.entity], tenant_id=tenant_id)
    await attach_bound(session, [view], tenant_id=tenant_id)
    response.headers["ETag"] = etag_for(view.entity.updated_at)
    return ItemInstanceOut.from_v_item_instance(
        view,
        request,
        visibility=visibility,
        ancestors=await ancestors_of(session, tenant_id=tenant_id, entity_id=view.entity_id),
    )


@router.get("/{entity_id}")
async def get_item_instance(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> ItemInstanceOut:
    """Not in the original task brief, added for REST symmetry with
    GET /items/{entity_id} - a resource with a list and filtered views but
    no direct single-item lookup by id would be a real gap.

    Registered *after* /owned-by/{owner_entity_id} above - FastAPI/Starlette
    matches routes in registration order, and a wildcard path segment here
    would otherwise greedily match "owned-by" as an entity_id and shadow
    that route entirely. Confirmed empirically (not just reasoned through)
    that getting this order backwards really does break /owned-by/... with
    a 422, not just in theory.
    """
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    # ADR 0040: an item instance the caller can't reach 404s here, the same
    # "no row matched" path an unknown or cross-tenant id already takes -
    # existence hidden, not a redacted 200. _item_instance_out below (used
    # only after an already-independently-authorized write) deliberately
    # does not pass this predicate - see _visible_owner_predicate's own
    # docstring for why that would be a real bug, not just a redundant
    # extra check.
    predicate = await _visible_owner_predicate(
        session, tenant_id=tenant_id, user=user, visibility=visibility
    )
    view = await _get_v_item_instance_or_404(
        tenant_id, entity_id, session, extra_predicate=predicate
    )
    response.headers["ETag"] = etag_for(view.entity.updated_at)
    return ItemInstanceOut.from_v_item_instance(
        view,
        request,
        visibility=visibility,
        ancestors=await ancestors_of(session, tenant_id=tenant_id, entity_id=view.entity_id),
    )


async def _get_v_item_instance_or_404(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    session: SessionDep,
    *,
    extra_predicate: ColumnElement[bool] | None = None,
) -> VItemInstance:
    stmt = (
        select(VItemInstance)
        .where(VItemInstance.entity_id == entity_id, VItemInstance.tenant_id == tenant_id)
        .options(*eager_load_options(VItemInstance.entity))
    )
    if extra_predicate is not None:
        stmt = stmt.where(extra_predicate)
    view = (await session.execute(stmt)).scalar_one_or_none()
    if view is None:
        raise ItemInstanceNotFoundError(
            detail=f"No item instance with id {entity_id} in library or repository {tenant_id}"
        )
    # What a contents formula reads (ADR 0127), and whether it's bound (ADR
    # 0129), which may depend on it.
    await attach_contents(session, [view.entity], tenant_id=tenant_id)
    await attach_bound(session, [view], tenant_id=tenant_id)
    return view


async def _get_item_instance_entity_or_404(
    tenant_id: uuid.UUID, entity_id: uuid.UUID, session: SessionDep
) -> Entity:
    """Loads the writable Entity row for a known item instance - PATCH/
    DELETE/the owner+container actions act on Entity/Ownership/Containment
    directly, mirroring routers/items.py's own view-for-reads/table-for-
    writes split.
    """
    stmt = (
        select(Entity)
        .join(ItemInstance, ItemInstance.entity_id == Entity.id)
        .where(Entity.id == entity_id, Entity.tenant_id == tenant_id)
    )
    entity = (await session.execute(stmt)).scalar_one_or_none()
    if entity is None:
        raise ItemInstanceNotFoundError(
            detail=f"No item instance with id {entity_id} in library or repository {tenant_id}"
        )
    return entity


async def _item_instance_out(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    response: Response | None,
    session: SessionDep,
    user: CurrentUser,
) -> ItemInstanceOut:
    """response is None only for bulk-assign's per-item results (ADR 0044) -
    a batch response representing N resources has no single ETag of its
    own to set, unlike every single-item route that calls this.
    """
    view = await _get_v_item_instance_or_404(tenant_id, entity_id, session)
    ancestors = await ancestors_of(session, tenant_id=tenant_id, entity_id=view.entity_id)
    # Who may read the information of both, as far as `can_see` needs it (ADR 0285).
    reader = await resolve_information_reader(
        session,
        user_id=user.id,
        tenant_id=tenant_id,
        entry_ids=[view.entity_id, *(a.id for a in ancestors)],
        information=[
            information
            for entity in (view.entity, *ancestors)
            for information in entity.information
        ],
    )
    if response is not None:
        response.headers["ETag"] = etag_for(view.entity.updated_at)
    return ItemInstanceOut.from_v_item_instance(
        view, request, visibility=reader, ancestors=ancestors
    )


async def _current_owner_character_id(
    session: SessionDep, *, entity_id: uuid.UUID, tenant_id: uuid.UUID
) -> uuid.UUID | None:
    stmt = select(Ownership.owner_character_id).where(
        Ownership.owned_entity_id == entity_id, Ownership.tenant_id == tenant_id
    )
    return (await session.execute(stmt)).scalar_one_or_none()


async def _authorize_create_instance(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    owner_character_id: uuid.UUID | None,
) -> bool:
    """RFC 0005's instantiate authorization, and RFC 0034's self-service
    (ADR 0186). Returns whether the caller has standing *only* through
    self-service, which the caller of this then holds to its conditions.

    A manager - can_manage_campaign on any one of the owner's campaigns (a
    group's are its members'), or for an ownerless instance on any campaign in
    the tenant - is judged by the manager rules and nothing else, a GM who
    also plays included. Otherwise the owner must be a character the caller
    plays through one of their own seats, with at least one of them switched
    on (`self_service_standing`): a group is not an owner under self-service.
    """
    if owner_character_id is not None:
        if await _manages_owner(session, tenant_id=tenant_id, user=user, owner=owner_character_id):
            return False
        standing = await self_service_standing(
            session, user_id=user.id, tenant_id=tenant_id, character_entity_id=owner_character_id
        )
        if standing is True:
            return True
        if standing is False:
            raise SelfServiceDisabledError(
                detail=(
                    "Making your own items is switched off for this character: ask the GM of "
                    "one of its campaigns."
                )
            )
    elif await can_manage_any_campaign_in_tenant(session, user_id=user.id, tenant_id=tenant_id):
        return False
    raise ItemInstanceManagementForbiddenError(
        detail="Not authorized to create an item instance for that owner"
    )


async def _check_self_service_create(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    owner_id: uuid.UUID,
    prototype_id: uuid.UUID,
    prototype_is_public: bool,
    slug: str | None,
    container_id: uuid.UUID | None,
) -> None:
    """What self-service may make (RFC 0034 §4, ADR 0186): a public item,
    with no slug of its own, owned and not carried - or inside something the
    character already holds. A non-public item is answered as an unknown one,
    so the call doesn't say which items exist."""
    if not prototype_is_public:
        raise InvalidItemPrototypeError(
            detail=f"{prototype_id} is not a base item in library or repository {tenant_id}"
        )
    if slug is not None:
        raise ItemInstanceManagementForbiddenError(
            detail="A slug is the GM's to name: leave it out when making your own item."
        )
    if container_id is not None:
        held = await reachable_entity_ids(
            session, root_entity_ids=frozenset({owner_id}), tenant_id=tenant_id
        )
        if container_id == owner_id or container_id not in held:
            raise ItemInstanceManagementForbiddenError(
                detail="You can only make your own item inside something your character holds."
            )


async def _manages_owner(
    session: SessionDep, *, tenant_id: uuid.UUID, user: CurrentUser, owner: uuid.UUID
) -> bool:
    """A GM of any campaign the owner plays in - for a group, any campaign
    one of its members plays in (ADR 0124); for a being or group in no
    campaign, any GM or administrator of the tenant (ADR 0151)."""
    return await can_manage_owner(
        session, user_id=user.id, owner_entity_id=owner, tenant_id=tenant_id
    )


async def _authorize_override(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    owner: uuid.UUID | None,
    lifting: bool = False,
) -> None:
    """`override: true` (ADR 0128, 0129) and `lift_binding: true` (ADR 0129)
    are the item's GM's alone: a GM of a campaign its owner plays in, or for
    an item nobody owns any GM in the tenant - the GM half of ADR 0124's
    rule. Refused up front, whether or not the write would have needed it."""
    if owner is not None:
        if await _manages_owner(session, tenant_id=tenant_id, user=user, owner=owner):
            return
    elif await can_manage_any_campaign_in_tenant(session, user_id=user.id, tenant_id=tenant_id):
        return
    what = "lift its binding" if lifting else "move it or give it anyway"
    raise OverrideForbiddenError(detail=f"Only a GM of this item's owner can {what}.")


async def _gm_flags(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    entity_id: uuid.UUID,
    override: bool,
    lift: bool,
) -> bool:
    """Authorizes a write's `override` and `lift_binding` against the item's
    current owner, then lifts its binding (ADR 0129) before the write's
    checks run. Returns whether a binding was lifted."""
    if not (override or lift):
        return False
    await _authorize_override(
        session,
        tenant_id=tenant_id,
        user=user,
        owner=await _current_owner_character_id(session, entity_id=entity_id, tenant_id=tenant_id),
        lifting=lift,
    )
    return lift and await lift_binding(session, tenant_id=tenant_id, entity_id=entity_id)


# What a write to an existing instance changes (ADR 0124): where it is, or who
# owns it.
WriteKind = Literal["move", "give"]


async def _change_kind(
    session: SessionDep, *, tenant_id: uuid.UUID, entity_id: uuid.UUID, owner: uuid.UUID | None
) -> WriteKind:
    """A split or an assignment naming an owner gives it away only if that
    owner isn't already its owner (ADR 0124)."""
    if owner is None:
        return "move"
    current = await _current_owner_character_id(session, entity_id=entity_id, tenant_id=tenant_id)
    return "move" if owner == current else "give"


async def _authorize_instance_write(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    entity_id: uuid.UUID,
    kind: WriteKind = "move",
) -> None:
    """RFC 0005's self-or-managed check for writes to an *existing*
    instance, checked against its current state before the write, and split
    by what the write changes (ADR 0124):

    - "move" (its container, merging, splitting in place, editing it): anyone
      whose characters or groups reach it - moving your own sword, or the
      party's rope in your backpack, is acting on what you hold.
    - "give" (its owner, splitting to another owner, deleting it): for an
      owned instance, only whoever controls the owner - one of the caller's
      characters or groups is the owner. Carrying someone else's sword lets
      you move it, not give it away.

    Either way a GM of the owner's campaigns may, and an ownerless instance
    keeps the "move" rule for both: anyone who reaches it, or any GM in the
    tenant.
    """
    current_owner_id = await _current_owner_character_id(
        session, entity_id=entity_id, tenant_id=tenant_id
    )
    holds = await can_self_manage_entity(
        session, entity_id=entity_id, user_id=user.id, tenant_id=tenant_id
    )
    if kind == "give" and current_owner_id is not None:
        controlled = await controlled_holder_entity_ids(
            session, user_id=user.id, tenant_id=tenant_id
        )
        if current_owner_id in controlled:
            return
    elif holds:
        return
    if current_owner_id is not None:
        if await _manages_owner(session, tenant_id=tenant_id, user=user, owner=current_owner_id):
            return
    elif await can_manage_any_campaign_in_tenant(session, user_id=user.id, tenant_id=tenant_id):
        return
    if holds:
        raise ItemNotYoursToGiveError(
            detail=(
                f"Item instance {entity_id} belongs to someone else: you can move it, but only "
                "its owner or a GM can give it away or destroy it."
            )
        )
    raise ItemInstanceManagementForbiddenError(
        detail=f"Not authorized to manage item instance {entity_id}"
    )


@router.post("", status_code=201)
async def create_item_instance(
    tenant_id: uuid.UUID,
    body: ItemInstanceCreate,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
) -> ItemInstanceOut:
    proto_stmt = (
        select(Entity, Item.in_public_catalog, Item.starts_inactive)
        .join(Item, Item.entity_id == Entity.id)
        .where(Entity.id == body.prototype_id, Entity.tenant_id == tenant_id)
    )
    proto_row = (await session.execute(proto_stmt)).one_or_none()
    if proto_row is None:
        raise InvalidItemPrototypeError(
            detail=f"{body.prototype_id} is not a base item in library or repository {tenant_id}"
        )
    prototype_entity, prototype_is_public, prototype_starts_inactive = proto_row

    self_service = await _authorize_create_instance(
        session, tenant_id=tenant_id, user=user, owner_character_id=body.owner_character_id
    )
    if self_service and body.owner_character_id is not None:
        await _check_self_service_create(
            session,
            tenant_id=tenant_id,
            owner_id=body.owner_character_id,
            prototype_id=body.prototype_id,
            prototype_is_public=prototype_is_public,
            slug=body.slug,
            container_id=body.container_entity_id,
        )
    if body.override:
        await _authorize_override(
            session, tenant_id=tenant_id, user=user, owner=body.owner_character_id
        )

    if body.slug is not None:
        # Every entity's slug lives in entity_slug since ADR 0107, so this is
        # unique across the tenant, not only among item instances.
        slug_stmt = select(EntitySlug.entity_id).where(
            EntitySlug.tenant_id == tenant_id, EntitySlug.slug == body.slug
        )
        if (await session.execute(slug_stmt)).first() is not None:
            raise ItemInstanceSlugConflictError(
                detail=f"Slug {body.slug!r} is already in use in library or repository {tenant_id}"
            )

    if body.container_entity_id is not None:
        await require_physical_container(session, body.container_entity_id)
    # Created inside something is put there: capacity counts (ADR 0128).
    check = (
        None
        if body.container_entity_id is None or body.override
        else await CapacityCheck.start(
            session, tenant_id=tenant_id, target_id=body.container_entity_id
        )
    )
    entity = Entity(
        tenant_id=tenant_id,
        name=body.name if body.name is not None else prototype_entity.name,
        created_by=user.id,
        updated_by=user.id,
    )
    session.add(entity)
    await session.flush()
    # It starts as its prototype says unless the caller says (ADR 0447).
    session.add(
        ItemInstance(
            entity_id=entity.id,
            tenant_id=tenant_id,
            active=body.active if body.active is not None else not prototype_starts_inactive,
        )
    )
    if body.slug is not None:
        session.add(EntitySlug(entity_id=entity.id, tenant_id=tenant_id, slug=body.slug))
    session.add(
        EntityPrototype(entity_id=entity.id, prototype_id=body.prototype_id, tenant_id=tenant_id)
    )
    if body.owner_character_id is not None:
        session.add(
            Ownership(
                owned_entity_id=entity.id,
                owner_character_id=body.owner_character_id,
                tenant_id=tenant_id,
            )
        )
    if body.container_entity_id is not None:
        session.add(
            Containment(
                child_entity_id=entity.id,
                parent_entity_id=body.container_entity_id,
                tenant_id=tenant_id,
                quantity=body.quantity,  # a stack of that many (ADR 0140)
            )
        )
        if check is not None:
            await check.finish(moved_ids=[entity.id])
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.created",
        target_type="item_instance",
        target_id=entity.id,
        detail=_overridden(f"prototype={body.prototype_id}", body.override),
    )
    # A new instance created straight into someone's possession is "received".
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[Change(entity_id=entity.id, before=frozenset(), both_kind=None)],
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    response.headers["Location"] = str(
        request.url_for("get_item_instance", tenant_id=tenant_id, entity_id=entity.id)
    )
    return await _item_instance_out(tenant_id, entity.id, request, response, session, user)


def _flatten(created: list[Created]) -> list[Created]:
    flat: list[Created] = []
    for item in created:
        flat.append(item)
        flat.extend(_flatten(item.children))
    return flat


@router.post(
    "/from-pack",
    status_code=201,
    responses={200: {"model": PackGivenOut, "description": "A dry run: what would be made."}},
)
async def create_item_instances_from_pack(
    tenant_id: uuid.UUID,
    body: GivePackRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    dry_run: Annotated[bool, Query()] = False,
) -> PackGivenOut:
    """Hands out what a pack's public description lists, to a being or a
    group, in one transaction (ADR 0149): `POST /item-instances` for a whole
    pack. The caller needs the same standing as for creating an instance
    owned by that owner, checked before anything is read, so someone who may
    not learns nothing of the pack. dry_run does all of it, capacity
    included, and rolls it back (so `200`, not `201`, and ids that name
    nothing).
    """
    self_service = await _authorize_create_instance(
        session, tenant_id=tenant_id, user=user, owner_character_id=body.owner_entity_id
    )
    if body.override:
        await _authorize_override(
            session, tenant_id=tenant_id, user=user, owner=body.owner_entity_id
        )
    created = await hand_out(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        pack_id=body.pack_id,
        owner_id=body.owner_entity_id,
        override=body.override,
        public_only=self_service,
    )

    async def out(item: Created) -> PackItemOut:
        return PackItemOut(
            item_instance=await _item_instance_out(
                tenant_id, item.entity_id, request, None, session, user
            ),
            children=[await out(child) for child in item.children],
        )

    answer = PackGivenOut(
        pack_id=body.pack_id,
        owner_entity_id=body.owner_entity_id,
        dry_run=dry_run,
        created=[await out(item) for item in created],
    )
    if dry_run:
        await session.rollback()
        response.status_code = 200
        return answer

    made = _flatten(created)
    for item in made:
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.created",
            target_type="item_instance",
            target_id=item.entity_id,
            detail=_overridden(
                f"prototype={item.prototype_id}; pack={body.pack_id}", body.override
            ),
        )
    # New and in someone's possession: each holder is told what they received.
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[
            Change(entity_id=item.entity_id, before=frozenset(), both_kind=None) for item in made
        ],
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return answer


async def _change_prototype(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    entity: Entity,
    prototype_id: uuid.UUID | None,
) -> None:
    """What an instance is, changed (ADR 0192): its prototype link replaced by
    one other base item, the name, notes, owner and container as they were.
    A manager's alone - a GM of the owner's campaigns, or for an ownerless
    instance any GM in the tenant - since it changes what a player's thing
    is. Recorded in the activity log, and told to the holders as `sorted`
    (the feed, every item) with one summary notification (a window, ADR 0192).
    """
    owner = await _current_owner_character_id(session, entity_id=entity.id, tenant_id=tenant_id)
    manages = (
        await _manages_owner(session, tenant_id=tenant_id, user=user, owner=owner)
        if owner is not None
        else await can_manage_any_campaign_in_tenant(session, user_id=user.id, tenant_id=tenant_id)
    )
    if not manages:
        raise ItemInstanceManagementForbiddenError(
            detail="Only a GM can change what an item instance is."
        )
    if prototype_id is None:
        raise InvalidItemPrototypeError(detail="prototype_id can't be null")
    proto_row = (
        await session.execute(
            select(Entity.name)
            .join(Item, Item.entity_id == Entity.id)
            .where(Entity.id == prototype_id, Entity.tenant_id == tenant_id)
        )
    ).one_or_none()
    if proto_row is None:
        raise InvalidItemPrototypeError(
            detail=f"{prototype_id} is not a base item in library or repository {tenant_id}"
        )
    links = list(
        (
            await session.execute(
                select(EntityPrototype).where(
                    EntityPrototype.entity_id == entity.id, EntityPrototype.tenant_id == tenant_id
                )
            )
        ).scalars()
    )
    if [link.prototype_id for link in links] == [prototype_id]:
        return
    before = await holders(session, tenant_id=tenant_id, entity_id=entity.id)
    for link in links:
        await session.delete(link)
    await session.flush()
    session.add(
        EntityPrototype(entity_id=entity.id, prototype_id=prototype_id, tenant_id=tenant_id)
    )
    entity.updated_by = user.id
    await session.flush()
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.prototype_changed",
        target_type="item_instance",
        target_id=entity.id,
        detail=(
            f"prototype={prototype_id}; was={','.join(str(link.prototype_id) for link in links)}"
        ),
    )
    written = await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[
            Change(
                entity_id=entity.id,
                before=before,
                both_kind="sorted",
                detail=f"prototype={proto_row[0]}",
            )
        ],
    )
    await notify_items_sorted(session, tenant_id=tenant_id, actor_id=user.id, changes=written)


@router.patch("/{entity_id}")
async def update_item_instance(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: ItemInstanceUpdate,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ItemInstanceOut:
    """A rename - deliberately not recorded in the activity log (ADR 0084:
    descriptive-content edits are excluded; `updated_by` already says who
    last touched it) - and, for a manager, a change of prototype (ADR 0192).
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(session, tenant_id=tenant_id, user=user, entity_id=entity_id)
    update = body.model_dump(exclude_unset=True)
    if "active" in update:
        # The holder flips the switch by the rule that lets them edit the instance (ADR 0447); it
        # moves nothing and frees nothing.
        instance = await session.get_one(ItemInstance, entity_id)
        if instance.active != update["active"]:
            instance.active = update["active"]
            entity.updated_by = user.id
            entity.updated_at = func.now()
            # What it gave its holder while it was on goes when it is switched off (ADR 0456).
            await session.flush()
            holder = await session.scalar(
                select(Containment.parent_entity_id).where(Containment.child_entity_id == entity_id)
            )
            if holder is not None:
                await revoke_orphans(
                    session, tenant_id=tenant_id, actor_id=user.id, holder_ids={holder}
                )
    if "prototype_id" in update:
        await _change_prototype(
            session,
            tenant_id=tenant_id,
            user=user,
            entity=entity,
            prototype_id=update["prototype_id"],
        )
    if "name" in update:
        renamed = update["name"] != entity.name
        entity.name = update["name"]
        entity.updated_by = user.id
        if renamed:
            # Not an activity-log event (above), but it is one for the people
            # holding the item (ADR 0099).
            await record_change(
                session,
                tenant_id=tenant_id,
                actor_id=user.id,
                changes=[
                    Change(
                        entity_id=entity_id,
                        before=await holders(session, tenant_id=tenant_id, entity_id=entity_id),
                        both_kind="renamed",
                    )
                ],
            )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(tenant_id, entity_id, request, response, session, user)


@router.delete("/{entity_id}", status_code=204)
async def delete_item_instance(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    split: Annotated[bool, Query()] = False,
) -> None:
    """A cascade delete - an instance has nothing else depending on it the
    way a base item does (ADR 0018) - except for what's inside it, which
    moves out to where it was first (ADR 0128), keeping its counts. From a
    container in none, that's out of every container (ADR 0132): a stack
    there refuses the delete unless `split` sets it down as single items.
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(
        session, tenant_id=tenant_id, user=user, entity_id=entity_id, kind="give"
    )
    await require_no_learning(session, tenant_id, entity_id=entity_id)
    # What it gave goes with it, and the features it has, before what is inside moves out
    # (ADR 0454, 0456).
    await revoke_by_sources(session, tenant_id=tenant_id, actor_id=user.id, source_ids={entity_id})
    await delete_held_features(session, tenant_id=tenant_id, holder_ids={entity_id})
    kept = await _keep_contents(
        session, tenant_id=tenant_id, actor_id=user.id, container=entity, split=split
    )
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.deleted",
        target_type="item_instance",
        target_id=entity_id,
        detail=f"contents moved out: {kept}" if kept else None,
    )
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[
            Change(
                entity_id=entity_id,
                before=await holders(session, tenant_id=tenant_id, entity_id=entity_id),
                both_kind=None,
                deleted=True,
                entity_name=entity.name,
            )
        ],
    )
    from lorenzo_api.routers.information_links import require_verdicts_visible_for_delete

    await require_verdicts_visible_for_delete(
        session, tenant_id=tenant_id, user=user, entity_ids={entity_id}
    )
    await session.delete(entity)
    await session.commit()


async def _set_down_pieces(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    stack_id: uuid.UUID,
    quantity: int,
    actor_id: uuid.UUID,
) -> list[uuid.UUID]:
    """A stack of `quantity` set down (ADR 0132): out of every container it
    has no count, so it becomes that many single items. The stack itself is
    one of them, keeping its id, information, notes and slug; this makes the
    other `quantity - 1`, each a new instance of the same prototype(s), with
    the same owner and a copy of every stat value (and stat group) the stack
    has of its own - so a +1 or a lifted binding holds for every piece. None
    is in a container; the caller removes the stack's own containment row.
    Returns the new pieces' ids."""
    stack = await session.get_one(Entity, stack_id)
    # A piece is the stack's own kind of thing, its switch as it is (ADR 0447).
    stack_active = await session.scalar(
        select(ItemInstance.active).where(
            ItemInstance.entity_id == stack_id, ItemInstance.tenant_id == tenant_id
        )
    )
    prototype_ids = (
        await session.scalars(
            select(EntityPrototype.prototype_id)
            .where(EntityPrototype.entity_id == stack_id, EntityPrototype.tenant_id == tenant_id)
            .order_by(EntityPrototype.position, EntityPrototype.prototype_id)
        )
    ).all()
    owner_id = await _current_owner_character_id(session, entity_id=stack_id, tenant_id=tenant_id)
    stats = (
        await session.scalars(
            select(EntityStat).where(
                EntityStat.entity_id == stack_id, EntityStat.tenant_id == tenant_id
            )
        )
    ).all()
    group_ids = (
        await session.scalars(
            select(EntityStatGroup.stat_group_id).where(
                EntityStatGroup.entity_id == stack_id, EntityStatGroup.tenant_id == tenant_id
            )
        )
    ).all()
    pieces: list[uuid.UUID] = []
    for _ in range(quantity - 1):
        piece = Entity(
            tenant_id=tenant_id, name=stack.name, created_by=actor_id, updated_by=actor_id
        )
        session.add(piece)
        await session.flush()
        session.add(
            ItemInstance(entity_id=piece.id, tenant_id=tenant_id, active=stack_active is not False)
        )
        session.add_all(
            EntityPrototype(
                entity_id=piece.id,
                prototype_id=prototype_id,
                tenant_id=tenant_id,
                position=position,
            )
            for position, prototype_id in enumerate(prototype_ids)
        )
        if owner_id is not None:
            session.add(
                Ownership(
                    owned_entity_id=piece.id, owner_character_id=owner_id, tenant_id=tenant_id
                )
            )
        session.add_all(
            EntityStatGroup(entity_id=piece.id, stat_group_id=group_id, tenant_id=tenant_id)
            for group_id in group_ids
        )
        session.add_all(
            EntityStat(
                entity_id=piece.id,
                stat_definition_id=stat.stat_definition_id,
                tenant_id=tenant_id,
                value_int=stat.value_int,
                value_text=stat.value_text,
                value_float=stat.value_float,
                value_bool=stat.value_bool,
                dice_count=stat.dice_count,
                dice_sides=stat.dice_sides,
                dice_drop_mode=stat.dice_drop_mode,
                dice_drop_count=stat.dice_drop_count,
            )
            for stat in stats
        )
        pieces.append(piece.id)
    await session.flush()
    return pieces


def _stack_detail(what: str, quantity: int) -> str:
    """Why a stack refuses to be set down (ADR 0115, 0132), and the way out."""
    return (
        f"{what} a stack of {quantity}: out of every container it can't keep its count. "
        f"Set it down with split=true to make it {quantity} single items."
    )


async def _keep_contents(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    actor_id: uuid.UUID,
    container: Entity,
    split: bool = False,
) -> int:
    """Before a container is deleted, what's directly inside it moves to
    where the container was (ADR 0128, RFC 0030 §10): into its own
    container, or, for a container in none, out of every container - set
    down, not handed to its owner (ADR 0132). A stack can't leave every
    container with its count, so it refuses the delete unless `split`, which
    sets it down as single items. Counts are kept otherwise, and capacity
    isn't checked: what was inside was already being carried. Returns how
    many moved."""
    inside = (
        (
            await session.execute(
                select(Containment).where(
                    Containment.parent_entity_id == container.id,
                    Containment.tenant_id == tenant_id,
                )
            )
        )
        .scalars()
        .all()
    )
    if not inside:
        return 0
    own = await session.get(Containment, container.id)
    destination = own.parent_entity_id if own is not None else None
    changes: list[Change] = []
    for row in inside:
        # A cycle can make the destination the thing itself.
        target = destination if destination != row.child_entity_id else None
        if target is None and row.quantity > 1 and not split:
            name = await session.scalar(select(Entity.name).where(Entity.id == row.child_entity_id))
            raise StackNeedsContainerError(
                detail=_stack_detail(f"{container.name} holds {name},", row.quantity)
            )
        before = await holders(session, tenant_id=tenant_id, entity_id=row.child_entity_id)
        if target is None:
            if row.quantity > 1:
                pieces = await _set_down_pieces(
                    session,
                    tenant_id=tenant_id,
                    stack_id=row.child_entity_id,
                    quantity=row.quantity,
                    actor_id=actor_id,
                )
                changes.extend(
                    Change(entity_id=p, before=frozenset(), both_kind=None) for p in pieces
                )
            await session.delete(row)
        else:
            row.parent_entity_id = target
        changes.append(Change(entity_id=row.child_entity_id, before=before, both_kind="moved"))
    await session.flush()
    await record_change(session, tenant_id=tenant_id, actor_id=actor_id, changes=changes)
    return len(inside)


async def _perform_set_owner(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    owner_character_id: uuid.UUID,
    override: bool = False,
) -> bool:
    """Core owner-set mechanics only - no auth, no If-Match, no response
    shaping, no commit - shared by the single-item PUT .../owner route and
    bulk-assign's own quantity-omitted branch (ADR 0044), so the two can't
    drift. Returns whether the owner actually changed (the single-item
    route only logs a real change, ADR 0084).

    A bound item's owner can't change (ADR 0129) unless `override` - the
    caller has authorized that already.
    """
    existing = await session.get(Ownership, entity_id)
    if existing is not None:
        if existing.owner_character_id == owner_character_id:
            return False
        if not override:
            await refuse_owner_change(session, tenant_id=tenant_id, entity_id=entity_id)
        existing.owner_character_id = owner_character_id
    else:
        session.add(
            Ownership(
                owned_entity_id=entity_id,
                owner_character_id=owner_character_id,
                tenant_id=tenant_id,
            )
        )
    return True


@dataclass
class _HandOver:
    """move_to_owner's move into the new owner's hands (ADR 0115), in two
    steps around the ownership write, for PUT .../owner and bulk-assign
    alike: `start` before anything is written, `finish` after.

    `start` locks the owner's chain for capacity (ADR 0128) and measures it,
    as _perform_split does, before the ownership row is written. A
    bulk-assign takes every chain it hands over to before its first entry
    (lock_ahead), then writes its entries' ownership rows: holding this
    one's row while waiting on that chain, each would wait on the other.
    `finish` checks binding (ADR 0129) against the new owner and moves it.
    Neither checks anything under `override`.
    """

    session: SessionDep
    tenant_id: uuid.UUID
    entity_id: uuid.UUID
    owner_id: uuid.UUID
    override: bool
    # False when not asked to, or already in its owner's hands.
    moving: bool
    check: CapacityCheck | None

    @classmethod
    async def start(
        cls,
        session: SessionDep,
        *,
        tenant_id: uuid.UUID,
        entity_id: uuid.UUID,
        owner_id: uuid.UUID,
        move: bool,
        override: bool,
    ) -> _HandOver:
        existing = await session.get(Containment, entity_id) if move else None
        moving = move and (existing is None or existing.parent_entity_id != owner_id)
        check = (
            await CapacityCheck.start(session, tenant_id=tenant_id, target_id=owner_id)
            if moving and not override
            else None
        )
        return cls(session, tenant_id, entity_id, owner_id, override, moving, check)

    async def finish(self) -> bool:
        """Returns whether it moved."""
        if not self.moving:
            return False
        binding = (
            None
            if self.override
            else await BindingCheck.start(
                self.session, tenant_id=self.tenant_id, moved_id=self.entity_id
            )
        )
        await _contain(
            self.session,
            tenant_id=self.tenant_id,
            entity_id=self.entity_id,
            container_entity_id=self.owner_id,
            existing=await self.session.get(Containment, self.entity_id),
            binding=binding,
            check=self.check,
        )
        return True


@router.put("/{entity_id}/owner")
async def set_item_instance_owner(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: SetOwnerRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ItemInstanceOut:
    """Owner as a singular sub-resource, not an RPC verb - PUT replaces the
    relationship (ownership already enforces at most one owner per entity
    at the schema level, ADR 0025), giving "transfer to a new owner" and
    "set an owner for the first time" the same call shape.

    move_to_owner (ADR 0115) hands it over: it's also contained by its new
    owner, out of any container it was in, its stack count riding along.
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(
        session, tenant_id=tenant_id, user=user, entity_id=entity_id, kind="give"
    )
    lifted = await _gm_flags(
        session,
        tenant_id=tenant_id,
        user=user,
        entity_id=entity_id,
        override=body.override,
        lift=body.lift_binding,
    )

    before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
    hand_over = await _HandOver.start(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        owner_id=body.owner_character_id,
        move=body.move_to_owner,
        override=body.override,
    )
    changed = await _perform_set_owner(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        owner_character_id=body.owner_character_id,
        override=body.override,
    )
    moved = await hand_over.finish()
    if changed:
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.owner_set",
            target_type="item_instance",
            target_id=entity_id,
            detail=_overridden(f"owner={body.owner_character_id}", body.override, lifted=lifted),
        )
    if moved:
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.container_set",
            target_type="item_instance",
            target_id=entity_id,
            detail=_overridden(f"container={body.owner_character_id}", body.override),
        )
    if changed or moved:
        await record_change(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            changes=[
                Change(entity_id=entity_id, before=before, both_kind=None if changed else "moved")
            ],
        )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(tenant_id, entity_id, request, response, session, user)


@router.delete("/{entity_id}/owner")
async def clear_item_instance_owner(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    override: Annotated[bool, Query()] = False,
    lift_binding: Annotated[bool, Query()] = False,
) -> ItemInstanceOut:
    """200 + the parent resource, not 204 - deleting a *singular sub-
    resource* leaves the parent itself intact, and returning nothing would
    just force an immediate follow-up GET (ADR 0032/RFC 0005).

    A bound item's owner can't be cleared (ADR 0129); `override` and
    `lift_binding` are query parameters here, with no body to carry them.
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(
        session, tenant_id=tenant_id, user=user, entity_id=entity_id, kind="give"
    )
    lifted = await _gm_flags(
        session,
        tenant_id=tenant_id,
        user=user,
        entity_id=entity_id,
        override=override,
        lift=lift_binding,
    )

    existing = await session.get(Ownership, entity_id)
    if existing is not None:
        if not override:
            await refuse_owner_change(session, tenant_id=tenant_id, entity_id=entity_id)
        before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
        await session.delete(existing)
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.owner_cleared",
            target_type="item_instance",
            target_id=entity_id,
            detail=_overridden(f"owner={existing.owner_character_id}", override, lifted=lifted),
        )
        await record_change(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            changes=[Change(entity_id=entity_id, before=before, both_kind=None)],
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(tenant_id, entity_id, request, response, session, user)


async def _perform_set_container(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    container_entity_id: uuid.UUID,
    override: bool = False,
) -> bool:
    """Core container-set mechanics only - no auth, no If-Match, no
    response shaping, no commit - shared by the single-item PUT
    .../container route and bulk-move's own per-item mutation (ADR 0065),
    so the two can't drift, the same _perform_split/_perform_set_owner
    extraction ADR 0044 already established. No cycle check - ADR 0016
    deliberately allows containment cycles ("game worlds can be
    legitimately non-Euclidean"), unchanged by this extraction. Returns
    whether the container actually changed (ADR 0084 logs only real moves).

    Checks binding (ADR 0129) and capacity (ADR 0128) unless `override` -
    the caller has authorized that already.
    """
    existing = await session.get(Containment, entity_id)
    if existing is not None and existing.parent_entity_id == container_entity_id:
        return False
    binding = (
        None
        if override
        else await BindingCheck.start(session, tenant_id=tenant_id, moved_id=entity_id)
    )
    check = (
        None
        if override
        else await CapacityCheck.start(session, tenant_id=tenant_id, target_id=container_entity_id)
    )
    await _contain(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        container_entity_id=container_entity_id,
        existing=existing,
        binding=binding,
        check=check,
    )
    return True


async def _contain(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    container_entity_id: uuid.UUID,
    existing: Containment | None,
    binding: BindingCheck | None,
    check: CapacityCheck | None,
) -> None:
    """Puts entity_id into container_entity_id and finishes the move's started
    checks - _perform_set_container's and _HandOver's shared tail, so the two
    can't drift."""
    await require_physical_container(session, container_entity_id)
    previous = existing.parent_entity_id if existing is not None else None
    if existing is not None:
        existing.parent_entity_id = container_entity_id
    else:
        session.add(
            Containment(
                child_entity_id=entity_id,
                parent_entity_id=container_entity_id,
                tenant_id=tenant_id,
            )
        )
    if binding is not None:
        await binding.finish()
    if check is not None:
        await check.finish(moved_ids=[entity_id])
    if previous is not None and previous != container_entity_id:
        # What it gave the one it was taken from goes with it (ADR 0456).
        await session.flush()
        await revoke_orphans(
            session,
            tenant_id=tenant_id,
            actor_id=session.info.get("entry_reader_user_id"),
            holder_ids={previous},
        )


async def _merge_identical(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    actor_id: uuid.UUID,
) -> uuid.UUID:
    """After a move with merge_identical (ADR 0133): if what entity_id was
    moved into directly holds an identical instance, entity_id merges into
    it as POST .../merge does - the one with the lowest id, if there are
    several. Returns where it ended up: that instance, or entity_id itself.
    Nothing merges in no container, where a stack has no count to add to."""
    moved = await session.get(Containment, entity_id)
    if moved is None:
        return entity_id
    siblings = (
        await session.scalars(
            select(Containment.child_entity_id)
            .join(ItemInstance, ItemInstance.entity_id == Containment.child_entity_id)
            .where(
                Containment.parent_entity_id == moved.parent_entity_id,
                Containment.child_entity_id != entity_id,
                Containment.tenant_id == tenant_id,
            )
        )
    ).all()
    if not siblings:
        return entity_id
    signed = await signatures(
        session, tenant_id=tenant_id, entity_ids=frozenset({entity_id, *siblings})
    )
    mine = signed[entity_id]
    same = sorted(sibling for sibling in siblings if mine is not None and signed[sibling] == mine)
    if not same:
        return entity_id
    into = same[0]
    target = await session.get_one(Containment, into)
    target.quantity += moved.quantity
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action="item_instance.merged",
        target_type="item_instance",
        target_id=into,
        detail=f"source={entity_id}, quantity={moved.quantity}; identical, on a move",
    )
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=actor_id,
        changes=[
            Change(
                entity_id=into,
                before=await holders(session, tenant_id=tenant_id, entity_id=into),
                both_kind="merged",
                detail=f"quantity={moved.quantity}",
            )
        ],
    )
    await session.delete(await session.get_one(Entity, entity_id))
    await session.flush()
    return into


@router.put("/{entity_id}/container")
async def set_item_instance_container(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: SetContainerRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ItemInstanceOut:
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(session, tenant_id=tenant_id, user=user, entity_id=entity_id)
    lifted = await _gm_flags(
        session,
        tenant_id=tenant_id,
        user=user,
        entity_id=entity_id,
        override=body.override,
        lift=body.lift_binding,
    )

    before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
    changed = await _perform_set_container(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        container_entity_id=body.container_entity_id,
        override=body.override,
    )
    if changed:
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.container_set",
            target_type="item_instance",
            target_id=entity_id,
            detail=_overridden(
                f"container={body.container_entity_id}", body.override, lifted=lifted
            ),
        )
        await record_change(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            changes=[Change(entity_id=entity_id, before=before, both_kind="moved")],
        )
    # Where it ended up (ADR 0133): itself, or what it merged into.
    ended_up = (
        await _merge_identical(session, tenant_id=tenant_id, entity_id=entity_id, actor_id=user.id)
        if changed and body.merge_identical
        else entity_id
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(tenant_id, ended_up, request, response, session, user)


@router.delete("/{entity_id}/container")
async def clear_item_instance_container(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    override: Annotated[bool, Query()] = False,
    lift_binding: Annotated[bool, Query()] = False,
    split: Annotated[bool, Query()] = False,
) -> ItemInstanceOut:
    """Takes it out of every container: sets it down (ADR 0132). A stack of
    more than one is refused (409, ADR 0115) - its count lives on the
    containment row (ADR 0041), so deleting the row would drop it - unless
    `split`, which sets it down as that many single items, this one keeping
    its id.

    Refused too when it takes a bound thing out of what binds it (ADR 0129);
    `override`, `lift_binding` and `split` are query parameters here, with no
    body to carry them.
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(session, tenant_id=tenant_id, user=user, entity_id=entity_id)
    lifted = await _gm_flags(
        session,
        tenant_id=tenant_id,
        user=user,
        entity_id=entity_id,
        override=override,
        lift=lift_binding,
    )

    existing = await session.get(Containment, entity_id)
    if existing is not None and existing.quantity > 1 and not split:
        raise StackNeedsContainerError(detail=_stack_detail(f"{entity.name} is", existing.quantity))
    if existing is not None:
        binding = (
            None
            if override
            else await BindingCheck.start(session, tenant_id=tenant_id, moved_id=entity_id)
        )
        before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
        pieces = (
            await _set_down_pieces(
                session,
                tenant_id=tenant_id,
                stack_id=entity_id,
                quantity=existing.quantity,
                actor_id=user.id,
            )
            if existing.quantity > 1
            else []
        )
        detail = f"container={existing.parent_entity_id}"
        if pieces:
            detail += f"; split into {existing.quantity}"
        set_down_from = existing.parent_entity_id
        await session.delete(existing)
        if binding is not None:
            await binding.finish()
        # What it gave its holder while held goes with it (ADR 0456).
        await session.flush()
        await revoke_orphans(
            session, tenant_id=tenant_id, actor_id=user.id, holder_ids={set_down_from}
        )
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.container_cleared",
            target_type="item_instance",
            target_id=entity_id,
            detail=_overridden(detail, override, lifted=lifted),
        )
        await record_change(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            changes=[
                Change(entity_id=entity_id, before=before, both_kind="moved"),
                *(Change(entity_id=p, before=frozenset(), both_kind=None) for p in pieces),
            ],
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(tenant_id, entity_id, request, response, session, user)


def _overridden(detail: str, override: bool, *, lifted: bool = False) -> str:
    """An overridden move says so in its activity entry (ADR 0128), and so
    does a lifted binding (ADR 0129)."""
    if override:
        detail = f"{detail}; overridden"
    return f"{detail}; binding lifted" if lifted else detail


async def _record_bulk_activity(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    actor_id: uuid.UUID,
    action: str,
    target_id: uuid.UUID | None,
    results: Sequence[BulkAssignResultItem | BulkMoveResultItem],
    overridden: bool = False,
    lifted: bool = False,
) -> None:
    """One entry per bulk call, counts only (ADR 0084) - the per-item
    outcome is already in the call's own response. Nothing is written when
    no item succeeded, since then nothing changed. What was given along with
    a container (ADR 0125) is counted too, when there was any.
    """
    ok = sum(1 for result in results if result.status == "ok")
    if ok == 0:
        return
    detail = f"{ok} ok, {len(results) - ok} failed"
    contents = [
        content
        for result in results
        if isinstance(result, BulkAssignResultItem)
        for content in result.contents
    ]
    if contents:
        given = sum(1 for content in contents if content.status == "ok")
        detail += f"; inside: {given} given along, {len(contents) - given} kept"
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=actor_id,
        action=action,
        target_type="item_instance",
        target_id=target_id,
        detail=_overridden(detail, overridden, lifted=lifted),
    )


async def _perform_split(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity: Entity,
    quantity: int,
    owner_character_id: uuid.UUID | None,
    user: CurrentUser,
    into_owner: bool = False,
    override: bool = False,
) -> uuid.UUID:
    """Core split mechanics only - no auth, no If-Match, no response
    shaping, no commit - shared by the single-item POST .../split route and
    bulk-assign's own quantity-given branch (ADR 0044), so the two can't
    drift. Returns the new (split-off) instance's entity_id.

    Splits `quantity` units off entity's current stack into a new sibling
    instance at the same container, decrementing the source's own
    Containment.quantity by that amount - see ADR 0041. The new instance
    copies the source's own direct EntityPrototype link(s) - it's a fresh
    instance of the same prototype(s), created the same way
    POST /item-instances creates one, not a deep clone of the source's own
    accumulated entity_stat overrides, Information, or attribution trail.
    `owner_character_id` (ADR 0044): the new instance's owner if given,
    else the source's own current owner (ADR 0041's original behavior).
    `into_owner` (ADR 0115): the new stack is contained by that owner rather
    than sitting beside the source - a move, so capacity is checked (ADR
    0128) unless `override`. Split off to another owner, a bound stack is
    refused (ADR 0129) unless `override`; the new part copies the source's
    own `binding`, since a stack binds as a whole.
    """
    entity_id = entity.id
    source_containment = await session.get(Containment, entity_id)
    if source_containment is None or quantity >= source_containment.quantity:
        current = source_containment.quantity if source_containment is not None else None
        raise InvalidSplitQuantityError(
            detail=(
                f"Cannot split {quantity} unit(s) off item instance {entity_id} "
                f"(current stack quantity: {current})"
            )
        )

    prototype_ids = (
        (
            await session.execute(
                select(EntityPrototype.prototype_id)
                .where(
                    EntityPrototype.entity_id == entity_id, EntityPrototype.tenant_id == tenant_id
                )
                .order_by(EntityPrototype.position, EntityPrototype.prototype_id)
            )
        )
        .scalars()
        .all()
    )
    current_owner_id = await _current_owner_character_id(
        session, entity_id=entity_id, tenant_id=tenant_id
    )
    # What changes hands keeps its switch (ADR 0447).
    entity_active = await session.scalar(
        select(ItemInstance.active).where(
            ItemInstance.entity_id == entity_id, ItemInstance.tenant_id == tenant_id
        )
    )
    new_owner_id = owner_character_id if owner_character_id is not None else current_owner_id
    # The part changing hands is the bound stack's owner changing (ADR 0129).
    # Into its own owner's hands it stays under whatever binds it.
    if new_owner_id != current_owner_id and not override:
        await refuse_owner_change(session, tenant_id=tenant_id, entity_id=entity_id)

    handed_over = into_owner and new_owner_id is not None
    check = (
        await CapacityCheck.start(session, tenant_id=tenant_id, target_id=new_owner_id)
        if handed_over and new_owner_id is not None and not override
        else None
    )
    new_entity = Entity(
        tenant_id=tenant_id, name=entity.name, created_by=user.id, updated_by=user.id
    )
    session.add(new_entity)
    await session.flush()
    session.add(
        ItemInstance(
            entity_id=new_entity.id, tenant_id=tenant_id, active=entity_active is not False
        )
    )
    for position, prototype_id in enumerate(prototype_ids):
        session.add(
            EntityPrototype(
                entity_id=new_entity.id,
                prototype_id=prototype_id,
                tenant_id=tenant_id,
                position=position,
            )
        )
    await copy_binding(session, tenant_id=tenant_id, source_id=entity_id, target_id=new_entity.id)
    if new_owner_id is not None:
        session.add(
            Ownership(
                owned_entity_id=new_entity.id, owner_character_id=new_owner_id, tenant_id=tenant_id
            )
        )
    session.add(
        Containment(
            child_entity_id=new_entity.id,
            parent_entity_id=(
                new_owner_id
                if handed_over and new_owner_id is not None
                else source_containment.parent_entity_id
            ),
            tenant_id=tenant_id,
            quantity=quantity,
        )
    )
    source_containment.quantity -= quantity
    if check is not None:
        await check.finish(moved_ids=[new_entity.id])
    return new_entity.id


@router.post("/{entity_id}/split", status_code=201)
async def split_item_instance(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: SplitItemInstanceRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ItemInstanceOut:
    """Self-or-managed authorization against the *source* entity
    (_authorize_instance_write, unchanged) - splitting your own stack is
    acting on your own stuff, the same tier every other instance write
    already uses. See _perform_split for the actual mechanics.

    201 + Location + the *new* instance's canonical shape, mirroring
    POST /item-instances's own convention - a caller that wants the
    source's own new (decremented) quantity re-GETs it, same as any other
    write's side effects on a different resource.
    """
    entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=entity.updated_at)
    await _authorize_instance_write(
        session,
        tenant_id=tenant_id,
        user=user,
        entity_id=entity_id,
        kind=await _change_kind(
            session, tenant_id=tenant_id, entity_id=entity_id, owner=body.owner_character_id
        ),
    )

    before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
    new_entity_id = await _perform_split(
        session,
        tenant_id=tenant_id,
        entity=entity,
        quantity=body.quantity,
        owner_character_id=body.owner_character_id,
        user=user,
    )
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.split",
        target_type="item_instance",
        target_id=entity_id,
        detail=f"new={new_entity_id}, quantity={body.quantity}",
    )
    # The split-off piece starts out held by whoever held its source.
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[
            Change(
                entity_id=new_entity_id,
                before=before,
                both_kind="split",
                detail=f"quantity={body.quantity}",
            )
        ],
    )

    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    response.headers["Location"] = str(
        request.url_for("get_item_instance", tenant_id=tenant_id, entity_id=new_entity_id)
    )
    return await _item_instance_out(tenant_id, new_entity_id, request, response, session, user)


@router.post("/{entity_id}/merge")
async def merge_item_instance(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: MergeItemInstanceRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> ItemInstanceOut:
    """The inverse of split (ADR 0044): entity_id's entire current stack is
    added onto into_entity_id's, then entity_id is deleted. Authorized
    against *both* sides (_authorize_instance_write) - this mutates both
    rows, unlike every other write in this router, which only ever touches
    one. If-Match (optional, as everywhere) is checked against the source
    (entity_id) only, mirroring split's own single-sided precondition.

    200 + the *target*'s resulting shape, not 201 - nothing new is created
    here, unlike split.
    """
    if entity_id == body.into_entity_id:
        raise InvalidMergeError(detail="Cannot merge an item instance into itself")

    source_entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    check_if_match(if_match, updated_at=source_entity.updated_at)
    await _authorize_instance_write(session, tenant_id=tenant_id, user=user, entity_id=entity_id)
    # Also 404s (via the identical tenant-scoped lookup every other route
    # here uses) if into_entity_id doesn't resolve to an item instance in
    # this tenant at all.
    await _get_item_instance_entity_or_404(tenant_id, body.into_entity_id, session)
    await _authorize_instance_write(
        session, tenant_id=tenant_id, user=user, entity_id=body.into_entity_id
    )

    source_containment = await session.get(Containment, entity_id)
    target_containment = await session.get(Containment, body.into_entity_id)
    if source_containment is None or target_containment is None:
        raise InvalidMergeError(
            detail="Both item instances must currently be contained somewhere to merge"
        )
    if source_containment.parent_entity_id != target_containment.parent_entity_id:
        raise InvalidMergeError(detail="Cannot merge item instances in different containers")

    source_owner_id = await _current_owner_character_id(
        session, entity_id=entity_id, tenant_id=tenant_id
    )
    target_owner_id = await _current_owner_character_id(
        session, entity_id=body.into_entity_id, tenant_id=tenant_id
    )
    if source_owner_id != target_owner_id:
        raise InvalidMergeError(detail="Cannot merge item instances with different owners")

    target_containment.quantity += source_containment.quantity
    await record_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.merged",
        target_type="item_instance",
        target_id=body.into_entity_id,
        detail=f"source={entity_id}, quantity={source_containment.quantity}",
    )
    # Source and target share owner and container (checked above), so the
    # same people hold both: one "merged" row about the target is enough.
    await record_change(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        changes=[
            Change(
                entity_id=body.into_entity_id,
                before=await holders(session, tenant_id=tenant_id, entity_id=body.into_entity_id),
                both_kind="merged",
                detail=f"quantity={source_containment.quantity}",
            )
        ],
    )
    await session.delete(source_entity)

    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _item_instance_out(
        tenant_id, body.into_entity_id, request, response, session, user
    )


async def _give_contents(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    user: CurrentUser,
    container_id: uuid.UUID,
    owner_id: uuid.UUID,
    recursive: bool,
) -> tuple[list[ContentsResultItem], list[Change]]:
    """Gives what's inside container_id to owner_id (ADR 0125), each thing
    on its own savepoint, bulk-assign's never-all-or-nothing way: given, or
    kept by its owner with ADR 0124's refusal. What's already owner_id's is
    left alone and not reported. Nothing moves.

    A being inside it (a passenger in a carriage) isn't the container's to
    give, and neither is anything it carries, so the walk stops there.

    Deepest first: a thing's holders depend only on what's around it, so
    each one's are taken before anything around it changes. The feed
    changes are returned rather than recorded, so bulk-assign can record
    them after it has given the container too.
    """
    # What the giver may not see is neither given nor named, nor walked through: its contents are
    # hidden with it (ADR 0561).
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    descendants = recursive_descendants_cte(
        frozenset({container_id}), tenant_id, excluded=visibility.audience_hidden
    )
    paths: dict[uuid.UUID, list[uuid.UUID]] = {
        child: list(path)
        for child, path in await session.execute(
            select(descendants.c.child_entity_id, descendants.c.path)
        )
        # A path starts at the container: [container, child] is directly inside.
        if recursive or len(path) == 2
    }
    if not paths:
        return [], []
    beings = set(
        (
            await session.execute(
                select(Being.entity_id).where(
                    Being.entity_id.in_(paths), Being.tenant_id == tenant_id
                )
            )
        ).scalars()
    )
    inside = {child for child, path in paths.items() if beings.isdisjoint(path[1:])}
    views = (
        (
            await session.execute(
                select(VItemInstance)
                .where(VItemInstance.entity_id.in_(inside), VItemInstance.tenant_id == tenant_id)
                .where(_visible_instance(visibility))
                .options(*eager_load_options(VItemInstance.entity))
            )
        )
        .scalars()
        .all()
    )
    to_give = sorted(
        (view for view in views if view.owner_entity_id != owner_id),
        key=lambda view: (-len(paths[view.entity_id]), str(view.entity_id)),
    )

    problems: dict[uuid.UUID, ProblemOut | None] = {}
    changes: list[Change] = []
    for entity_id in [view.entity_id for view in to_give]:
        try:
            async with session.begin_nested():
                await _authorize_instance_write(
                    session, tenant_id=tenant_id, user=user, entity_id=entity_id, kind="give"
                )
                before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
                await _perform_set_owner(
                    session, tenant_id=tenant_id, entity_id=entity_id, owner_character_id=owner_id
                )
        except Problem as exc:
            problems[entity_id] = ProblemOut(**exc.marshal())
            continue
        problems[entity_id] = None
        changes.append(Change(entity_id=entity_id, before=before, both_kind=None))

    # Who owns each afterwards. A kept thing's owner is unchanged; the views
    # are too, since a rolled-back savepoint only expires what it modified.
    owner_after = {
        view.entity_id: owner_id if problems[view.entity_id] is None else view.owner_entity_id
        for view in to_give
    }
    owners = {
        entity.id: EntitySummary.from_entity(entity)
        for entity in (
            await session.execute(
                select(Entity).where(
                    Entity.id.in_({o for o in owner_after.values() if o is not None}),
                    Entity.tenant_id == tenant_id,
                )
            )
        ).scalars()
    }
    # Outermost first, the way a board reads.
    return [
        ContentsResultItem.from_v_item_instance(
            view,
            status="ok" if problems[view.entity_id] is None else "kept",
            owner=None if (o := owner_after[view.entity_id]) is None else owners.get(o),
            problem=problems[view.entity_id],
        )
        for view in reversed(to_give)
    ], changes


@router.post("/bulk-assign")
async def bulk_assign_item_instances(
    tenant_id: uuid.UUID,
    body: list[BulkAssignItem],
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    dry_run: Annotated[bool, Query()] = False,
) -> list[BulkAssignResultItem]:
    """Assigns several already-decided items to characters in one call
    (ADR 0044) - a GM's own "resolve a whole loot session" step. quantity
    given delegates to split-with-owner (_perform_split); omitted
    delegates to the plain owner-PUT path (_perform_set_owner) -both share
    exactly the mechanics (and, for split, the authorization) the
    single-item routes above use.

    Never all-or-nothing: each item runs inside its own session.
    begin_nested() (a SQL SAVEPOINT) so one item's failure rolls back only
    that item, not the others sharing this request's session/transaction -
    a caught fastapi_problem.error.Problem (404/403/412/422) becomes that
    item's own "error" entry (via the identical .marshal() shape a real
    single-item error response would have), everything else already
    applied by earlier items in the batch proceeds to the one shared
    commit at the end. An unexpected (non-Problem) exception is not caught
    here and fails the whole request as a 500 - this only ever gracefully
    handles anticipated, typed failure modes, matching this codebase's
    general practice.

    with_contents (ADR 0125) also gives everything inside the entry's item,
    before the item itself: whether someone may give an ownerless thing
    inside depends on reaching it, which handing the container over could
    end. dry_run does all of it and rolls it back.
    """
    results: list[BulkAssignResultItem] = []
    lifted: set[uuid.UUID] = set()
    # Every entry's locks up front, since what an entry locks stays locked
    # while the others run: handing over or splitting off into the owner's
    # hands locks the owner's chain for capacity (ADR 0128), and two
    # bulk-assigns locking chains entry by entry, in a different order, would
    # wait on each other. Not for a caller with no part in the tenant, whose
    # every entry fails.
    if await is_tenant_participant(session, tenant_id=tenant_id, user_id=user.id):
        await lock_ahead(
            session,
            tenant_id=tenant_id,
            target_ids={
                item.owner_character_id for item in body if item.move_to_owner and not item.override
            },
        )
    for item in body:
        contents: list[ContentsResultItem] = []
        try:
            async with session.begin_nested():
                entity = await _get_item_instance_entity_or_404(tenant_id, item.entity_id, session)
                check_if_match(item.if_match, updated_at=entity.updated_at)
                await _authorize_instance_write(
                    session,
                    tenant_id=tenant_id,
                    user=user,
                    entity_id=item.entity_id,
                    kind=await _change_kind(
                        session,
                        tenant_id=tenant_id,
                        entity_id=item.entity_id,
                        owner=item.owner_character_id,
                    ),
                )
                if await _gm_flags(
                    session,
                    tenant_id=tenant_id,
                    user=user,
                    entity_id=item.entity_id,
                    override=item.override,
                    lift=item.lift_binding,
                ):
                    lifted.add(item.entity_id)
                before = await holders(session, tenant_id=tenant_id, entity_id=item.entity_id)
                if item.quantity is not None:
                    result_entity_id = await _perform_split(
                        session,
                        tenant_id=tenant_id,
                        entity=entity,
                        quantity=item.quantity,
                        owner_character_id=item.owner_character_id,
                        user=user,
                        into_owner=item.move_to_owner,
                        override=item.override,
                    )
                    changes = [
                        Change(
                            entity_id=result_entity_id,
                            before=before,
                            both_kind="split",
                            detail=f"quantity={item.quantity}",
                        )
                    ]
                else:
                    hand_over = await _HandOver.start(
                        session,
                        tenant_id=tenant_id,
                        entity_id=item.entity_id,
                        owner_id=item.owner_character_id,
                        move=item.move_to_owner,
                        override=item.override,
                    )
                    content_changes: list[Change] = []
                    if item.with_contents:
                        contents, content_changes = await _give_contents(
                            session,
                            tenant_id=tenant_id,
                            user=user,
                            container_id=item.entity_id,
                            owner_id=item.owner_character_id,
                            recursive=True,
                        )
                    changed = await _perform_set_owner(
                        session,
                        tenant_id=tenant_id,
                        entity_id=item.entity_id,
                        owner_character_id=item.owner_character_id,
                        override=item.override,
                    )
                    moved = await hand_over.finish()
                    result_entity_id = item.entity_id
                    changes = (
                        [
                            Change(
                                entity_id=item.entity_id,
                                before=before,
                                both_kind=None if changed else "moved",
                            )
                        ]
                        if changed or moved
                        else []
                    ) + content_changes
                # Inside the savepoint: a failed item rolls back its feed rows too.
                await record_change(session, tenant_id=tenant_id, actor_id=user.id, changes=changes)
        except Problem as exc:
            results.append(
                BulkAssignResultItem(
                    entity_id=item.entity_id,
                    status="error",
                    item_instance=None,
                    problem=ProblemOut(**exc.marshal()),
                )
            )
            continue
        item_instance = await _item_instance_out(
            tenant_id, result_entity_id, request, None, session, user
        )
        results.append(
            BulkAssignResultItem(
                entity_id=item.entity_id,
                status="ok",
                item_instance=item_instance,
                problem=None,
                contents=contents,
            )
        )

    if dry_run:
        await session.rollback()
        return results
    await _record_bulk_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.bulk_assigned",
        target_id=None,
        results=results,
        overridden=any(
            entry.override and result.status == "ok"
            for entry, result in zip(body, results, strict=True)
        ),
        lifted=any(
            entry.entity_id in lifted and result.status == "ok"
            for entry, result in zip(body, results, strict=True)
        ),
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return results


@router.post("/{entity_id}/give-contents")
async def give_item_instance_contents(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    body: GiveContentsRequest,
    session: SessionDep,
    user: CurrentUser,
    dry_run: Annotated[bool, Query()] = False,
) -> list[ContentsResultItem]:
    """Gives everything inside a container, not the container itself (ADR
    0125) - one answer per thing, given or kept, never all-or-nothing. The
    caller must be able to move the container: one they can't reach isn't
    one whose contents they may look into. dry_run does all of it and rolls
    it back.
    """
    await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
    await _authorize_instance_write(session, tenant_id=tenant_id, user=user, entity_id=entity_id)
    await get_entity_or_404(session, body.owner_character_id, tenant_id)

    results, changes = await _give_contents(
        session,
        tenant_id=tenant_id,
        user=user,
        container_id=entity_id,
        owner_id=body.owner_character_id,
        recursive=body.recursive,
    )
    if dry_run:
        await session.rollback()
        return results
    await record_change(session, tenant_id=tenant_id, actor_id=user.id, changes=changes)
    given = sum(1 for result in results if result.status == "ok")
    if given:
        await record_activity(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="item_instance.contents_given",
            target_type="item_instance",
            target_id=entity_id,
            detail=f"owner={body.owner_character_id}; {given} given, {len(results) - given} kept",
        )
    await session.commit()
    return results


@router.post("/bulk-move")
async def bulk_move_item_instances(
    tenant_id: uuid.UUID,
    body: BulkMoveContainerRequest,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
) -> list[BulkMoveResultItem]:
    """Moves several item instances into to_container_entity_id in one call
    - see ADR 0065. to_container_entity_id is validated once, up front (a
    404 if it isn't a real entity in this tenant) - it's the same
    destination for every entry, doesn't vary per item, the identical
    reasoning ADR 0062's own up-front check gives.

    Two mutually exclusive input modes (enforced by
    BulkMoveContainerRequest's own model_validator):
    from_container_entity_id resolves to every item instance *directly*
    contained there (that container's own existence is checked the same
    way; resolving to zero item instances is not an error, just an empty
    result) - no if_match is possible in this mode, there are no per-item
    ids to attach one to ahead of time. items names an explicit list, each
    with its own optional if_match, mirroring BulkAssignItem's identical
    shape.

    Never all-or-nothing, the same session.begin_nested()-per-item pattern
    as bulk_assign_item_instances: a caught Problem becomes that item's own
    "error" entry, everything else already applied proceeds to the one
    shared commit. The actual mutation is _perform_set_container, shared
    with the single-item PUT .../container route so the two can't drift -
    including that route's own lack of any cycle/self-containment guard,
    not tightened here either.
    """
    await get_entity_or_404(session, body.to_container_entity_id, tenant_id)

    if body.from_container_entity_id is not None:
        await get_entity_or_404(session, body.from_container_entity_id, tenant_id)
        stmt = (
            select(Containment.child_entity_id)
            .join(ItemInstance, ItemInstance.entity_id == Containment.child_entity_id)
            .where(
                Containment.parent_entity_id == body.from_container_entity_id,
                Containment.tenant_id == tenant_id,
            )
        )
        entity_ids = list((await session.execute(stmt)).scalars().all())
        if_match_by_id: dict[uuid.UUID, str | None] = dict.fromkeys(entity_ids)
    else:
        items = body.items or []
        entity_ids = [item.entity_id for item in items]
        if_match_by_id = {item.entity_id: item.if_match for item in items}

    results: list[BulkMoveResultItem] = []
    lifted: set[uuid.UUID] = set()
    for entity_id in entity_ids:
        try:
            async with session.begin_nested():
                entity = await _get_item_instance_entity_or_404(tenant_id, entity_id, session)
                check_if_match(if_match_by_id[entity_id], updated_at=entity.updated_at)
                await _authorize_instance_write(
                    session, tenant_id=tenant_id, user=user, entity_id=entity_id
                )
                if await _gm_flags(
                    session,
                    tenant_id=tenant_id,
                    user=user,
                    entity_id=entity_id,
                    override=body.override,
                    lift=body.lift_binding,
                ):
                    lifted.add(entity_id)
                before = await holders(session, tenant_id=tenant_id, entity_id=entity_id)
                moved = await _perform_set_container(
                    session,
                    tenant_id=tenant_id,
                    entity_id=entity_id,
                    container_entity_id=body.to_container_entity_id,
                    override=body.override,
                )
                if moved:
                    await record_change(
                        session,
                        tenant_id=tenant_id,
                        actor_id=user.id,
                        changes=[Change(entity_id=entity_id, before=before, both_kind="moved")],
                    )
                # What earlier entries moved is already there, so things moved together
                # that are identical end up one stack (ADR 0133).
                ended_up = (
                    await _merge_identical(
                        session, tenant_id=tenant_id, entity_id=entity_id, actor_id=user.id
                    )
                    if moved and body.merge_identical
                    else entity_id
                )
        except Problem as exc:
            results.append(
                BulkMoveResultItem(
                    entity_id=entity_id,
                    status="error",
                    item_instance=None,
                    problem=ProblemOut(**exc.marshal()),
                )
            )
            continue
        item_instance = await _item_instance_out(tenant_id, ended_up, request, None, session, user)
        results.append(
            BulkMoveResultItem(
                entity_id=entity_id, status="ok", item_instance=item_instance, problem=None
            )
        )

    await _record_bulk_activity(
        session,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="item_instance.bulk_moved",
        target_id=body.to_container_entity_id,
        results=results,
        overridden=body.override,
        lifted=any(r.entity_id in lifted and r.status == "ok" for r in results),
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return results


async def require_physical_container(session: SessionDep, entity_id: uuid.UUID) -> None:
    from lorenzo_api.models import (
        Being,
        Calendar,
        CalendarObservance,
        CalendarPeriod,
        Item,
        ItemInstance,
        StoryEvent,
    )

    def has(*models: Any) -> Any:
        return or_(*(exists().where(model.entity_id == entity_id) for model in models))

    # A fact, an Event and the calendar family hold no physical things on their own; beside a
    # physical kind (an item, an inventory item or a being) the entry is a container (ADR 0557).
    if await session.scalar(
        select(
            has(Fact, StoryEvent, Calendar, CalendarPeriod, CalendarObservance)
            & ~has(Item, ItemInstance, Being)
        )
    ):
        from lorenzo_api.exceptions import InvalidKindRequestError

        raise InvalidKindRequestError(
            detail="This entry holds no physical things until it is also an item or a being."
        )
