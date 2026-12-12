"""A work's look in Read and print (ADR 0553)."""

import uuid

from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk

# The looks a work can have besides Plain, which is the absence of a row.
LOOKS = ("book", "tome", "scroll", "newspaper")


class ManuscriptLook(Base):
    """The look of an Edition, or of a Chapter or Scene that stands alone: how Read and print
    show it. No row is Plain."""

    __tablename__ = "manuscript_look"
    __table_args__ = (
        same_tenant_fk("manuscript_look_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    look: Mapped[str]
