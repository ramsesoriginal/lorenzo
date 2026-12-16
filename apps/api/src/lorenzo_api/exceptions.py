"""Typed "not found" problems - see ADR 0020 and errors.py.

fastapi-problem's own convention (see its README's "Custom Errors" section)
is to subclass its StatusProblem types with a fixed `title` per distinct
error condition, rather than raising a bare HTTPException(404, detail=...)
at every call site - the class name also drives the response's `type` field
(CamelCase -> kebab-case, "Error" suffix stripped), giving API consumers a
stable, programmatically-distinguishable value beyond the human-readable
`detail` string.
"""

from fastapi_problem.error import (
    BadRequestProblem,
    ConflictProblem,
    ForbiddenProblem,
    NotFoundProblem,
    StatusProblem,
    UnauthorisedProblem,
    UnprocessableProblem,
)

__all__ = [
    "InvalidEpistemicFilterError",
    "EpistemicLinkInUseError",
    "InformationLinkNotFoundError",
    "EntityBatchForbiddenError",
    "EntityBatchRefusedError",
    "VerdictExistsError",
    "VerdictForbiddenError",
    "VerdictVisibilityWideningError",
    "AudiencePreconditionRequiredError",
    "InvalidAudienceRecipientError",
    "AccountSuspendedError",
    "CampaignAdminOptOutRequiresAdminError",
    "CampaignManagementForbiddenError",
    "CampaignNotEmptyError",
    "CampaignNotFoundError",
    "CampaignSlugConflictError",
    "InvalidInviteExpiryError",
    "InvalidInviteLibraryError",
    "InviteLibraryRequiredError",
    "InviteManagementForbiddenError",
    "InviteNotFoundError",
    "CharacterManagementForbiddenError",
    "CharacterNotFoundError",
    "EntityNotFoundError",
    "EntityPrototypeCycleError",
    "EntitySlugConflictError",
    "EntitySlugManagementForbiddenError",
    "EntitySlugNotFoundError",
    "EntityStatManagementForbiddenError",
    "ExportChangedError",
    "InvalidExportCursorError",
    "InvalidCharacterError",
    "InvalidGroupMemberError",
    "InvalidItemPrototypeError",
    "InvalidMergeError",
    "InvalidPrototypeError",
    "InformationAlreadyExistsError",
    "InformationManagementForbiddenError",
    "InformationNotFoundError",
    "InvalidSplitQuantityError",
    "InvalidSubscriberError",
    "InvalidStatGroupError",
    "InvalidProfilePictureError",
    "InvalidDiceError",
    "InvalidStatValueTypeError",
    "AuthorEntryForbiddenError",
    "InheritedEntryDeletionForbiddenError",
    "InvalidTokenError",
    "InvalidUserError",
    "InventoryItemParentsError",
    "ItemInstanceManagementForbiddenError",
    "ItemInstanceNotFoundError",
    "ItemInstanceSlugConflictError",
    "ItemInstanceSlugNotFoundError",
    "ItemNotFoundError",
    "ItemPrototypeInUseError",
    "LastOwnerError",
    "MembershipAlreadyExistsError",
    "MembershipManagementForbiddenError",
    "MembershipNotFoundError",
    "NicknameConflictError",
    "NotificationNotFoundError",
    "PayloadContentNotFoundError",
    "PayloadNotFoundError",
    "PlatformOperatorRoleRequiredError",
    "PlayerAlreadyExistsError",
    "PlayerNotFoundError",
    "NotARepositoryError",
    "PreconditionFailedError",
    "RepositoryHasNoCampaignsError",
    "RepositoryManagementForbiddenError",
    "RepositoryNotFoundError",
    "RepositoryStillGrantedError",
    "ProfilePictureNotFoundError",
    "SlugConflictError",
    "SubscriptionNotFoundError",
    "StackNeedsContainerError",
    "ItemNotYoursToGiveError",
    "BindingNotLiftableError",
    "CapacityExceededError",
    "ItemBoundError",
    "OverrideForbiddenError",
    "SelfServiceDisabledError",
    "NotAPackError",
    "PackListError",
    "InvalidPackOwnerError",
    "StatDefinitionNotFoundError",
    "StatGroupNotFoundError",
    "TenantAdminRequiredError",
    "TenantCreationForbiddenError",
    "TenantDeletionForbiddenError",
    "TooManyRequestsError",
    "TenantNotFoundError",
    "UserNotFoundError",
    "InvalidRepositoryCopyChoiceError",
    "RepositoryAlreadyCopiedError",
    "RepositoryCopyFormulaCycleError",
    "RepositoryCopyNeedsChoicesError",
    "RepositoryCopyNeedsGrantsError",
    "InvalidRepositoryUpdateError",
    "RepositoryNotCopiedError",
    "RepositoryNotIncludableError",
    "RepositoryNotPublicError",
    "RepositoryUpdateNeedsChoicesError",
    "PublicRepositoriesNotAvailableError",
    "TermsNotAcceptedError",
    "ReleaseLabelTakenError",
    "ReleaseCooldownError",
    "ReleaseHasBreakingChangesError",
    "EntityKindInUseError",
    "InvalidKindRequestError",
    "InventoryItemKindError",
    "RepositoryHasUnprovenKindsError",
    "ReleaseNotFoundError",
    "UpdateNeedsConfirmationError",
    "AuthorizationPendingError",
    "SlowDownError",
    "DeviceCodeExpiredError",
    "AccessDeniedError",
    "DeviceCodeNotFoundError",
    "PersonalTokenNotFoundError",
    "PersonalTokenForbiddenError",
    "InvalidTokenExpiryError",
    "TooManyTokensError",
]


class InvalidTokenError(UnauthorisedProblem):
    title = "Invalid or missing authentication token"


class TenantNotFoundError(NotFoundProblem):
    title = "Tenant not found"


class EntityNotFoundError(NotFoundProblem):
    title = "Entity not found"


class EntitySlugNotFoundError(NotFoundProblem):
    """GET .../entities/by-slug/{slug} - see ADR 0107. Non-enumerable, like
    ItemInstanceSlugNotFoundError: a slug in another tenant 404s the same.
    """

    title = "Entity not found"


class ClientIdUnavailableError(ConflictProblem):
    """A create that carried its own `id` (ADR 0222) named an id that cannot be used: it belongs
    to a row the caller cannot see, or to a row of another kind or another entry. The same
    answer for each, so it does not say which, and never names another tenant.
    """

    title = "Id not available"


class EntitySlugConflictError(ConflictProblem):
    """PUT .../entities/{id}/slug - another entity in this tenant already
    has the slug (UNIQUE(tenant_id, slug), ADR 0107). Pre-checked, rather
    than surfacing the constraint violation as a 500.
    """

    title = "Slug already in use"


class StackNeedsContainerError(ConflictProblem):
    """Setting a stack of more than one down - DELETE .../container on it, or
    deleting a container in no container that holds it - without `split`: a
    stack's count lives on its containment row (ADR 0041), so deleting the row
    would drop it. `split=true` sets it down as single items (ADR 0132); moving
    it into its owner keeps it a stack (ADR 0115).
    """

    title = "A stack needs a container"


class EntitySlugManagementForbiddenError(ForbiddenProblem):
    """Self-or-managed authorization failed for setting or clearing an
    entity's slug - see ADR 0107, which reuses ADR 0038's tier. 403, not
    404: the caller can already read the entity.
    """

    title = "Not authorized to manage this entity's slug"


class CampaignNotFoundError(NotFoundProblem):
    title = "Campaign not found"


class ItemNotFoundError(NotFoundProblem):
    title = "Item not found"


class ItemInstanceNotFoundError(NotFoundProblem):
    title = "Item instance not found"


class PayloadNotFoundError(NotFoundProblem):
    title = "Payload not found"


class PayloadContentNotFoundError(NotFoundProblem):
    title = "Payload has no binary content"


class PlayerNotFoundError(NotFoundProblem):
    title = "Player not found"


class UserNotFoundError(NotFoundProblem):
    """GET /users/by-email/{email}, GET /users/by-nickname/{nickname} - no
    user has that exact value. See ADR 0055.
    """

    title = "User not found"


class NotificationNotFoundError(NotFoundProblem):
    """POST /me/notifications/{id}/read - no such notification, or one that
    exists but isn't the caller's own - collapsed indistinguishably, same
    non-enumerable shape every other not-found condition in this codebase
    already uses. See ADR 0058.
    """

    title = "Notification not found"


class CharacterNotFoundError(NotFoundProblem):
    """Also covers "this is a being with no character row" - the same
    non-enumerable collapsing every other not-found condition in this
    codebase already does (ADR 0031/RFC 0004).
    """

    title = "Character not found"


class ItemPrototypeInUseError(ConflictProblem):
    """DELETE /items/{id} guard - see ADR 0032/RFC 0005: deleting a base
    item that some instance still directly prototypes would otherwise
    silently strip that instance's inherited stats via ADR 0018's blanket
    cascade.
    """

    title = "Item is still in use as a prototype"


class InvalidProfilePictureError(UnprocessableProblem):
    """PUT .../picture - the uploaded content-type isn't in the allow-list
    (image/png, image/jpeg, image/webp, image/gif), or the body exceeds
    `Settings.profile_picture_max_bytes`. See ADR 0056.
    """

    title = "Invalid profile picture"


class InvalidPictureError(UnprocessableProblem):
    """POST .../information/{id}/payloads and PUT .../entities/{id}/picture - the uploaded
    content-type isn't in the allow-list (image/png, image/jpeg, image/webp, image/gif), or the
    body exceeds `Settings.picture_max_bytes`. See ADR 0237.
    """

    title = "Invalid picture"


class PayloadNotRemovableError(ConflictProblem):
    """DELETE .../payloads/{id} on a payload that isn't a picture (ADR 0237): a description is
    edited, not removed, and numbers and documents are not authored through the API yet.
    """

    title = "Only picture payloads can be removed"


class MainPictureThroughEntityError(ConflictProblem):
    """POST .../information/{id}/payloads to the entry's `main_picture` (ADR 0237): that
    information holds exactly one picture, written by PUT .../entities/{id}/picture.
    """

    title = "The main picture is set through the entry"


class InformationOrderListError(ConflictProblem):
    """PUT .../entities/{id}/information/order whose list is not exactly the information the
    caller can see on the entry: one missing, one unknown, or one named twice (ADR 0237).
    The client refetches and tries again.
    """

    title = "The list is not the entry's information"


class InvalidItemPrototypeError(UnprocessableProblem):
    """POST /item-instances - prototype_id doesn't resolve to an entity with
    a matching Item row. See ADR 0032/RFC 0005 and ADR 0019's own
    real-but-unenforced invariant this endpoint now enforces at creation
    time.
    """

    title = "Prototype id is not a base item"


class InvalidPrototypeError(UnprocessableProblem):
    """PUT /items/{id}/prototypes - a given prototype_ids entry doesn't
    resolve to an existing entity in this tenant. See ADR 0072. Deliberately
    not InvalidItemPrototypeError - that one requires resolving to a base
    Item specifically (ItemInstanceCreate's own invariant); a catalog item's
    own prototypes are a generic entity_prototype edge (ADR 0015), with no
    such restriction, matching POST /items's own existing (unvalidated)
    prototype_ids handling.
    """

    title = "Prototype id does not reference an existing entity in this tenant"


class EntityPrototypeCycleError(UnprocessableProblem):
    """PUT /items/{id}/prototypes - the given prototype set would create an
    inheritance cycle, direct (entity_id naming itself) or transitive
    (entity_prototype's own BEFORE INSERT trigger, ADR 0015). See ADR 0072.
    """

    title = "Prototype set would create an inheritance cycle"


class InventoryItemParentsError(ConflictProblem):
    """PUT /entities/{id}/parents - the entry is an inventory item (item_instance), whose one
    parent changes through PATCH /item-instances/{id} (ADR 0192). See ADR 0216.
    """

    title = "An inventory item's parent is changed through its own route"


class InvalidSplitQuantityError(UnprocessableProblem):
    """POST /item-instances/{id}/split - see ADR 0041. Either the source has
    no Containment row at all (nothing to split from), or the requested
    quantity isn't strictly less than the source's current stack size -
    splitting off "all of it" is a container/owner reassignment of the
    whole stack, not a split.
    """

    title = "Invalid split quantity"


class ItemInstanceSlugConflictError(ConflictProblem):
    """POST /item-instances - the given slug is already used by another
    entity in this tenant (entity_slug's UNIQUE(tenant_id, slug), ADR 0107;
    item instances only, before that, ADR 0043). Pre-checked explicitly, matching
    MembershipAlreadyExistsError/PlayerAlreadyExistsError/SlugConflictError's
    own established precedent, rather than letting the constraint violation
    surface as a bare 500.
    """

    title = "Item instance slug already in use"


class ItemInstanceSlugNotFoundError(NotFoundProblem):
    """GET .../item-instances/by-slug/{slug} - see ADR 0043. Non-enumerable,
    same as ItemInstanceNotFoundError: "no such slug in this tenant" and
    "the slug exists in a different tenant" both 404 identically.
    """

    title = "Item instance not found"


class InvalidMergeError(UnprocessableProblem):
    """POST /item-instances/{id}/merge - see ADR 0044. Covers every guard
    that route enforces with one type (merging into itself, either side
    missing a Containment row, the two sides having different containers,
    the two sides having different current owners) - which guard failed is
    a detail-string distinction, matching InvalidSplitQuantityError's own
    precedent of one type per route rather than one per specific reason.
    """

    title = "Invalid merge"


class ItemInstanceManagementForbiddenError(ForbiddenProblem):
    """Self-or-managed authorization failed - see ADR 0032/RFC 0005. The
    caller already passed get_tenant_context (a real, non-enumerable 404
    boundary), so this is deliberately 403, not 404: they can already read
    this instance, they just lack a specific write permission over it.
    """

    title = "Not authorized to manage this item instance"


class ItemNotYoursToGiveError(ForbiddenProblem):
    """The caller holds this item but doesn't control its owner (ADR 0124):
    they may move it, but only its owner or a GM may give it away or
    destroy it. Its own type, so a client can say so in its own words."""

    title = "Not yours to give away"


class CampaignNotEmptyError(ConflictProblem):
    """DELETE /campaigns/{id} guard - see ADR 0034/RFC 0006: deleting a
    campaign that still has a Player or CampaignGm row needs an explicit
    ?force=true, or the existing ON DELETE CASCADE chain would silently
    take the whole roster down with it.
    """

    title = "Campaign still has players or GMs"


class CampaignManagementForbiddenError(ForbiddenProblem):
    """can_manage_campaign (ADR 0032) failed - see ADR 0034/RFC 0006. The
    caller already passed get_campaign_context (a real, non-enumerable 404
    boundary via can_access_campaign), so this is deliberately 403, not
    404: they can already read the campaign, they just lack a specific
    management permission over it.
    """

    title = "Not authorized to manage this campaign"


class CampaignAdminOptOutRequiresAdminError(UnprocessableProblem):
    """PUT .../admin-opt-out - see ADR 0034/RFC 0006: opting out of a
    tenant-admin bypass the caller doesn't currently hold (no tenant-wide
    OWNER/ORGA Membership) is meaningless, not merely redundant - 422, not
    a silent no-op.
    """

    title = "Opting out requires holding tenant-wide OWNER or ORGA"


class StatGroupNotFoundError(NotFoundProblem):
    title = "Stat group not found"


class StatDefinitionNotFoundError(NotFoundProblem):
    title = "Stat definition not found"


class StatGroupNameTakenError(ConflictProblem):
    """PATCH /stat-groups/{id} - another group of the tenant already has the
    name (UNIQUE(tenant_id, name), ADR 0278)."""

    title = "A stat group with this name already exists"


class StatDefinitionNameTakenError(ConflictProblem):
    """PATCH /stat-definitions/{id} - another definition of the tenant already has the
    name (UNIQUE(tenant_id, name), ADR 0390)."""

    title = "A stat with this name already exists"


class StatDefinitionFieldImmutableError(UnprocessableProblem):
    """PATCH /stat-definitions/{id} - the body carries `value_type` or `stat_group_id`, which a
    stat cannot change once made (ADR 0443; it used to answer 200 and change nothing)."""

    title = "That field of a stat cannot be changed"


class StatNameReservedError(ConflictProblem):
    """PATCH of the value `none` of a `binding` stat - renaming it would change what the API does
    (ADR 0390, ADR 0449: reserved by role, no longer a stat by its name)."""

    title = "The API writes this value"


class InvalidStatHintError(UnprocessableProblem):
    """POST/PATCH /stat-definitions - a hint is not a stat definition of this
    tenant, is the definition itself, or (a minimum or maximum) is not a
    number (ADR 0279)."""

    title = "That stat cannot be used as a hint here"


class InvalidDiceError(UnprocessableProblem):
    """A dice value that is not one: a notation that does not read, or a count, a number of sides or
    a drop outside the limits; the detail names the part that failed (RFC 0056, ADR 0462). Also a
    unit on a dice stat."""

    title = "That is not a dice value"


class InvalidStatScaleError(UnprocessableProblem):
    """POST/PATCH /stat-definitions - a bound on a stat that is not an int or float, or a minimum
    above the maximum (ADR 0403). Also a value written outside the scale of its stat."""

    title = "That is outside the scale of this stat"


class StatScaleBreaksValuesError(ConflictProblem):
    """PATCH /stat-definitions/{id} - a bound that existing own values would break (ADR 0403)."""

    title = "Existing values lie outside that scale"


class InvalidSocialWebError(UnprocessableProblem):
    """A SocialWeb the rules of ADR 0406 refuse: too many entries, an end that is a relationship,
    a bad position or a view that names an entry."""

    title = "That is not a valid social web"


class InvalidRelationshipTypeStatError(UnprocessableProblem):
    """PATCH /tenants/{id} - a relationship-type stat is not a stat definition of this tenant, or
    is of the wrong type: a bool for directed, text for the two verbs (ADR 0400)."""

    title = "That stat cannot say this about a relationship type"


class InvalidSheetSettingError(UnprocessableProblem):
    """PATCH /tenants/{id} - the weapon stat group is not a stat group of this
    tenant (ADR 0281)."""

    title = "That is not a valid sheet setting"


class InvalidStatOrderError(UnprocessableProblem):
    """PUT .../order - the ids are not exactly the rows being ordered, each
    once (ADR 0278)."""

    title = "The order must list every row exactly once"


class EntityStatNotFoundError(NotFoundProblem):
    """GET .../entities/{id}/stats/{stat_definition_id}/explanation - the
    entity has no value for that stat, stored, inherited or computed (ADR
    0276)."""

    title = "This entity has no value for that stat"


class InvalidStatGroupError(UnprocessableProblem):
    """POST /stat-definitions - stat_group_id doesn't resolve to a stat
    group in this tenant. See ADR 0037/RFC 0008; mirrors
    InvalidItemPrototypeError's own "body references something that isn't
    there" shape.
    """

    title = "Stat group id is not valid"


class InvalidComputedStatError(UnprocessableProblem):
    """PUT/preview .../computed-stats/{id} - the formula doesn't fit its
    stats: an input that isn't a stat definition in this tenant, a stat
    reading itself, operand or target types the kind doesn't support, an
    int target without rounding, or text/enum results that are missing or
    not allowed (ADR 0104).
    """

    title = "Invalid formula"


class FormulaChainTooDeepError(UnprocessableProblem):
    """PUT/preview .../computed-stats/{id} - the formula would make a chain of more than 200
    formulas, one reading the next (ADR 0443); `detail` names the length."""

    title = "Formula chain too deep"


class ComputedStatCycleError(UnprocessableProblem):
    """PUT/preview .../computed-stats/{id} - the formula would close a
    cycle in the tenant's formula dependencies (ADR 0104: checked at the
    stat-definition level, across every entity). `detail` names the path.
    """

    title = "Formula would depend on itself"


class ComputedStatConflictError(ConflictProblem):
    """An entity can hold a formula or a direct value for a stat, not both
    (ADR 0104) - setting either while the other exists. Clear the other
    one first.
    """

    title = "This stat already has a value of the other kind on this entity"


class ComputedStatNotFoundError(NotFoundProblem):
    """DELETE .../entities/{id}/computed-stats/{stat_definition_id} - the
    entity holds no formula of its own for that stat (ADR 0104).
    """

    title = "Formula not found"


class InvalidStatValueError(UnprocessableProblem):
    """PUT .../entities/{id}/stats/{stat_definition_id} on an `enum` stat
    with a string that isn't one of its allowed values (ADR 0103).
    """

    title = "Value is not allowed for this stat"


class InvalidStatEnumValuesError(UnprocessableProblem):
    """POST /stat-definitions or .../enum-values - enum_values given for a
    non-enum stat, missing or empty for an enum one, or containing
    duplicates; or an enum value added to a non-enum definition (ADR 0103).
    """

    title = "Invalid enum values for this stat definition"


class StatEnumValueAlreadyExistsError(ConflictProblem):
    """POST .../stat-definitions/{id}/enum-values - the value is already
    allowed (UNIQUE(stat_definition_id, value), ADR 0103).
    """

    title = "This value is already allowed for this stat"


class StatEnumOrderReadByFormulaError(ConflictProblem):
    """PATCH .../enum-values/{id} moving a value (`sort_order`), or DELETE removing one, while a
    formula reads the enum as a number: an enum counts as the `sort_order` of the value it holds,
    so a change of order or a removal would change what those formulas say (ADR 0444). The
    detail names the formulas.
    """

    title = "A formula reads this enum as a number"


class StatEnumValueInUseError(ConflictProblem):
    """DELETE .../enum-values/{id} while an entity directly holds that
    value - removing it would leave stored values outside the allowed set
    (ADR 0103).
    """

    title = "This value is still in use"


class StatDefinitionInUseError(ConflictProblem):
    """DELETE /stat-definitions/{id} while a value, a formula or a formula
    that reads it uses it - deleting it would take those with it (ADR 0167).
    """

    title = "This stat definition is still in use"


class StatGroupInUseError(ConflictProblem):
    """DELETE /stat-groups/{id} while it holds a stat definition or an
    entity has acquired it - deleting it would take those with it (ADR 0167).
    """

    title = "This stat group is still in use"


class StatEnumValueNotFoundError(NotFoundProblem):
    """DELETE .../stat-definitions/{id}/enum-values/{id} - no such value on
    that definition in this tenant (ADR 0103).
    """

    title = "Enum value not found"


class InvalidStatValueTypeError(UnprocessableProblem):
    """PUT .../entities/{id}/stats/{stat_definition_id} - the request body's
    value isn't shaped like the target stat_definition's declared
    value_type (int/text/float/bool/enum), or a tag route (ADR 0103) names
    a stat that isn't bool. entity_stat's own CHECK constraint
    (ADR 0014) only enforces "exactly one value_* column is set," not which
    one matches the definition - this is that missing application-level
    check, surfaced as a real 422 instead of an opaque DB error. See ADR
    0037/RFC 0008.
    """

    title = "Stat value does not match its definition's value type"


class EntityStatManagementForbiddenError(ForbiddenProblem):
    """Self-or-managed authorization failed for an entity_stat write - see
    ADR 0037/RFC 0008. Mirrors ItemInstanceManagementForbiddenError's own
    404-vs-403 reasoning: the caller already knows this entity exists (it
    passed get_entity_or_404), they just lack a specific write permission
    over its stats.
    """

    title = "Not authorized to manage this entity's stats"


class PreconditionFailedError(StatusProblem):
    """If-Match didn't match the resource's current ETag - see ADR
    0032/RFC 0005. fastapi_problem has no named 412 convenience base
    (only the 7 status codes its own StatusProblem subclasses cover), so
    this subclasses the generic StatusProblem directly, the same way its
    own named bases are themselves built on it.
    """

    status = 412
    title = "Precondition failed"


class ProfilePictureNotFoundError(NotFoundProblem):
    """GET .../picture - no picture was uploaded, and for a user none was kept from the one-time
    Gravatar lookup either (ADR 0439). See ADR 0056.
    """

    title = "Profile picture not found"


class TenantCreationForbiddenError(ForbiddenProblem):
    """POST /tenants - the caller lacks the platform-level tenant-creator
    Authgear role (ADR 0033/RFC 0012). 403, not 404: there's no
    tenant-scoped existence to hide behind - POST /tenants is the one
    endpoint with nothing tenant-scoped to leak - the caller just lacks a
    specific, nameable platform privilege, the same 403-not-404 reasoning
    RFC 0005 already established for "can read, can't write."
    """

    title = "Missing the tenant-creator role"


class TenantAdminRequiredError(ForbiddenProblem):
    """A route for the people who run a library or a repository, an Owner or an Organizer,
    and the caller is a member who is neither: an Author (RFC 0040, ADR 0219). 403, not 404:
    they are a member, so they can already see the library exists, and they lack one nameable
    standing. A non-member never gets here, the membership check before it gives the usual 404.
    """

    title = "Only an Owner or an Organizer can do this"


class AuthorEntryForbiddenError(ForbiddenProblem):
    """An Author making or changing an entry that is not in their reach (RFC 0040, ADR 0219): in a
    library, anything but a catalog item. An Owner or an Organizer does it."""

    title = "An Author does not change this entry"


class InheritedEntryDeletionForbiddenError(ForbiddenProblem):
    """An Author deleting an entry that other entries inherit from (RFC 0040, ADR 0219): what
    they would lose is not theirs to lose, so an Owner or an Organizer deletes it. Nothing is
    deleted; the entry nobody inherits from is the Author's to delete.
    """

    title = "Only an Owner or an Organizer can delete an entry others inherit from"


class TenantDeletionForbiddenError(ForbiddenProblem):
    """DELETE /tenants/{id} - the caller is a member of the tenant but not
    one of its OWNERs (ADR 0184). Narrower than update_tenant's ORGA gate,
    like membership management (ADR 0036): deleting the world is not
    day-to-day administration. A caller without the platform tenant-creator
    role gets TenantCreationForbiddenError instead, before the tenant is
    looked at, and a non-member gets the same 404 as for any tenant.
    """

    title = "Only an owner can delete a tenant"


class PlatformOperatorRoleRequiredError(ForbiddenProblem):
    """/admin/* - the caller lacks the platform-level platform-operator
    Authgear role. See ADR 0057 - exact mirror of
    TenantCreationForbiddenError's own reasoning: a platform-wide
    capability, not tenant-scoped, so 403 not 404.
    """

    title = "Missing the platform-operator role"


class AccountSuspendedError(ForbiddenProblem):
    """Raised by dependencies.get_current_user, before anything else runs,
    for any request from a suspended account - see ADR 0057. 403, not 401:
    the token itself is genuinely valid, the account it names is simply
    blocked from acting.
    """

    title = "This account has been suspended"


class SlugConflictError(ConflictProblem):
    """An explicitly-given slug (POST /tenants or PATCH /tenants/{id}) is
    already taken by another tenant. No auto-suffix here, unlike an
    omitted slug on create - silently rewriting something the caller
    explicitly asked for would be the wrong failure mode for an explicit
    choice. See ADR 0033/RFC 0012.
    """

    title = "Slug already in use"


class LastOwnerError(ConflictProblem):
    """DELETE /me, PATCH/DELETE /tenants/{id}/memberships/{user_id} - see
    ADR 0036/RFC 0007. Every tenant needs at least one OWNER able to
    administer it; this is the one guard shared by all three routes that
    could otherwise leave a tenant with none - removing yourself, having
    someone else remove you, or having someone else demote you away from
    OWNER, when you're the sole one.
    """

    title = "Cannot remove the tenant's only OWNER"


class MembershipManagementForbiddenError(ForbiddenProblem):
    """POST/PATCH/DELETE /tenants/{id}/memberships[/{user_id}] - see ADR
    0036/RFC 0007. Deliberately narrower than CampaignManagementForbiddenError:
    membership management is OWNER-only, not ORGA - granting/revoking
    tenant-wide administrative access is more sensitive than day-to-day
    tenant administration. The caller already passed get_tenant_context (a
    real Membership row, so a real non-enumerable 404 boundary already
    cleared), so this is deliberately 403, not 404.
    """

    title = "Not authorized to manage memberships in this tenant"


class MembershipNotFoundError(NotFoundProblem):
    """PATCH/DELETE /tenants/{id}/memberships/{user_id} - the target user_id
    has no Membership row in this tenant. See ADR 0036/RFC 0007.
    """

    title = "Membership not found"


class MembershipAlreadyExistsError(ConflictProblem):
    """POST /tenants/{id}/memberships - user_id already has a Membership row
    in this tenant. Not named anywhere in RFC 0007's own text (which
    doesn't address a duplicate invite), but a real, easily-reachable case:
    without this, a second POST for the same user_id would otherwise hit
    the table's own composite-PK violation as a bare, unhandled 500. Points
    the caller at PATCH instead, which is the route that actually exists to
    change an existing member's role.
    """

    title = "This user already has a membership in this tenant"


class NicknameConflictError(ConflictProblem):
    """PATCH /me - the requested nickname is already taken by another user.
    See ADR 0054. Nicknames are globally unique, not tenant-scoped - the
    same "explicit choice, no silent auto-suffix" reasoning SlugConflictError
    already gives for an explicitly-requested tenant slug.
    """

    title = "Nickname already in use"


class PlayerAlreadyExistsError(ConflictProblem):
    """POST /tenants/{id}/campaigns/{id}/players - user_id already has a
    Player row in this campaign (player's own UniqueConstraint(campaign_id,
    user_id), ADR 0024). Same reasoning as MembershipAlreadyExistsError
    above - not named in RFC 0007's own text, added so a second join
    attempt gets a clean 409 instead of an unhandled 500.
    """

    title = "This user already has a player in this campaign"


class InvalidUserError(UnprocessableProblem):
    """POST /tenants/{id}/memberships, POST .../players, and
    PUT .../campaigns/{id}/gms/{user_id} - user_id doesn't resolve to an
    existing app_user row. Real, not hypothetical: RFC 0007's "invite by
    user_id, not email" design ("Invitation, honestly") means an
    owner/manager can only reference someone who has already signed in at
    least once - by-email/by-nickname lookup (ADR 0055) helps find that
    user_id, but doesn't remove the underlying constraint. Mirrors
    InvalidItemPrototypeError/InvalidStatGroupError's own "body references
    something that isn't there" shape.
    """

    title = "User id does not reference an existing user"


class CharacterManagementForbiddenError(ForbiddenProblem):
    """Self-or-managed authorization failed for a character write - see ADR
    0036/RFC 0007. Covers all three "managed" tiers (roster-link,
    any-one-current-campaign, every-campaign) with one error class, same as
    ItemInstanceManagementForbiddenError covers every item-instance write
    tier - which tier failed is a `detail`-string distinction, not a
    separate type. 403, not 404: the caller already passed
    get_tenant_or_404 (plus, for the two pre-existing read routes,
    get_tenant_context) - they already know this character exists, they
    just lack the specific write permission over it.
    """

    title = "Not authorized to manage this character"


class EntityBatchForbiddenError(ForbiddenProblem):
    """POST /entities/batch by someone who may not write the whole library (ADR 0578): standing
    that depends on each entry is what the routes for one entry check."""

    title = "Bulk writing needs the whole library"


class EntityBatchRefusedError(UnprocessableProblem):
    """POST /entities/batch with rows at fault: `refused` lists them, each with the answer its own
    route gives, and nothing was written (ADR 0578)."""

    title = "Rows of the request were refused"


class InformationAlreadyExistsError(ConflictProblem):
    """POST /tenants/{id}/entities/{id}/information, or PATCH
    .../information/{id} changing `type` - this entity already has an
    Information row of a *singleton* type (information_type.is_singleton,
    ADR 0101 - other types repeat freely). Pre-checked explicitly
    rather than relying on the constraint violation to surface, matching
    MembershipAlreadyExistsError/PlayerAlreadyExistsError's own established
    precedent (ADR 0036) for a real, easily-reachable duplicate-write case.
    See ADR 0038/RFC 0011.
    """

    title = "This entity already has information of this type"


class InformationOrderConflictError(ConflictProblem):
    """POST .../entities/{id}/information or PATCH .../information/{id}
    with an explicit `order` another row of the same entity already holds
    (ADR 0101: unique per entity, pre-checked under the entity's row lock).
    """

    title = "Another piece of information already has this position"


class PayloadKindNotEditableError(ConflictProblem):
    """PATCH .../payloads/{id} on a payload that isn't a description (ADR
    0101) - number/picture/document authoring is still RFC 0015 sub-slice
    4's open question.
    """

    title = "Only description payloads can be edited"


class InformationNotFoundError(NotFoundProblem):
    """GET/PUT/DELETE .../information[/{id}[/knowers/{id}]] - see ADR
    0038/RFC 0011. Also covers "exists, but the caller's
    information_visibility can't see it" - the same non-enumerable
    collapsing routers/payloads.py's GET .../content already does for the
    identical shape (an Information row is only as visible as its own
    is_public/knowledge state, not a separate authorization concern).
    """

    title = "Information not found"


class InformationManagementForbiddenError(ForbiddenProblem):
    """Self-or-managed authorization failed for authoring Information/
    Payload on an entity, or for granting/revoking a Knowledge row - see
    ADR 0038/RFC 0011. Mirrors EntityStatManagementForbiddenError's own
    404-vs-403 reasoning: the caller already knows the target entity/
    information exists, they just lack a specific write permission over
    it.
    """

    title = "Not authorized to manage this entity's information"


class InvalidCharacterError(UnprocessableProblem):
    """POST /groups, PUT .../groups/{id}/members/{character_entity_id},
    POST .../groups/{id}/members/bulk - the given id doesn't resolve to a
    real Character in this tenant. Mirrors InvalidUserError/
    InvalidItemPrototypeError's own "body references something that isn't
    there" shape - without this, GroupMember.character_entity_id's own FK
    to character.entity_id would otherwise surface as a bare 500. See ADR
    0064.
    """

    title = "Character id does not reference an existing character"


class InvalidGroupMemberError(UnprocessableProblem):
    """PUT .../groups/{group_entity_id}/members/{character_entity_id} and
    its bulk/create-time equivalents - character_entity_id equals
    group_entity_id. Pre-checked rather than left to surface as a raw
    group_member_no_self_loop CHECK violation - a real, reachable case
    since nothing stops an entity from independently acquiring both a
    group role and a Character row (RFC 0001). See ADR 0064.
    """

    title = "An entity cannot be a member of its own group"


class InviteNotFoundError(NotFoundProblem):
    """GET /invites/{token} and POST /invites/{token}/redeem - see ADR 0092.
    One class, one fixed `detail`, for *every* reason a link can fail: an
    unknown, expired, revoked or exhausted token must be indistinguishable
    to whoever is holding it, or the difference tells an attacker a token
    was once real. Never carries the token.
    """

    title = "Invite link not valid"


class InvalidInviteExpiryError(UnprocessableProblem):
    """POST .../invites - `expires_at` must be in the future and no more
    than 30 days out (ADR 0092: a link always ends, and not too far off).
    """

    title = "Invalid invite expiry"


class InviteManagementForbiddenError(ForbiddenProblem):
    """Making, listing or revoking the invite links of a library or repository (ADR 0220) is an
    Owner's alone: adding a person or a grant already is. 403, not 404: the caller is a member.
    """

    title = "Only an Owner can make invite links"


class InviteLibraryRequiredError(UnprocessableProblem):
    """Redeeming a library-access link needs the library to share the repository with, in the
    request body (ADR 0220) - never in the path with the token."""

    title = "Say which library to share with"


class InvalidInviteLibraryError(UnprocessableProblem):
    """The library given for a library-access link is not one the caller owns. The same answer
    for one that does not exist, so it tells no one which libraries are there (ADR 0220)."""

    title = "Not a library you own"


class TooManyRequestsError(StatusProblem):
    """The in-process rate-limit backstop on the public invite-link routes
    (ADR 0092). Carries `Retry-After`. fastapi_problem has no named 429
    base, so this subclasses StatusProblem directly, the way
    PreconditionFailedError does for 412.
    """

    status = 429
    title = "Too many requests"


class RepositoryHasNoCampaignsError(ConflictProblem):
    """POST .../campaigns on a repository tenant - ADR 0118. A repository
    is a reusable setting nobody plays in; a trigger on `campaign` refuses
    the row too, this just answers first and plainly."""

    title = "A repository holds no campaigns"


class NotARepositoryError(ConflictProblem):
    """A repository-only action (publishing, granting access) on a play
    tenant - ADR 0118."""

    title = "This tenant isn't a repository"


class RepositoryManagementForbiddenError(ForbiddenProblem):
    """Publishing a repository or granting access to it takes the
    repository tenant's OWNER role; removing a grant from the subscribing
    side takes that tenant's OWNER role - ADR 0118."""

    title = "Only a tenant's owners can do this"


class RepositoryNotFoundError(NotFoundProblem):
    """A repository this tenant holds no grant for, or one that isn't
    published - ADR 0118. Both answer the same, so a draft's existence
    doesn't leak."""

    title = "Repository not found"


class SubscriptionNotFoundError(NotFoundProblem):
    """Removing a grant that doesn't exist - ADR 0118."""

    title = "No such grant"


class InvalidSubscriberError(UnprocessableProblem):
    """Granting a repository to itself - ADR 0118."""

    title = "A repository can't be granted to itself"


class RepositoryStillGrantedError(ConflictProblem):
    """DELETE /tenants/{id} on a repository that other tenants still hold a
    grant on (ADR 0184): deleting it would cut them off from its updates
    without anyone having chosen that. Revoke the grants (or delete the
    tenants that hold them) first.
    """

    title = "Other tenants still hold this repository"


class RepositoryAlreadyCopiedError(ConflictProblem):
    """A second copy of a repository - ADR 0119. Later changes come in as
    updates (ADR 0121), not as another copy."""

    title = "This repository has already been copied"


class RepositoryCopyNeedsChoicesError(ConflictProblem):
    """A copy would collide with names or slugs already in use - ADR 0119.
    Carries `collisions`, each with the choices it allows; send one
    `resolution` per collision."""

    title = "Some names are already in use here"


class RepositoryCopyNeedsGrantsError(ConflictProblem):
    """A copy needs a repository this tenant holds no grant for, or one
    that isn't published - ADR 0120. Carries `missing`."""

    title = "This copy needs access to more repositories"


class InvalidRepositoryCopyChoiceError(UnprocessableProblem):
    """A collision choice that can't work: a rename onto a name that's
    taken, a merge across value types, a malformed slug - ADR 0119."""

    title = "That choice can't be applied"


class RepositoryCopyFormulaCycleError(ConflictProblem):
    """A copy whose merged stats would make formulas depend on each other
    in a loop - ADR 0119. Nothing is copied."""

    title = "The copy would make formulas loop"


class RepositoryNotCopiedError(ConflictProblem):
    """Checking or applying updates for a repository this tenant hasn't
    copied - ADR 0121. Copy it first."""

    title = "This repository hasn't been copied here"


class RepositoryNotPublicError(ConflictProblem):
    """Leaving a repository off Discover when it is not public (`PATCH .../profile` with `listed:
    false`) - ADR 0432, RFC 0051 H2. Only a public repository is listed or not; a private one is
    on no listing, so there is nothing to leave it off."""

    title = "This repository is not public"


class RepositoryNotIncludableError(ConflictProblem):
    """Including a repository in another's release when the user is not an Owner of it and its
    terms do not allow it - ADR 0431, RFC 0051. Carries `repositories`: each one that cannot be
    included, by id and name. One Owner's content is not published by another without a yes."""

    title = "This repository cannot be included"


class RepositoryNotShowableError(ConflictProblem):
    """Keeping a repository separate and visible (`inclusion = show`) when its terms forbid it and
    the user is not an Owner of it - ADR 0434, RFC 0051 H3. Carries `repositories`: each one that
    cannot be shown, by id and name. Only a protected repository can say no: a repository anyone
    can copy cannot forbid show."""

    title = "This repository cannot be kept separate and visible"


class RepositoryProtectedError(ConflictProblem):
    """Copying, or planning the copy of, a protected repository on its own - ADR 0434, RFC 0051
    H3. A protected repository comes with the public repositories built on it and is copied as a
    step of one of them, never alone."""

    title = "This repository is protected"


class RepositoryNotHidableError(ConflictProblem):
    """Keeping a repository separate and hidden (`inclusion = hide`) when its terms forbid it and
    the user is not an Owner of it - ADR 0437, RFC 0051 H4. Carries `repositories`: each one that
    cannot be hidden, by id and name. Only a protected repository can say no."""

    title = "This repository cannot be kept separate and hidden"


class RepositoryNotProtectedError(ConflictProblem):
    """Saying a repository may not be shown (`terms.may_be_shown: false`) while it is not
    protected - ADR 0434, RFC 0051 H3. Only a protected repository can stay hidden: a private one
    is read by invitation and a public one by anybody."""

    title = "This repository is not protected"


class RepositoryAlreadyProtectedError(ConflictProblem):
    """Making a protected repository protected - ADR 0434."""

    title = "This repository is already protected"


class RepositoryUpdateNeedsChoicesError(ConflictProblem):
    """Applying an update where this tenant changed a field too, without
    saying whether to keep its own value or take the repository's - ADR
    0121. Carries `conflicts`: name each in `keep_local` or
    `take_upstream`."""

    title = "Some changes conflict with your own edits"


class ReleaseLabelTakenError(ConflictProblem):
    """Publishing, or relabelling, a release with a label the repository has used
    already, whatever its case - ADR 0207."""

    title = "That release label is taken"


class ReleaseNotRetainedError(ConflictProblem):
    """`PUT .../releases/{release_id}/current` - the release exists but its content is no longer
    kept (a private repository's releases never had a document, an old one of a public
    repository was pruned), so it cannot be made current again - ADR 0288."""

    title = "That release's content is no longer kept"


class PublicRepositoryHasNoReleaseError(ConflictProblem):
    """Reading a public repository that has no release to read: it was made public without one,
    or its current release has no document. A repository cannot be public without a release (RFC
    0037 section 6), so this is a repository in a state nothing should leave it in - ADR 0286."""

    title = "This public repository has no release to read"


class ReleaseHasBreakingChangesError(ConflictProblem):
    """Publishing a release that holds changes the update engine cannot carry to a library that
    already copied the repository, without `acknowledge_breaking` - ADR 0208, RFC 0037 §3.
    Carries `breaking_rows`: each row, with the reason it breaks, in words.
    Carries `inclusion_changes` too when a repository it is built on is carried differently from
    the way the last public release carried it (ADR 0431)."""

    title = "This release would break things"


class UpdateNeedsConfirmationError(ConflictProblem):
    """Applying an update to a row a release since the library last updated called breaking,
    without `confirm` - ADR 0208. Carries `unconfirmed`: each such row and why."""

    title = "Some changes are marked breaking"


class ReleaseCooldownError(StatusProblem):
    """Publishing a release of a public repository inside the interval after its newest release
    (`release_cooldown_seconds`) - ADR 0301, RFC 0038 section 6. `429` with `Retry-After`; carries
    `allowed_at`, the time the next release is possible, and `interval_seconds`, the interval.
    fastapi_problem has no named 429 base, so this subclasses StatusProblem directly, as
    TooManyRequestsError does."""

    status = 429
    title = "This repository released a moment ago"


class ReleaseNotFoundError(NotFoundProblem):
    """Editing a release the repository has not made - ADR 0207."""

    title = "Release not found"


class InvalidRepositoryUpdateError(UnprocessableProblem):
    """An update action for a row that has nothing of that kind to do -
    ADR 0121."""

    title = "That update can't be applied"


class CapacityExceededError(ConflictProblem):
    """A move would make a container's or a being's load grow past its
    `carry_capacity` or `containment_capacity`, or put something larger than
    its `max_item_size` into it - ADR 0128. Carries `container`, `stat`,
    `limit`, and `load`; `detail` says the same in words."""

    title = "Too much to fit"


class OverrideForbiddenError(ForbiddenProblem):
    """`override: true` or `lift_binding: true` from someone who isn't the
    item's GM - ADR 0128, 0129: moving past capacity or binding, and lifting
    a binding, are a GM's call alone."""

    title = "Only a GM can do that"


class SelfServiceDisabledError(ForbiddenProblem):
    """A player making an item instance for their own character while every
    seat of theirs that plays it has self-service switched off, by the
    campaign or by their own override - RFC 0034, ADR 0186."""

    title = "Self-service is switched off"


class NotAPackError(UnprocessableProblem):
    """POST /item-instances/from-pack - `pack_id` isn't an item of the
    tenant, or its public description holds no contents list - ADR 0149."""

    title = "Not a pack"


class PackListError(UnprocessableProblem):
    """POST /item-instances/from-pack - a pack's contents list can't be
    handed out as it is: a line without a link, a slug that isn't an item of
    the tenant, a quantity or a count over its limit - ADR 0149. Carries
    `lines`, one entry for each thing wrong; nothing was created."""

    title = "The pack's list can't be handed out"


class InvalidPackOwnerError(UnprocessableProblem):
    """POST /item-instances/from-pack - `owner_entity_id` is neither a being
    nor a group (an entity named by `group_member` rows) - ADR 0149."""

    title = "A pack goes to a being or a group"


class ItemBoundError(ConflictProblem):
    """A write would change a bound item's owner, or take a bound thing out
    of what binds it - ADR 0129. Carries `item`, `binding`, and `owner`;
    `detail` says the same in words."""

    title = "Bound to its owner"


class BindingNotLiftableError(UnprocessableProblem):
    """`lift_binding: true` where `binding` can't be set to `none`: the
    tenant's `binding` has no such value, or the item holds its own formula
    for it - ADR 0129."""

    title = "That binding can't be lifted"


class PublicRepositoriesNotAvailableError(UnprocessableProblem):
    """Setting a repository's visibility to `public` - ADR 0213, RFC 0038 section 1. Refused while
    PUBLIC_REPOSITORIES_ENABLED is off (ADR 0290), so that nothing can be made public before the
    deployment accepts public repositories."""

    title = "Public repositories are not available yet"


class TermsNotAcceptedError(UnprocessableProblem):
    """PUT /tenants/{id}/public without `accept_terms: true` - ADR 0299, RFC 0038 section 6. The
    Owner agrees to the terms line before a repository goes public: that they have the right to
    publish it, and that publishing cannot be recalled."""

    title = "Agree to the terms to make it public"


class EntityKindInUseError(ConflictProblem):
    """DELETE /entities/{id}/kinds/{kind} and DELETE /entities/{id} - the entry is a character,
    which hangs off its being (its key would cascade away: demote it first), or belongs to a
    campaign. See ADR 0217."""

    title = "Another part of the entry depends on this"


class InventoryItemKindError(ConflictProblem):
    """PUT /entities/{id}/kinds/item and DELETE /entities/{id} - the entry is an inventory item
    (item_instance), which is made from a catalog item, deleted with its own route and never
    takes the kind `item`. See ADR 0217."""

    title = "An inventory item is changed through its own routes"


class RepositoryHasUnprovenKindsError(ConflictProblem):
    """PUT .../published - an entry has a kind that no content table of the copy registry
    belongs to (ADR 0558; ADR 0217 before it). Carries `entries`: each entry, with its kinds."""

    title = "Some entries have a combination of kinds that cannot be published yet"


class InvalidKindRequestError(UnprocessableProblem):
    """PUT /entities/{id}/kinds/{kind} - a column the kind does not have (ADR 0217)."""

    title = "That column does not belong to this kind"


class ExportChangedError(ConflictProblem):
    """GET .../entities/export with a cursor from an export that has since changed: the
    repository was written to, or what the caller may read moved, between two pages. The pages
    already read no longer fit together; the caller starts again from the first (ADR 0262).
    """

    title = "The export changed while it was being read"


class InvalidExportCursorError(UnprocessableProblem):
    """GET .../entities/export with a cursor that this API did not give out (ADR 0262)."""

    title = "Invalid export cursor"


class AuthorizationPendingError(BadRequestProblem):
    """POST /device-codes/token - the user has not approved yet; keep polling (ADR 0268, the
    RFC 8628 `authorization_pending`). The `type` of the problem is what a client reads.
    """

    title = "Authorization pending"


class SlowDownError(BadRequestProblem):
    """POST /device-codes/token - polled faster than `interval` (RFC 8628 `slow_down`)."""

    title = "Slow down"


class DeviceCodeExpiredError(BadRequestProblem):
    """POST /device-codes/token - the code is unknown, used up or past its time (RFC 8628
    `expired_token`); one answer for all three, so a response says nothing about which.
    """

    title = "Device code expired"


class AccessDeniedError(BadRequestProblem):
    """POST /device-codes/token - the user denied the request (RFC 8628 `access_denied`)."""

    title = "Access denied"


class DeviceCodeNotFoundError(NotFoundProblem):
    """GET/POST /me/device-codes/{user_code}... - no pending request has this code."""

    title = "Device code not found"


class PersonalTokenNotFoundError(NotFoundProblem):
    title = "Personal access token not found"


class PersonalTokenForbiddenError(ForbiddenProblem):
    """A personal access token tried to manage personal access tokens (ADR 0268): only a
    signed-in session may approve, list or revoke them, so that a leaked token cannot make
    itself permanent.
    """

    title = "A personal access token cannot manage personal access tokens"


class InvalidTokenExpiryError(UnprocessableProblem):
    title = "Invalid token expiry"


class TooManyTokensError(ConflictProblem):
    title = "Too many personal access tokens"


class BuiltOnBehindError(ConflictProblem):
    """Publishing a release of a public repository while a repository it is built on has a
    release it has not taken (or cannot be read): a library copying it would get rows made
    against another state of that repository, which ADR 0120 drops and reports. Carries
    `repositories`: each one, with the release this repository took and the one it should take -
    ADR 0289, RFC 0037 section 6."""

    title = "A repository this one is built on has a newer release"


class BuiltOnNotPublicError(ConflictProblem):
    """Making a repository public while a repository it is built on is not public: a library
    copying it could not be granted that one by an Owner who never saw it. Carries
    `repositories`: each one that is not, and whether the caller owns it, so that they can be
    offered to make it public - ADR 0289, RFC 0037 section 6."""

    title = "A repository this one is built on is not public"


class RepositoryAlreadyPublicError(ConflictProblem):
    """Making a public repository public - ADR 0289."""

    title = "This repository is already public"


class RepositoryAlreadyPrivateError(ConflictProblem):
    """Making a private repository private - ADR 0289."""

    title = "This repository is already private"


class PublicRepositoriesBuiltOnItError(ConflictProblem):
    """Making a repository private while a public repository is built on it, which would leave a
    public stack no one can copy. Carries `repositories`: the public ones - ADR 0289, RFC 0038
    section 7."""

    title = "Public repositories are built on this one"


class PublicCopiesWouldBeCutOffError(ConflictProblem):
    """Making a repository private while libraries hold a grant they gave themselves by copying
    it, without `acknowledge_revokes`. Carries `libraries`: how many - ADR 0289."""

    title = "Libraries that copied this repository would lose their update path"


class PublicRepositorySummaryRequiredError(UnprocessableProblem):
    """Making a repository public without a summary: what a visitor reads of it in Discover and
    on its page - ADR 0290, RFC 0038 section 7."""

    title = "A public repository needs a summary"


class VisibilityHasItsOwnRouteError(UnprocessableProblem):
    """`PATCH .../profile` with a `visibility` other than the one the repository has: a flip
    makes a release, tells libraries and revokes grants, so it is `PUT` and `DELETE` on
    `.../public` - ADR 0290."""

    title = "Visibility is changed through its own route"


class PublicRepositoryCannotBeUnpublishedError(ConflictProblem):
    """Taking a public repository back to a draft: that would cut off every library reading it
    without the warning, the count and the revoke that going private has (ADR 0290). Make it
    private first."""

    title = "A public repository is made private, not unpublished"


class DiscoverTooDeepError(UnprocessableProblem):
    """Asking Discover for a page deeper than it goes: a hard maximum, so that the listing cannot
    be used to walk the whole directory in a few requests - ADR 0292, RFC 0038 section 4."""

    title = "That is too deep into the listing"


class ShowcaseInvalidError(UnprocessableProblem):
    """Featuring more entries than the showcase holds, an entry twice, or one that is not an
    entry of the repository - ADR 0293."""

    title = "That showcase cannot be kept"


class CampaignGmTitleInvalidError(UnprocessableProblem):
    """A GM's title that is not given with its plural, or is longer than the API keeps, or is not
    plain text - ADR 0294."""

    title = "That title for the GM cannot be kept"


class RepositoryEntryLimitError(UnprocessableProblem):
    """A write that would give a repository more entries than a repository can have
    (`Settings.repository_max_entries`) - ADR 0298, RFC 0038 section 6. Carries `quota`
    (`entries`), `limit`, `holds` and `adding`; `detail` says it in words. Nothing is written."""

    title = "A repository cannot hold more entries"


class RepositoryPictureTotalLimitError(UnprocessableProblem):
    """A picture that would take the pictures of a repository past the most a repository can
    hold (`Settings.repository_max_picture_bytes`) - ADR 0298. Carries `quota`
    (`picture_total`), `limit`, `holds` and `adding`, all in bytes."""

    title = "A repository cannot hold more pictures"


class RepositoryPictureTooLargeError(StatusProblem):
    """One picture larger than a picture in a repository can be
    (`Settings.repository_picture_max_bytes`) - ADR 0298. A `413`: the picture itself is the
    problem, not the repository's room. Carries `quota` (`picture_size`), `limit` and `size`, in
    bytes. fastapi_problem has no named 413 base, so this subclasses StatusProblem directly, as
    PreconditionFailedError does for 412."""

    status = 413
    title = "That picture is too large for a repository"


class RepositoryDelistedError(ConflictProblem):
    """Making a repository public while the platform's operators have it delisted: it would be
    public and listed nowhere, and closed to every library. Carries the reason in `detail` - ADR
    0303, RFC 0038 section 6. The Owner makes it public again after an operator lists it."""

    title = "This repository was taken off Discover"


class RepositoryDeprecatedError(ConflictProblem):
    """A new copy of a repository its Owner has retired (deprecated), or making a retired
    repository public: it keeps its updates for the libraries that hold it and goes to nobody
    else - ADR 0384, RFC 0038 section 7. `detail` names the Owner's message when there is one and
    the reader may read it. Bring it back first (`DELETE ./deprecation`)."""

    title = "This repository was retired"


class AudiencePreconditionRequiredError(StatusProblem):
    status = 428
    title = "Read the audience before changing it"


class InvalidAudienceRecipientError(UnprocessableProblem):
    title = "An audience recipient is not available in this library"


class PayloadPreconditionRequiredError(StatusProblem):
    status = 428
    title = "Read the information before changing its payloads"


class PayloadOrderListError(ConflictProblem):
    title = "Include every payload exactly once"


class CalendarDefinitionInUseError(ConflictProblem):
    title = "This definition would invalidate recorded dates"


class PayloadReplayConflictError(ConflictProblem):
    title = "That payload id already holds different content"


class InvalidCalendarDateError(UnprocessableProblem):
    title = "That calendar date is not available"


class CalendarPeriodTakenError(ConflictProblem):
    """PUT /entities/{id}/kinds/calendar_period and POST /entities - the date already has its
    calendar period, which is one a date (ADR 0309, ADR 0560)."""

    title = "That date already has its calendar period"


class TooManySavedViewsError(UnprocessableProblem):
    title = "Too many saved views"


class SavedViewTooLargeError(UnprocessableProblem):
    title = "That saved view is too large"


class CalendarImportReviewRequiredError(ConflictProblem):
    title = "Review the calendar import before applying it"


class EventOrderForbiddenError(ForbiddenProblem):
    title = "Event order requires an Owner or Organizer using full Event visibility"


class EventOrderCycleError(ConflictProblem):
    title = "That relationship would contradict the recorded Event order"


class EventOrderPreconditionRequiredError(StatusProblem):
    status = 428
    title = "Read the Event relationships before changing them"


class ManuscriptMoveConflictError(ConflictProblem):
    title = "This manuscript move cannot be applied"


class ManuscriptMovePreconditionRequiredError(StatusProblem):
    status = 428
    title = "Read the entry and both outlines before moving it"


class InvalidDateError(UnprocessableProblem):
    """A date a list is asked to be looked at through that the rules of ADR 0372 refuse: no
    calendar or year, a day without its month, a coordinate that is not one, or a date with the
    tree of roots (ADR 0376)."""

    title = "That is not a date we can look through"


class InvalidMapError(UnprocessableProblem):
    """A map document or placement the validator refuses, or a limit of ADR 0337: the detail
    says which (ADR 0338)."""

    title = "That is not a valid map document"


class InvalidConnectionError(UnprocessableProblem):
    """A connection the rules of ADR 0363 refuse: equal ends, a repeated spoke, a limit."""

    title = "That is not a valid connection"


class InvalidRelationshipError(UnprocessableProblem):
    """A relationship the rules of ADR 0399 refuse: equal ends, an end that is one, a limit."""

    title = "That is not a valid relationship"


class InvalidDistanceError(UnprocessableProblem):
    """A question about a distance the rules of ADR 0367 cannot answer: no stat to measure in, one
    that is not a number, or two Maps that both hold both places."""

    title = "That is not a distance we can read"


class InvalidFrameError(UnprocessableProblem):
    """A frame or a membership the rules of ADR 0369 refuse: an axis that is not one, a target that
    is not a frame on it, a loop, a chain too long, a limit."""

    title = "That is not a valid frame"


class MapSystemConflictError(ConflictProblem):
    """A change to a Map's system that would move every place drawn on the old cells (ADR 0354)."""

    title = "That change would move every place drawn on the old cells"


class MapPreconditionRequiredError(StatusProblem):
    status = 428
    title = "Read the Map before changing it"


class PlayerRelationshipForbiddenError(ForbiddenProblem):
    """POST /relationships by a player - it may not be public: what a player makes is for the
    being and the GMs (ADR 0425)."""

    title = "A relationship you make is for your being and the GMs"


class RelationshipReadAsForbiddenError(ForbiddenProblem):
    """GET /relationships?as_seen_by= - a player asked for a being not their own (ADR 0405)."""

    title = "You may read what a being of yours may read, not what another being may"


class LocationAuthoringForbiddenError(ForbiddenProblem):
    title = "Locations are edited by Authors, GMs and full-visibility Owners or Organizers"


class LocationTreeError(UnprocessableProblem):
    """One generic text for a cycle, a self reference and a chain too deep: it names no row
    (ADR 0330)."""

    title = "A Location cannot be part of itself, however indirectly, or nest that deeply"


class SystemNotFoundError(NotFoundProblem):
    """.../systems/{id} - no such game system in this tenant (ADR 0448)."""

    title = "System not found"


class CampaignSlugConflictError(ConflictProblem):
    """POST or PATCH .../campaigns - another campaign of the tenant already has the slug
    (UNIQUE(tenant_id, slug), ADR 0034). Found by the database, not by a check before it (ADR
    0577)."""

    title = "A campaign with this slug already exists"


class SystemSlugTakenError(ConflictProblem):
    """POST or PATCH .../systems - another system of the tenant already has the slug
    (UNIQUE(tenant_id, slug), ADR 0448)."""

    title = "A system with this slug already exists"


class SystemSlugInUseError(ConflictProblem):
    """PATCH .../systems/{id} changing the slug while a stat group belongs to the system: the
    names of its definitions start with it (ADR 0448)."""

    title = "A stat group uses this slug"


class SystemInUseError(ConflictProblem):
    """DELETE .../systems/{id} while a stat group belongs to it (ADR 0448)."""

    title = "This system is still in use"


class InvalidSystemError(UnprocessableProblem):
    """POST or PATCH .../systems, or a stat group's `system_id` - the root entry or the system
    does not resolve in this tenant (ADR 0448)."""

    title = "Invalid system"


class StatNamePrefixError(UnprocessableProblem):
    """A stat definition of a group that belongs to a game system must start with the system's
    slug and an underscore: on create, on rename, and when a group takes a system whose prefix
    its definitions do not carry (ADR 0448)."""

    title = "A stat of a system starts with the system's slug"


class StatRoleTakenError(ConflictProblem):
    """A stat definition or a stat group takes a role another already holds in this library: one
    holds each (ADR 0449)."""

    title = "This role is already held"


class InvalidStatRoleError(UnprocessableProblem):
    """A role does not fit: the stat's type is not one the role is read as, a binding lacks its
    `none` value, or the stat or group belongs to a game system, which a role-holder may not
    (ADR 0449)."""

    title = "This stat cannot hold this role"


class TemplateNotFoundError(NotFoundProblem):
    """.../templates/{id} - no such template in this tenant (ADR 0451)."""

    title = "Template not found"


class TemplateNameTakenError(ConflictProblem):
    """POST or PUT .../templates - another template of the tenant has the name
    (UNIQUE(tenant_id, name), ADR 0451)."""

    title = "A template with this name already exists"


class TemplateDoesNotMatchError(ConflictProblem):
    """GET .../entities/{id}/templates/{template_id} - the entry is not one the template is for:
    not of its kind, or not under its ancestor. The API does not guess another (ADR 0451)."""

    title = "This template is not for this entry"


class InvalidTemplateError(UnprocessableProblem):
    """POST or PUT .../templates - a slot that does not fit its kind, or a system, entry, stat
    group or stat that does not resolve in this tenant (ADR 0451)."""

    title = "Invalid template"


class FeatureNotFoundError(NotFoundProblem):
    """.../features/{id} - no such feature instance in this tenant, or none the caller reaches
    (ADR 0454)."""

    title = "Feature not found"


class InvalidFeatureError(UnprocessableProblem):
    """POST .../entities/{holder}/features - the entry named is not a feature of this tenant
    (a hidden one is answered as an unknown one, ADR 0437)."""

    title = "Invalid feature"


class InvalidFeatureHolderError(UnprocessableProblem):
    """.../entities/{holder}/features - the entry is not a being, an item instance or a group, the
    three things that hold features (ADR 0454)."""

    title = "Not a holder of features"


class FeatureAlreadyHeldError(ConflictProblem):
    """POST .../entities/{holder}/features - the holder has this feature and it is not
    `repeatable` (ADR 0454)."""

    title = "The holder already has this feature"


class FeatureManagementForbiddenError(ForbiddenProblem):
    """Awarding or removing a feature, or flipping its switch, by someone who does not manage
    the holder (ADR 0454)."""

    title = "Not allowed to manage this holder's features"


class GrantRuleNotFoundError(NotFoundProblem):
    """.../grant-rules/{id} - no such rule in this tenant (ADR 0455)."""

    title = "Grant rule not found"


class InvalidGrantRuleError(UnprocessableProblem):
    """POST or PUT .../grant-rules and PUT .../prerequisites - an option that is no feature, an
    entry, category, stat or count stat that does not resolve in this tenant (a hidden entry is
    answered as an unknown one, ADR 0437), or a condition on a stat that is text (ADR 0455)."""

    title = "Invalid grant rule"


class InvalidGrantPickError(UnprocessableProblem):
    """POST .../grants/apply - a pick outside what the rule offers, with no open choice behind it,
    below its minimum, above its maximum, or of a feature whose prerequisites do not hold, where
    no GM overrode it (ADR 0456)."""

    title = "Invalid pick"


class GrantApplyForbiddenError(ForbiddenProblem):
    """POST .../grants/apply by someone who neither controls the holder nor manages it."""

    title = "Not allowed to apply this holder's grants"


class GrantOverrideForbiddenError(ForbiddenProblem):
    """POST .../grants/apply with `override` by someone who is not a GM of the holder (ADR 0456)."""

    title = "Only a GM can override a grant's limits"


class VocabularyCheckEntryRequiredError(UnprocessableProblem):
    """GET .../vocabulary-check with the code `tie` and no `entry_id`: a tie is read for one entry
    per request (ADR 0460)."""

    title = "A tie is read for one entry"


class ManuscriptExportError(UnprocessableProblem):
    """A selected manuscript cannot form a bounded export snapshot (ADR 0478)."""

    title = "This writing cannot be exported"


class ManuscriptImportError(UnprocessableProblem):
    """A Writing archive that can't be read back in: not an archive, made by a newer Lorenzo,
    damaged, too large, or of a kind that doesn't fit where it was imported (ADR 0565)."""

    title = "This archive can't be imported"


class OutlineChangedError(ConflictProblem):
    """GET .../writing/entries/{id}/texts with a cursor from a read whose outline or texts have
    since changed: the pages already read no longer fit together, so the caller reads it again from
    the first page (ADR 0542).
    """

    title = "The outline changed while it was being read"


class InvalidOutlineCursorError(UnprocessableProblem):
    """GET .../writing/entries/{id}/texts with a cursor this API did not give out (ADR 0542)."""

    title = "Invalid outline cursor"


class InformationLinkNotFoundError(NotFoundProblem):
    """A verdict or derivation that does not exist, or one the caller cannot see both rows of
    (ADR 0549)."""

    title = "Link not found"


class VerdictExistsError(ConflictProblem):
    """POST .../information/{id}/verdicts when the caller can see a verdict on the claim that the
    new one does not supersede, or when another writer superseded the same verdict first
    (ADR 0549). Read the links again and supersede the newest."""

    title = "A verdict on this claim already exists"


class VerdictForbiddenError(ForbiddenProblem):
    """A verdict whose evidence is public, on a claim the caller neither wrote nor has GM-tier
    sight of (ADR 0549): it would settle someone else's claim for everyone."""

    title = "Only the claim's author or a GM may settle it with public evidence"


class VerdictVisibilityWideningError(ConflictProblem):
    """Making a row public while it is evidence for a verdict on a claim the caller neither
    wrote nor has GM-tier sight of (ADR 0549)."""

    title = "This row is evidence for a verdict you may not publish"


class EpistemicLinkInUseError(ConflictProblem):
    """A delete that would remove or reveal verdicts the caller cannot touch (ADR 0549): a
    verdict another verdict supersedes, or information whose delete would take verdicts with it
    that the caller cannot see. Says nothing about what is in the way."""

    title = "Something else depends on this"


class InvalidEpistemicFilterError(UnprocessableProblem):
    """A list filter that cannot be answered as sent: a confidence range without `known_by`,
    whose confidence it would be (ADR 0551)."""

    title = "These filters do not go together"
