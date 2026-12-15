"""Comments on a passage, in threads, replace review notes (ADR 0567).

`writing_comment` holds one message per row: a thread's first, or a reply (`parent_id`). A thread
is on a part, on one of its blocks (`payload_id`, set to empty when the block goes, so the thread
falls back to its part) and on the words that were selected (`quote`). Every review note is
carried over as a thread on its whole entry, with its id, author, date, text and version, and
the old table is dropped.

Downgrading makes `writing_review_note` again from the threads a reviewer started on an entry
of an Edition they hold a grant on. Replies, resolutions, anchors and the threads of those who
write the work have no place there, and are lost.
"""

from alembic import op

revision = "c05670000001"
down_revision = "c05660000002"
branch_labels = None
depends_on = None


_TENANT = "tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid"


def upgrade() -> None:
    op.execute("""CREATE TABLE writing_comment (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      entry_id uuid NOT NULL,
      parent_id uuid,
      payload_id uuid,
      quote text,
      author_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      content text NOT NULL,
      version integer NOT NULL DEFAULT 1,
      resolved_at timestamptz,
      resolved_by uuid REFERENCES app_user(id) ON DELETE SET NULL,
      CONSTRAINT writing_comment_id_tenant_id_key UNIQUE (id, tenant_id),
      CONSTRAINT writing_comment_entry_fkey FOREIGN KEY (entry_id, tenant_id)
        REFERENCES entity(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT writing_comment_parent_fkey FOREIGN KEY (parent_id, tenant_id)
        REFERENCES writing_comment(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT writing_comment_payload_fkey FOREIGN KEY (payload_id, tenant_id)
        REFERENCES payload(id, tenant_id) ON DELETE SET NULL (payload_id))""")
    for column in ("tenant_id", "entry_id", "parent_id", "payload_id", "author_id"):
        op.execute(f"CREATE INDEX ix_writing_comment_{column} ON writing_comment({column})")
    op.execute("ALTER TABLE writing_comment ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE writing_comment FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON writing_comment USING ({_TENANT})")
    op.execute("""INSERT INTO writing_comment
      (id, tenant_id, entry_id, author_id, created_at, content, version)
      SELECT id, tenant_id, entry_id, author_id, created_at, content, version
      FROM writing_review_note""")
    op.execute("DROP TABLE writing_review_note")


def downgrade() -> None:
    op.execute("""CREATE TABLE writing_review_note (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      edition_id uuid NOT NULL, entry_id uuid NOT NULL,
      author_id uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      content text NOT NULL, version integer NOT NULL DEFAULT 1,
      CONSTRAINT writing_review_note_edition_fkey FOREIGN KEY(edition_id,tenant_id)
        REFERENCES edition(entity_id,tenant_id) ON DELETE CASCADE,
      CONSTRAINT writing_review_note_entry_fkey FOREIGN KEY(entry_id,tenant_id)
        REFERENCES entity(id,tenant_id) ON DELETE CASCADE)""")
    op.execute("CREATE INDEX ix_writing_review_note_edition_id ON writing_review_note(edition_id)")
    op.execute("CREATE INDEX ix_writing_review_note_tenant_id ON writing_review_note(tenant_id)")
    op.execute("ALTER TABLE writing_review_note ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE writing_review_note FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON writing_review_note "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    # A note needs the Edition it was written in: the first granted Edition above its entry.
    op.execute("""INSERT INTO writing_review_note
      (id, tenant_id, edition_id, entry_id, author_id, created_at, content, version)
      SELECT DISTINCT ON (c.id) c.id, c.tenant_id, g.edition_id, c.entry_id, c.author_id,
             c.created_at, c.content, c.version
      FROM writing_comment c
      JOIN LATERAL (
        WITH RECURSIVE up(id) AS (
          SELECT c.entry_id
          UNION SELECT p.parent_entity_id
          FROM manuscript_placement p JOIN up ON p.child_entity_id = up.id
        ) SELECT id FROM up
      ) a ON true
      JOIN writing_review_grant g
        ON g.edition_id = a.id AND g.user_id = c.author_id AND g.tenant_id = c.tenant_id
      WHERE c.parent_id IS NULL
      ORDER BY c.id""")
    op.execute("DROP TABLE writing_comment")
