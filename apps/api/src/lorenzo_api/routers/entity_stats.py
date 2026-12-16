from __future__ import annotations

import uuid
from collections.abc import Collection
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from lorenzo_api import dice
from lorenzo_api.campaign_access import (
    campaign_ids_for_character,
    can_author_entry,
    can_manage_any_campaign_in_tenant,
    can_manage_any_of_campaigns,
)
from lorenzo_api.dependencies import (
    CurrentUser,
    SessionDep,
    get_entity_or_404,
    get_tenant_or_404,
    require_tenant_participant,
    set_tenant_rls_context,
)
from lorenzo_api.entity_access import can_self_manage_entity
from lorenzo_api.etag import check_if_match, etag_for
from lorenzo_api.exceptions import (
    ComputedStatConflictError,
    EntityStatManagementForbiddenError,
    EntityStatNotFoundError,
    InvalidDiceError,
    InvalidStatScaleError,
    InvalidStatValueError,
    InvalidStatValueTypeError,
    StatDefinitionNotFoundError,
)
from lorenzo_api.grants import revoke_after_stat_write
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.models import (
    ComputedStat,
    Entity,
    EntityStat,
    EntityStatChange,
    EntityStatGroup,
    Ownership,
    StatDefinition,
    StatDefinitionEnumValue,
    StatGroup,
    StatValueType,
    VEffectiveStat,
    formula_load_options,
)
from lorenzo_api.routers.entities import entity_detail_reader, get_entity_detail_or_404
from lorenzo_api.schemas.common import EntitySummary
from lorenzo_api.schemas.computed_stats import (
    ChosenStepExplanationOut,
    ContentsExplanationOut,
    PickedExplanationOut,
    PreviewInputOut,
    StatExplanationOut,
    formula_body_of,
)
from lorenzo_api.schemas.dice import DiceIn, dice_out
from lorenzo_api.schemas.entities import EntityDetailOut, EntityStatWriteOut, PreviousOwnStat
from lorenzo_api.schemas.stats import SetEntityStatRequest
from lorenzo_api.stat_contents import load_contents
from lorenzo_api.stat_evaluation import (
    ContentsFormula,
    ExtremumFormula,
    RatioFormula,
    SelectFormula,
    choose_step,
    evaluate,
    formula_of,
    input_ids,
    numeric_value,
    picked_operand,
    ratio_was_rounded,
)
from lorenzo_api.vocabulary_check import WARNINGS_HELP, warnings_for_write

# get_tenant_or_404 here, not get_tenant_context (mirrors
# routers/item_instances.py's identical ADR 0032/RFC 0005 precedent) -
# setting your own character's or item's stats is self-or-managed (RFC
# 0008/ADR 0037), and neither a plain Player nor a campaign's own GM implies
# a tenant-wide Membership row (ADR 0022). Every write route below does its
# own explicit self-or-managed check instead. Serves both .../stats/{id}
# and ADR 0103's .../tags/{id}, which share one write path.
router = APIRouter(
    prefix="/tenants/{tenant_id}/entities/{entity_id}",
    tags=["entity-stats"],
    dependencies=[Depends(get_tenant_or_404)],
)


async def _authorize_entity_stat_write(
    session: SessionDep, *, tenant_id: uuid.UUID, user: CurrentUser, entity_id: uuid.UUID
) -> None:
    """RFC 0008/ADR 0037's self-or-managed tier for entity_stat writes -
    generalized from routers/item_instances.py's own _authorize_instance_write
    (ADR 0032/RFC 0005) from "an item instance" to "any entity": self-service
    if entity_id is reachable from one of the caller's own characters
    (entity_access.can_self_manage_entity - this already covers a player's
    own character directly, not just their owned items, since a controlled
    character is itself one of reachable_entity_ids' own roots); otherwise,
    if the entity is Ownership-owned by some character, that owner's own
    campaign(s) need can_manage_campaign; an entity with no owner at all
    (a catalog prototype like "Sword"/"Flaming Sword", never owned by
    anyone) falls back to can_manage_any_campaign_in_tenant - which a tenant
    OWNER/ORGA always satisfies regardless of whether any campaign exists
    yet (campaign_access.is_tenant_admin), so authoring catalog stats stays
    reachable for the same tenant-admin-shaped callers items.py's own
    tenant-admin tier already serves, without a second, separate check here;
    an Author (ADR 0219) is let through for an entry in their reach
    (campaign_access.can_author_entry): a repository's, or a library's catalog.
    """
    from lorenzo_api.session_access import planning_entry

    if await planning_entry(session, tenant_id, entity_id):
        from lorenzo_api.routers.entities import authorize_entity_write

        await authorize_entity_write(
            session,
            tenant_id=tenant_id,
            entity_id=entity_id,
            user=user,
            forbidden=EntityStatManagementForbiddenError(
                detail="Only this Session's GMs can edit its stats"
            ),
        )
        return
    if await can_self_manage_entity(
        session, entity_id=entity_id, user_id=user.id, tenant_id=tenant_id
    ):
        return
    owner_stmt = select(Ownership.owner_character_id).where(
        Ownership.owned_entity_id == entity_id, Ownership.tenant_id == tenant_id
    )
    current_owner_id = (await session.execute(owner_stmt)).scalar_one_or_none()
    if current_owner_id is not None:
        campaign_ids = await campaign_ids_for_character(
            session, character_entity_id=current_owner_id, tenant_id=tenant_id
        )
        if campaign_ids and await can_manage_any_of_campaigns(
            session, user_id=user.id, campaign_ids=campaign_ids, tenant_id=tenant_id
        ):
            return
    elif await can_manage_any_campaign_in_tenant(
        session, user_id=user.id, tenant_id=tenant_id
    ) or await can_author_entry(session, user_id=user.id, tenant_id=tenant_id, entity_id=entity_id):
        return
    raise EntityStatManagementForbiddenError(
        detail=f"Not authorized to manage stats on entity {entity_id}"
    )


async def _validate_value(
    session: SessionDep,
    value: int | str | float | bool | DiceIn,
    stat_definition: StatDefinition,
) -> int | str | float | bool:
    """`checked_value`, with the enum's value looked up."""
    allowed: list[str] = []
    if stat_definition.value_type is StatValueType.ENUM and isinstance(value, str):
        allowed = list(
            await session.scalars(
                select(StatDefinitionEnumValue.value).where(
                    StatDefinitionEnumValue.stat_definition_id == stat_definition.id,
                    StatDefinitionEnumValue.value == value,
                )
            )
        )
    return checked_value(value, stat_definition, allowed)


def checked_value(
    value: int | str | float | bool | DiceIn,
    stat_definition: StatDefinition,
    allowed: Collection[str],
) -> int | str | float | bool:
    """Real type-checking at the application level (ADR 0014's own gap:
    entity_stat's CHECK constraint only enforces "exactly one value_* column
    is set," not which one matches stat_definition.value_type). bool is
    checked before int since Python's bool is an int subclass - a JSON
    `true`/`false` must resolve to BOOL, never INT. No int<->float
    coercion: a stat declared `float` must be sent as a JSON number with a
    fractional/exponent part, matching this project's existing preference
    for real typed columns over a single untyped one every write has to be
    trusted against. An `enum` stat takes a string that must be one of its
    `allowed` values (ADR 0103). A `dice` stat takes its notation or its parts (RFC 0056, ADR 0462),
    and what comes back is the value to store: for dice its canonical notation, whichever way it
    was written.
    """
    if stat_definition.value_type is StatValueType.DICE:
        return _validate_dice(value, stat_definition)
    if isinstance(value, DiceIn):
        raise InvalidStatValueTypeError(
            detail=(
                f"Stat {stat_definition.name!r} is declared "
                f"{stat_definition.value_type.value}, got a dice value"
            )
        )
    if isinstance(value, bool):
        actual = StatValueType.BOOL
    elif isinstance(value, int):
        actual = StatValueType.INT
    elif isinstance(value, float):
        actual = StatValueType.FLOAT
    else:
        actual = StatValueType.TEXT
    expected = stat_definition.value_type
    if expected is StatValueType.ENUM and actual is StatValueType.TEXT:
        if value not in allowed:
            raise InvalidStatValueError(
                detail=f"{value!r} is not an allowed value of stat {stat_definition.name!r}"
            )
        return value
    if actual is not expected:
        raise InvalidStatValueTypeError(
            detail=(
                f"Stat {stat_definition.name!r} is declared "
                f"{expected.value}, got a {actual.value} value"
            )
        )
    check_scale(value, stat_definition)
    return value


def _validate_dice(
    value: int | str | float | bool | DiceIn, stat_definition: StatDefinition
) -> str:
    """A dice stat's value as its canonical notation: a notation or the parts, within the limits
    (422 `invalid-dice` naming the part that failed, ADR 0462)."""
    try:
        if isinstance(value, DiceIn):
            drop = value.drop
            return dice.from_parts(
                value.count,
                value.sides,
                None if drop is None else drop.mode,
                None if drop is None else drop.count,
            ).notation
        if isinstance(value, str):
            return dice.parse(value).notation
    except dice.InvalidDice as error:
        raise InvalidDiceError(detail=f"{error.part}: {error}") from error
    actual = StatValueType.BOOL if isinstance(value, bool) else StatValueType.INT
    if isinstance(value, float):
        actual = StatValueType.FLOAT
    raise InvalidStatValueTypeError(
        detail=f"Stat {stat_definition.name!r} is declared dice, got a {actual.value} value"
    )


def check_scale(value: int | str | float | bool, stat_definition: StatDefinition) -> None:
    """An own number outside the stat's optional minimum and maximum is a 422 that names them
    (ADR 0403). A computed value is never checked here: a formula result is shown as it is."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return
    low, high = stat_definition.min_value, stat_definition.max_value
    if (low is not None and value < low) or (high is not None and value > high):
        bounds = " ".join(
            f"{label} {bound:g}"
            for label, bound in (("from", low), ("up to", high))
            if bound is not None
        )
        raise InvalidStatScaleError(
            detail=f"{value:g} is outside the scale of stat {stat_definition.name!r}: {bounds}"
        )


def apply_stat_value(
    stat: EntityStat, *, value: int | str | float | bool, value_type: StatValueType
) -> None:
    """Sets exactly the value_* column stat_definition.value_type calls for
    and clears the other three, keeping entity_stat's own
    num_nonnulls(...) = 1 CHECK constraint (ADR 0014) satisfied even when
    overwriting a row that - in principle, though _validate_value_type
    above never lets a mismatched value reach here - previously held a
    different type. The isinstance asserts are pure type-narrowing for
    mypy; _validate_value_type already guarantees each one holds.
    """
    stat.value_int = None
    stat.value_text = None
    stat.value_float = None
    stat.value_bool = None
    stat.dice_count = stat.dice_sides = stat.dice_drop_mode = stat.dice_drop_count = None
    if value_type is StatValueType.DICE:
        assert isinstance(value, str)
        for column, part in dice.columns(dice.parse(value)).items():
            setattr(stat, column, part)
    elif value_type is StatValueType.INT:
        assert isinstance(value, int) and not isinstance(value, bool)
        stat.value_int = value
    elif value_type in (StatValueType.TEXT, StatValueType.ENUM):
        assert isinstance(value, str)
        stat.value_text = value
    elif value_type is StatValueType.FLOAT:
        assert isinstance(value, float)
        stat.value_float = value
    else:
        assert isinstance(value, bool)
        stat.value_bool = value


async def _get_stat_definition_or_404(
    session: SessionDep, stat_definition_id: uuid.UUID, tenant_id: uuid.UUID
) -> StatDefinition:
    stmt = select(StatDefinition).where(
        StatDefinition.id == stat_definition_id, StatDefinition.tenant_id == tenant_id
    )
    stat_definition = (await session.execute(stmt)).scalar_one_or_none()
    if stat_definition is None:
        raise StatDefinitionNotFoundError(
            detail=f"No stat definition with id {stat_definition_id} in tenant {tenant_id}"
        )
    return stat_definition


def _own_value(stat: EntityStat, value_type: StatValueType) -> int | str | float | bool | None:
    """The value an entity_stat row holds, from the one value_* column its type calls for."""
    if value_type is StatValueType.INT:
        return stat.value_int
    if value_type in (StatValueType.TEXT, StatValueType.ENUM):
        return stat.value_text
    if value_type is StatValueType.FLOAT:
        return stat.value_float
    if value_type is StatValueType.DICE:
        held = dice.of_row(stat)
        return None if held is None else held.notation
    return stat.value_bool


def _touch(entity: Entity, user: CurrentUser) -> None:
    """Moves the entry's version (its ETag) and says who changed it, as every other write to an
    entry does. `updated_at` is set even when `updated_by` is already this user, so the ETag
    moves whoever writes (ADR 0225)."""
    entity.updated_by = user.id
    entity.updated_at = func.now()


async def record_stat_change(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    old: int | str | float | bool | None,
    new: int | str | float | bool | None,
    actor_id: uuid.UUID,
) -> None:
    """Adds one step to the entry's History (ADR 0525) and drops the ones past the latest
    `EntityStatChange.KEEP`. Not the activity log (ADR 0084): a bounded list for the sheet."""
    session.add(
        EntityStatChange(
            tenant_id=tenant_id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
            old_value=old,
            new_value=new,
            actor_id=actor_id,
        )
    )
    await session.flush()
    stale = (
        select(EntityStatChange.id)
        .where(EntityStatChange.entity_id == entity_id)
        .order_by(EntityStatChange.created_at.desc(), EntityStatChange.id.desc())
        .offset(EntityStatChange.KEEP)
    )
    await session.execute(delete(EntityStatChange).where(EntityStatChange.id.in_(stale)))


async def _write_own_value(
    session: SessionDep,
    *,
    entity: Entity,
    user: CurrentUser,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition: StatDefinition,
    value: int | str | float | bool,
    if_match: str | None,
    acquire_group: bool,
) -> PreviousOwnStat:
    """The one path that sets an entity's own entity_stat row - shared by
    the stat PUT and ADR 0103's tag PUT/PATCH so they can't drift. 409 if
    the entity holds a formula for this stat (ADR 0104: one or the other).
    `acquire_group` adds the stat's group to the entity (entity_stat_group)
    when missing: the tag routes always do, closing ADR 0037's named gap for
    them, and the generic stat PUT does when asked (ADR 0142). The caller has
    already authorized and validated `value`.
    """
    if await session.get(ComputedStat, (entity_id, stat_definition.id)) is not None:
        raise ComputedStatConflictError(
            detail=(
                f"Entity {entity_id} has a formula for {stat_definition.name!r}; "
                "delete it before setting a direct value"
            )
        )
    existing = await session.get(EntityStat, (entity_id, stat_definition.id))
    if existing is not None:
        check_if_match(if_match, updated_at=existing.updated_at)
        stat = existing
        previous = PreviousOwnStat(
            had_own_value=True, value=_own_value(existing, stat_definition.value_type)
        )
    else:
        stat = EntityStat(
            entity_id=entity_id, stat_definition_id=stat_definition.id, tenant_id=tenant_id
        )
        session.add(stat)
        previous = PreviousOwnStat(had_own_value=False)
    # A value that is already this one is not a change, and moves nothing (as the same parents
    # again do not, ADR 0216).
    changed = not previous.had_own_value or previous.value != value
    value_changed = changed
    apply_stat_value(stat, value=value, value_type=stat_definition.value_type)
    if acquire_group:
        link = await session.get(EntityStatGroup, (entity_id, stat_definition.stat_group_id))
        if link is None:
            changed = True
            # Another value of the group may be written to the entry at this moment, and adds the
            # group too: whoever is second finds it there (ADR 0577).
            await session.execute(
                insert(EntityStatGroup)
                .values(
                    entity_id=entity_id,
                    stat_group_id=stat_definition.stat_group_id,
                    tenant_id=tenant_id,
                )
                .on_conflict_do_nothing()
            )
    if changed:
        _touch(entity, user)
        await session.flush()
        if value_changed:
            await record_stat_change(
                session,
                tenant_id=tenant_id,
                entity_id=entity_id,
                stat_definition_id=stat_definition.id,
                old=previous.value if previous.had_own_value else None,
                new=value,
                actor_id=user.id,
            )
        # A condition of a grant that lasts while its source does may read this stat (ADR 0456).
        await revoke_after_stat_write(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            entity_id=entity_id,
            stat_definition_id=stat_definition.id,
        )
    return previous


async def _entity_detail(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
) -> EntityDetailOut:
    detail_entity = await get_entity_detail_or_404(session, entity_id, tenant_id)
    reader = await entity_detail_reader(
        session, entity=detail_entity, user_id=user.id, tenant_id=tenant_id
    )
    return EntityDetailOut.from_entity(detail_entity, request, visibility=reader)


async def _write_out(
    session: SessionDep,
    response: Response,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    previous: PreviousOwnStat,
    stat_definition_id: uuid.UUID | None = None,
    warnings: bool = False,
) -> EntityStatWriteOut:
    """The entry after the write, with what it replaced, and its new version as the ETag."""
    detail = await _entity_detail(
        session, tenant_id=tenant_id, entity_id=entity_id, request=request, user=user
    )
    response.headers["ETag"] = etag_for(detail.updated_at)
    found = (
        await warnings_for_write(
            session,
            tenant_id=tenant_id,
            user_id=user.id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
        )
        if warnings and stat_definition_id is not None
        else None
    )
    return EntityStatWriteOut(**dict(detail), previous=previous, warnings=found)


@router.put("/stats/{stat_definition_id}")
async def set_entity_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    body: SetEntityStatRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    warnings: Annotated[bool, Query(description=WARNINGS_HELP)] = False,
) -> EntityStatWriteOut:
    """Deliberately not recorded in the activity log (ADR 0084: stat-value
    writes are descriptive-content edits, not structural changes).

    Sets (creating or overwriting) entity_id's own direct value for one
    stat_definition - see ADR 0037/RFC 0008. Returns the full
    EntityDetailOut, not a narrower per-stat shape: this write is
    entity-generic (a character's hp, an item's or item-instance's weight,
    a bare catalog prototype's own base value), so there's no single
    item/item-instance-shaped canonical resource to return the way
    routers/items.py's writes do - GET /entities/{id}'s own existing shape
    (routers/entities.get_entity_detail_or_404) already is that canonical
    shape for an entity, reused here rather than inventing a new one.

    Check order: both path-addressed resources first (entity, then
    stat_definition - 404, existence hidden, ADR 0032's own convention),
    then authorization (403 - the caller can already see both by this
    point, they may just lack a specific write permission), then the body's
    value (422), then If-Match (412) against the entity_stat row's own
    updated_at if one already exists. Deliberately not the exact order
    routers/item_instances.py's writes use (If-Match before authorization)
    - that order relies on the write's target (Entity) always already
    existing by the time If-Match is checked; entity_stat itself might not
    exist yet (a first-time set), so there is nothing to compare an
    If-Match header against until the target stat_definition is confirmed
    valid. A caller sending If-Match on a first-ever set is not rejected -
    there is no prior version to have gone stale relative to.
    """
    entity = await get_entity_or_404(session, entity_id, tenant_id)
    stat_definition = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    await _authorize_entity_stat_write(session, tenant_id=tenant_id, user=user, entity_id=entity.id)
    value = await _validate_value(session, body.value, stat_definition)

    previous = await _write_own_value(
        session,
        entity=entity,
        user=user,
        tenant_id=tenant_id,
        entity_id=entity_id,
        stat_definition=stat_definition,
        value=value,
        if_match=if_match,
        acquire_group=body.acquire_group,
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _write_out(
        session,
        response,
        tenant_id=tenant_id,
        entity_id=entity_id,
        request=request,
        user=user,
        previous=previous,
        stat_definition_id=stat_definition_id,
        warnings=warnings,
    )


async def _set_tag(
    session: SessionDep,
    *,
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    value: bool,
    request: Request,
    response: Response,
    user: CurrentUser,
    if_match: str | None,
    warnings: bool = False,
) -> EntityStatWriteOut:
    entity = await get_entity_or_404(session, entity_id, tenant_id)
    stat_definition = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    await _authorize_entity_stat_write(session, tenant_id=tenant_id, user=user, entity_id=entity.id)
    await _validate_value(session, value, stat_definition)
    previous = await _write_own_value(
        session,
        entity=entity,
        user=user,
        tenant_id=tenant_id,
        entity_id=entity_id,
        stat_definition=stat_definition,
        value=value,
        if_match=if_match,
        acquire_group=True,
    )
    await session.commit()
    await set_tenant_rls_context(session, tenant_id)
    return await _write_out(
        session,
        response,
        tenant_id=tenant_id,
        entity_id=entity_id,
        request=request,
        user=user,
        previous=previous,
        stat_definition_id=stat_definition_id,
        warnings=warnings,
    )


@router.put("/tags/{stat_definition_id}")
async def set_entity_tag(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    warnings: Annotated[bool, Query(description=WARNINGS_HELP)] = False,
) -> EntityStatWriteOut:
    """Sets a bool stat to `true` on this entity itself, and adds the
    stat's group to the entity if missing - ADR 0103/RFC 0016. No body.
    Same checks, order, and authorization as set_entity_stat; a non-bool
    stat is 422. Not logged (ADR 0084: stat values).
    """
    return await _set_tag(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        stat_definition_id=stat_definition_id,
        value=True,
        request=request,
        response=response,
        user=user,
        if_match=if_match,
        warnings=warnings,
    )


@router.patch("/tags/{stat_definition_id}")
async def unset_entity_tag(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
    warnings: Annotated[bool, Query(description=WARNINGS_HELP)] = False,
) -> EntityStatWriteOut:
    """Sets a bool stat to an explicit `false` on this entity itself - an
    override of whatever a prototype says, not silence (ADR 0103: the door
    built on the `wood` prototype but since rebuilt in metal). Otherwise
    identical to set_entity_tag, group acquisition included.
    """
    return await _set_tag(
        session,
        tenant_id=tenant_id,
        entity_id=entity_id,
        stat_definition_id=stat_definition_id,
        value=False,
        request=request,
        response=response,
        user=user,
        if_match=if_match,
        warnings=warnings,
    )


@router.delete("/stats/{stat_definition_id}")
async def clear_entity_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> EntityStatWriteOut:
    """Removes this entry's own, direct value for a stat that is not a bool, so it is inherited
    through its parents again (ADR 0225, RFC 0039 W1). What the tag route `DELETE .../tags/{id}`
    does for a bool; this is its counterpart for the rest, and what undoing "I set the damage on
    this weapon" is. Idempotent: no own value is still 200, with `previous.had_own_value`
    false, and moves nothing. Returns the entry as the stat PUT does, so the caller sees the
    inherited value it now resolves to, and `previous`, the value that was removed.

    422 for a bool (use the tag route); 409 if the entry holds a formula for the stat, which is
    not a direct value: delete it with `DELETE .../computed-stats/{id}`. The entry's own
    group acquisition is left alone, as the tag route leaves it. Check order as the stat PUT:
    entry and stat definition (404), authorization (403), the stat's type (422), If-Match (412).
    """
    entity = await get_entity_or_404(session, entity_id, tenant_id)
    stat_definition = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    await _authorize_entity_stat_write(session, tenant_id=tenant_id, user=user, entity_id=entity.id)
    if stat_definition.value_type is StatValueType.BOOL:
        raise InvalidStatValueTypeError(
            detail=(
                f"Stat {stat_definition.name!r} is bool: clear it with "
                f"DELETE /tenants/{tenant_id}/entities/{entity_id}/tags/{stat_definition_id}"
            )
        )
    if await session.get(ComputedStat, (entity_id, stat_definition_id)) is not None:
        raise ComputedStatConflictError(
            detail=(
                f"Entity {entity_id} has a formula for {stat_definition.name!r}, not a direct "
                "value: delete the formula to inherit again"
            )
        )
    existing = await session.get(EntityStat, (entity_id, stat_definition_id))
    if existing is None:
        previous = PreviousOwnStat(had_own_value=False)
    else:
        check_if_match(if_match, updated_at=existing.updated_at)
        previous = PreviousOwnStat(
            had_own_value=True, value=_own_value(existing, stat_definition.value_type)
        )
        await session.delete(existing)
        _touch(entity, user)
        await session.flush()
        await record_stat_change(
            session,
            tenant_id=tenant_id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
            old=previous.value,
            new=None,
            actor_id=user.id,
        )
        await revoke_after_stat_write(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await _write_out(
        session,
        response,
        tenant_id=tenant_id,
        entity_id=entity_id,
        request=request,
        user=user,
        previous=previous,
    )


@router.delete("/tags/{stat_definition_id}")
async def clear_entity_tag(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    request: Request,
    response: Response,
    session: SessionDep,
    user: CurrentUser,
    if_match: Annotated[str | None, Header()] = None,
) -> EntityStatWriteOut:
    """Removes this entity's own value for a bool stat, so it's inherited
    through the prototype chain again - ADR 0103. Idempotent: nothing to
    remove is still 200. Returns the entity (like the stat PUT), not 204,
    so the caller sees the inherited value it now resolves to. Leaves
    group acquisition alone - other stats in the group may still need it.
    """
    entity = await get_entity_or_404(session, entity_id, tenant_id)
    stat_definition = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    await _authorize_entity_stat_write(session, tenant_id=tenant_id, user=user, entity_id=entity.id)
    if stat_definition.value_type is not StatValueType.BOOL:
        raise InvalidStatValueTypeError(
            detail=f"Stat {stat_definition.name!r} is {stat_definition.value_type.value}, not bool"
        )
    existing = await session.get(EntityStat, (entity_id, stat_definition_id))
    if existing is None:
        previous = PreviousOwnStat(had_own_value=False)
    else:
        check_if_match(if_match, updated_at=existing.updated_at)
        previous = PreviousOwnStat(had_own_value=True, value=existing.value_bool)
        await session.delete(existing)
        _touch(entity, user)
        await session.flush()
        await record_stat_change(
            session,
            tenant_id=tenant_id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
            old=previous.value,
            new=None,
            actor_id=user.id,
        )
        await revoke_after_stat_write(
            session,
            tenant_id=tenant_id,
            actor_id=user.id,
            entity_id=entity_id,
            stat_definition_id=stat_definition_id,
        )
        await session.commit()
        await set_tenant_rls_context(session, tenant_id)
    return await _write_out(
        session,
        response,
        tenant_id=tenant_id,
        entity_id=entity_id,
        request=request,
        user=user,
        previous=previous,
    )


@router.get("/stats/{stat_definition_id}/explanation")
async def explain_entity_stat(
    tenant_id: uuid.UUID,
    entity_id: uuid.UUID,
    stat_definition_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> StatExplanationOut:
    """How this entity's stat came to have its value (ADR 0276): where it comes
    from and, for a calculated one, the formula and what it read. The preview
    under `computed-stats` answers a tenant administrator about an unsaved
    formula; this answers anyone who may read the entity ("why is my armour
    class 15?"). Writes nothing."""
    await require_tenant_participant(session, tenant_id=tenant_id, user=user)
    await get_entity_or_404(session, entity_id, tenant_id)
    definition = await _get_stat_definition_or_404(session, stat_definition_id, tenant_id)
    stats = list(
        await session.scalars(
            select(VEffectiveStat)
            .where(VEffectiveStat.entity_id == entity_id, VEffectiveStat.tenant_id == tenant_id)
            .options(
                selectinload(VEffectiveStat.stat_definition),
                selectinload(VEffectiveStat.stat_definition).selectinload(
                    StatDefinition.enum_values
                ),
                selectinload(VEffectiveStat.stat_definition)
                .joinedload(StatDefinition.stat_group)
                .joinedload(StatGroup.system),
                selectinload(VEffectiveStat.source_entity),
                *formula_load_options(selectinload(VEffectiveStat.computed_stat)),
            )
        )
    )
    # What a contents formula reads, when one is involved (ADR 0127).
    contents = (
        await load_contents(session, tenant_id=tenant_id, root_ids=[entity_id])
        if any(s.computed_stat is not None and s.computed_stat.contents for s in stats)
        else None
    )
    counted: dict[tuple[uuid.UUID | None, ContentsFormula], int] = {}
    values = evaluate(stats, entity_id=entity_id, contents=contents, counted=counted)
    winner = next((s for s in stats if s.stat_definition_id == definition.id), None)
    if winner is None or definition.id not in values:
        raise EntityStatNotFoundError(
            detail=f"Entity {entity_id} has no value for stat {stat_definition_id}"
        )

    formula = (
        formula_of(winner.computed_stat)
        if winner.computed_entity_id is not None and winner.computed_stat is not None
        else None
    )
    names = {s.stat_definition_id: s.stat_definition.name for s in stats}
    wanted = [] if formula is None else input_ids(formula)
    if isinstance(formula, ContentsFormula):
        wanted = (
            [] if formula.source_stat_definition_id is None else [formula.source_stat_definition_id]
        )
    missing = [i for i in wanted if i not in names]
    if missing:
        names |= {
            row.id: row.name
            for row in await session.execute(
                select(StatDefinition.id, StatDefinition.name).where(
                    StatDefinition.id.in_(missing), StatDefinition.tenant_id == tenant_id
                )
            )
        }
    visibility = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    own = winner.source_entity_id == entity_id
    picked = None
    if isinstance(formula, ExtremumFormula):
        definitions = {s.stat_definition_id: s.stat_definition for s in stats}
        position = picked_operand(
            formula, lambda i: numeric_value(values.get(i), definitions.get(i))
        )
        if position is not None:
            operand = formula.inputs[position]
            source = operand.stat_definition_id
            constant = operand.constant
            picked_value: int | float | str | bool | None
            if source is not None:
                picked_value = values.get(source)
            elif constant is not None and constant == constant.to_integral_value():
                picked_value = int(constant)
            else:
                picked_value = None if constant is None else float(constant)
            picked = PickedExplanationOut(
                position=position,
                stat_definition_id=source,
                name=None if source is None else names.get(source),
                value=picked_value,
            )
    chosen = None
    if isinstance(formula, SelectFormula):
        chosen_definitions = {s.stat_definition_id: s.stat_definition for s in stats}
        step = choose_step(
            formula, values.get(formula.source), chosen_definitions.get(formula.source)
        )
        key: int | float | str | None = None
        if step is not None:
            threshold = formula.steps[step].threshold
            if threshold is None:
                key = formula.steps[step].match_value
            else:
                key = (
                    int(threshold)
                    if threshold == threshold.to_integral_value()
                    else float(threshold)
                )
        chosen = ChosenStepExplanationOut(position=step, otherwise=step is None, key=key)
    division_rounded = None
    if isinstance(formula, RatioFormula):
        definitions = {s.stat_definition_id: s.stat_definition for s in stats}
        division_rounded = ratio_was_rounded(
            formula, lambda i: numeric_value(values.get(i), definitions.get(i))
        )
    return StatExplanationOut(
        stat_definition_id=definition.id,
        group_id=definition.stat_group_id,
        system=winner.system_slug(),
        name=definition.name,
        value=values[definition.id],
        dice=dice_out(definition.value_type, values[definition.id]),
        own=own,
        computed=winner.computed_entity_id is not None,
        from_entity=None
        if own or not visibility.can_see_entry(winner.source_entity_id)
        else EntitySummary.from_entity(winner.source_entity),
        from_hidden=(
            True if not own and not visibility.can_see_entry(winner.source_entity_id) else None
        ),
        formula=None if formula is None else formula_body_of(formula),
        inputs=[]
        if formula is None or isinstance(formula, ContentsFormula)
        else [
            PreviewInputOut(stat_definition_id=i, name=names.get(i, ""), value=values.get(i))
            for i in input_ids(formula)
        ],
        contents=(
            ContentsExplanationOut(
                source_stat_definition_id=formula.source_stat_definition_id,
                source_name=(
                    None
                    if formula.source_stat_definition_id is None
                    else names.get(formula.source_stat_definition_id, "")
                ),
                things=counted.get((entity_id, formula), 0),
            )
            if isinstance(formula, ContentsFormula)
            else None
        ),
        picked=picked,
        division_rounded=division_rounded,
        chosen=chosen,
    )
