// What someone can see and do in one library (ADR 0178's "library", a tenant of kind `play`):
// edit it, its campaigns with their people, GMs, invite links and pictures, a campaign to make,
// its administrators, the activity log, a notification to send, and leaving it.
//
// Loading and filling are apart: everything is asked for first, and only then put in the slots of
// <Tenant />, so a library that is no longer the open one never touches the page. Each piece is a
// component, cloned from its <template> and bound by its own renderer.

import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { knownNames } from '../../lib/activityNames';
import { distinctPeople } from '../../lib/deleting';
import { type CampaignRole, campaignRoleFor, isTenantAdmin } from '../../lib/format';
import { type LibraryReads, readLibrary } from '../../lib/libraryData';
import { showLorenzoScript } from '../../lib/lorenzoScript';
import { rosterFromGms, rosterFromPlayers } from '../../lib/roster';
import { loadSeatOwners } from '../../lib/seatOwners';
import {
  SHELF_STATE_LABEL,
  SHELF_STATE_PILL,
  shelfHref,
  shelfState,
  sortSubscriptions,
} from '../../lib/shelf';
import { requiredIn } from '../../lib/template';
import { canCreateTenants } from '../../lib/tenantKind';
import {
  campaignPictureUrl,
  createCampaignNotification,
  createTenantNotification,
  deleteCampaignPicture,
  deleteTenantPicture,
  tenantPictureUrl,
  uploadCampaignPicture,
  uploadTenantPicture,
} from '../../lib/tenants';
import type {
  CampaignSummaryOut,
  MembershipRosterEntryOut,
  MeOut,
  TenantSummaryOut,
} from '../../lib/types';
import { renderActivityLog } from '../ActivityLog/renderer';
import { renderCampaignEdit } from '../CampaignEdit/renderer';
import { renderCampaignForm } from '../CampaignForm/renderer';
import { renderCampaignRoster } from '../CampaignRoster/renderer';
import { renderGmManagement } from '../GmManagement/renderer';
import { renderInviteLinks } from '../InviteLinks/renderer';
import { renderInvitePlayer } from '../InvitePlayer/renderer';
import { renderMembershipAdmin } from '../MembershipAdmin/renderer';
import { renderNotificationComposer } from '../NotificationComposer/renderer';
import { renderPictureUpload } from '../PictureUpload/renderer';
import { renderSeat } from '../Seat/renderer';
import { renderTenantDelete } from '../TenantDelete/renderer';
import { renderTenantInviteLinks } from '../TenantInviteLinks/renderer';
import type { TenantHooks } from './hooks';
import { cloneComponent, fillSlot } from './slots';
import { bindStepDownAsGm } from './stepDownAsGm';

const required = requiredIn('Tenant');

export type LibraryData = LibraryReads & {
  // Bound to what it fetched but not in the page yet, for administrators.
  activity: HTMLElement | null;
  // Who owns each character on the caller's seats here, for "Stop using here".
  seatOwners: Map<string, string | null>;
};

// What you are in a campaign, as its row says: what it calls its game master (ADR 0294), Player or
// Visible.
function roleLabel(role: CampaignRole, campaign: CampaignSummaryOut): string {
  switch (role) {
    case 'gm':
      return campaign.gm_title;
    case 'player':
      return 'Player';
    case 'visible':
      return 'Visible';
  }
}

export async function loadLibrary(
  root: HTMLElement,
  tenant: TenantSummaryOut,
  me: MeOut,
): Promise<LibraryData> {
  const [reads, seatOwners] = await Promise.all([
    readLibrary(tenant, me),
    loadSeatOwners(tenant.id, me),
  ]);
  let activity: HTMLElement | null = null;

  if (isTenantAdmin(tenant)) {
    activity = cloneComponent(root, '[data-activity-log-template]');
    await renderActivityLog(
      activity,
      tenant,
      knownNames({
        tenant,
        campaigns: reads.campaigns,
        roster: reads.roster,
        players: [...reads.playersByCampaign.values()].flat(),
      }),
    );
  }

  return { ...reads, activity, seatOwners };
}

// One campaign of the library, from <Tenant />'s template, with the controls its caller may use.
function renderCampaign(
  root: HTMLElement,
  tenant: TenantSummaryOut,
  campaign: CampaignSummaryOut,
  me: MeOut,
  data: LibraryData,
  onChanged: () => void,
): HTMLElement {
  const item = cloneComponent(root, '[data-campaign-template]');
  const role = campaignRoleFor(campaign.id, me);

  required<HTMLElement>(item, '[data-campaign-name]').textContent = campaign.name;
  showLorenzoScript(
    required<HTMLElement>(item, '[data-campaign-description]'),
    data.descriptions.get(campaign.id) ?? '',
  );
  const admin = isTenantAdmin(tenant);
  // An administrator who is neither its GM nor a player in it runs it as an administrator.
  const roleWord = admin && role === 'visible' ? 'Admin' : roleLabel(role, campaign);

  required<HTMLElement>(item, '[data-campaign-meta]').textContent =
    `${campaign.game_system} · ${roleWord}${campaign.secret ? ' · secret' : ''}`;

  // Your own seat in it, if you hold one: your characters there, and leaving.
  const seat = me.players.find((p) => p.tenant_id === tenant.id && p.campaign_id === campaign.id);

  if (seat) {
    const seatElement = cloneComponent(root, '[data-seat-template]');

    renderSeat(seatElement, {
      campaign,
      libraryName: tenant.name,
      player: seat,
      me,
      owners: data.seatOwners,
      onChanged,
      withinCampaign: true,
    });
    fillSlot(item, '[data-campaign-seat-slot]', seatElement);
  }

  // can_manage_campaign's real two-way gate: a tenant admin, or this
  // specific campaign's own GM (RFC 0014) - not just one branch of it.
  const canManage = admin || role === 'gm';
  // RFC 0017 (a)'s own "any tenant-wide member" is, by construction,
  // exactly admin (owner/orga) - MembershipRole has no plain-member
  // role, so get_tenant_context's gate on the underlying roster fetch
  // already excludes anyone else. roster is null (not fetched at all)
  // for a non-admin tenant - a participant-only caller (Player/
  // CampaignGm standing, no Membership row) got an uncaught 404 here
  // before this fix, breaking this whole page for them. A GM with no
  // Membership still manages the campaign (ADR 0170), and gets its
  // players from GET .../players instead, by user id: no names there.
  const peopleHidden = data.peopleHidden.has(campaign.id);
  const players = canManage ? (data.playersByCampaign.get(campaign.id) ?? []) : null;
  const shownRoster =
    data.roster ??
    (players
      ? [
          ...rosterFromGms(campaign.id, data.gmEntriesByCampaign.get(campaign.id) ?? []),
          ...rosterFromPlayers(campaign.id, players),
        ]
      : null);

  if (peopleHidden) {
    // GET /me/managed still lists the campaign (that is the administrative axis), but its people
    // are not theirs to see: said in place of the roster, not left as an empty one.
    const note = document.createElement('p');

    note.className = 'status-text';
    note.dataset.peopleHidden = '';
    note.textContent = "This campaign's people aren't shown to you.";
    fillSlot(item, '[data-campaign-roster-slot]', note);
  } else if (shownRoster) {
    const roster = cloneComponent(root, '[data-campaign-roster-template]');

    renderCampaignRoster(
      roster,
      campaign,
      shownRoster,
      players ? { tenant, players, onChanged } : undefined,
      me.id,
    );
    fillSlot(item, '[data-campaign-roster-slot]', roster);
  }

  // Editing the campaign (its name, description, switches and what it calls its game master) is
  // update_campaign's gate, the same as everything else a manager does here: a library
  // administrator or the campaign's own GM. Nothing in it is administrator-only.
  if (canManage) {
    const edit = cloneComponent(root, '[data-campaign-edit-template]');

    renderCampaignEdit(edit, tenant, campaign, onChanged);
    fillSlot(item, '[data-campaign-edit-slot]', edit);
  }

  // GM management needs the library's roster to name people, which only an administrator reads.
  if (admin) {
    const gms = cloneComponent(root, '[data-gm-management-template]');

    renderGmManagement(
      gms,
      tenant,
      campaign,
      data.gmsByCampaign.get(campaign.id) ?? [],
      data.roster ?? [],
      onChanged,
    );
    fillSlot(item, '[data-campaign-gms-slot]', gms);
  }

  // The same gate as the roster's controls above; matches
  // upload_campaign_picture's own gate too (ADR 0087).
  if (canManage) {
    const picture = cloneComponent(root, '[data-picture-upload-template]');
    const invitePlayer = cloneComponent(root, '[data-invite-player-template]');
    const inviteLinks = cloneComponent(root, '[data-invite-links-template]');
    const notify = cloneComponent(root, '[data-notification-composer-template]');

    renderPictureUpload(picture, {
      url: campaignPictureUrl(tenant.id, campaign.id),
      onUpload: (file) => uploadCampaignPicture(tenant.id, campaign.id, file),
      onDelete: () => deleteCampaignPicture(tenant.id, campaign.id),
    });
    renderInvitePlayer(invitePlayer, tenant, campaign);
    renderInviteLinks(inviteLinks, tenant, campaign);
    renderNotificationComposer(notify, (body) =>
      createCampaignNotification(tenant.id, campaign.id, body),
    );
    fillSlot(item, '[data-campaign-picture-slot]', picture);
    fillSlot(item, '[data-campaign-invite-player-slot]', invitePlayer);
    fillSlot(item, '[data-campaign-invite-links-slot]', inviteLinks);
    fillSlot(item, '[data-campaign-notify-slot]', notify);
  }

  // Wherever the caller is a GM, administrator or not (ADR 0170): the
  // API lets anyone revoke their own grant.
  if (role === 'gm') {
    const stepDown = required<HTMLElement>(item, '[data-campaign-step-down]');

    stepDown.hidden = false;
    bindStepDownAsGm(stepDown, tenant, campaign, me.id, onChanged);
  }

  // Everything the tabs hold is for those who manage the campaign.
  if (canManage) {
    const tabs = required<HTMLElement>(item, '[data-campaign-tabs]');

    tabs.hidden = false;
  }

  return item;
}

// The overview, for an administrator: how big the library is, what it draws on, and (in the slot
// the activity goes in) what happened lately.
function fillOverview(root: HTMLElement, tenant: TenantSummaryOut, data: LibraryData): void {
  required<HTMLElement>(root, '[data-stat-people]').textContent = String(
    data.roster ? distinctPeople(data.roster) : 0,
  );
  required<HTMLElement>(root, '[data-stat-campaigns]').textContent = String(data.campaigns.length);
  required<HTMLElement>(root, '[data-stat-repositories]').textContent = String(
    data.subscriptions?.length ?? 0,
  );
  required<HTMLElement>(root, '[data-stats]').hidden = false;

  const section = required<HTMLElement>(root, '[data-overview-repositories]');
  const list = required<HTMLElement>(root, '[data-overview-repository-list]');
  const none = required<HTMLElement>(root, '[data-overview-no-repositories]');

  if (data.subscriptions) {
    list.replaceChildren(
      ...sortSubscriptions(data.subscriptions).map((subscription) => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        const pill = document.createElement('span');

        item.className = 'row';
        link.className = 'grow';
        link.textContent = subscription.repository.name;
        link.href = shelfHref(tenant.slug, subscription.repository.id);
        pill.className = SHELF_STATE_PILL[shelfState(subscription)];
        pill.textContent = SHELF_STATE_LABEL[shelfState(subscription)];
        item.append(link, pill);

        return item;
      }),
    );
    none.hidden = data.subscriptions.length > 0;
    required<HTMLAnchorElement>(root, '[data-all-repositories]').href = shelfHref(tenant.slug);
    section.hidden = false;
  }

  required<HTMLElement>(root, '[data-overview-recent]').hidden = data.activity === null;
  required<HTMLElement>(root, '[data-overview-columns]').hidden = false;
}

// Puts the library's pieces in <Tenant />'s slots, each only for those who may use it.
export function fillLibrary(
  root: HTMLElement,
  tenant: TenantSummaryOut,
  me: MeOut,
  hooks: TenantHooks,
  data: LibraryData,
): void {
  const { onChanged } = hooks;
  const admin = isTenantAdmin(tenant);

  // Same gate upload_tenant_picture itself enforces (ADR 0056/0087) -
  // ORGA+, day-to-day tenant administration.
  if (admin) {
    const picture = cloneComponent(root, '[data-picture-upload-template]');

    renderPictureUpload(picture, {
      url: () => tenantPictureUrl(tenant.id),
      onUpload: (file) => uploadTenantPicture(tenant.id, file),
      onDelete: () => deleteTenantPicture(tenant.id),
    });
    fillSlot(root, '[data-picture-slot]', picture);
  }

  if (admin) fillOverview(root, tenant, data);

  required<HTMLElement>(root, '[data-campaigns]').hidden = false;
  required<HTMLElement>(root, '[data-no-campaigns]').hidden = data.campaigns.length > 0;
  required<HTMLElement>(root, '[data-campaign-list]').replaceChildren(
    ...data.campaigns.map((campaign) =>
      renderCampaign(root, tenant, campaign, me, data, onChanged),
    ),
  );

  if (admin) {
    const create = cloneComponent(root, '[data-create-campaign-template]');

    const dialog = required<HTMLDialogElement>(root, '[data-create-campaign-dialog]');
    const open = required<HTMLButtonElement>(root, '[data-new-campaign]');

    // "New campaign" opens the form in a dialog, as the design draws it (screen 06).
    renderCampaignForm(create, {
      mode: 'create',
      tenant,
      onDone: () => {
        closeDialog(dialog);
        onChanged();
      },
    });
    fillSlot(root, '[data-create-campaign-slot]', create);
    if (!dialog.dataset.wired) {
      dialog.dataset.wired = 'true';
      fadeOnDismiss(dialog);
      required<HTMLButtonElement>(dialog, '[data-close-create-campaign]').addEventListener(
        'click',
        () => closeDialog(dialog),
      );
    }
    open.hidden = false;
    open.onclick = () => openDialog(dialog);
  }

  // RFC 0017 (e) - bulk invite is confirmed _require_owner-gated; the
  // single-item actions here are gated identically for consistency
  // rather than assumed looser (showing nothing to an orga who might
  // technically have single-item rights is the safe direction of a
  // wrong guess). tenant.role === 'owner' implies admin, so roster is
  // never null here.
  if (tenant.role === 'owner' && data.roster) {
    const memberships = cloneComponent(root, '[data-membership-admin-template]');

    renderMembershipAdmin(
      memberships,
      tenant,
      data.roster.filter((r): r is MembershipRosterEntryOut => r.kind === 'membership'),
      onChanged,
    );
    fillSlot(root, '[data-memberships-slot]', memberships);

    // And by a link, for an Author or an Organizer (ADR 0212).
    const links = cloneComponent(root, '[data-tenant-invite-links-template]');

    renderTenantInviteLinks(links, tenant, 'role');
    fillSlot(root, '[data-links-slot]', links);
  }

  // Deleting the library (ADR 0267): an Owner's button, or for an Organizer the reason there is
  // none. The counts are what the tab already read; the entries are asked for when it opens.
  if (admin) {
    const removal = cloneComponent(root, '[data-tenant-delete-template]');

    renderTenantDelete(removal, hooks.onDeleted).show(tenant, {
      accountMayDelete: canCreateTenants(me),
      known: {
        campaigns: data.campaigns.length,
        people: data.roster ? distinctPeople(data.roster) : null,
      },
    });
    fillSlot(root, '[data-delete-slot]', removal);
  }

  // RFC 0017 (f)/(g) - gated the same as list_tenant_roster/
  // update_tenant themselves: get_tenant_context, which is admin-only
  // by construction (see the roster fetch in loadLibrary) - not owner-only, but
  // not "any participant" either.
  fillSlot(root, '[data-activity-slot]', data.activity);

  if (admin) {
    const notify = cloneComponent(root, '[data-notification-composer-template]');

    renderNotificationComposer(notify, (body) => createTenantNotification(tenant.id, body));
    fillSlot(root, '[data-notifications-slot]', notify);
  }
}
