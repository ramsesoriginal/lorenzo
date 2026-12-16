"""The CLI's side of repositories (RFC 0024; ADR 0159, 0160).

The commands are one per API step. What lives here is what is more than one call: naming a
repository or a subscriber, answering a copy's collisions, choosing the updates that need no
decision, and offering a repository to a tenant.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

from pydantic import ValidationError

from lorenzo_cli.client.errors import LorenzoApiError
from lorenzo_cli.client.models import (
    AddedOut,
    ApplyUpdatesOut,
    ApplyUpdatesRequest,
    AttachmentActionIn,
    AttachmentAddedOut,
    CollisionOut,
    CopyOut,
    CopyPlanOut,
    CopyRequest,
    RepositorySummaryOut,
    ResolutionIn,
    RowChangeOut,
    SubscriberOut,
    SubscribersSummaryOut,
    SubscriptionOut,
    TenantKind,
    TenantOut,
    TenantSummaryOut,
    UpdateActionIn,
    UpdatesOut,
)
from lorenzo_cli.client.ops import (
    APPLY_REPOSITORY_UPDATES,
    COPY_REPOSITORY,
    ENTRY_LIBRARIES,
    GRANT_REPOSITORY,
    LIST_REPOSITORIES,
    LIST_REPOSITORY_UPDATES,
    LIST_SUBSCRIBERS,
    LIST_TENANTS,
    STAT_GROUP_LIBRARIES,
    STAT_LIBRARIES,
    SUBSCRIBERS_SUMMARY,
)
from lorenzo_cli.client.paging import all_items
from lorenzo_cli.client.transport import LorenzoClient

OnCollision = Literal["merge", "skip"]


class RepoError(Exception):
    """A repository command can't go ahead as asked, said in words."""


def as_uuid(reference: str) -> UUID | None:
    try:
        return UUID(reference)
    except ValueError:
        return None


# --- naming things -----------------------------------------------------------------------------


def require_repository_tenant(tenant: TenantOut, *, what: str = "published or granted") -> None:
    if tenant.kind != TenantKind.repository:
        raise RepoError(
            f"“{tenant.slug}” is a library, not a repository, so it can't be {what}. "
            "Whether it is a library or a repository is fixed when it is created."
        )


def list_subscribers(client: LorenzoClient, repository_id: UUID) -> list[SubscriberOut]:
    return list(
        all_items(client, LIST_SUBSCRIBERS, path={"tenant_id": repository_id}, of=SubscriberOut)
    )


def subscribers_summary(client: LorenzoClient, repository_id: UUID) -> SubscribersSummaryOut:
    """How many libraries the list names, and how many copied the repository by themselves: the
    only thing a repository learns of those (ADR 0299)."""
    return client.call(SUBSCRIBERS_SUMMARY, path={"tenant_id": repository_id}).value


LibraryKind = Literal["entry", "stat", "stat-group"]


def library_count(
    client: LorenzoClient, repository_id: UUID, kind: LibraryKind, source_id: UUID
) -> int:
    """How many libraries hold a copy of a row of the repository (ADR 0386): a number, not which."""
    op, key = {
        "entry": (ENTRY_LIBRARIES, "entity_id"),
        "stat": (STAT_LIBRARIES, "stat_definition_id"),
        "stat-group": (STAT_GROUP_LIBRARIES, "stat_group_id"),
    }[kind]
    return client.call(op, path={"tenant_id": repository_id, key: source_id}).value.count


def libraries_sentence(count: int, what: str) -> str:
    """What a delete of `what` would mean to the libraries that copied it."""
    if count == 0:
        return f"No library has copied {what}."
    if count == 1:
        return f"1 library has copied {what}. It will see it as removed upstream."
    return f"{count} libraries have copied {what}. They will see it as removed upstream."


def list_repositories(client: LorenzoClient, tenant_id: UUID) -> list[SubscriptionOut]:
    return list(
        all_items(client, LIST_REPOSITORIES, path={"tenant_id": tenant_id}, of=SubscriptionOut)
    )


def resolve_repository(client: LorenzoClient, tenant: TenantOut, reference: str) -> UUID:
    """A repository's id: given as one, or a slug among those granted to the tenant or copied.

    No route looks a repository up by slug (ADR 0135), so the tenant's own list is the lookup.
    """
    given = as_uuid(reference)
    if given is not None:
        return given
    for subscription in list_repositories(client, tenant.id):
        if subscription.repository.slug == reference:
            return subscription.repository.id
    raise RepoError(
        f"There's no repository “{reference}” granted to “{tenant.slug}” or copied by it. "
        f"`lorenzo repo list --tenant {tenant.slug}` shows the ones there are."
    )


def repository_name(client: LorenzoClient, tenant: TenantOut, repository_id: UUID) -> str:
    for subscription in list_repositories(client, tenant.id):
        if subscription.repository.id == repository_id:
            return subscription.repository.name or subscription.repository.slug
    return str(repository_id)


def resolve_subscriber_to_grant(client: LorenzoClient, reference: str) -> UUID:
    """A tenant to grant a repository to: an id, or a slug among the caller's own tenants.

    The API keeps no directory of tenants (ADR 0118): a grant names its subscriber by an id its
    members pass on, so a tenant the caller doesn't belong to can only be named by id.
    """
    given = as_uuid(reference)
    if given is not None:
        return given
    for summary in all_items(client, LIST_TENANTS, of=TenantSummaryOut):
        if summary.slug == reference:
            return summary.id
    raise RepoError(
        f"There's no library “{reference}” among the ones you belong to. To grant a repository to "
        "someone else's library, ask its members for its id (`lorenzo tenant show` prints it)."
    )


def resolve_subscriber_to_revoke(
    client: LorenzoClient, repository_id: UUID, reference: str
) -> SubscriberOut:
    """A grant's subscriber, found in the repository's own list, which names every one by slug."""
    given = as_uuid(reference)
    for subscriber in list_subscribers(client, repository_id):
        if subscriber.tenant_id == given or subscriber.slug == reference:
            return subscriber
    raise RepoError(
        f"“{reference}” holds no grant for this repository. `lorenzo repo subscribers` lists them."
    )


def has_published_since(subscription: SubscriptionOut) -> bool:
    """Whether the repository has published since the tenant copied or last synced it (ADR 0121)."""
    published: datetime | None = subscription.repository.published_at
    since = subscription.synced_at or subscription.copied_at
    return published is not None and since is not None and published > since


# --- collisions --------------------------------------------------------------------------------


def read_json_file(path: Path, what: str) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise RepoError(f"Couldn't read {path}: {exc.strerror}.") from exc
    except ValueError as exc:
        raise RepoError(f"{path} isn't valid JSON ({what}): {exc}.") from exc


def read_choices(path: Path) -> list[ResolutionIn]:
    """A file of choices: the API's own resolutions, as a list or under `resolutions`."""
    data = read_json_file(path, "a list of choices")
    if isinstance(data, dict):
        data = data.get("resolutions")
    if not isinstance(data, list):
        raise RepoError(f'{path} should hold a list of choices, or {{"resolutions": [...]}}.')
    try:
        return [ResolutionIn.model_validate(entry) for entry in data]
    except ValidationError as exc:
        raise RepoError(f"A choice in {path} isn't right: {_first_problem(exc)}") from exc


def _first_problem(exc: ValidationError) -> str:
    first = exc.errors()[0]
    where = ".".join(str(part) for part in first["loc"])
    return f"{where}: {first['msg']}"


def _key(kind: Any, source_id: UUID) -> tuple[str, UUID]:
    return (getattr(kind, "value", kind), source_id)


def answer_collisions(
    collisions: Sequence[CollisionOut],
    *,
    explicit: Sequence[ResolutionIn],
    on_collision: OnCollision | None,
) -> tuple[list[ResolutionIn], list[CollisionOut]]:
    """The choice for each collision, and the collisions still without one.

    A choice named in a file wins. `--on-collision` answers every other collision it is allowed
    for (a slug can't be merged). A file's choice is sent as written, and the API refuses one that
    can't work (`422`); choices that match no collision are passed on untouched.
    """
    by_key = {_key(c.kind, c.source_id): c for c in collisions}
    answered = {_key(choice.kind, choice.source_id): choice for choice in explicit}
    for key, collision in by_key.items():
        if key in answered or on_collision is None:
            continue
        if on_collision in {c.value for c in collision.choices}:
            answered[key] = ResolutionIn.model_validate(
                {
                    "kind": collision.kind.value,
                    "source_id": collision.source_id,
                    "action": on_collision,
                }
            )
    unanswered = [c for key, c in by_key.items() if key not in answered]
    return list(answered.values()), unanswered


@dataclass(frozen=True)
class NeedsChoices:
    """A copy that stopped before writing anything, because these collisions have no choice."""

    collisions: list[CollisionOut]


def copy_with_choices(
    client: LorenzoClient,
    tenant_id: UUID,
    repository_id: UUID,
    *,
    explicit: Sequence[ResolutionIn],
    on_collision: OnCollision | None,
    dry_run: bool,
    again: Literal["keep", "purge"] | None,
    strict_units: bool = False,
) -> CopyOut | NeedsChoices:
    """Copy, answering collisions as they are reported.

    The API names every collision, with the choices each allows, in a `409`. That is what the
    answers are matched against, so it works for `again` too, where the collisions come from the
    rows an earlier copy left behind and no plan beforehand can show them. At most one retry:
    the answers either cover everything, or the copy is left as it is and the rest is reported.
    """
    resolutions = list(explicit)
    for attempt in (1, 2):
        request: dict[str, Any] = {}
        if resolutions:
            request["resolutions"] = [r.model_dump(mode="json") for r in resolutions]
        if dry_run:
            request["dry_run"] = True
        if again:
            request["again"] = again
        if strict_units:
            # A stat whose unit or bounds differ is a name to answer, not a merge (ADR 0453).
            request["strict_units"] = True
        body = CopyRequest.model_validate(request)
        try:
            return client.call(
                COPY_REPOSITORY,
                path={"tenant_id": tenant_id, "repository_id": repository_id},
                body=body,
            ).value
        except LorenzoApiError as exc:
            if exc.problem_type != "repository-copy-needs-choices":
                raise
            collisions = [CollisionOut.model_validate(c) for c in exc.problem.get("collisions", [])]
            resolutions_now, open_ = answer_collisions(
                collisions, explicit=resolutions, on_collision=on_collision
            )
            if open_ or attempt == 2 or not collisions:
                return NeedsChoices(open_ or collisions)
            resolutions = resolutions_now
    raise AssertionError("unreachable")  # the loop returns on both attempts


# --- updates -----------------------------------------------------------------------------------


@dataclass
class CleanUpdates:
    """What `repo updates --apply` takes, and what it leaves for a decision."""

    actions: list[UpdateActionIn] = field(default_factory=list)
    conflicts: list[RowChangeOut] = field(default_factory=list)
    collisions: list[AddedOut] = field(default_factory=list)
    removed: int = 0
    # Rows a release since the last update called breaking, and rows edited since the repository's
    # latest release: each is applied by name, never as part of all (ADR 0208).
    breaking: list[RowChangeOut] = field(default_factory=list)
    edited: list[RowChangeOut | AddedOut] = field(default_factory=list)
    # The parents the repository added to its copies (ADR 0172, 0174): every one is left, for it
    # changes what an item is in the library, and how many are gone upstream (ADR 0208).
    attachments_waiting: list[AttachmentAddedOut] = field(default_factory=list)
    attachments_removed: int = 0

    @property
    def left(self) -> bool:
        return bool(
            self.conflicts
            or self.collisions
            or self.removed
            or self.breaking
            or self.edited
            or self.attachments_waiting
            or self.attachments_removed
        )

    @property
    def takes(self) -> int:
        return len(self.actions)


def clean_updates(updates: UpdatesOut) -> CleanUpdates:
    """Every change that needs no decision, and nothing else (ADR 0159, 0208).

    A changed row with only clean fields is applied, if it is released: the repository's latest
    release saw it as it is, and no release since the tenant last updated called it breaking. One
    with a conflict is left, since the tenant's own edit is never overwritten without being named;
    one edited since the release, and one called breaking, are left to be applied by name. An added
    row with no collision is copied if it is released. A row gone upstream is left: detaching it
    is a decision about a row that may be in play. An attachment is never taken here, added or
    removed: it changes what an item is in the library, and is named, one by one, in a file.
    A repository that has no release with a digest marks nothing, and its rows are taken as
    they were before.
    """
    chosen = CleanUpdates(
        removed=len(updates.removed), attachments_removed=len(updates.attachments_removed)
    )
    for row in updates.changed:
        states = {f.state.value for f in row.fields}
        if "conflict" in states:
            chosen.conflicts.append(row)
        elif row.breaking:
            chosen.breaking.append(row)
        elif row.state is not None and row.state.value == "edited":
            chosen.edited.append(row)
        elif "clean" in states:
            chosen.actions.append(_action(row.kind.value, row.source_id, "apply"))
    for added in updates.added:
        if added.collision is not None:
            chosen.collisions.append(added)
        elif added.state is not None and added.state.value == "edited":
            chosen.edited.append(added)
        else:
            chosen.actions.append(_action(added.kind.value, added.source_id, "add"))
    chosen.attachments_waiting = list(updates.attachments_added)
    return chosen


def _action(kind: str, source_id: UUID, action: str) -> UpdateActionIn:
    return UpdateActionIn.model_validate({"kind": kind, "source_id": source_id, "action": action})


@dataclass
class Decisions:
    """What a file given to `repo updates --actions` decides: row actions, and attachments."""

    actions: list[UpdateActionIn] = field(default_factory=list)
    attachments: list[AttachmentActionIn] = field(default_factory=list)

    @property
    def count(self) -> int:
        return len(self.actions) + len(self.attachments)


def read_decisions(path: Path) -> Decisions:
    """A file of the API's own actions: a list of them, or `{"actions": [...], "attachments":
    [...]}` (ADR 0174)."""
    data = read_json_file(path, "a list of actions")
    attachments: Any = []
    if isinstance(data, dict):
        attachments = data.get("attachments") or []
        data = data.get("actions")
    if not isinstance(data, list) or not isinstance(attachments, list):
        raise RepoError(
            f'{path} should hold a list of actions, or {{"actions": [...], "attachments": [...]}}.'
        )
    try:
        return Decisions(
            [UpdateActionIn.model_validate(entry) for entry in data],
            [AttachmentActionIn.model_validate(entry) for entry in attachments],
        )
    except ValidationError as exc:
        raise RepoError(f"An action in {path} isn't right: {_first_problem(exc)}") from exc


def apply_updates(
    client: LorenzoClient,
    tenant_id: UUID,
    repository_id: UUID,
    actions: Sequence[UpdateActionIn],
    *,
    dry_run: bool,
    attachments: Sequence[AttachmentActionIn] = (),
) -> ApplyUpdatesOut:
    request: dict[str, Any] = {
        "actions": [a.model_dump(mode="json", exclude_none=True) for a in actions]
    }
    if attachments:
        request["attachments"] = [a.model_dump(mode="json") for a in attachments]
    if dry_run:
        request["dry_run"] = True
    body = ApplyUpdatesRequest.model_validate(request)
    return client.call(
        APPLY_REPOSITORY_UPDATES,
        path={"tenant_id": tenant_id, "repository_id": repository_id},
        body=body,
    ).value


def updates_waiting(updates: UpdatesOut) -> bool:
    """Whether there is anything to take, leave or detach (what was deleted here is not)."""
    return bool(
        updates.changed
        or updates.added
        or updates.removed
        or updates.attachments_added
        or updates.attachments_removed
    )


# --- the plan's verdict ------------------------------------------------------------------------


def copy_plan_blockers(plan: CopyPlanOut, repository_id: UUID) -> list[str]:
    """Why the API would refuse this copy as it stands, in words (empty when it wouldn't)."""
    blockers: list[str] = []
    for step in plan.steps:
        if step.repository_id == repository_id and step.already_copied:
            blockers.append(
                f"{step.name} is already copied here: take its changes with `lorenzo repo "
                "updates`, or copy it afresh with --again keep|purge."
            )
        elif not step.already_copied and not (step.published and (step.granted or step.public)):
            why = (
                "isn't granted to this library"
                if not (step.granted or step.public)
                else "isn't published"
            )
            blockers.append(f"{step.name} {why}: ask its owners for access, or to publish it.")
    return blockers


def copy_plan_exit_code(plan: CopyPlanOut, repository_id: UUID) -> int:
    """0 the copy could go ahead as it stands, 2 it needs choices, 1 it would be refused."""
    if copy_plan_blockers(plan, repository_id):
        return 1
    return 2 if plan.collisions else 0


# --- offering ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Dependency:
    """A repository the one being offered copied from (ADR 0120), which the subscriber needs too."""

    repository: RepositorySummaryOut
    # Whether it is granted to the subscriber; None when the caller isn't a member of it, who
    # therefore can't tell (and can't grant it either).
    granted: bool | None
    # The subscriber already holds its copy, so a copy of the bridge reuses it and needs no grant.
    copied: bool

    @property
    def needs_grant(self) -> bool:
        return not self.copied and self.granted is not True


@dataclass
class OfferState:
    """What there is to do to offer a repository to a tenant, read without writing anything."""

    repository: TenantOut
    subscriber: TenantOut
    granted: bool
    copied: bool
    published_since: bool
    dependencies: list[Dependency] = field(default_factory=list)

    @property
    def steps(self) -> list[str]:
        steps = [f"grant:{d.repository.slug}" for d in self.dependencies if d.needs_grant]
        if not self.granted:
            steps.append("grant")
        if not self.copied:
            steps.append("copy")
        return steps


@dataclass
class OfferResult:
    granted: Literal["new", "existing"] = "existing"
    # What each dependency needed: a new grant, an existing one, or nothing (already copied).
    dependencies: dict[str, Literal["new", "existing", "copied"]] = field(default_factory=dict)
    copied: Literal["copied", "already"] = "already"
    copy: CopyOut | None = None
    updates_applied: ApplyUpdatesOut | None = None
    updates_waiting: int = 0
    needs_choices: list[CollisionOut] = field(default_factory=list)


def bridge_dependencies(
    client: LorenzoClient, repository: TenantOut, subscriber: TenantOut, held: set[UUID]
) -> list[Dependency]:
    """What the repository copied from others (ADR 0120): its manifest, one level, as its own
    `repository_copy` rows name it. A subscriber needs each one too, as a grant or a copy."""
    found: list[Dependency] = []
    for row in list_repositories(client, repository.id):
        if row.copied_at is None:
            continue
        try:
            granted: bool | None = any(
                s.tenant_id == subscriber.id for s in list_subscribers(client, row.repository.id)
            )
        except LorenzoApiError as exc:
            if exc.status not in (403, 404):
                raise
            granted = None
        found.append(Dependency(row.repository, granted, row.repository.id in held))
    return found


def read_offer_state(
    client: LorenzoClient, repository: TenantOut, subscriber: TenantOut
) -> OfferState:
    """Refuses what could never work, before anything is written (ADR 0160)."""
    require_repository_tenant(repository, what="offered")
    if repository.published_at is None:
        raise RepoError(
            f"“{repository.slug}” isn't published yet, so a copy of it would be refused. "
            f"Publish it first: lorenzo repo publish --tenant {repository.slug}"
        )
    if subscriber.id == repository.id:
        raise RepoError("A repository can't be offered to itself.")
    granted = any(s.tenant_id == subscriber.id for s in list_subscribers(client, repository.id))
    drawn = list_repositories(client, subscriber.id)
    held = next((s for s in drawn if s.repository.id == repository.id), None)
    dependencies = bridge_dependencies(
        client,
        repository,
        subscriber,
        {s.repository.id for s in drawn if s.copied_at is not None},
    )
    for dependency in dependencies:
        if not dependency.copied and dependency.repository.published_at is None:
            raise RepoError(
                f"“{repository.slug}” builds on “{dependency.repository.slug}”, which isn't "
                f"published, so a copy of it would be refused. Publish that first: "
                f"lorenzo repo publish --tenant {dependency.repository.slug}"
            )
    return OfferState(
        repository=repository,
        subscriber=subscriber,
        granted=granted,
        copied=held is not None and held.copied_at is not None,
        published_since=held is not None and has_published_since(held),
        dependencies=dependencies,
    )


def perform_offer(
    client: LorenzoClient,
    state: OfferState,
    *,
    explicit: Sequence[ResolutionIn],
    on_collision: OnCollision | None,
    apply_clean_updates: bool,
    strict_units: bool = False,
) -> OfferResult:
    """Grant, copy into the subscriber, and optionally take the clean updates (ADR 0160).

    Each step is safe to repeat, so the whole is: a grant that exists is fine, and a copy the
    tenant already has is a success. Collisions without a choice stop it after the grant, which
    stays, and are reported in the result.
    """
    result = OfferResult()
    # Dependencies first, so one that can't be granted (only its owners can) leaves nothing
    # half-offered.
    for dependency in state.dependencies:
        slug = dependency.repository.slug
        if dependency.copied:
            result.dependencies[slug] = "copied"
        elif dependency.granted:
            result.dependencies[slug] = "existing"
        else:
            result.dependencies[slug] = _grant_dependency(client, state, dependency)
    if not state.granted:
        reply = client.call(
            GRANT_REPOSITORY,
            path={"tenant_id": state.repository.id, "subscriber_tenant_id": state.subscriber.id},
        )
        result.granted = "new" if reply.status == 201 else "existing"
    repository_id = state.repository.id
    subscriber_id = state.subscriber.id
    if not state.copied:
        try:
            copied = copy_with_choices(
                client,
                subscriber_id,
                repository_id,
                explicit=explicit,
                on_collision=on_collision,
                dry_run=False,
                again=None,
                strict_units=strict_units,
            )
        except LorenzoApiError as exc:
            # Copied between the check and the copy: the tenant has it, which is the point.
            if exc.problem_type != "repository-already-copied":
                raise
        else:
            if isinstance(copied, NeedsChoices):
                result.needs_choices = copied.collisions
            else:
                result.copied = "copied"
                result.copy = copied
            return result
    updates = client.call(
        LIST_REPOSITORY_UPDATES,
        path={"tenant_id": subscriber_id, "repository_id": repository_id},
    ).value
    chosen = clean_updates(updates)
    if not apply_clean_updates:
        result.updates_waiting = (
            len(updates.changed)
            + len(updates.added)
            + len(updates.removed)
            + len(updates.attachments_added)
            + len(updates.attachments_removed)
        )
        return result
    if chosen.takes:
        result.updates_applied = apply_updates(
            client,
            subscriber_id,
            repository_id,
            chosen.actions,
            dry_run=False,
        )
    # What is left is what needed a decision, whether or not anything was taken.
    result.updates_waiting = (
        len(chosen.conflicts)
        + len(chosen.collisions)
        + chosen.removed
        + len(chosen.breaking)
        + len(chosen.edited)
        + len(chosen.attachments_waiting)
        + chosen.attachments_removed
    )
    return result


def _grant_dependency(
    client: LorenzoClient, state: OfferState, dependency: Dependency
) -> Literal["new", "existing"]:
    slug = dependency.repository.slug
    try:
        reply = client.call(
            GRANT_REPOSITORY,
            path={
                "tenant_id": dependency.repository.id,
                "subscriber_tenant_id": state.subscriber.id,
            },
        )
    except LorenzoApiError as exc:
        if exc.status not in (403, 404):
            raise
        raise RepoError(
            f"“{state.repository.slug}” builds on “{slug}”, so {state.subscriber.slug} needs "
            f"access to that too, and only its owners can grant it. Ask them to run: "
            f"lorenzo repo grant {state.subscriber.id} --tenant {slug}"
        ) from exc
    return "new" if reply.status == 201 else "existing"


def in_words(error: LorenzoApiError) -> LorenzoApiError:
    """The API's refusals about repositories that say more than their status."""
    if error.problem_type == "repository-copy-needs-grants":
        missing = error.problem.get("missing")
        if isinstance(missing, list):
            lines = [
                f"\n  - {entry.get('name')} "
                f"({'not granted' if not entry.get('granted') else 'not published'})"
                for entry in missing
                if isinstance(entry, dict)
            ]
            return LorenzoApiError(f"{error}{''.join(lines)}", error.status, error.problem)
    if error.problem_type in ("release-has-breaking-changes", "update-needs-confirmation"):
        key = "breaking_rows" if error.problem_type.startswith("release") else "unconfirmed"
        entries = error.problem.get(key)
        if isinstance(entries, list):
            lines = [
                f"\n  - {entry.get('name')}: {entry.get('detail')}"
                for entry in entries
                if isinstance(entry, dict)
            ]
            how = (
                "Publish again with --acknowledge-breaking to say you know."
                if key == "breaking_rows"
                else 'Name each one in the file with "confirm": true to take it.'
            )
            return LorenzoApiError(f"{error}{''.join(lines)}\n{how}", error.status, error.problem)
    if error.problem_type == "repository-already-copied":
        said = str(error).rstrip()
        said += "" if said.endswith((".", "!", "?")) else "."
        return LorenzoApiError(
            f"{said} Run `lorenzo repo updates` to take them, or copy it afresh with "
            "--again keep|purge.",
            error.status,
            error.problem,
        )
    return error
