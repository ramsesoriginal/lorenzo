"""Receipts for making a restricted passage and returning it to the text (ADR 0546).

Revision ID: c05460000002
Revises: c05460000001
Create Date: 2026-12-09 14:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05460000002"
down_revision: str | None = "c05460000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE manuscript_passage_change (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      entry_id uuid NOT NULL, passage_id uuid NOT NULL,
      kind text NOT NULL CHECK (kind IN ('made','returned')),
      actor_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(), request_hash text NOT NULL,
      record jsonb NOT NULL,
      CONSTRAINT manuscript_passage_change_entry_fkey FOREIGN KEY(entry_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE)""")
    for column in ("tenant_id", "entry_id", "passage_id"):
        op.execute(
            f"CREATE INDEX ix_manuscript_passage_change_{column} "
            f"ON manuscript_passage_change({column})"
        )
    op.execute("ALTER TABLE manuscript_passage_change ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_passage_change FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON manuscript_passage_change
      USING(tenant_id=current_setting('app.tenant_id')::uuid)""")


def downgrade() -> None:
    op.execute("DROP TABLE manuscript_passage_change")
