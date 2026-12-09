"""Restricted passages: texts of an entry with readers of their own, in their place (ADR 0546).

A passage is an Information bundle of the type `manuscript_passage`. Its readers are its own
audience, as for any bundle, so every read that filters bundles by `can_see` leaves it out for the
people outside it. Its place is a `manuscript_passage` row: before a block of the entry's own
manuscript, or at the end, ordered by `position` among the passages and placements that share it.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from lorenzo_api.models import Information, ManuscriptPassage, Payload

PASSAGE = "manuscript_passage"


@dataclass(frozen=True)
class Passage:
    info: Information
    place: ManuscriptPassage
    payloads: list[Payload]

    @property
    def id(self) -> uuid.UUID:
        return self.info.id


async def passages_of(
    session: AsyncSession, tenant_id: uuid.UUID, entity_id: uuid.UUID, *, lock: bool = False
) -> list[Passage]:
    """Every passage of an entry, whoever reads it, with its place and its blocks in order. The
    caller filters them by `can_see`; Information's `knowledge_links` are loaded for that."""
    stmt = (
        select(Information, ManuscriptPassage)
        .join(ManuscriptPassage, ManuscriptPassage.information_id == Information.id)
        .where(
            Information.tenant_id == tenant_id,
            Information.entity_id == entity_id,
            Information.type == PASSAGE,
        )
        .options(selectinload(Information.knowledge_links))
        .order_by(ManuscriptPassage.position, Information.id)
    )
    rows = (
        await session.execute(stmt.with_for_update(of=ManuscriptPassage) if lock else stmt)
    ).all()
    if not rows:
        return []
    ids = [info.id for info, _ in rows]
    blocks: dict[uuid.UUID, list[Payload]] = {id: [] for id in ids}
    for payload in await session.scalars(
        select(Payload)
        .where(Payload.tenant_id == tenant_id, Payload.information_id.in_(ids))
        .order_by(Payload.order, Payload.id)
    ):
        blocks[payload.information_id].append(payload)
    return [Passage(info, place, blocks[info.id]) for info, place in rows]
