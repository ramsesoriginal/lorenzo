"""Book identity and independently composed Editions and Chapters (ADR 0341)."""

import uuid

from sqlalchemy import CheckConstraint, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from lorenzo_api.db import Base, TenantFk, same_tenant_fk


class Book(Base):
    __tablename__ = "book"
    __table_args__ = (
        UniqueConstraint("entity_id", "tenant_id", name="book_tenant_key"),
        same_tenant_fk("book_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]


class Edition(Base):
    __tablename__ = "edition"
    __table_args__ = (
        UniqueConstraint("entity_id", "tenant_id", name="edition_tenant_key"),
        same_tenant_fk("edition_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
        same_tenant_fk(
            "edition_book_fkey", ["book_entity_id"], "book", ["entity_id"], ondelete="NO ACTION"
        ),
        CheckConstraint("issue_number > 0", name="edition_issue_number_check"),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    book_entity_id: Mapped[uuid.UUID]
    # The issue's own number, "Issue 14" (ADR 0545); none until it is given one.
    issue_number: Mapped[int | None] = mapped_column(default=None)


class Chapter(Base):
    __tablename__ = "chapter"
    __table_args__ = (
        UniqueConstraint("entity_id", "tenant_id", name="chapter_tenant_key"),
        same_tenant_fk("chapter_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]


class ManuscriptPlacement(Base):
    __tablename__ = "manuscript_placement"
    __table_args__ = (
        # A slot's chosen telling refers to its placement, child and parent (ADR 0566).
        UniqueConstraint(
            "child_entity_id",
            "parent_entity_id",
            "tenant_id",
            name="manuscript_placement_child_parent_key",
        ),
        CheckConstraint(
            "parent_entity_id <> child_entity_id", name="manuscript_placement_not_self"
        ),
        same_tenant_fk(
            "manuscript_placement_parent_fkey", ["parent_entity_id"], "entity", ondelete="NO ACTION"
        ),
        same_tenant_fk(
            "manuscript_placement_child_fkey",
            ["child_entity_id"],
            "entity",
            ["id"],
            ondelete="CASCADE",
        ),
        same_tenant_fk(
            "manuscript_placement_payload_fkey",
            ["before_payload_id"],
            "payload",
            ondelete="NO ACTION",
        ),
    )
    child_entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    parent_entity_id: Mapped[uuid.UUID]
    before_payload_id: Mapped[uuid.UUID | None]
    position: Mapped[int]


class ManuscriptPassage(Base):
    """The place of a restricted passage in its entry's outline (ADR 0546): before a block of the
    entry's own manuscript, or at the end. The passage itself is an Information bundle of the type
    `manuscript_passage`, with its own audience."""

    __tablename__ = "manuscript_passage"
    __table_args__ = (
        same_tenant_fk(
            "manuscript_passage_information_fkey",
            ["information_id"],
            "information",
            ondelete="CASCADE",
        ),
        same_tenant_fk(
            "manuscript_passage_payload_fkey",
            ["before_payload_id"],
            "payload",
            ondelete="NO ACTION",
        ),
    )
    information_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    before_payload_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    position: Mapped[int]


class SceneTelling(Base):
    __tablename__ = "scene_telling"
    __table_args__ = (
        UniqueConstraint("entity_id", "tenant_id", name="scene_telling_tenant_key"),
        same_tenant_fk("scene_telling_entity_fkey", ["entity_id"], "entity", ondelete="CASCADE"),
        same_tenant_fk(
            "scene_telling_scene_fkey",
            ["scene_entity_id"],
            "scene",
            ["entity_id"],
            ondelete="NO ACTION",
        ),
        same_tenant_fk(
            "scene_telling_viewpoint_fkey",
            ["viewpoint_entity_id"],
            "being",
            ["entity_id"],
            ondelete="NO ACTION",
        ),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
    scene_entity_id: Mapped[uuid.UUID]
    viewpoint_entity_id: Mapped[uuid.UUID | None]
    uses_scene_manuscript: Mapped[bool] = mapped_column(default=True, server_default="true")
    # Whether its name is printed above its text where it is told (ADR 0552).
    shows_title: Mapped[bool] = mapped_column(default=True, server_default="true")


class WritingBiography(Base):
    __tablename__ = "writing_biography"
    __table_args__ = (
        same_tenant_fk(
            "writing_biography_being_fkey",
            ["entity_id"],
            "being",
            ["entity_id"],
            ondelete="CASCADE",
        ),
    )
    entity_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    tenant_id: Mapped[TenantFk]
