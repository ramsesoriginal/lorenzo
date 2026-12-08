"""Verdicts and derivations between information rows (ADR 0549).

`information_verdict` says that one row (the evidence) confirms, refutes, partly confirms or moots
another (the claim). A later verdict supersedes an earlier one on the same claim; chains do not
fork. `information_derivation` says that one row retells another. Both are append-only, and both
keys into `information` include `tenant_id` (ADR 0117).

Revision ID: c05490000001
Revises: c05480000001
Create Date: 2026-12-08 16:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "c05490000001"
down_revision: str | None = "c05480000001"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE information_verdict (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      claim_information_id uuid NOT NULL,
      evidence_information_id uuid NOT NULL,
      verdict text NOT NULL,
      supersedes_verdict_id uuid,
      created_by uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT information_verdict_value
        CHECK (verdict IN ('confirms', 'refutes', 'partial', 'moot')),
      CONSTRAINT information_verdict_id_claim_key UNIQUE (id, claim_information_id, tenant_id),
      CONSTRAINT information_verdict_supersedes_key UNIQUE (supersedes_verdict_id),
      CONSTRAINT information_verdict_claim_fkey FOREIGN KEY (claim_information_id, tenant_id)
        REFERENCES information(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT information_verdict_evidence_fkey FOREIGN KEY (evidence_information_id, tenant_id)
        REFERENCES information(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT information_verdict_supersedes_fkey
        FOREIGN KEY (supersedes_verdict_id, claim_information_id, tenant_id)
        REFERENCES information_verdict(id, claim_information_id, tenant_id) ON DELETE CASCADE)""")
    op.execute(
        "CREATE UNIQUE INDEX information_verdict_one_root ON information_verdict"
        " (claim_information_id, evidence_information_id, verdict)"
        " WHERE supersedes_verdict_id IS NULL"
    )
    op.execute("CREATE INDEX ix_information_verdict_tenant_id ON information_verdict(tenant_id)")
    op.execute(
        "CREATE INDEX ix_information_verdict_claim ON information_verdict(claim_information_id)"
    )
    op.execute(
        "CREATE INDEX ix_information_verdict_evidence"
        " ON information_verdict(evidence_information_id)"
    )
    op.execute("CREATE INDEX ix_information_verdict_created_by ON information_verdict(created_by)")
    op.execute("""CREATE TABLE information_derivation (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
      from_information_id uuid NOT NULL,
      to_information_id uuid NOT NULL,
      created_by uuid REFERENCES app_user(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT information_derivation_distinct CHECK (from_information_id <> to_information_id),
      CONSTRAINT information_derivation_pair_key UNIQUE (from_information_id, to_information_id),
      CONSTRAINT information_derivation_from_fkey FOREIGN KEY (from_information_id, tenant_id)
        REFERENCES information(id, tenant_id) ON DELETE CASCADE,
      CONSTRAINT information_derivation_to_fkey FOREIGN KEY (to_information_id, tenant_id)
        REFERENCES information(id, tenant_id) ON DELETE CASCADE)""")
    op.execute(
        "CREATE INDEX ix_information_derivation_tenant_id ON information_derivation(tenant_id)"
    )
    op.execute(
        "CREATE INDEX ix_information_derivation_to ON information_derivation(to_information_id)"
    )
    op.execute(
        "CREATE INDEX ix_information_derivation_created_by ON information_derivation(created_by)"
    )
    for table in ("information_verdict", "information_derivation"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""CREATE POLICY tenant_isolation ON {table}
          USING(tenant_id=current_setting('app.tenant_id')::uuid)""")
        # Repository content (ADR 0550): readable from a repository being copied.
        op.execute(
            f"CREATE POLICY repository_read ON {table} FOR SELECT "
            "USING (tenant_id = (SELECT repository_read_tenant_id()))"
        )


def downgrade() -> None:
    op.execute("DROP TABLE information_derivation")
    op.execute("DROP TABLE information_verdict")
