"""What a new entry's checks ask about the entries, the slug and the date it names (ADR 0578).

The checks are written once, in `entity_kinds`, against `Names`. `InLibrary` answers each question
with a statement, for a route that makes one entry. The bulk write (`entry_batch`) has read all its
answers in sets before, and adds the entries of its own request, so a check that passes one entry
at a time passes two hundred by the same rule."""

from __future__ import annotations

import uuid
from collections.abc import Collection, Iterator
from contextlib import contextmanager
from typing import Any, Protocol

from rfc9457 import Problem
from sqlalchemy import exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.connections import require_connection_room
from lorenzo_api.entry_visibility import require_visible_entry
from lorenzo_api.maps import require_map_room
from lorenzo_api.models import Calendar, CalendarPeriod, Entity, EntitySlug, Relationship
from lorenzo_api.relationships import require_relationship_room


async def require_room(
    session: AsyncSession, *, tenant_id: uuid.UUID, kind: str, adding: int = 1
) -> None:
    """The limit of the library for a kind that has one."""
    if kind == "map":
        await require_map_room(session, tenant_id=tenant_id, adding=adding)
    elif kind == "connection":
        await require_connection_room(session, tenant_id=tenant_id, adding=adding)
    elif kind == "relationship":
        await require_relationship_room(session, tenant_id=tenant_id, adding=adding)


@contextmanager
def about(field: str) -> Iterator[None]:
    """Marks a refusal with the field of the body it is about, for a route that has many rows to
    tell apart. It is not part of the problem, so a single route's answer is as it was."""
    try:
        yield
    except Problem as problem:
        if not hasattr(problem, "about_field"):
            problem.about_field = field  # type: ignore[attr-defined]
        raise


class Names(Protocol):
    async def slug_taken(self, slug: str) -> bool: ...

    async def require_visible(self, entity_id: uuid.UUID) -> None:
        """The generic 404 for an entry the writer does not see."""

    async def existing(self, ids: Collection[uuid.UUID]) -> set[uuid.UUID]: ...

    async def any_relationship(self, ids: Collection[uuid.UUID]) -> bool: ...

    async def is_an_end(self, entity_id: uuid.UUID) -> bool:
        """Whether the entry is already an end of a relationship."""

    async def marker(self, model: Any, entity_id: uuid.UUID) -> Any | None:
        """The entry's marker row of a kind."""

    async def locked_calendar(self, calendar_id: uuid.UUID) -> Any | None:
        """A calendar's definition, the calendar locked as its own routes lock it."""

    async def date_taken(
        self, calendar_id: uuid.UUID, year: int, segment: str | None, day: int | None
    ) -> bool: ...

    async def require_room(self, kind: str) -> None:
        """Refuses a Map, a connection or a relationship beyond the library's limit."""


class InLibrary:
    """`Names` of the library as it is, one statement a question."""

    def __init__(self, session: AsyncSession, *, tenant_id: uuid.UUID, user_id: uuid.UUID) -> None:
        self.session = session
        self.tenant_id = tenant_id
        self.user_id = user_id

    async def slug_taken(self, slug: str) -> bool:
        return (
            await self.session.scalar(
                select(EntitySlug.entity_id).where(
                    EntitySlug.tenant_id == self.tenant_id, EntitySlug.slug == slug
                )
            )
        ) is not None

    async def require_visible(self, entity_id: uuid.UUID) -> None:
        await require_visible_entry(
            self.session, tenant_id=self.tenant_id, entity_id=entity_id, user_id=self.user_id
        )

    async def existing(self, ids: Collection[uuid.UUID]) -> set[uuid.UUID]:
        return set(
            await self.session.scalars(
                select(Entity.id).where(Entity.id.in_(ids), Entity.tenant_id == self.tenant_id)
            )
        )

    async def any_relationship(self, ids: Collection[uuid.UUID]) -> bool:
        return bool(
            await self.session.scalar(select(exists().where(Relationship.entity_id.in_(ids))))
        )

    async def is_an_end(self, entity_id: uuid.UUID) -> bool:
        return bool(
            await self.session.scalar(
                select(
                    exists().where(
                        Relationship.tenant_id == self.tenant_id,
                        or_(Relationship.end_a == entity_id, Relationship.end_b == entity_id),
                    )
                )
            )
        )

    async def marker(self, model: Any, entity_id: uuid.UUID) -> Any | None:
        row = await self.session.get(model, entity_id)
        return None if row is None or row.tenant_id != self.tenant_id else row

    async def locked_calendar(self, calendar_id: uuid.UUID) -> Any | None:
        calendar = await self.session.scalar(
            select(Calendar)
            .where(Calendar.entity_id == calendar_id, Calendar.tenant_id == self.tenant_id)
            .with_for_update()
        )
        return None if calendar is None else calendar.definition

    async def date_taken(
        self, calendar_id: uuid.UUID, year: int, segment: str | None, day: int | None
    ) -> bool:
        return bool(
            await self.session.scalar(
                select(
                    exists().where(
                        CalendarPeriod.tenant_id == self.tenant_id,
                        CalendarPeriod.calendar_entity_id == calendar_id,
                        CalendarPeriod.year == year,
                        CalendarPeriod.segment.is_not_distinct_from(segment),
                        CalendarPeriod.day.is_not_distinct_from(day),
                    )
                )
            )
        )

    async def require_room(self, kind: str) -> None:
        await require_room(self.session, tenant_id=self.tenant_id, kind=kind)
