"""Operational review access (ADR 0343); the notes it had are comments now (ADR 0567)."""

import uuid

from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk


class WritingReviewGrant(Base):
    __tablename__ = "writing_review_grant"
    __table_args__ = (
        same_tenant_fk(
            "writing_review_grant_edition_fkey",
            ["edition_id"],
            "edition",
            target_columns=["entity_id"],
            ondelete="CASCADE",
        ),
    )
    tenant_id: Mapped[TenantFk]
    edition_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
