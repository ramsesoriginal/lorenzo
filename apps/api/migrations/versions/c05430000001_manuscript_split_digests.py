"""A split's receipt keeps a digest of each of its two texts (ADR 0543).

The undo of a split checks these instead of the entry's version, so an edit to another text of
the entry no longer blocks it. Receipts written before have none, and keep the version check.

Revision ID: c05430000001
Revises: c05330000001
Create Date: 2026-12-07 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c05430000001"
down_revision: str | None = "c05330000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    for column in ("first_digest", "second_digest"):
        op.add_column("manuscript_split", sa.Column(column, sa.Text(), nullable=True))


def downgrade() -> None:
    for column in ("second_digest", "first_digest"):
        op.drop_column("manuscript_split", column)
