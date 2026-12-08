"""An index for the kind filter and suggestions (ADR 0551).

Kinds are matched ignoring case, so the index is on `lower(epistemic_kind)`, and only over rows
that have a kind.

Revision ID: c05510000001
Revises: c05490000001
Create Date: 2026-12-08 18:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05510000001"
down_revision: str | None = "c05490000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX ix_information_epistemic_kind ON information"
        " (tenant_id, lower(epistemic_kind)) WHERE epistemic_kind IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX ix_information_epistemic_kind")
