"""A newspaper piece's slot on the page, and the Newspaper look (ADR 0544).

One row per part placed in an Edition whose slot is not Column; a work's look may now be
Newspaper.

Revision ID: c05440000001
Revises: c05640000001
Create Date: 2026-12-12 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05440000001"
down_revision: str | None = "c05640000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE manuscript_slot (
      entity_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      slot varchar NOT NULL
        CONSTRAINT manuscript_slot_slot_check CHECK (slot IN ('lead','box','full')),
      CONSTRAINT manuscript_slot_entity_fkey FOREIGN KEY(entity_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE)""")
    op.execute("CREATE INDEX ix_manuscript_slot_tenant_id ON manuscript_slot(tenant_id)")
    op.execute("ALTER TABLE manuscript_slot ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_slot FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_slot "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    op.execute(
        "CREATE POLICY repository_read ON manuscript_slot FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )
    op.execute("ALTER TABLE manuscript_look DROP CONSTRAINT manuscript_look_look_check")
    op.execute(
        "ALTER TABLE manuscript_look ADD CONSTRAINT manuscript_look_look_check "
        "CHECK (look IN ('book','tome','scroll','newspaper'))"
    )


def downgrade() -> None:
    op.execute("DELETE FROM manuscript_look WHERE look = 'newspaper'")
    op.execute("ALTER TABLE manuscript_look DROP CONSTRAINT manuscript_look_look_check")
    op.execute(
        "ALTER TABLE manuscript_look ADD CONSTRAINT manuscript_look_look_check "
        "CHECK (look IN ('book','tome','scroll'))"
    )
    op.execute("DROP TABLE manuscript_slot")
