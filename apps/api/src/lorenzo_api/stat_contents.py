"""Loading what contents formulas read - see ADR 0127.

A contents formula adds up a stat over what's directly inside an entity, so
evaluating one needs the stats of everything below it. stat_evaluation stays
pure; this loads its input: the containment subtree of each entity being
read whose stats include a winning contents formula, what's directly inside
each entity in it (with stack counts), and every one's effective stats.

Nothing is loaded when no contents formula wins, so a read that doesn't use
one costs nothing more. Everything physically inside counts (ADR 0127), but
what the audiences hide from the reader, with what it holds (ADR 0561): a reader cannot infer
a hidden entry from its container's aggregates. A check that is not a read (capacity) passes
nothing hidden and measures everything.
"""

import uuid
from collections import defaultdict
from collections.abc import Iterable

from sqlalchemy import select, true
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from lorenzo_api.entity_access import entity_id_among, recursive_descendants_cte
from lorenzo_api.entry_visibility import reader_audience_hidden
from lorenzo_api.models import (
    Containment,
    Entity,
    FeatureInstance,
    ItemInstance,
    StatDefinition,
    VEffectiveStat,
    formula_load_options,
)
from lorenzo_api.stat_evaluation import Contents, HeldThing


def _has_contents_formula(entity: Entity) -> bool:
    """Requires effective_stats and their formulas loaded."""
    return any(
        stat.computed_entity_id is not None
        and stat.computed_stat is not None
        and stat.computed_stat.contents is not None
        for stat in entity.effective_stats
    )


async def load_contents(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    root_ids: Iterable[uuid.UUID],
    hidden: frozenset[uuid.UUID] | None = None,
) -> Contents:
    """What's inside `root_ids`, to the containment walk's depth cap (ADR
    0016), and the effective stats of all of it. What's directly inside
    comes from every containment row under the loaded entities, so a row
    leading back into the subtree - a cycle - is seen, not cut short. `hidden` is left out with
    what it holds; by default what the audiences hide from the request's reader (ADR 0561).
    A check that measures what is physically there (capacity) passes an empty set."""
    if hidden is None:
        hidden = await reader_audience_hidden(session, tenant_id)
    roots = frozenset(root_ids)
    descendants = recursive_descendants_cte(roots, tenant_id, excluded=hidden)
    loaded = roots | set(await session.scalars(select(descendants.c.child_entity_id)))

    children: dict[uuid.UUID, list[tuple[uuid.UUID, int]]] = defaultdict(list)
    # An item instance carries the `active` switch a contents formula may ask for (ADR 0447): it
    # comes with the containment row, so a read costs the statement it did.
    # A feature instance carries one too (ADR 0454), from the same statement.
    held: dict[uuid.UUID, HeldThing] = {}
    for parent, child, quantity, instance_active, feature_active in await session.execute(
        select(
            Containment.parent_entity_id,
            Containment.child_entity_id,
            Containment.quantity,
            ItemInstance.active,
            FeatureInstance.active,
        )
        .outerjoin(
            ItemInstance,
            (ItemInstance.entity_id == Containment.child_entity_id)
            & (ItemInstance.tenant_id == Containment.tenant_id),
        )
        .outerjoin(
            FeatureInstance,
            (FeatureInstance.entity_id == Containment.child_entity_id)
            & (FeatureInstance.tenant_id == Containment.tenant_id),
        )
        .where(
            Containment.parent_entity_id.in_(loaded),
            Containment.tenant_id == tenant_id,
            ~entity_id_among(Containment.child_entity_id, hidden) if hidden else true(),
        )
        .order_by(Containment.child_entity_id)
    ):
        children[parent].append((child, quantity))
        if instance_active is not None:
            held[child] = HeldThing(kind="item_instance", active=instance_active)
        elif feature_active is not None:
            held[child] = HeldThing(kind="feature_instance", active=feature_active)

    stats: dict[uuid.UUID, list[VEffectiveStat]] = defaultdict(list)
    for stat in await session.scalars(
        select(VEffectiveStat)
        .where(VEffectiveStat.entity_id.in_(loaded - roots), VEffectiveStat.tenant_id == tenant_id)
        .options(
            selectinload(VEffectiveStat.stat_definition),
            selectinload(VEffectiveStat.stat_definition).selectinload(StatDefinition.enum_values),
            *formula_load_options(selectinload(VEffectiveStat.computed_stat)),
        )
    ):
        stats[stat.entity_id].append(stat)
    return Contents(stats=stats, children=children, held=held)


async def attach_contents(
    session: AsyncSession, entities: Iterable[Entity], *, tenant_id: uuid.UUID
) -> None:
    """Attaches, to each of `entities` whose stats include a winning
    contents formula, what that formula reads - one load for all of them.
    Call before serializing their stats. Requires each entity's
    effective_stats and their formulas loaded."""
    needing = [entity for entity in entities if _has_contents_formula(entity)]
    if not needing:
        return
    contents = await load_contents(
        session,
        tenant_id=tenant_id,
        root_ids=[entity.id for entity in needing],
    )
    # A root inside another root's subtree is read with its own rows, which
    # evaluation already has; the others are what's below.
    root_stats = {entity.id: list(entity.effective_stats) for entity in needing}
    merged = Contents(
        stats={**root_stats, **contents.stats}, children=contents.children, held=contents.held
    )
    for entity in needing:
        entity.stat_contents = merged


async def contents_for_rows(
    session: AsyncSession, *, tenant_id: uuid.UUID, stats: dict[uuid.UUID, list[VEffectiveStat]]
) -> Contents | None:
    """What contents formulas read, for entities whose effective rows are already loaded (each
    stat's formulas too): one load for all of them, none when no contents formula wins. `None`
    then, which `evaluate` takes as nothing to read. The roots' own rows are used as they are
    (ADR 0127's note on a root inside another root's subtree)."""
    needing = [
        entity_id
        for entity_id, rows in stats.items()
        if any(
            row.computed_entity_id is not None
            and row.computed_stat is not None
            and row.computed_stat.contents is not None
            for row in rows
        )
    ]
    if not needing:
        return None
    loaded = await load_contents(
        session,
        tenant_id=tenant_id,
        root_ids=needing,
    )
    return Contents(stats={**loaded.stats, **stats}, children=loaded.children, held=loaded.held)
