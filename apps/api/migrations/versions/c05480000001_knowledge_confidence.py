"""A knower's confidence (ADR 0548).

`knowledge.confidence` is how sure that knower is, 0 to 100, null when not stated. Each knower
row holds its own; nothing combines them.

Revision ID: c05480000001
Revises: c05470000001
Create Date: 2026-12-08 14:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c05480000001"
down_revision: str | None = "c05470000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("knowledge", sa.Column("confidence", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        "knowledge_confidence_range", "knowledge", "confidence BETWEEN 0 AND 100"
    )


def downgrade() -> None:
    op.drop_constraint("knowledge_confidence_range", "knowledge", type_="check")
    op.drop_column("knowledge", "confidence")
