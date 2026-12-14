import uuid
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    StringConstraints,
    field_validator,
    model_validator,
)

from lorenzo_api.models import StatValueType
from lorenzo_api.schemas.entities import EntityKind
from lorenzo_api.schemas.repository_profiles import DeprecatedNoticeOut
from lorenzo_api.schemas.tenants import TenantOut

__all__ = [
    "IncludableOut",
    "InclusionChangeOut",
    "InclusionIn",
    "InclusionName",
    "InclusionOut",
    "AttachmentActionIn",
    "AttachmentActionName",
    "AttachmentAddedOut",
    "AttachmentRefOut",
    "ContributionCountsOut",
    "ContributionOut",
    "PreviousCopyOut",
    "AttachmentChangeOut",
    "BreakingNoteOut",
    "BreakingRowOut",
    "PublishRequest",
    "ReleaseCountsOut",
    "ReleasePreviewOut",
    "RowNameOut",
    "PublishedOut",
    "ReleaseAuthoredOut",
    "ReleaseOut",
    "ReleaseRefOut",
    "ReleaseUpdate",
    "AddedOut",
    "ApplyUpdatesOut",
    "ApplyUpdatesRequest",
    "FieldChangeOut",
    "NotAppliedOut",
    "RowChangeOut",
    "RowRefOut",
    "UpdateActionIn",
    "HiddenChangesOut",
    "UpdatesOut",
    "CollisionOut",
    "CopyOut",
    "CopyPlanOut",
    "CopyRequest",
    "CopyStepOut",
    "DroppedOut",
    "EntityKindName",
    "ResolutionIn",
    "RepositoryDependencyOut",
    "RepositoryEntityOut",
    "RepositoryStatDefinitionOut",
    "RepositoryStatGroupOut",
    "RepositorySummaryOut",
    "SubscriberOut",
    "SubscribersSummaryOut",
    "SubscriptionOut",
]

# Every kind an entry can have (ADR 0563): a browse names them all.
EntityKindName = EntityKind

# A release's words (ADR 0207). The label is free text, never parsed as a version.
ReleaseLabel = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


def _blank_is_none(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


# How a repository carries one it is built on when it releases (ADR 0431, RFC 0051).
InclusionName = Literal["show", "include", "hide"]


class IncludableOut(BaseModel):
    """Whether a user may include a repository in one they own (ADR 0431): they own it
    (`by = owner`), or its terms allow it (`by = terms`)."""

    allowed: bool
    by: Literal["owner", "terms"] | None = None


class InclusionIn(BaseModel):
    """`PUT .../repositories/{repository_id}/inclusion` (ADR 0431): how this repository carries the
    one it is built on when it releases. `include` makes its rows this repository's own in the
    release document; `show` leaves it a repository of its own."""

    model_config = ConfigDict(extra="forbid")

    inclusion: InclusionName


class InclusionOut(BaseModel):
    """The choice as it stands: `inclusion`, whether the caller may include it, how the current
    public release carried it, and whether the next release is breaking for it (a change from what
    that release recorded: rows libraries hold change origin)."""

    repository_id: uuid.UUID
    name: str
    inclusion: InclusionName
    includable: IncludableOut
    inclusion_in_release: InclusionName | None
    breaking_next_release: bool
    # Whether the caller may keep it separate and visible and why (ADR 0434): only the terms of a
    # protected repository can say no, and an Owner of it is always allowed.
    showable: IncludableOut | None = None
    # As `showable`, for keeping it separate and hidden (ADR 0437).
    hidable: IncludableOut | None = None


class InclusionChangeOut(BaseModel):
    """A repository a release would carry differently from the last public one (ADR 0431)."""

    repository_id: uuid.UUID
    name: str
    before: InclusionName
    after: InclusionName


ReleasedKindName = Literal["entity", "stat_group", "stat_definition", "attachment"]
BreakingReason = Literal[
    "entity_removed",
    "grant_rule_removed",
    "stat_definition_removed",
    "stat_definition_retyped",
    "stat_group_removed",
    "enum_value_removed",
    "kinds_changed",
    "slug_changed",
    "attachment_added",
]


class BreakingRowOut(BaseModel):
    """A change the update engine cannot carry to a library that already copied the repository
    (ADR 0208, RFC 0037 §3), kept on the release that was acknowledged as breaking. `row_id` is
    the row's origin id, the id a library's copy link holds, and an attachment's child, with
    `parent_id` its parent. `reason` is one of a fixed few; `detail` says it in words, naming the
    row as the repository calls it."""

    kind: ReleasedKindName
    row_id: uuid.UUID
    parent_id: uuid.UUID | None
    name: str
    reason: BreakingReason
    detail: str


class KindCountsOut(BaseModel):
    added: int
    changed: int
    removed: int


class AttachmentCountsOut(BaseModel):
    added: int
    removed: int


class ReleaseCountsOut(BaseModel):
    """What a release added, changed and removed, by kind (ADR 0208). The first release added
    everything it holds. `descriptions_edited` is a hint, not a count of changes: the texts
    written or edited since the release before, which the digest does not see."""

    entities: KindCountsOut
    stat_groups: KindCountsOut
    stat_definitions: KindCountsOut
    attachments: AttachmentCountsOut
    descriptions_edited: int


class ReleaseRefOut(BaseModel):
    """A release by its number and its label: what a copy says it last took, and
    what a list of libraries shows (ADR 0207)."""

    id: uuid.UUID
    number: int
    label: str


class ReleaseOut(ReleaseRefOut):
    """One release as any reader of the repository sees it - `GET
    .../releases`, ADR 0207: the repository's members, and the libraries it is
    granted to through the gated read. `notes` is null when the author wrote
    none."""

    notes: str | None
    breaking: bool
    created_at: datetime
    # The hash over the rows it released (RFC 0037 §2), what it added, changed and removed, and
    # the rows it was acknowledged as breaking: null and empty for a release made before digests
    # (ADR 0208).
    digest: str | None
    counts: ReleaseCountsOut | None
    breaking_rows: list[BreakingRowOut]
    # What it changed in items libraries hold without breaking them: a parent added.
    warning_rows: list[BreakingRowOut]
    # Whether a library reads this release now: the repository's current one (ADR 0288).
    current: bool


class ReleaseAuthoredOut(ReleaseOut):
    """A release as the repository's own members see it: `created_by` is the user who
    published it, null once their account is gone. A library never reads it."""

    created_by: uuid.UUID | None
    # Whether its content is still kept, so it can be made current again (ADR 0288): the last few
    # releases of a public repository, and the current one.
    kept: bool


class MakeCurrentRequest(BaseModel):
    """`PUT .../releases/{release_id}/current` (ADR 0288): `acknowledge_breaking` says the author
    has looked at the rows listed in the `409` that said the move would break what libraries on
    the release now current hold."""

    acknowledge_breaking: bool = False


class PublishedOut(TenantOut):
    """`PUT .../published`: the repository, as `GET /tenants/{id}` has it, and the
    release the publish made (ADR 0207)."""

    release: ReleaseAuthoredOut


class PublishRequest(BaseModel):
    """`PUT .../published`, every field optional (ADR 0207). Without a `label` the
    release is called by its number. `breaking` is the author's statement that
    libraries built on the repository should look before they update."""

    label: ReleaseLabel | None = None
    notes: Annotated[str | None, StringConstraints(max_length=4000)] = None
    breaking: bool = False
    # Publish although the release breaks things (ADR 0208): without it a release that does is
    # refused with `409 release-has-breaking-changes`, listing the rows and why.
    acknowledge_breaking: bool = False

    @field_validator("notes")
    @classmethod
    def _notes(cls, value: str | None) -> str | None:
        return _blank_is_none(value)


class ReleaseUpdate(BaseModel):
    """`PATCH .../releases/{id}`: the author's words about a release, which they may
    correct. What was announced (`breaking`, the number, and what was published) is
    not editable, and an unknown field is refused (ADR 0207)."""

    model_config = ConfigDict(extra="forbid")

    label: ReleaseLabel | None = None
    notes: Annotated[str | None, StringConstraints(max_length=4000)] = None

    @field_validator("notes")
    @classmethod
    def _notes(cls, value: str | None) -> str | None:
        return _blank_is_none(value)

    @model_validator(mode="after")
    def _label_is_not_cleared(self) -> Self:
        if "label" in self.model_fields_set and self.label is None:
            raise ValueError("A release always has a label")
        return self


class RowNameOut(BaseModel):
    """A row a publish would add, change or remove, by name (ADR 0208). For an attachment `name`
    is the item it is added to and `parent_name` the parent; `parent_id` is null for every other
    kind."""

    kind: ReleasedKindName
    row_id: uuid.UUID
    parent_id: uuid.UUID | None
    name: str
    parent_name: str | None


class UnprovenKindOut(BaseModel):
    """An entry with a kind that no content table of the copy registry belongs to (ADR 0558): a
    publish is refused while the repository has any. `kinds` are those of
    `GET .../entities/{id}`."""

    id: uuid.UUID
    name: str
    kinds: list[str]


class BuiltOnBehindOut(BaseModel):
    """A repository this one is built on whose current release this one has not taken (ADR 0289):
    `taken` is the release this one last took of it, `current` the one it should take, and
    `readable` is false when nothing can be told because it cannot be read."""

    repository_id: uuid.UUID
    name: str
    taken: ReleaseRefOut | None
    current: ReleaseRefOut | None
    readable: bool


class ReleasePreviewOut(BaseModel):
    """`GET .../release-preview` (ADR 0208): the repository's live content against what its latest
    release saw, which is what a publish would say of itself, before it is made.

    `release` is the latest release, null before the first; `baseline` is whether it has a digest
    to compare with (not one made before digests). Without a baseline every row counts as added,
    `matches` is null and nothing is breaking. `matches` is true when the live content hashes to
    the release's digest, and `live_digest` is that hash; `differing_rows` is how many rows
    differ when it does not. `counts` is what a publish would record; `added`, `changed` and
    `removed` name at most 200 rows each, in the order stat groups, stats, entries,
    attachments, and the counts are always complete. `breaking` is what a publish refuses without
    `acknowledge_breaking`, and `unproven_kinds` what it refuses always: entries with a kind a
    copy does not carry (ADR 0558); any combination of kinds publishes. `warnings` is what it says
    and never refuses, a parent added to an item libraries hold. `descriptions_edited` is the hint
    of texts written or edited since the release, which `matches` does not see: text edits are not
    tracked. `libraries_told` is how many libraries hold an invitation, whom a publish would tell.
    `built_on_behind` lists the repositories this one is built on that have a release it has not
    taken (ADR 0289), and `built_on_blocks_publish` is whether a publish refuses for it: it does
    for a public repository and only warns for a private one."""

    release: ReleaseOut | None
    baseline: bool
    matches: bool | None
    live_digest: str
    differing_rows: int
    counts: ReleaseCountsOut
    added: list[RowNameOut]
    changed: list[RowNameOut]
    removed: list[RowNameOut]
    breaking: list[BreakingRowOut]
    warnings: list[BreakingRowOut]
    unproven_kinds: list[UnprovenKindOut]
    descriptions_edited: int | None
    libraries_told: int
    built_on_behind: list[BuiltOnBehindOut]
    built_on_blocks_publish: bool
    # The repositories it is built on that a public release would carry differently from the way
    # the last one did (ADR 0431). Like `breaking`, they are what a publish refuses without
    # `acknowledge_breaking`: the rows a library holds change origin.
    inclusion_changes: list[InclusionChangeOut] = []


class SubscriberOut(BaseModel):
    """A tenant invited to a repository, or invited once and still holding a copy of it, as its
    owners see it - ADR 0118, 0204. `granted_at` is null for one whose invitation is gone and
    whose copy stays; `copied_at` and `synced_at` are null until it copies. A library that
    copied a public repository by itself is never one of these (ADR 0299)."""

    tenant_id: uuid.UUID
    name: str
    slug: str
    granted_at: datetime | None
    granted_by: uuid.UUID | None
    copied_at: datetime | None
    synced_at: datetime | None
    # The release it last took: null before it copies, and for a copy made before releases
    # existed (ADR 0207).
    synced_release: ReleaseRefOut | None
    # How it carries this repository when it releases, if it copied it (ADR 0431): a library's is
    # always `show`. Null before it copies. The Owner of the repository reads who chose what.
    inclusion: InclusionName | None = None


class SubscribersSummaryOut(BaseModel):
    """How many libraries use a repository, for its members (ADR 0299, RFC 0038 section 6): the
    ones `GET /subscribers` names, and, as one number, the ones that copied it by themselves from
    Discover, whose names a repository never learns. `public_copies` also counts a copy that
    outlived the grant a public repository going private revoked."""

    named: int
    public_copies: int


class RepositorySummaryOut(BaseModel):
    """A repository as a tenant granted it sees it - ADR 0118."""

    id: uuid.UUID
    name: str
    slug: str
    description: str
    published_at: datetime | None


class ContributionCountsOut(BaseModel):
    """What a copy contributed that's still here (ADR 0119)."""

    entities: int
    stat_groups_copied: int
    stat_groups_merged: int
    stat_definitions_copied: int
    stat_definitions_merged: int
    # The parents it added to rows copied from elsewhere, taken with it (ADR 0172).
    attachments: int


class SubscriptionOut(BaseModel):
    """One repository granted to or copied by a tenant - `GET
    .../repositories`, ADR 0118/0119. `granted_at` is null once the grant
    is gone; `copied_at`/`synced_at`/`contributed` until it's copied.
    `repository.published_at` later than `synced_at` means it has
    published since (ADR 0121). A repository deleted since it was copied
    shows the name it had, and no slug."""

    repository: RepositorySummaryOut
    granted_at: datetime | None
    copied_at: datetime | None
    synced_at: datetime | None
    contributed: ContributionCountsOut | None
    # The release it last took, and the repository's latest, where the repository can be read
    # (ADR 0207): their labels are what "you are on 1.2, 1.4 is out" says.
    synced_release: ReleaseRefOut | None
    current_release: ReleaseRefOut | None
    # Set while the repository's Owner has it retired (ADR 0384): the library keeps what it copied
    # and its updates, and can no longer copy it. The Owner's message, or `null` when there is none.
    deprecated: DeprecatedNoticeOut | None = None
    # For a repository that has copied this one (ADR 0431): how it carries it when it releases
    # (`inclusion`), whether the caller may include it and why (`includable`), and how its current
    # public release carried it (`inclusion_in_release`, null when none did or it was built on
    # later). All null for a library, and for a repository that has not copied this one.
    inclusion: InclusionName | None = None
    includable: IncludableOut | None = None
    inclusion_in_release: InclusionName | None = None
    # As `includable`, for keeping it separate and visible (ADR 0434) and hidden (ADR 0437).
    showable: IncludableOut | None = None
    hidable: IncludableOut | None = None
    # The library holds it through a repository built on it, not by an invitation (ADR 0434): the
    # repository is named "A protected repository" and cannot be copied on its own.
    protected: bool = False


class ContributionOut(BaseModel):
    """One row a copy contributed (ADR 0119). `local_id` is null if this
    tenant deleted it; `mode` is `copied` or `merged` for a stat group or
    definition, null for an entity."""

    kind: Literal["entity", "stat_group", "stat_definition", "system", "template"]
    local_id: uuid.UUID | None
    source_id: uuid.UUID
    name: str
    mode: Literal["copied", "merged"] | None


class RepositoryDependencyOut(BaseModel):
    """A repository another one is built on, with the asking library's state
    of it (ADR 0198): who it is, never what it holds."""

    id: uuid.UUID
    name: str
    slug: str
    # The asking library holds an invitation to it / has copied it.
    invited: bool
    copied: bool
    published: bool
    # It is public, so the library can copy it with no invitation (ADR 0287).
    public: bool
    # It is protected: the library reads it only as a step of this copy, and it is not named
    # (ADR 0434).
    protected: bool = False


class PublicDependencyOut(BaseModel):
    """A repository a public one is built on, as a user with no library sees it (ADR 0287): who
    it is, and whether it is public too, which is whether the stack can be copied in one action."""

    id: uuid.UUID
    name: str
    slug: str
    public: bool


class RepositoryEntityOut(BaseModel):
    """An entity in a repository, as browsed before copying: structure,
    not text (ADR 0118)."""

    id: uuid.UUID
    name: str
    kinds: list[EntityKindName]
    prototype_ids: list[uuid.UUID]


class RepositoryStatDefinitionOut(BaseModel):
    id: uuid.UUID
    name: str
    value_type: StatValueType
    enum_values: list[str]


class RepositoryStatGroupOut(BaseModel):
    """A repository's stat group with its definitions, as browsed before
    copying (ADR 0118)."""

    id: uuid.UUID
    name: str
    priority: int
    mandatory: bool
    definitions: list[RepositoryStatDefinitionOut]


CollisionKindName = Literal["stat_group", "stat_definition", "stat_role", "slug", "template"]
ActionName = Literal["rename", "merge", "skip"]


class ResolutionIn(BaseModel):
    """A choice for one collision (ADR 0119). `name` is the new name, or
    the new slug, for `rename`."""

    kind: CollisionKindName
    source_id: uuid.UUID
    action: ActionName
    name: str | None = None


class CopyRequest(BaseModel):
    """`dry_run` does everything, checks included, and rolls it back.
    `again` copies an already-copied repository afresh: `keep` leaves the
    earlier copy as unlinked local rows, `purge` deletes what it created
    first (ADR 0119)."""

    resolutions: list[ResolutionIn] | None = None
    dry_run: bool | None = None
    again: Literal["keep", "purge"] | None = None
    # ADR 0453: refuse to merge a stat into the library's own while their unit or bounds differ:
    # `merge` is then not among the choices for it, so the copy asks until each is resolved.
    strict_units: bool | None = None


class CollisionOut(BaseModel):
    """Something a copy would bring in whose name or slug is taken here -
    `local_id` is the stat group or definition it collides with, if any."""

    repository_id: uuid.UUID
    kind: CollisionKindName
    source_id: uuid.UUID
    name: str
    local_id: uuid.UUID | None
    choices: list[ActionName]


class ScaleOut(BaseModel):
    """The unit and bounds of a stat."""

    unit: str | None
    min_value: float | None
    max_value: float | None


class CopyWarningOut(BaseModel):
    """A stat the copy merges into the library's own whose unit or bounds differ: the library's
    stay, so a value in the repository's unit would read as the library's (ADR 0453). Send
    `strict_units` to be asked instead of told."""

    repository_id: uuid.UUID
    kind: Literal["scale"] = "scale"
    name: str
    source_id: uuid.UUID
    local_id: uuid.UUID
    library: ScaleOut
    incoming: ScaleOut


class DroppedOut(BaseModel):
    """A row a copy leaves out, because something it points at wasn't
    copied (usually by the tenant's own choice to skip it)."""

    kind: str
    source_id: uuid.UUID
    reason: str


class CopyStepOut(BaseModel):
    """One repository in a copy's manifest (ADR 0120): its dependencies in
    order, then the repository itself."""

    repository_id: uuid.UUID
    name: str
    granted: bool
    published: bool
    # Readable with no invitation, because the repository is public (ADR 0287).
    public: bool
    already_copied: bool
    # Readable because it is protected and the copy goes through a repository that lists it (ADR
    # 0434); named "A protected repository" unless the library was invited to it.
    protected: bool = False
    entities: int
    stat_groups: int
    stat_definitions: int
    # The game systems the library did not have and the templates this step makes (ADR 0453).
    systems: int = 0
    templates: int = 0
    information: int
    # Parents added to entities copied elsewhere, that this step writes (ADR 0172).
    attachments: int
    dropped: list[DroppedOut]


class CopyPlanOut(BaseModel):
    """What `POST .../copy` would do, with nothing written (ADR 0119)."""

    steps: list[CopyStepOut]
    collisions: list[CollisionOut]
    warnings: list[CopyWarningOut] = []


class PreviousCopyOut(BaseModel):
    """What copying again did to the earlier copy. `also_removed` counts,
    per kind, rows of the tenant's own that went with a purge."""

    mode: Literal["keep", "purge"]
    entities: int
    stat_groups: int
    stat_definitions: int
    also_removed: dict[str, int]


class CopyOut(BaseModel):
    """What a copy did, or with `dry_run`, would have done: one entry per
    repository it copied."""

    steps: list[CopyStepOut]
    dry_run: bool
    previous: PreviousCopyOut | None
    warnings: list[CopyWarningOut] = []


# --- Updates (ADR 0121) ---------------------------------------------------------

RowKindName = Literal["entity", "stat_group", "stat_definition", "system", "template"]


class FieldChangeOut(BaseModel):
    """One field the repository changed since this tenant copied or last
    synced it. `field` is its name, or `stats:<id>`/`formulas:<id>` for one
    stat, `label` then naming the stat. Values name other rows by their
    origin id, and the response's `names` has each one's name (ADR 0197).
    `clean`: the tenant hasn't changed it, so it can simply be taken;
    `conflict`: the tenant changed it too; `not_applicable`: shown, but
    changed by hand. Sets (`prototypes`, `stat_groups`, `enum_values`)
    list what upstream `added` and `removed`, and are always clean."""

    field: str
    label: str | None
    state: Literal["clean", "conflict", "not_applicable"]
    base: Any
    upstream: Any
    local: Any
    added: list[Any] | None
    removed: list[Any] | None


class BreakingNoteOut(BaseModel):
    """Why a release since the one a library last took called a row breaking (ADR 0208): the
    reason, in words, and the release that said it."""

    reason: BreakingReason
    detail: str
    release: ReleaseRefOut


RowState = Literal["released", "edited"]


class RowChangeOut(BaseModel):
    kind: RowKindName
    source_id: uuid.UUID
    local_id: uuid.UUID
    name: str
    fields: list[FieldChangeOut]
    # Whether the repository's row is what its latest release saw: `released`, or `edited` since;
    # null before the repository has a release with a digest (ADR 0208).
    state: RowState | None
    # What releases since this library last updated called breaking about it. Applying it
    # needs `confirm`.
    breaking: list[BreakingNoteOut]


class RowRefOut(BaseModel):
    kind: RowKindName
    source_id: uuid.UUID
    local_id: uuid.UUID | None
    name: str
    state: RowState | None
    breaking: list[BreakingNoteOut]


class AddedOut(BaseModel):
    """A row the repository added since, with the collision copying it
    would hit, if any."""

    kind: RowKindName
    source_id: uuid.UUID
    name: str
    collision: CollisionOut | None
    state: RowState | None
    breaking: list[BreakingNoteOut]


class AttachmentRefOut(BaseModel):
    """A parent the repository added to an entity it holds a copy of - ADR
    0172. Both ends are named by their origin id, `*_source_id`; the `*_local_id`
    is this tenant's own row for it, null where it has none."""

    child_source_id: uuid.UUID
    child_local_id: uuid.UUID | None
    child_name: str
    parent_source_id: uuid.UUID
    parent_local_id: uuid.UUID | None
    parent_name: str


class AttachmentChangeOut(AttachmentRefOut):
    """An attachment in a library's updates, marked as a row is (ADR 0208). `warnings` are the
    releases since the library last updated that said, of this parent, that it changes what the
    item is: a note, which the library does not confirm."""

    state: RowState | None
    breaking: list[BreakingNoteOut]
    warnings: list[BreakingNoteOut]


class AttachmentAddedOut(AttachmentChangeOut):
    """An attachment this tenant has no record of taking. `applicable`: both
    ends are here, so it can be taken now; otherwise `reason` says which isn't.
    It becomes applicable once the end is here, whether an update brings it or
    this call adds it."""

    applicable: bool
    reason: str | None


class HiddenChangesOut(BaseModel):
    """What an update does to the entries this library hides, as counts and a plain label, never
    names (ADR 0437): `label` reads "3 changes to hidden entries". They are taken with the rest of
    the update; `breaking` is how many a release since the library last updated called breaking,
    which `acknowledge_hidden_breaking` takes as one line."""

    changed: int
    added: int
    removed: int
    breaking: int
    label: str


class UpdatesOut(BaseModel):
    """`GET .../repositories/{id}/updates` - ADR 0121. `removed` rows are
    gone upstream and only ever detached, never deleted here;
    `deleted_locally` rows are ones this tenant deleted itself. The
    `attachments_*` lists are the same for the parents the repository added to
    its copies (ADR 0172): `attachments_removed` are ones it no longer has, which
    are only detached, and `attachments_deleted_locally` are ones whose edge this
    tenant removed. `names` maps every id the changed fields mention (an origin id,
    or `local:<id>` for one of this tenant's own rows) to its name, the repository's
    row as it is now, else this tenant's, else the one it was copied as, so a row
    gone upstream or deleted here still reads (ADR 0197). An id nobody has a name for
    is not in it, and a client says "an entry that is gone", never the id."""

    repository_id: uuid.UUID
    changed: list[RowChangeOut]
    removed: list[RowRefOut]
    deleted_locally: list[RowRefOut]
    added: list[AddedOut]
    attachments_added: list[AttachmentAddedOut]
    attachments_removed: list[AttachmentChangeOut]
    attachments_deleted_locally: list[AttachmentChangeOut]
    names: dict[str, str]
    # The repository's latest release (ADR 0208), null before its first; the `state` of a row is
    # against it.
    release: ReleaseOut | None
    # What it does to the entries this library hides, which none of the lists above name (ADR
    # 0437); null where there is nothing.
    hidden: HiddenChangesOut | None = None


class UpdateResolutionIn(BaseModel):
    action: ActionName
    name: str | None = None


class UpdateActionIn(BaseModel):
    """One row's update. `apply` takes every clean field, and each
    conflicting field named in `take_upstream`; one named in `keep_local`
    stays. Every conflict must be named in one or the other. `add` copies
    an added row, with `resolution` for its collision; `detach` drops a
    removed row's link."""

    kind: RowKindName
    source_id: uuid.UUID
    action: Literal["apply", "add", "detach"]
    keep_local: list[str] | None = None
    take_upstream: list[str] | None = None
    resolution: UpdateResolutionIn | None = None
    # Says the row was called breaking by a release since the library last updated, and it takes
    # it anyway (ADR 0208); without it such a row is refused, as `detach` is not.
    confirm: bool | None = None


class AttachmentActionName(StrEnum):
    """A named type rather than an inline `Literal`, so the generated clients keep
    naming the other actions the way they did."""

    ADD = "add"
    DETACH = "detach"


class AttachmentActionIn(BaseModel):
    """One attachment's update (ADR 0172), named by its two origin ids. `add`
    takes an added attachment: the edge, if this tenant hasn't it, and the record
    of having taken it. `detach` drops a removed attachment's record and leaves the
    parent where it is."""

    child_source_id: uuid.UUID
    parent_source_id: uuid.UUID
    action: AttachmentActionName


class ApplyUpdatesRequest(BaseModel):
    """`dry_run` applies everything and rolls it back (ADR 0121). The
    `attachments` are applied after the `actions`, so one can point at a row
    those add."""

    actions: list[UpdateActionIn]
    attachments: list[AttachmentActionIn] | None = None
    dry_run: bool | None = None
    # Takes the breaking changes to hidden entries as one line (ADR 0437): they are applied with
    # the rest and not named, so they are acknowledged together. Without it an update with any is
    # refused with `409 update-needs-confirmation`.
    acknowledge_hidden_breaking: bool | None = None


class NotAppliedOut(BaseModel):
    """A field that couldn't be applied, and why. It keeps being offered. `name` is the
    row it is about and `label` the stat or parent its `field` names, in words (ADR 0197)."""

    kind: str
    source_id: uuid.UUID
    field: str
    reason: str
    name: str | None
    label: str | None


class ApplyUpdatesOut(BaseModel):
    """An attachment that couldn't be added is a `not_applied` entry of kind
    `attachment`, its `source_id` the child's origin and its `field`
    `prototypes`."""

    dry_run: bool
    applied: int
    added: int
    detached: int
    attachments_added: int
    attachments_detached: int
    not_applied: list[NotAppliedOut]
    # The changes to hidden entries taken with the rest, as counts (ADR 0437).
    hidden: HiddenChangesOut | None = None
