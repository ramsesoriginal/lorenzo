"""Verdicts and derivations between information rows (ADR 0549).

Both tables are append-only: a row is created and deleted, never updated, and has no
`updated_at`. A link is shown only to a caller who can see both of its rows.
"""

from __future__ import annotations

import uuid

from sqlalchemy import CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped

from lorenzo_api.db import Base, CreatedAt, CreatedBy, TenantFk, UuidPk, same_tenant_fk

VERDICTS = ("confirms", "refutes", "partial", "moot")


class InformationVerdict(Base):
    """The evidence row confirms, refutes, partly confirms or moots the claim row. A verdict may
    supersede one earlier verdict on the same claim; a chain never forks."""

    __tablename__ = "information_verdict"
    __table_args__ = (
        CheckConstraint(
            "verdict IN ('confirms', 'refutes', 'partial', 'moot')",
            name="information_verdict_value",
        ),
        UniqueConstraint(
            "id", "claim_information_id", "tenant_id", name="information_verdict_id_claim_key"
        ),
        UniqueConstraint("supersedes_verdict_id", name="information_verdict_supersedes_key"),
        same_tenant_fk(
            "information_verdict_claim_fkey",
            ["claim_information_id"],
            "information",
            ondelete="CASCADE",
        ),
        same_tenant_fk(
            "information_verdict_evidence_fkey",
            ["evidence_information_id"],
            "information",
            ondelete="CASCADE",
        ),
        # Only a verdict on the same claim, in the same tenant, can be superseded.
        same_tenant_fk(
            "information_verdict_supersedes_fkey",
            ["supersedes_verdict_id", "claim_information_id"],
            "information_verdict",
            ["id", "claim_information_id"],
            ondelete="CASCADE",
        ),
        Index(
            "information_verdict_one_root",
            "claim_information_id",
            "evidence_information_id",
            "verdict",
            unique=True,
            postgresql_where=text("supersedes_verdict_id IS NULL"),
        ),
        Index("ix_information_verdict_claim", "claim_information_id"),
        Index("ix_information_verdict_evidence", "evidence_information_id"),
    )

    id: Mapped[UuidPk]
    tenant_id: Mapped[TenantFk]
    claim_information_id: Mapped[uuid.UUID]
    evidence_information_id: Mapped[uuid.UUID]
    verdict: Mapped[str]
    supersedes_verdict_id: Mapped[uuid.UUID | None]
    created_by: Mapped[CreatedBy]
    created_at: Mapped[CreatedAt]


class InformationDerivation(Base):
    """`from_information_id` retells `to_information_id`. Cycles are allowed; every read is one
    hop."""

    __tablename__ = "information_derivation"
    __table_args__ = (
        CheckConstraint(
            "from_information_id <> to_information_id", name="information_derivation_distinct"
        ),
        UniqueConstraint(
            "from_information_id", "to_information_id", name="information_derivation_pair_key"
        ),
        same_tenant_fk(
            "information_derivation_from_fkey",
            ["from_information_id"],
            "information",
            ondelete="CASCADE",
        ),
        same_tenant_fk(
            "information_derivation_to_fkey",
            ["to_information_id"],
            "information",
            ondelete="CASCADE",
        ),
        Index("ix_information_derivation_to", "to_information_id"),
    )

    id: Mapped[UuidPk]
    tenant_id: Mapped[TenantFk]
    from_information_id: Mapped[uuid.UUID]
    to_information_id: Mapped[uuid.UUID]
    created_by: Mapped[CreatedBy]
    created_at: Mapped[CreatedAt]
