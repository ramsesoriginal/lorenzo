"""A slot of alternatives: a Chapter whose Scene tellings are rivals for one place (ADR 0566)."""

import uuid

from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk


def _chosen_fk() -> object:
    # The chosen telling is placed in this slot: its placement, child and parent, is the target.
    # Checked at commit, so an outline that is written again (its placements removed and placed
    # again in one transaction) keeps it, and one that moves it out is refused.
    key = same_tenant_fk(
        "manuscript_alternatives_chosen_fkey",
        ["chosen_entity_id", "entity_id"],
        "manuscript_placement",
        ["child_entity_id", "parent_entity_id"],
        ondelete="NO ACTION",
    )
    key.deferrable = True
    key.initially = "DEFERRED"
    return key


class ManuscriptAlternatives(Base):
    """A Chapter with a row here is a slot. It holds Scene tellings only, and `chosen_entity_id`
    is the one used: the only one anyone who can't write the work reads (ADR 0566)."""

    __tablename__ = "manuscript_alternatives"
    __table_args__ = (
        same_tenant_fk(
            "manuscript_alternatives_chapter_fkey",
            ["entity_id"],
            "chapter",
            ["entity_id"],
            ondelete="CASCADE",
        ),
        _chosen_fk(),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    chosen_entity_id: Mapped[uuid.UUID] = mapped_column(index=True)
