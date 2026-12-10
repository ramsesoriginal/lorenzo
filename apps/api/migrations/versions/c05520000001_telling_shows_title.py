"""Whether a telling's name is printed above its text where it is told (ADR 0552).

Revision ID: c05520000001
Revises: c05460000002
Create Date: 2026-12-10 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05520000001"
down_revision: str | None = "c05460000002"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE scene_telling ADD COLUMN shows_title boolean NOT NULL DEFAULT true")


def downgrade() -> None:
    op.execute("ALTER TABLE scene_telling DROP COLUMN shows_title")
