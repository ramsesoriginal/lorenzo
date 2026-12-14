"""A newspaper piece's slot on the page (ADR 0544)."""

import uuid

from sqlalchemy import CheckConstraint
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk

# The slots a piece can take besides Column, which is the absence of a row.
SLOTS = ("lead", "box", "full")


class ManuscriptSlot(Base):
    """Where a part placed in an Edition sits on the Newspaper look's page: Lead, Box or Full
    width. No row is Column. Kept by the part placed, so that the outline's rewrites of its
    placements keep it; it counts only while the part is placed directly in an Edition."""

    __tablename__ = "manuscript_slot"
    __table_args__ = (
        same_tenant_fk("manuscript_slot_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
        CheckConstraint("slot IN ('lead','box','full')", name="manuscript_slot_slot_check"),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    slot: Mapped[str]
