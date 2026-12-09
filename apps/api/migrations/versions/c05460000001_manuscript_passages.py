"""Restricted passages: a text of its own, in its place (ADR 0546).

A passage is an Information bundle of the type `manuscript_passage`, with its own audience. Its
place in the entry's outline is a row of `manuscript_passage`: before a block of the entry's own
manuscript, or at the end. Its payloads keep revisions as a manuscript's do, and when the block it
stands before is deleted it moves before the next block, or to the end.

Revision ID: c05460000001
Revises: c05430000001
Create Date: 2026-12-09 10:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05460000001"
down_revision: str | None = "c05430000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None

# checkpoint_manuscript() as ADR 0328 wrote it, for the given types.
_CHECKPOINT = """CREATE OR REPLACE FUNCTION checkpoint_manuscript() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE info_id uuid; bundle information%%ROWTYPE; elements jsonb;
      BEGIN
        IF TG_OP='UPDATE' AND to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
        IF TG_TABLE_NAME='payload' THEN
          IF TG_OP='UPDATE' AND OLD.information_id=NEW.information_id
            AND OLD."order"=NEW."order" THEN RETURN NEW; END IF;
          info_id := CASE WHEN TG_OP='DELETE' THEN OLD.information_id ELSE NEW.information_id END;
        ELSE
          SELECT information_id INTO info_id FROM payload WHERE id=
            CASE WHEN TG_OP='DELETE' THEN OLD.payload_id ELSE NEW.payload_id END;
        END IF;
        SELECT * INTO bundle FROM information WHERE id=info_id AND type IN (%s) FOR UPDATE;
        IF NOT FOUND THEN RETURN COALESCE(NEW,OLD); END IF;
        -- Initial bundle construction (including repository copies) has no previous saved state.
        IF EXISTS(SELECT 1 FROM information WHERE id=info_id
          AND xmin::text::bigint=txid_current() %% 4294967296
          AND created_at=transaction_timestamp())
          THEN RETURN COALESCE(NEW,OLD); END IF;
        IF EXISTS(SELECT 1 FROM manuscript_revision
          WHERE information_id=info_id AND transaction_id=txid_current())
          THEN RETURN COALESCE(NEW,OLD); END IF;
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id',p.id, 'order',p."order", 'description',to_jsonb(d),
          'picture',CASE WHEN pic.payload_id IS NULL THEN NULL ELSE
            jsonb_build_object('data',encode(pic.data,'base64'),'file_type',pic.file_type) END,
          'number',to_jsonb(n), 'document',to_jsonb(doc)) ORDER BY p."order",p.id),'[]'::jsonb)
          INTO elements FROM payload p
          LEFT JOIN payload_description d ON d.payload_id=p.id
          LEFT JOIN payload_picture pic ON pic.payload_id=p.id
          LEFT JOIN payload_number n ON n.payload_id=p.id
          LEFT JOIN payload_document doc ON doc.payload_id=p.id
          WHERE p.information_id=info_id AND p.tenant_id=bundle.tenant_id
            AND (d.payload_id IS NOT NULL OR pic.payload_id IS NOT NULL
              OR n.payload_id IS NOT NULL OR doc.payload_id IS NOT NULL);
        IF elements='[]'::jsonb THEN RETURN COALESCE(NEW,OLD); END IF;
        INSERT INTO manuscript_revision(tenant_id,information_id,transaction_id,snapshot)
          VALUES(bundle.tenant_id,info_id,txid_current(),
            jsonb_build_object('title',bundle.title,'payloads',elements))
          ON CONFLICT(information_id,transaction_id) DO NOTHING;
        RETURN COALESCE(NEW,OLD);
      END $$"""


def upgrade() -> None:
    op.execute("INSERT INTO information_type VALUES ('manuscript_passage', false, 'technical')")
    op.execute("""CREATE TABLE manuscript_passage (
      information_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      before_payload_id uuid, position integer NOT NULL,
      CONSTRAINT manuscript_passage_information_fkey FOREIGN KEY(information_id,tenant_id)
        REFERENCES information(id,tenant_id) ON DELETE CASCADE,
      CONSTRAINT manuscript_passage_payload_fkey FOREIGN KEY(before_payload_id,tenant_id)
        REFERENCES payload(id,tenant_id))""")
    op.execute("CREATE INDEX ix_manuscript_passage_tenant_id ON manuscript_passage(tenant_id)")
    op.execute(
        "CREATE INDEX ix_manuscript_passage_before_payload_id "
        "ON manuscript_passage(before_payload_id)"
    )
    op.execute("ALTER TABLE manuscript_passage ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE manuscript_passage FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON manuscript_passage "
        "USING(tenant_id=current_setting('app.tenant_id')::uuid)"
    )
    op.execute(
        "CREATE POLICY repository_read ON manuscript_passage FOR SELECT "
        "USING(tenant_id=(SELECT repository_read_tenant_id()))"
    )
    # The block a passage stands before is deleted: it stands before the next block of the same
    # manuscript, or at the end (ADR 0546).
    op.execute("""CREATE FUNCTION reanchor_manuscript_passage() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE manuscript_passage SET before_payload_id=(
          SELECT p.id FROM payload p
          WHERE p.information_id=OLD.information_id AND p.id<>OLD.id
            AND (p."order",p.id)>(OLD."order",OLD.id)
          ORDER BY p."order",p.id LIMIT 1)
        WHERE before_payload_id=OLD.id;
        RETURN OLD;
      END $$""")
    op.execute(
        "CREATE TRIGGER reanchor_manuscript_passage BEFORE DELETE ON payload "
        "FOR EACH ROW EXECUTE FUNCTION reanchor_manuscript_passage()"
    )
    op.execute(_CHECKPOINT % "'manuscript','manuscript_passage'")


def downgrade() -> None:
    op.execute(_CHECKPOINT % "'manuscript'")
    op.execute("DROP TRIGGER reanchor_manuscript_passage ON payload")
    op.execute("DROP FUNCTION reanchor_manuscript_passage()")
    op.execute("DROP TABLE manuscript_passage")
    op.execute("DELETE FROM information WHERE type='manuscript_passage'")
    op.execute("DELETE FROM information_type WHERE name='manuscript_passage'")
