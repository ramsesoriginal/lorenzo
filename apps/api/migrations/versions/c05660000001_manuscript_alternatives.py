"""A slot of alternatives: a Chapter whose Scene tellings are rivals for one place (ADR 0566).

A Chapter with a row is a slot. `chosen_entity_id` is the telling that is used; it refers to its
placement in the slot, checked at commit, so the chosen telling never leaves its slot.

Revision ID: c05660000001
Revises: c05450000001
Create Date: 2026-12-14 15:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05660000001"
down_revision: str | None = "c05450000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE manuscript_placement ADD CONSTRAINT manuscript_placement_child_parent_key "
        "UNIQUE (child_entity_id, parent_entity_id, tenant_id)"
    )
    op.execute("""CREATE TABLE manuscript_alternatives (
      entity_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      chosen_entity_id uuid NOT NULL,
      CONSTRAINT manuscript_alternatives_chapter_fkey FOREIGN KEY(entity_id,tenant_id)
        REFERENCES chapter(entity_id,tenant_id) ON DELETE CASCADE,
      CONSTRAINT manuscript_alternatives_chosen_fkey
        FOREIGN KEY(chosen_entity_id,entity_id,tenant_id)
        REFERENCES manuscript_placement(child_entity_id,parent_entity_id,tenant_id)
        ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED)""")
    op.execute(
        "CREATE INDEX ix_manuscript_alternatives_tenant_id ON manuscript_alternatives(tenant_id)"
    )
    op.execute(
        "CREATE INDEX ix_manuscript_alternatives_chosen_entity_id "
        "ON manuscript_alternatives(chosen_entity_id)"
    )
    op.execute("ALTER TABLE manuscript_alternatives ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_alternatives FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_alternatives "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    op.execute(
        "CREATE POLICY repository_read ON manuscript_alternatives FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )


def downgrade() -> None:
    op.execute("DROP TABLE manuscript_alternatives")
    op.execute(
        "ALTER TABLE manuscript_placement DROP CONSTRAINT manuscript_placement_child_parent_key"
    )
