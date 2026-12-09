"""Private receipts for making a restricted passage and returning it to the text (ADR 0546)."""

import uuid
from typing import Any

from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, CreatedAt, CreatedBy, TenantFk, UuidPk, same_tenant_fk


class ManuscriptPassageChange(Base):
    """What a made or returned passage held, for a retry and for its undo (ADR 0543).

    `record` holds the passage's blocks in order and their digests; a return also keeps the
    passage's title, authorship and readers, which its undo gives back. The passage itself has no
    foreign key here, since returning it deletes it.
    """

    __tablename__ = "manuscript_passage_change"
    __table_args__ = (
        same_tenant_fk(
            "manuscript_passage_change_entry_fkey", ["entry_id"], "entity", ondelete="CASCADE"
        ),
    )
    id: Mapped[UuidPk]
    tenant_id: Mapped[TenantFk]
    entry_id: Mapped[uuid.UUID] = mapped_column(index=True)
    passage_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # "made" or "returned".
    kind: Mapped[str]
    actor_id: Mapped[CreatedBy]
    created_at: Mapped[CreatedAt]
    request_hash: Mapped[str]
    record: Mapped[dict[str, Any]] = mapped_column(JSONB)
