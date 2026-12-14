"""An Edition's own issue number (ADR 0545).

Revision ID: c05450000001
Revises: c05440000001
Create Date: 2026-12-12 15:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05450000001"
down_revision: str | None = "c05440000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE edition ADD COLUMN issue_number integer "
        "CONSTRAINT edition_issue_number_check CHECK (issue_number > 0)"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE edition DROP COLUMN issue_number")
