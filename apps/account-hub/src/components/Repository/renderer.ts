// One repository in Studio's main area (ADR 0202): its heading, an Overview of what state it is in,
// and People. Showing another replaces it, and an answer that arrives after that is dropped. What
// a person may do follows from their role on it: an Owner changes who works on it, an Owner or an
// Organizer edits it and gives it a picture.

import { distinctPeople } from '../../lib/deleting';
import { displayNameFor, isTenantAdmin } from '../../lib/format';
import { showLorenzoScript } from '../../lib/lorenzoScript';
import type { ReadinessTarget } from '../../lib/readiness';
import { sayError } from '../../lib/statusLine';
import { canChangePeople, repositoryState, roleLabel, roleMeanings } from '../../lib/studio';
import { bindTabs } from '../../lib/tabs';
import { cloneRoot, requiredIn } from '../../lib/template';
import {
  deleteTenantPicture,
  getTenant,
  listTenantRoster,
  tenantPictureUrl,
  uploadTenantPicture,
} from '../../lib/tenants';
import type { MembershipRosterEntryOut, TenantOut, TenantSummaryOut } from '../../lib/types';
import { renderMembershipAdmin } from '../MembershipAdmin/renderer';
import { renderPictureUpload } from '../PictureUpload/renderer';
import { bindLeaveTenant } from '../Tenant/leaveTenant';
import { renderTenantDelete } from '../TenantDelete/renderer';
import { renderTenantEdit } from '../TenantEdit/renderer';
import { renderTenantInviteLinks } from '../TenantInviteLinks/renderer';
import { createDelistedNotice } from './delisted';
import { createLiveNotice } from './live';
import { createProfileEditor } from './profile';
import { createPublishControls } from './publish';
import { createReadiness } from './readiness';
import { createRetiredControls } from './retired';
import { createActivity, createBuiltOn, createReleases, createUsing } from './sections';
import { createShowcaseControls } from './showcase';
import { createTermsCard } from './terms';
import { createViewAs } from './viewAs';
import { createVisibilityControls } from './visibility';

const required = requiredIn('Repository');

export type RepositoryHooks = {
  // Something changed that the list around it shows (a person left, a role changed).
  onChanged(): void;
  // The name or link name was saved.
  onRenamed(updated: TenantOut): void;
  // It was deleted (ADR 0267): the message to show where the page goes next.
  onDeleted(message: string, repository: TenantSummaryOut): void;
  // Whether the account may create libraries, which making (and removing) a Test library needs.
  mayCreate: boolean;
};

export type RenderedRepository = {
  show(repository: TenantSummaryOut): Promise<void>;
  hide(): void;
  // False where the person was asked whether to leave what they typed in the profile unsaved, and said
  // no: the page does not go elsewhere (ADR 0385).
  mayLeave(): boolean | Promise<boolean>;
};

// The tabs, in the order of the markup.
const TAB = { overview: 0, profile: 1, builtOn: 5 } as const;

// `root` is the <Repository /> article.
export function renderRepository(
  root: HTMLElement,
  userId: string,
  hooks: RepositoryHooks,
): RenderedRepository {
  const name = required<HTMLElement>(root, '[data-name]');
  const slug = required<HTMLElement>(root, '[data-slug]');
  const role = required<HTMLElement>(root, '[data-role]');
  const description = required<HTMLElement>(root, '[data-tenant-description]');
  const pictureSlot = required<HTMLElement>(root, '[data-picture-slot]');
  const loading = required<HTMLElement>(root, '[data-loading]');
  const error = required<HTMLElement>(root, '[data-error]');
  const overview = required<HTMLElement>(root, '[data-overview]');
  const state = required<HTMLElement>(root, '[data-state]');
  const stateExplanation = required<HTMLElement>(root, '[data-state-explanation]');
  const people = required<HTMLElement>(root, '[data-people]');
  const roles = required<HTMLElement>(root, '[data-roles]');
  const membershipsSlot = required<HTMLElement>(root, '[data-memberships-slot]');
  const peopleList = required<HTMLElement>(root, '[data-people-list]');
  const linksSlot = required<HTMLElement>(root, '[data-links-slot]');
  const deleteSlot = required<HTMLElement>(root, '[data-delete-slot]');

  // Only the newest `show` paints.
  let latest = 0;

  const rename = (updated: TenantOut) => {
    name.textContent = updated.name;
    slug.textContent = updated.slug;
    showLorenzoScript(description, updated.description);
    hooks.onRenamed(updated);
  };
  const edit = renderTenantEdit(required<HTMLElement>(root, '[data-tenant-edit]'), rename);
  const leave = bindLeaveTenant(
    required<HTMLElement>(root, '[data-leave]'),
    userId,
    hooks.onChanged,
  );
  // Leaving the profile with something typed and not saved asks first.
  const tabs = bindTabs(required<HTMLElement>(root, '[data-tabs]'), {
    canLeave: (from) => from !== TAB.profile || profile.mayLeave(),
  });
  let openRepository: TenantSummaryOut | null = null;
  // An invitation made or stopped changes only what the Libraries using it tab shows.
  // A publish or an unpublish changes what the page shows, so it is read again.
  const publishControls = createPublishControls(root, hooks.onChanged);
  // Private or public is a change of the same kind: the page reads the repository again after it.
  const visibility = createVisibilityControls(root, hooks.onChanged, (kind, check, repository) => {
    publishControls.markPublic(kind !== 'private');
    void readiness.paint(repository, check);
  });
  // What is still missing before it can be public, each a link to where it is fixed (ADR 0385).
  const readiness = createReadiness(root, jump);
  // The profile and the cover: when either was saved, the switch and the list beside it read again.
  const refreshSwitch = () => {
    if (openRepository) void visibility.paint(openRepository);
  };
  const profile = createProfileEditor(root, {
    onSaved: refreshSwitch,
    onCoverChanged: refreshSwitch,
  });
  // What people can look at, and the entries featured: the Owner's, beside the switch.
  const showcase = createShowcaseControls(root);
  const viewAs = createViewAs(root, hooks.mayCreate);
  // Off Discover by the platform's operators: the notice every member reads (ADR 0303).
  const delisted = createDelistedNotice(root);
  // What an edit does to the libraries that read it: live for a private repository, held until the
  // next release for a protected or public one (ADR 0286).
  const live = createLiveNotice(root);
  // Retired by its Owner (ADR 0384): the notice every member reads, and the Owner's card.
  const retired = createRetiredControls(root, hooks.onChanged);
  const releases = createReleases(root);
  const using = createUsing(root, () => undefined);
  const builtOn = createBuiltOn(root);
  // What repositories built on this one may use it for (ADR 0431), on the Profile tab.
  const terms = createTermsCard(root);
  const activity = createActivity(root);
  let lastId: string | null = null;

  // The meaning of each role, for whoever reads the people and cannot change them. An Owner's panel
  // says it itself.
  function showRoleMeanings(): void {
    roles.replaceChildren(
      ...roleMeanings('repository').map(({ label, meaning }) => {
        const item = document.createElement('li');
        const term = document.createElement('strong');

        term.textContent = label;
        item.append(term, ` ${meaning}`);

        return item;
      }),
    );
  }

  // Opens where a link of the readiness list points: the tab, and the field.
  async function jump(target: ReadinessTarget): Promise<void> {
    if (target.kind === 'built-on') {
      await tabs.select(TAB.builtOn);

      return;
    }

    if (target.kind === 'page') return;

    if (await tabs.select(TAB.profile)) profile.focus(target.kind);
  }

  // `keepDraft`: the same repository drawn again keeps what was typed in its profile and not saved.
  function empty(keepDraft: boolean): void {
    pictureSlot.replaceChildren();
    pictureSlot.hidden = true;
    membershipsSlot.replaceChildren();
    membershipsSlot.hidden = true;
    linksSlot.replaceChildren();
    linksSlot.hidden = true;
    showRoleMeanings();
    peopleList.replaceChildren();
    peopleList.hidden = true;
    deleteSlot.replaceChildren();
    deleteSlot.hidden = true;
    overview.hidden = true;
    people.hidden = true;
    live.clear();
    publishControls.clear();
    visibility.clear();
    readiness.clear();
    profile.clear(keepDraft);
    terms.clear();
    delisted.clear();
    retired.clear();
    showcase.clear();
    viewAs.clear();
    releases.clear();
    using.clear();
    builtOn.clear();
    activity.clear();
    showLorenzoScript(description, '');
  }

  function paintOverview(repository: TenantSummaryOut, detail: TenantOut): void {
    const current = repositoryState(detail.published_at);

    state.className = current.published ? 'pill pill-success' : 'pill';
    state.textContent = current.label;
    stateExplanation.textContent = current.explanation;
    void live.paint(repository, current.published);
    publishControls.paint(repository, current.published);
    void viewAs.paint(repository, current.published);
    void visibility.paint(repository);
    void delisted.paint(repository);
    void retired.paint(repository);
    void showcase.paint(repository);
    overview.hidden = false;
  }

  function paintPeople(repository: TenantSummaryOut, members: MembershipRosterEntryOut[]): void {
    people.hidden = false;

    if (canChangePeople(repository.role)) {
      // The Owner's panel lists them with the controls to change a role or remove someone.
      const panel = cloneRoot(root, '[data-membership-admin-template]');

      renderMembershipAdmin(panel, repository, members, hooks.onChanged, {
        inviteLabel: 'Add a person, as:',
      });
      membershipsSlot.replaceChildren(panel);
      membershipsSlot.hidden = false;

      // The panel says what each role allows, so the list of them is not shown twice.
      roles.replaceChildren();

      const links = cloneRoot(root, '[data-tenant-invite-links-template]');

      renderTenantInviteLinks(links, repository, 'role');
      linksSlot.replaceChildren(links);
      linksSlot.hidden = false;

      return;
    }

    // An Author reads no roster (the API gives it to the people who run the repository): they see
    // their own role, and what each role allows is above.
    const shown =
      members.length > 0
        ? members
        : [{ display_name: 'You', nickname: null, user_id: userId, role: repository.role }];

    peopleList.replaceChildren(
      ...shown.map((member) => {
        const item = cloneRoot(root, '[data-person-template]');

        required<HTMLElement>(item, '[data-name]').textContent = displayNameFor(member);
        required<HTMLElement>(item, '[data-person-role]').textContent = roleLabel(member.role);

        return item;
      }),
    );
    peopleList.hidden = false;
  }

  return {
    async show(repository) {
      const turn = ++latest;

      root.hidden = false;
      name.textContent = repository.name;
      slug.textContent = repository.slug;
      role.textContent = roleLabel(repository.role);
      error.hidden = true;
      empty(repository.id === lastId);
      openRepository = repository;
      edit.show(repository);
      leave.show(repository);

      for (const noun of root.querySelectorAll<HTMLElement>('[data-noun]')) {
        noun.textContent = 'repository';
      }

      // Another repository starts on its first tab; the same one, loaded again after a change, stays.
      if (repository.id !== lastId) tabs.reset();

      lastId = repository.id;
      loading.hidden = false;

      try {
        const [{ tenant: detail }, roster] = await Promise.all([
          getTenant(repository.id),
          // Whoever works on it can read who else does; changing it is the Owner's.
          isTenantAdmin(repository) ? listTenantRoster(repository.id) : null,
        ]);

        if (turn !== latest) return;

        showLorenzoScript(description, detail.description);

        if (isTenantAdmin(repository)) {
          const picture = cloneRoot(root, '[data-picture-upload-template]');

          renderPictureUpload(picture, {
            url: () => tenantPictureUrl(repository.id),
            onUpload: (file) => uploadTenantPicture(repository.id, file),
            onDelete: () => deleteTenantPicture(repository.id),
          });
          pictureSlot.replaceChildren(picture);
          pictureSlot.hidden = false;
        }

        paintOverview(repository, detail);

        if (isTenantAdmin(repository)) {
          const removal = cloneRoot(root, '[data-tenant-delete-template]');

          renderTenantDelete(removal, hooks.onDeleted).show(repository, {
            accountMayDelete: hooks.mayCreate,
            known: { campaigns: null, people: roster ? distinctPeople(roster.items) : null },
          });
          deleteSlot.replaceChildren(removal);
          deleteSlot.hidden = false;
        }

        paintPeople(
          repository,
          roster?.items.filter(
            (entry): entry is MembershipRosterEntryOut => entry.kind === 'membership',
          ) ?? [],
        );

        // The tabs about its place among others each read their own and say their own failure.
        const isCurrent = () => turn === latest;

        await Promise.all([
          profile.load(repository, isCurrent),
          terms.load(repository, isCurrent),
          releases.load(repository, isCurrent, roster?.items ?? null),
          // Who copied it and the activity are the people who run it's to read; an Author's tabs are
          // the ones the API serves them.
          isTenantAdmin(repository) ? using.load(repository, isCurrent, null) : undefined,
          builtOn.load(repository, isCurrent, null),
          isTenantAdmin(repository)
            ? activity.load(repository, isCurrent, roster?.items ?? null)
            : undefined,
        ]);
      } catch (cause) {
        if (turn !== latest) return;

        sayError(error, cause);
      } finally {
        if (turn === latest) {
          loading.hidden = true;
          tabs.refresh();
        }
      }
    },

    hide() {
      latest++;
      root.hidden = true;
    },

    mayLeave: () => profile.mayLeave(),
  };
}
