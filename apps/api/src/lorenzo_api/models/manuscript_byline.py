"""Who wrote a part, in the world (ADR 0564)."""

import uuid

from sqlalchemy import CheckConstraint, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk


class ManuscriptByline(Base):
    """One of a part's bylines, at `position` among them: an entry it names, or a name typed for
    it that is no entry. A Scene telling, a Chapter, or a Scene or Carrier carries them."""

    __tablename__ = "manuscript_byline"
    __table_args__ = (
        CheckConstraint(
            "(named_entity_id IS NULL) <> (name IS NULL)", name="manuscript_byline_named_or_typed"
        ),
        CheckConstraint(
            "name IS NULL OR (length(name) > 0 AND name = btrim(name))",
            name="manuscript_byline_name_trimmed",
        ),
        CheckConstraint("position >= 0", name="manuscript_byline_position_check"),
        UniqueConstraint("entity_id", "position", name="manuscript_byline_position_key"),
        same_tenant_fk(
            "manuscript_byline_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"
        ),
        same_tenant_fk(
            "manuscript_byline_named_fkey", ["named_entity_id"], "entity", ondelete="NO ACTION"
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[TenantFk]
    entity_id: Mapped[uuid.UUID]
    position: Mapped[int]
    named_entity_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    name: Mapped[str | None] = mapped_column(String(200))
