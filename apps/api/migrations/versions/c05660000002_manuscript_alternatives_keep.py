"""The receipt of "Keep only this one" (ADR 0566): the slot it removed, so the step can be undone.

Revision ID: c05660000002
Revises: c05660000001
Create Date: 2026-12-14 17:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05660000002"
down_revision: str | None = "c05660000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE manuscript_alternatives_keep (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      entry_id uuid NOT NULL,
      actor_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      request_hash text NOT NULL, checkpoint jsonb NOT NULL,
      CONSTRAINT manuscript_alternatives_keep_entry_fkey FOREIGN KEY(entry_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE)""")
    op.execute(
        "CREATE INDEX ix_manuscript_alternatives_keep_tenant_id "
        "ON manuscript_alternatives_keep(tenant_id)"
    )
    op.execute(
        "CREATE INDEX ix_manuscript_alternatives_keep_entry_id "
        "ON manuscript_alternatives_keep(entry_id)"
    )
    op.execute("ALTER TABLE manuscript_alternatives_keep ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_alternatives_keep FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_alternatives_keep "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE manuscript_alternatives_keep")
