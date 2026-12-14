"""A scene appearance's session is optional, and a repository may hold one (ADR 0563).

The session key stays: a NULL session is no reference (MATCH SIMPLE), and the two unique keys on
the session and a position hold among the appearances of one session, which NULL leaves apart. A
repository's subscribers read its appearances as they read every other content table.

Revision ID: c05630000001
Revises: c05510000001
Create Date: 2026-12-14 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05630000001"
down_revision: str | None = "c05510000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE scene_appearance ALTER COLUMN session_entity_id DROP NOT NULL")
    op.execute(
        "CREATE POLICY repository_read ON scene_appearance FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )


def downgrade() -> None:
    op.execute("DROP POLICY repository_read ON scene_appearance")
    op.execute("DELETE FROM scene_appearance WHERE session_entity_id IS NULL")
    op.execute("ALTER TABLE scene_appearance ALTER COLUMN session_entity_id SET NOT NULL")
