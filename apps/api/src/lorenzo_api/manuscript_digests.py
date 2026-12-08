"""What a structural undo checks instead of the entry's version (ADR 0543).

A split, an extraction or a join records a digest of each text it made or moved. Its undo goes
ahead while those texts still have the recorded digests, so typing in another text of the same
entry no longer blocks it.
"""

import hashlib
import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.exceptions import PreconditionFailedError
from lorenzo_api.models import PayloadDescription, PayloadPicture


async def payload_digests(session: AsyncSession, ids: Iterable[uuid.UUID]) -> dict[str, str]:
    """The digest of each payload's content, by payload id: its text and locale, or its picture."""
    wanted = list(ids)
    found: dict[str, str] = {}
    for description in await session.scalars(
        select(PayloadDescription)
        .where(PayloadDescription.payload_id.in_(wanted))
        .execution_options(populate_existing=True)
    ):
        found[str(description.payload_id)] = hashlib.sha256(
            repr(("text", description.locale, description.content)).encode()
        ).hexdigest()
    for payload_id, sha256 in await session.execute(
        select(PayloadPicture.payload_id, PayloadPicture.sha256).where(
            PayloadPicture.payload_id.in_(wanted)
        )
    ):
        found[str(payload_id)] = "picture:" + sha256.hex()
    return found


async def changed_payloads(session: AsyncSession, recorded: dict[str, str]) -> list[uuid.UUID]:
    """The recorded payloads whose content is no longer what the operation left, or that are gone,
    in the order they were recorded."""
    now = await payload_digests(session, (uuid.UUID(x) for x in recorded))
    return [uuid.UUID(x) for x, digest in recorded.items() if now.get(x) != digest]


async def require_unchanged(
    session: AsyncSession,
    if_match: str | None,
    version: str,
    recorded: dict[str, str],
    detail: str,
) -> None:
    """Lets an undo through when `If-Match` still matches the entry, or else when every text the
    operation recorded is as it left them; answers 412 with `detail` otherwise."""
    if if_match is not None and if_match == version:
        return
    if await changed_payloads(session, recorded):
        raise PreconditionFailedError(detail=detail)
