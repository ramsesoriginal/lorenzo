"""Shared activity-log recording - see ADR 0063/0084.

Call it from any mutation that changes what exists, who holds it, or who can
see/do what, by any actor (ADR 0084's coverage rule). `detail` takes ids,
counts and field *names* only - never user-authored content, since readers
of the log must not learn GM-only text from it. Whole categories ADR 0084
excludes (pictures, notifications, `/me`, `/admin`) need no per-route note;
any one-off exclusion (a rename, a stat value, tenant creation) says so in
its own docstring.

Core mechanics only - no auth, no commit (matching lorenzo_api.
notifications' own shape) - each mutation route calls `record_activity`
before its own commit, while `app.tenant_id` is still the value
`dependencies.get_tenant_context` set at dependency-resolution time (see
`AuditLog`'s own docstring for why that ordering matters: this table's RLS
is a plain `tenant_id = app.tenant_id` policy, with no self-access clause
the way `notification` needed one).
"""

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.models import AuditLog


async def record_activity(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    action: str,
    target_type: str,
    target_id: uuid.UUID | None,
    detail: str | None = None,
) -> None:
    session.add(
        AuditLog(
            tenant_id=tenant_id,
            actor_id=actor_id,
            action=action,
            target_type=target_type,
            target_id=target_id,
            detail=detail,
        )
    )


async def record_activities(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    activities: Sequence[dict[str, Any]],
) -> None:
    """`record_activity` for many rows of one actor, as one set (ADR 0578). Each gives its
    `action`, `target_type`, `target_id` and `detail`."""
    await session.execute(
        insert(AuditLog),
        [{**activity, "tenant_id": tenant_id, "actor_id": actor_id} for activity in activities],
    )
