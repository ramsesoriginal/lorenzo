"""Information can say what kind of claim it is (ADR 0547).

`information.epistemic_kind` is free text in the author's own words, null when unclassified. No
default and no backfill: existing rows stay unclassified.

Revision ID: c05470000001
Revises: c05530000001
Create Date: 2026-12-08 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c05470000001"
down_revision: str | None = "c05530000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("information", sa.Column("epistemic_kind", sa.Text(), nullable=True))
    op.create_check_constraint(
        "information_epistemic_kind_trimmed",
        "information",
        "epistemic_kind IS NULL OR (epistemic_kind = btrim(epistemic_kind)"
        " AND length(epistemic_kind) BETWEEN 1 AND 64)",
    )


def downgrade() -> None:
    op.drop_constraint("information_epistemic_kind_trimmed", "information", type_="check")
    op.drop_column("information", "epistemic_kind")
