"""Read as (ADR 0569): what one of a work's readers gets, for someone who may write it.

A read that takes `as` asks the gate for the caller as it always does, and gets the reader's
visibility instead: built by the same rules as when the reader signs in, and never more than the
caller reads. Nothing is written. The readers `as` takes are those the work's Share names: the
players and entries of the part's own audience and of its manuscript's, and everyone when either
is public.
"""

import uuid
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.dependencies import CurrentUser
from lorenzo_api.exceptions import InformationManagementForbiddenError, InvalidKindRequestError
from lorenzo_api.information_visibility import (
    InformationVisibility,
    account_reader_visibility,
    read_as,
    reader_visibility,
    reading_as,
    resolve_information_visibility,
)
from lorenzo_api.manuscript_alternatives import may_write_work
from lorenzo_api.models import (
    Character,
    CharacterPlayer,
    Edition,
    Entity,
    EntityAudience,
    EntityKnowledge,
    GroupMember,
    Information,
    Knowledge,
    ManuscriptPlacement,
    Player,
    User,
)

AS_DESCRIPTION = (
    "Read as one of the work's readers (ADR 0569): `player:{id}`, `entry:{id}` for a character "
    "or a group, or `everyone`. Only for those who may write the work; the answer is what both "
    "the reader and the caller read."
)


@dataclass
class WorkAudience:
    """Who the work's Share names: everyone, and its players and entries."""

    everyone: bool = False
    players: set[uuid.UUID] = field(default_factory=set)
    entries: set[uuid.UUID] = field(default_factory=set)


async def work_audience(session: AsyncSession, tenant_id: uuid.UUID, id: uuid.UUID) -> WorkAudience:
    """The readers Share names on the part or on a part it is in, up to its work's top: a part
    read as the work's reader is asked for in its own right when Read draws it (R2), and Share
    sets its readers on the work, not on each part in it."""
    found = WorkAudience()
    seen: set[uuid.UUID] = set()
    here: uuid.UUID | None = id
    while here is not None and here not in seen:
        seen.add(here)
        await named_on(session, tenant_id, here, found)
        link = await session.get(ManuscriptPlacement, here)
        if link is not None:
            here = link.parent_entity_id
            continue
        edition = await session.get(Edition, here)
        here = edition.book_entity_id if edition is not None else None
    return found


async def named_on(
    session: AsyncSession, tenant_id: uuid.UUID, id: uuid.UUID, found: WorkAudience
) -> None:
    """Add the readers of the entry and of its manuscript, as Share sets them on both."""
    audience = await session.get(EntityAudience, id)
    if audience is not None and audience.tenant_id == tenant_id:
        found.everyone = found.everyone or audience.is_public
    for player, entry in await session.execute(
        select(EntityKnowledge.knower_player_id, EntityKnowledge.knower_entity_id).where(
            EntityKnowledge.entity_id == id, EntityKnowledge.tenant_id == tenant_id
        )
    ):
        if player is not None:
            found.players.add(player)
        if entry is not None:
            found.entries.add(entry)
    for info_id, public in await session.execute(
        select(Information.id, Information.is_public).where(
            Information.entity_id == id,
            Information.tenant_id == tenant_id,
            Information.type == "manuscript",
        )
    ):
        found.everyone = found.everyone or public
        for player, entry in await session.execute(
            select(Knowledge.knower_player_id, Knowledge.knower_entity_id).where(
                Knowledge.information_id == info_id, Knowledge.tenant_id == tenant_id
            )
        ):
            if player is not None:
                found.players.add(player)
            if entry is not None:
                found.entries.add(entry)


async def groups_of(
    session: AsyncSession, tenant_id: uuid.UUID, characters: set[uuid.UUID]
) -> frozenset[uuid.UUID]:
    if not characters:
        return frozenset()
    return frozenset(
        await session.scalars(
            select(GroupMember.group_entity_id).where(
                GroupMember.tenant_id == tenant_id,
                GroupMember.character_entity_id.in_(characters),
            )
        )
    )


async def members_of(
    session: AsyncSession, tenant_id: uuid.UUID, group: uuid.UUID
) -> list[uuid.UUID]:
    return list(
        await session.scalars(
            select(GroupMember.character_entity_id)
            .where(GroupMember.tenant_id == tenant_id, GroupMember.group_entity_id == group)
            .order_by(GroupMember.character_entity_id)
        )
    )


async def character_reader(
    session: AsyncSession, tenant_id: uuid.UUID, character: uuid.UUID
) -> InformationVisibility:
    """A character reads what is public, and what names it or one of its groups."""
    groups = await groups_of(session, tenant_id, {character})
    return await reader_visibility(
        session,
        tenant_id=tenant_id,
        knower_entity_ids=frozenset({character}) | groups,
        own_entry_ids=frozenset({character}),
    )


async def player_reader(
    session: AsyncSession, tenant_id: uuid.UUID, player: Player
) -> InformationVisibility:
    """A player reads as their account reads; one without an account, through their row and
    the characters it plays and owns."""
    if player.user_id is not None:
        return await account_reader_visibility(session, tenant_id=tenant_id, user_id=player.user_id)
    characters = set(
        await session.scalars(
            select(CharacterPlayer.character_entity_id).where(
                CharacterPlayer.tenant_id == tenant_id, CharacterPlayer.player_id == player.id
            )
        )
    ) | set(
        await session.scalars(
            select(Character.entity_id).where(
                Character.tenant_id == tenant_id, Character.owner_player_id == player.id
            )
        )
    )
    return await reader_visibility(
        session,
        tenant_id=tenant_id,
        player_ids=frozenset({player.id}),
        knower_entity_ids=frozenset(characters) | await groups_of(session, tenant_id, characters),
        own_entry_ids=frozenset(characters),
    )


def not_a_reader() -> InvalidKindRequestError:
    return InvalidKindRequestError(detail="Read it as one of the work's readers.")


def parse_reader(value: str) -> tuple[Literal["player", "entry", "everyone"], uuid.UUID | None]:
    if value == "everyone":
        return "everyone", None
    kind, colon, rest = value.partition(":")
    if not colon or kind not in ("player", "entry"):
        raise not_a_reader()
    try:
        return ("player" if kind == "player" else "entry"), uuid.UUID(rest)
    except ValueError as error:
        raise not_a_reader() from error


async def read_as_reader(
    session: AsyncSession, tenant_id: uuid.UUID, id: uuid.UUID, user: CurrentUser, value: str
) -> None:
    """Every read in this request answers as the reader `value` names (ADR 0569), or refuses:
    `403` for someone who may not write the work, `422` for a reader the work's Share doesn't
    name. Call it before the read resolves anything for the caller."""
    if not await may_write_work(session, tenant_id=tenant_id, user_id=user.id, entry_id=id):
        raise InformationManagementForbiddenError(
            detail="Only those who write the work read it as one of its readers."
        )
    kind, reader = parse_reader(value)
    audience = await work_audience(session, tenant_id, id)
    caller = await resolve_information_visibility(session, user_id=user.id, tenant_id=tenant_id)
    ways: tuple[tuple[InformationVisibility, ...], ...]
    if kind == "everyone":
        if not audience.everyone:
            raise not_a_reader()
        ways = ((await reader_visibility(session, tenant_id=tenant_id),),)
    elif kind == "player":
        player = await session.get(Player, reader)
        if player is None or player.tenant_id != tenant_id or player.id not in audience.players:
            raise not_a_reader()
        ways = ((await player_reader(session, tenant_id, player),),)
    else:
        assert reader is not None
        if reader not in audience.entries:
            raise not_a_reader()
        members = await members_of(session, tenant_id, reader)
        if members:
            # A group reads what names it, or what every one of its members reads (answer 1).
            itself = await reader_visibility(
                session, tenant_id=tenant_id, knower_entity_ids=frozenset({reader})
            )
            each = tuple([await character_reader(session, tenant_id, m) for m in members])
            ways = ((itself,), each)
        else:
            ways = ((await character_reader(session, tenant_id, reader),),)
    read_as(session, user_id=user.id, tenant_id=tenant_id, vis=reading_as(ways, caller))


class WorkReader(BaseModel):
    """One reader `as` takes, as Writing's "Reading as" menu lists it."""

    reader: str
    kind: Literal["player", "character", "group", "everyone"]
    name: str
    members: list[str] = []


async def list_work_readers(
    session: AsyncSession, tenant_id: uuid.UUID, id: uuid.UUID, user: CurrentUser
) -> list[WorkReader]:
    """The readers of the work, for someone who may write it: everyone first, then players, then
    characters and groups, each by name."""
    if not await may_write_work(session, tenant_id=tenant_id, user_id=user.id, entry_id=id):
        raise InformationManagementForbiddenError(
            detail="Only those who write the work read it as one of its readers."
        )
    audience = await work_audience(session, tenant_id, id)
    found: list[WorkReader] = []
    if audience.everyone:
        found.append(WorkReader(reader="everyone", kind="everyone", name="Everyone"))
    if audience.players:
        for player_id, display, nickname in await session.execute(
            select(Player.id, User.display_name, User.nickname)
            .outerjoin(User, User.id == Player.user_id)
            .where(Player.tenant_id == tenant_id, Player.id.in_(audience.players))
        ):
            found.append(
                WorkReader(
                    reader=f"player:{player_id}",
                    kind="player",
                    name=display or nickname or "A player",
                )
            )
    # A result has keys(): dict() would read it as a mapping, so the pairs are taken one by one.
    names = {
        entry: name
        for entry, name in await session.execute(
            select(Entity.id, Entity.name).where(
                Entity.tenant_id == tenant_id, Entity.id.in_(audience.entries)
            )
        )
    }
    for entry in audience.entries:
        members = await members_of(session, tenant_id, entry)
        member_names = {
            member: name
            for member, name in await session.execute(
                select(Entity.id, Entity.name).where(
                    Entity.tenant_id == tenant_id, Entity.id.in_(members)
                )
            )
        }
        found.append(
            WorkReader(
                reader=f"entry:{entry}",
                kind="group" if members else "character",
                name=names.get(entry, "Someone"),
                members=sorted(member_names[m] for m in members if m in member_names),
            )
        )
    order = {"everyone": 0, "player": 1, "character": 2, "group": 3}
    return sorted(found, key=lambda r: (order[r.kind], r.name.casefold()))
