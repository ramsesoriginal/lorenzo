"""The library's membership stat (ADR 0533).

A library says which stat definition makes a type of relationship mean membership. A same-tenant
composite key into stat_definition that clears only the reference when the definition is deleted
(PostgreSQL 15+), as the three relationship-type stats do (ADR 0400).

Revision ID: c05330000001
Revises: c05320000001
Create Date: 2026-12-03 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c05330000001"
down_revision: str | None = "c05320000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

_COLUMN = "relationship_membership_stat_id"


def upgrade() -> None:
    op.add_column("tenant", sa.Column(_COLUMN, sa.Uuid(), nullable=True))
    op.execute(
        f"ALTER TABLE tenant ADD CONSTRAINT tenant_{_COLUMN}_fkey "
        f"FOREIGN KEY ({_COLUMN}, id) REFERENCES stat_definition (id, tenant_id) "
        f"ON DELETE SET NULL ({_COLUMN})"
    )


def downgrade() -> None:
    op.drop_constraint(f"tenant_{_COLUMN}_fkey", "tenant", type_="foreignkey")
    op.drop_column("tenant", _COLUMN)
