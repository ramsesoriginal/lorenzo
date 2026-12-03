from __future__ import annotations

import enum
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Enum, ForeignKey, ForeignKeyConstraint, text
from sqlalchemy.dialects.postgresql import ARRAY, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from lorenzo_api.db import Base, CreatedAt, CreatedBy, UpdatedAt, UpdatedBy, UuidPk

if TYPE_CHECKING:
    from lorenzo_api.models.campaign import Campaign
    from lorenzo_api.models.entity import Entity
    from lorenzo_api.models.membership import Membership
    from lorenzo_api.models.stat_definition import StatDefinition
    from lorenzo_api.models.stat_group import StatGroup


class TenantKind(enum.Enum):
    """What a tenant is for - see ADR 0118/RFC 0024. Never changes once
    the tenant exists (a trigger enforces it)."""

    PLAY = "play"
    # A reusable setting other tenants copy from; nobody plays in it, so it
    # holds no campaigns (a trigger on campaign enforces that).
    REPOSITORY = "repository"


class Tenant(Base):
    """The persistent RLS boundary - a shared world a GM or team runs. See
    ADR 0013 (this minimal bootstrap) and ADR 0022 (the full model).

    Only entity-anchored or independent-top-level tables get a
    back-populated collection here (see ADR 0018) - everything else's
    tenant_id stays a plain column, reachable through Entity/StatGroup
    instead of directly off Tenant.
    """

    __tablename__ = "tenant"
    __table_args__ = (
        # ADR 0281: the weapon group is one of the tenant's own stat groups. The database's key is
        # ON DELETE SET NULL (weapon_stat_group_id) (see the migration); migrations own the DDL.
        ForeignKeyConstraint(
            ["weapon_stat_group_id", "id"],
            ["stat_group.id", "stat_group.tenant_id"],
            name="tenant_weapon_stat_group_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        # ADR 0296: same-tenant primary group; the migration clears only the reference on delete.
        ForeignKeyConstraint(
            ["being_stat_group_id", "id"],
            ["stat_group.id", "stat_group.tenant_id"],
            name="tenant_being_stat_group_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        # ADR 0400: the three stats that say how a type of relationship points and reads; the
        # migration clears only the reference when the definition is deleted.
        ForeignKeyConstraint(
            ["relationship_directed_stat_id", "id"],
            ["stat_definition.id", "stat_definition.tenant_id"],
            name="tenant_relationship_directed_stat_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        ForeignKeyConstraint(
            ["relationship_reads_as_stat_id", "id"],
            ["stat_definition.id", "stat_definition.tenant_id"],
            name="tenant_relationship_reads_as_stat_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        ForeignKeyConstraint(
            ["relationship_reads_as_back_stat_id", "id"],
            ["stat_definition.id", "stat_definition.tenant_id"],
            name="tenant_relationship_reads_as_back_stat_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        # ADR 0533: the stat that makes a type of relationship mean membership.
        ForeignKeyConstraint(
            ["relationship_membership_stat_id", "id"],
            ["stat_definition.id", "stat_definition.tenant_id"],
            name="tenant_relationship_membership_stat_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
        # ADR 0288: the release other tenants read, one of the repository's own.
        ForeignKeyConstraint(
            ["current_release_id", "id"],
            ["repository_release.id", "repository_release.tenant_id"],
            name="tenant_current_release_id_fkey",
            ondelete="SET NULL",
            use_alter=True,
        ),
    )

    id: Mapped[UuidPk]
    # Server-side default (not a hardcoded Python one) so the many existing
    # bare Tenant() fixture calls across the test suite - none of which
    # actually test the name itself - don't all need retrofitting; POST
    # /tenants (ADR 0033/RFC 0012) always supplies name explicitly. See ADR
    # 0022.
    name: Mapped[str] = mapped_column(server_default=text("'Unnamed Tenant'"))
    # Same reasoning as name, extended to slug (ADR 0030/RFC 0003 doesn't
    # spell this out for slug specifically, only description, but ~50
    # existing bare Tenant() fixture calls make the retrofit cost identical
    # to name's own). A random default is a placeholder, not a real slug -
    # POST /tenants (ADR 0033/RFC 0012) always supplies a derived-from-name
    # or explicit one. Globally unique (tenants aren't nested under anything
    # to scope uniqueness by), so a random default can never collide in
    # practice, matching every gen_random_uuid() PK already trusted
    # throughout this schema.
    slug: Mapped[str] = mapped_column(unique=True, server_default=text("gen_random_uuid()::text"))
    description: Mapped[str] = mapped_column(server_default=text("''"))
    kind: Mapped[TenantKind] = mapped_column(
        Enum(
            TenantKind,
            name="tenant_kind",
            values_callable=lambda enum_cls: [member.value for member in enum_cls],
        ),
        server_default=text("'play'"),
    )
    # A repository's draft/published state (ADR 0118): null while it's a
    # draft, invisible to every subscriber. Always null for a play tenant.
    published_at: Mapped[datetime | None]
    # ADR 0303: a repository the platform's operators took off Discover - when, which operator and
    # why. All three or none, and only a repository has them. A delisted repository reads as
    # unpublished to everyone but its own members and the operators; the operator's account may
    # be gone, the time and the reason are kept. They sit here, beside `published_at`, because
    # the gate and the policies that decide who reads a repository read this row.
    delisted_at: Mapped[datetime | None]
    delisted_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL")
    )
    delist_reason: Mapped[str | None]
    # ADR 0384: a repository its Owner retired (deprecated) - when, and an optional message the
    # libraries that hold it read. The message only with the time, and only on a repository. A
    # deprecated repository leaves Discover, blocks new copies and is closed to visitors; the
    # libraries that hold it keep reading it and its updates. Here, beside `delisted_at`, for the
    # same reason: the gate and the policies read this row.
    deprecated_at: Mapped[datetime | None]
    deprecated_message: Mapped[str | None]
    # ADR 0434: what the current release of a public or protected repository was built on and did
    # not include, and whether the repository is public: the two facts the gate needs of the
    # repository a library goes through to read a protected one, kept here because no policy hides
    # this row and a policy on the profile cannot read the profile. Written by
    # `repository_reach.sync_reach` whenever the profile's `release_sources` or `visibility`
    # change; empty while it is private.
    released_over: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(UUID(as_uuid=True)), server_default=text("'{}'::uuid[]")
    )
    released_public: Mapped[bool] = mapped_column(server_default=text("false"))
    # ADR 0437: whether any copy link of the tenant is hidden (`repository_copy_link_entity`).
    # Read by the gate every read of an entry applies, so that a tenant that hides nothing pays
    # nothing; written by `repository_hiding.refresh_hidden`, which derives both.
    hides_entries: Mapped[bool] = mapped_column(server_default=text("false"))
    # ADR 0288: the release a library reads of a repository, set by a publish and by "make release
    # current"; null for a play tenant and for a repository that has made none.
    current_release_id: Mapped[uuid.UUID | None]
    # ADR 0152: whether every GM of the tenant sees, and acts for, the beings
    # in no campaign (on, the default), or only such a being's author and the
    # GMs who share a campaign with its author. Meaningless for a repository,
    # which holds no campaigns and so has no GMs.
    npcs_shared_with_gms: Mapped[bool] = mapped_column(server_default=text("true"))
    # ADR 0467: whether the controller of a holder may award it a feature, as its manager may
    # (RFC 0054 section 2). Off, the default, an award is a manager's alone.
    controllers_award_features: Mapped[bool] = mapped_column(server_default=text("false"))
    # ADR 0262: bumped once per transaction that writes anything the entity export shows, by
    # deferred triggers on those tables (migration c4e7a19b5d28). The export's ETag.
    export_revision: Mapped[int] = mapped_column(BigInteger, server_default=text("0"))
    # ADR 0281: the being sheet's datasheet reads weapons from this stat group of the tenant and
    # abilities from information of this type. Unset until a library says.
    being_stat_group_id: Mapped[uuid.UUID | None]
    weapon_stat_group_id: Mapped[uuid.UUID | None]
    ability_information_type: Mapped[str | None]
    # ADR 0400: which stat definitions say that a type of relationship is directed (a bool tag),
    # and the verb it reads as from its first end and from its second (text). Unset until a
    # library says; a library without them works.
    relationship_directed_stat_id: Mapped[uuid.UUID | None]
    relationship_reads_as_stat_id: Mapped[uuid.UUID | None]
    relationship_reads_as_back_stat_id: Mapped[uuid.UUID | None]
    relationship_membership_stat_id: Mapped[uuid.UUID | None]
    # ADR 0029's attribution pair, landing here alongside created_at/
    # updated_at themselves (ADR 0033/RFC 0012) - unlike every other table
    # ADR 0018 covers, `tenant`'s original bootstrap (ADR 0013) predates
    # created_at/updated_at becoming a uniform convention and never
    # retrofitted them; this is the first slice to actually need either
    # pair (If-Match's etag_for needs updated_at; POST/PATCH need
    # created_by/updated_by), so both land together in one migration.
    created_by: Mapped[CreatedBy]
    updated_by: Mapped[UpdatedBy]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]

    entities: Mapped[list[Entity]] = relationship(
        lazy="raise_on_sql",
        back_populates="tenant",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    stat_groups: Mapped[list[StatGroup]] = relationship(
        foreign_keys="StatGroup.tenant_id",
        lazy="raise_on_sql",
        back_populates="tenant",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    stat_definitions: Mapped[list[StatDefinition]] = relationship(
        foreign_keys="StatDefinition.tenant_id",
        lazy="raise_on_sql",
        back_populates="tenant",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    memberships: Mapped[list[Membership]] = relationship(
        lazy="raise_on_sql",
        back_populates="tenant",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    campaigns: Mapped[list[Campaign]] = relationship(
        lazy="raise_on_sql",
        back_populates="tenant",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
