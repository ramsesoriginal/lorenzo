"""Where a relationship says a being is in a group and the group does not hold it (ADR 0533).

Membership is `group_member` (ADR 0401); a relationship of a type the library marks as meaning
membership only says it too. This finds the two that disagree. It reads and reports; it changes
nothing and grants nothing."""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from lorenzo_api.entry_visibility import visible_entry_clause
from lorenzo_api.information_visibility import InformationVisibility
from lorenzo_api.models import Being, GroupMember, Relationship, Tenant


@dataclass(frozen=True)
class MissingMember:
    relationship: uuid.UUID
    member: uuid.UUID
    group: uuid.UUID


async def _membership_types(
    session: AsyncSession, tenant_id: uuid.UUID, stat_id: uuid.UUID
) -> list[uuid.UUID]:
    """The types that hold the stat as true, and those that inherit from them, unless one holds
    it as false itself (a type can say it is not a membership though its parent is)."""
    rows = await session.execute(
        text(
            """
            WITH RECURSIVE down(id) AS (
              SELECT entity_id FROM entity_stat
              WHERE tenant_id = :tenant AND stat_definition_id = :stat AND value_bool IS TRUE
              UNION
              SELECT ep.entity_id FROM entity_prototype ep JOIN down ON ep.prototype_id = down.id
              WHERE ep.tenant_id = :tenant
                AND NOT EXISTS (
                  SELECT 1 FROM entity_stat s
                  WHERE s.tenant_id = :tenant AND s.entity_id = ep.entity_id
                    AND s.stat_definition_id = :stat AND s.value_bool IS FALSE
                )
            )
            SELECT id FROM down
            """
        ),
        {"tenant": tenant_id, "stat": stat_id},
    )
    return [row[0] for row in rows]


async def missing_members(
    session: AsyncSession, vis: InformationVisibility, tenant_id: uuid.UUID
) -> list[MissingMember]:
    """The membership relationships the reader sees whose group does not hold the being. Without
    a membership stat in the library there are none. The group is the end that is not a being,
    and a being is the member: along a one-way relationship, its first end; if both ends are
    beings, or neither, nothing is said (only a being can be in `group_member`)."""
    tenant = await session.get_one(Tenant, tenant_id)
    stat_id = tenant.relationship_membership_stat_id
    if stat_id is None:
        return []
    types = await _membership_types(session, tenant_id, stat_id)
    if not types:
        return []
    of_membership_types = (
        await session.execute(
            text(
                """
                SELECT DISTINCT r.entity_id FROM relationship r
                JOIN entity_prototype ep
                  ON ep.entity_id = r.entity_id AND ep.tenant_id = r.tenant_id
                WHERE r.tenant_id = :tenant
                  AND ep.prototype_id = ANY(CAST(:types AS uuid[]))
                """
            ),
            {"tenant": tenant_id, "types": types},
        )
    ).all()
    identities = {row[0] for row in of_membership_types}
    if not identities:
        return []
    rows = (
        await session.execute(
            select(
                Relationship.entity_id, Relationship.end_a, Relationship.end_b, Relationship.one_way
            ).where(
                Relationship.tenant_id == tenant_id,
                Relationship.entity_id.in_(identities),
                visible_entry_clause(vis, Relationship.entity_id),
                visible_entry_clause(vis, Relationship.end_a),
                visible_entry_clause(vis, Relationship.end_b),
            )
        )
    ).all()
    entries = {end for row in rows for end in (row[1], row[2])}
    beings = (
        set(
            await session.scalars(
                select(Being.entity_id).where(
                    Being.tenant_id == tenant_id, Being.entity_id.in_(entries)
                )
            )
        )
        if entries
        else set()
    )
    pairs: list[tuple[uuid.UUID, uuid.UUID, uuid.UUID]] = []  # relationship, member, group
    for identity, end_a, end_b, one_way in rows:
        a_is, b_is = end_a in beings, end_b in beings
        if a_is and not b_is:
            pairs.append((identity, end_a, end_b))
        elif b_is and not a_is and not one_way:
            pairs.append((identity, end_b, end_a))
    if not pairs:
        return []
    held = set(
        (
            await session.execute(
                select(GroupMember.group_entity_id, GroupMember.character_entity_id).where(
                    GroupMember.tenant_id == tenant_id,
                    GroupMember.group_entity_id.in_({group for _, _, group in pairs}),
                )
            )
        )
        .tuples()
        .all()
    )
    return [
        MissingMember(identity, member, group)
        for identity, member, group in pairs
        if (group, member) not in held
    ]
