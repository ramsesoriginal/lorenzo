"""Comments on a passage of a work, in threads (ADR 0567)."""

import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, CreatedAt, CreatedBy, TenantFk, UuidPk, same_tenant_fk


class WritingComment(Base):
    """One message: a thread's first, or a reply to it (`parent_id`). A thread is on a part
    (`entry_id`), on one of its blocks (`payload_id`, set to empty when the block goes) and on
    the words that were selected (`quote`). Operational, like the review grants: never copied,
    released or exported."""

    __tablename__ = "writing_comment"
    __table_args__ = (
        # ADR 0117: a reply's key into its thread names this pair.
        UniqueConstraint("id", "tenant_id", name="writing_comment_id_tenant_id_key"),
        same_tenant_fk("writing_comment_entry_fkey", ["entry_id"], "entity", ondelete="CASCADE"),
        same_tenant_fk(
            "writing_comment_parent_fkey", ["parent_id"], "writing_comment", ondelete="CASCADE"
        ),
        same_tenant_fk(
            "writing_comment_payload_fkey",
            ["payload_id"],
            "payload",
            ondelete="SET NULL (payload_id)",
        ),
    )
    id: Mapped[UuidPk]
    tenant_id: Mapped[TenantFk]
    entry_id: Mapped[uuid.UUID] = mapped_column(index=True)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    payload_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    quote: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[CreatedBy]
    created_at: Mapped[CreatedAt]
    content: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(server_default=text("1"))
    resolved_at: Mapped[datetime | None]
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL")
    )
