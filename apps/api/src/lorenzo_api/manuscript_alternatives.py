"""Slots of alternatives, and who reads the ones that are not used (ADR 0566).

A Chapter with a `manuscript_alternatives` row is a slot. Its tellings are rivals for one place,
and one is chosen. Whoever may write the work reads all of them; for everyone else the entry gate
hides the unused ones, and a Scene told only as one of them, as an audience would.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import ColumnElement, exists, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from lorenzo_api.campaign_access import is_tenant_author
from lorenzo_api.exceptions import ManuscriptMoveConflictError
from lorenzo_api.models import (
    Edition,
    Entity,
    ManuscriptAlternatives,
    ManuscriptPlacement,
    SceneTelling,
)


async def work_top(session: AsyncSession, entry_id: uuid.UUID) -> uuid.UUID:
    """The top of the work an entry is in: the Book of its Edition, or the highest entry it is
    placed in (a Carrier, a biography, a Chapter or a Scene standing alone)."""
    seen: set[uuid.UUID] = set()
    here = entry_id
    while here not in seen:
        seen.add(here)
        link = await session.get(ManuscriptPlacement, here)
        if link is None:
            break
        here = link.parent_entity_id
    edition = await session.get(Edition, here)
    return edition.book_entity_id if edition else here


async def may_write_work(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID, entry_id: uuid.UUID
) -> bool:
    """Whether the person may write the work the entry is in: an Author, owner or orga of the
    library, or the person who made the work, whatever their role (ADR 0566)."""
    if await is_tenant_author(session, tenant_id=tenant_id, user_id=user_id):
        return True
    top = await work_top(session, entry_id)
    made_by = await session.scalar(
        select(Entity.created_by).where(Entity.id == top, Entity.tenant_id == tenant_id)
    )
    return made_by == user_id


async def unused_alternatives(
    session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID | None
) -> frozenset[uuid.UUID]:
    """The entries the person may not see because they are alternatives that aren't used: the
    unused tellings of every slot whose work they can't write, and the Scenes told only as those.
    Nothing for an Author, an owner or an orga, who may write every work: their membership is
    already held by the request, so they pay no statement for this."""
    if user_id is not None and await is_tenant_author(
        session, tenant_id=tenant_id, user_id=user_id
    ):
        return frozenset()
    slots = list(
        await session.scalars(
            select(ManuscriptAlternatives).where(ManuscriptAlternatives.tenant_id == tenant_id)
        )
    )
    if not slots:
        return frozenset()
    closed = []
    for slot in slots:
        if user_id is not None and await may_write_work(
            session, tenant_id=tenant_id, user_id=user_id, entry_id=slot.entity_id
        ):
            continue
        closed.append(slot)
    if not closed:
        return frozenset()
    chosen = {slot.chosen_entity_id for slot in closed}
    unused = frozenset(
        child
        for child in await session.scalars(
            select(ManuscriptPlacement.child_entity_id).where(
                ManuscriptPlacement.tenant_id == tenant_id,
                ManuscriptPlacement.parent_entity_id.in_([slot.entity_id for slot in closed]),
            )
        )
        if child not in chosen
    )
    if not unused:
        return unused
    # A Scene told, and told only as unused alternatives, goes with them; one told anywhere else,
    # or not told at all, keeps its own audience.
    tellings: dict[uuid.UUID, set[uuid.UUID]] = {}
    scenes = set(
        await session.scalars(
            select(SceneTelling.scene_entity_id).where(
                SceneTelling.tenant_id == tenant_id, SceneTelling.entity_id.in_(unused)
            )
        )
    )
    for telling, scene in await session.execute(
        select(SceneTelling.entity_id, SceneTelling.scene_entity_id).where(
            SceneTelling.tenant_id == tenant_id, SceneTelling.scene_entity_id.in_(scenes)
        )
    ):
        tellings.setdefault(scene, set()).add(telling)
    return unused | frozenset(scene for scene, told in tellings.items() if told <= unused)


def unused_candidate(entity_id: uuid.UUID) -> ColumnElement[bool]:
    """Whether the entry is an unused alternative, or a Scene told as one: the one-entry gate then
    asks the whole question, whatever the entry's own audience says. A clause, so the gate's own
    statement asks it and no read pays a statement more."""
    placed = aliased(ManuscriptPlacement)
    told = aliased(SceneTelling)
    return exists().where(
        placed.child_entity_id == entity_id,
        ManuscriptAlternatives.entity_id == placed.parent_entity_id,
        ManuscriptAlternatives.chosen_entity_id != entity_id,
    ) | exists().where(
        told.scene_entity_id == entity_id,
        placed.child_entity_id == told.entity_id,
        ManuscriptAlternatives.entity_id == placed.parent_entity_id,
        ManuscriptAlternatives.chosen_entity_id != told.entity_id,
    )


async def is_slot(session: AsyncSession, id: uuid.UUID | None) -> bool:
    """Whether the entry is a slot of alternatives."""
    return id is not None and await session.get(ManuscriptAlternatives, id) is not None


async def in_slot(session: AsyncSession, id: uuid.UUID) -> bool:
    """Whether the entry is one of a slot's alternatives."""
    placement = await session.get(ManuscriptPlacement, id)
    return placement is not None and await is_slot(session, placement.parent_entity_id)


async def require_no_slot(session: AsyncSession, ids: Iterable[uuid.UUID | None]) -> None:
    """Restructuring that would reach into a slot is refused (ADR 0566): a slot holds no text of
    its own and only its Scenes, and moves as one part."""
    for id in ids:
        if await is_slot(session, id):
            raise ManuscriptMoveConflictError(
                detail="A set of alternatives holds only its Scenes. Change it from its menu."
            )
