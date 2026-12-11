"""A work's look: Plain, Book, Tome or Scroll (ADR 0553).

One row per Edition, or per Chapter or Scene that stands alone, whose look is not Plain.

Revision ID: c05530000001
Revises: c05520000001
Create Date: 2026-12-11 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05530000001"
down_revision: str | None = "c05520000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE manuscript_look (
      entity_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      look varchar NOT NULL CHECK (look IN ('book','tome','scroll')),
      CONSTRAINT manuscript_look_entity_fkey FOREIGN KEY(entity_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE)""")
    op.execute("CREATE INDEX ix_manuscript_look_tenant_id ON manuscript_look(tenant_id)")
    op.execute("ALTER TABLE manuscript_look ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_look FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_look "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    op.execute(
        "CREATE POLICY repository_read ON manuscript_look FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )


def downgrade() -> None:
    op.execute("DROP TABLE manuscript_look")
