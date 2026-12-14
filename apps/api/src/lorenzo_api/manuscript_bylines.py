"""Who wrote a part, in the world: its bylines, as a reader may see them (ADR 0564)."""

import uuid
from collections import defaultdict
from collections.abc import Iterable

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.campaign_access import is_tenant_participant
from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.information_visibility import resolve_information_visibility
from lorenzo_api.models import Entity, ManuscriptByline

# The kinds of part that carry bylines: a work's author is the library's, so an Edition or a Book
# has none.
CARRY_BYLINES = frozenset({"chapter", "scene_telling", "scene", "carrier"})


class Byline(BaseModel):
    """One byline as a reader sees it: an entry it names, with the entry's current name, or a
    name typed for it (no `entity_id`)."""

    entity_id: uuid.UUID | None = None
    name: str


async def bylines_of(
    session: AsyncSession, tenant_id: uuid.UUID, parts: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[ManuscriptByline]]:
    """Each part's byline rows, in order, all of them: what a reader sees is `seen`'s to say."""
    ids = list(set(parts))
    result: dict[uuid.UUID, list[ManuscriptByline]] = defaultdict(list)
    if not ids:
        return result
    for row in await session.scalars(
        select(ManuscriptByline)
        .where(ManuscriptByline.tenant_id == tenant_id, ManuscriptByline.entity_id.in_(ids))
        .order_by(ManuscriptByline.entity_id, ManuscriptByline.position)
    ):
        result[row.entity_id].append(row)
    return result


def named(rows: Iterable[ManuscriptByline]) -> set[uuid.UUID]:
    """The entries these bylines name."""
    return {row.named_entity_id for row in rows if row.named_entity_id is not None}


def seen(rows: Iterable[ManuscriptByline], names: dict[uuid.UUID, str]) -> list[Byline]:
    """The bylines a reader sees, given the entries they can see and their names: a byline naming
    an entry they can't see is left out without a trace; a typed name always shows."""
    result = []
    for row in rows:
        if row.named_entity_id is None:
            assert row.name is not None
            result.append(Byline(name=row.name))
        elif row.named_entity_id in names:
            result.append(Byline(entity_id=row.named_entity_id, name=names[row.named_entity_id]))
    return result


async def visible_bylines(
    session: AsyncSession, tenant_id: uuid.UUID, user_id: uuid.UUID, parts: Iterable[uuid.UUID]
) -> dict[uuid.UUID, list[Byline]]:
    """Each part's bylines as the user may see them, for a read that has the parts already, such
    as a reviewer's: someone outside the library, who reads none of its entries, sees only the
    typed names."""
    rows = await bylines_of(session, tenant_id, parts)
    ids = set().union(*(named(found) for found in rows.values()))
    names: dict[uuid.UUID, str] = {}
    if ids and await is_tenant_participant(session, tenant_id=tenant_id, user_id=user_id):
        vis = await resolve_information_visibility(session, tenant_id=tenant_id, user_id=user_id)
        names = {
            id: name
            for id, name in await session.execute(
                select(Entity.id, Entity.name).where(
                    Entity.tenant_id == tenant_id,
                    Entity.id.in_(ids),
                    visible_entry_clause(vis, Entity.id),
                )
            )
        }
    return {part: seen(found, names) for part, found in rows.items()}
