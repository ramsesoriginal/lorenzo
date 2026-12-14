"""Who wrote a part, in the world: its bylines, in order (ADR 0564).

One row per byline. Each names an entry or holds a typed name, never both.

Revision ID: c05640000001
Revises: c05510000001
Create Date: 2026-12-12 12:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05640000001"
down_revision: str | None = "c05510000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE manuscript_byline (
      id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      entity_id uuid NOT NULL,
      position integer NOT NULL CONSTRAINT manuscript_byline_position_check CHECK (position >= 0),
      named_entity_id uuid,
      name varchar(200),
      CONSTRAINT manuscript_byline_named_or_typed CHECK (
        (named_entity_id IS NULL) <> (name IS NULL)),
      CONSTRAINT manuscript_byline_name_trimmed CHECK (
        name IS NULL OR (length(name) > 0 AND name = btrim(name))),
      CONSTRAINT manuscript_byline_position_key UNIQUE (entity_id, position),
      CONSTRAINT manuscript_byline_entity_fkey FOREIGN KEY(entity_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE,
      CONSTRAINT manuscript_byline_named_fkey FOREIGN KEY(named_entity_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE NO ACTION)""")
    op.execute("CREATE INDEX ix_manuscript_byline_tenant_id ON manuscript_byline(tenant_id)")
    op.execute(
        "CREATE INDEX ix_manuscript_byline_named_entity_id ON manuscript_byline(named_entity_id)"
    )
    op.execute("ALTER TABLE manuscript_byline ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_byline FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_byline "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    op.execute(
        "CREATE POLICY repository_read ON manuscript_byline FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )


def downgrade() -> None:
    op.execute("DROP TABLE manuscript_byline")
