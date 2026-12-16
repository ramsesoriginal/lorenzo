// Publishing and unpublishing a repository from Studio's Overview (ADR 0206, 0209): the buttons an
// Owner has, and the dialog that says what each will do before it does it. A publish is a release:
// the dialog is the composer, with a label, notes and a breaking flag, and what the release will
// contain, read from the API's preview. Nothing is asked of the API to change anything until the
// dialog's last button; what the dialog says is read fresh when it opens.

import {
  dialogFor,
  OWNER_ONLY_NOTE,
  type PublishMode,
  publishButtons,
  publishFacts,
} from '../../lib/publishing';
import { composerProblem, cooldownRefusal, publishBody } from '../../lib/releases';
import {
  getReleasePreview,
  listLibraryRepositories,
  listSubscribers,
  publishRepository,
  unpublishRepository,
} from '../../lib/repositories';
import { say, sayError } from '../../lib/statusLine';
import { canChangePeople } from '../../lib/studio';
import { requiredIn } from '../../lib/template';
import type { TenantSummaryOut } from '../../lib/types';
import { createComposer } from './composer';

const required = requiredIn('Repository');

export type PublishControls = {
  clear(): void;
  // Shows what this person can do about a repository in the state it is in.
  paint(repository: TenantSummaryOut, published: boolean): void;
  // Whether it is public, once that is known: a public repository is made private, not unpublished.
  markPublic(isPublic: boolean): void;
  // A message to show the next time the controls are painted (after what was done).
  say(message: string): void;
};

// `root` is the <Repository /> article. `onDone` is called once a publish or an unpublish was made,
// for the page to read the repository again.
export function createPublishControls(root: HTMLElement, onDone: () => void): PublishControls {
  const buttons = required<HTMLElement>(root, '[data-publish-buttons]');
  const publish = required<HTMLButtonElement>(root, '[data-publish]');
  const announce = required<HTMLButtonElement>(root, '[data-announce]');
  const unpublish = required<HTMLButtonElement>(root, '[data-unpublish]');
  const ownerOnly = required<HTMLElement>(root, '[data-owner-only]');
  const status = required<HTMLElement>(root, '[data-publish-status]');
  const dialog = required<HTMLDialogElement>(root, '[data-publish-dialog]');
  const form = required<HTMLFormElement>(dialog, '[data-publish-form]');
  const title = required<HTMLElement>(dialog, '[data-dialog-title]');
  const lines = required<HTMLElement>(dialog, '[data-dialog-lines]');
  const warnings = required<HTMLElement>(dialog, '[data-dialog-warnings]');
  const warningList = required<HTMLElement>(dialog, '[data-dialog-warning-list]');
  const error = required<HTMLElement>(dialog, '[data-dialog-error]');
  const cancel = required<HTMLButtonElement>(dialog, '[data-dialog-cancel]');
  const confirm = required<HTMLButtonElement>(dialog, '[data-dialog-confirm]');

  // What a release is called and says, and what it will contain.
  const composer = createComposer(dialog);

  let shown: TenantSummaryOut | null = null;
  let mode: PublishMode = 'publish';
  let pending: string | null = null;
  let published = false;
  // Public or protected: read through its current release, and never unpublished (ADR 0290, 0434).
  let isPublic = false;

  function showButtons(): void {
    const owner = shown !== null && canChangePeople(shown.role);
    const shows = publishButtons(owner, published, isPublic);

    buttons.hidden = !owner;
    publish.hidden = !shows.publish;
    announce.hidden = !shows.announce;
    unpublish.hidden = !shows.unpublish;
    ownerOnly.textContent = owner ? '' : OWNER_ONLY_NOTE;
    ownerOnly.hidden = owner;
  }

  function item(text: string): HTMLElement {
    const li = document.createElement('li');

    li.textContent = text;

    return li;
  }

  async function open(next: PublishMode): Promise<void> {
    const repository = shown;

    if (!repository) return;

    mode = next;
    say(status, 'Checking…');

    try {
      // Read now, so that what the dialog says is what is true when it is shown.
      const [subscribers, copiedFrom, preview] = await Promise.all([
        listSubscribers(repository.id, { fresh: true }),
        listLibraryRepositories(repository.id, { fresh: true }),
        next === 'unpublish' ? null : getReleasePreview(repository.id, { fresh: true }),
      ]);
      const content = dialogFor(
        next,
        repository.name,
        publishFacts(subscribers, copiedFrom),
        isPublic,
      );

      title.textContent = content.title;
      lines.replaceChildren(...content.lines.map(item));
      warningList.replaceChildren(...content.warnings.map(item));
      warnings.hidden = content.warnings.length === 0;
      confirm.textContent = content.confirm;
      confirm.className = next === 'unpublish' ? 'btn btn-danger' : 'btn btn-primary';
      error.hidden = true;
      confirm.disabled = false;

      composer.element.hidden = preview === null;

      if (preview) composer.show(preview);

      say(status, '');
      dialog.showModal();
    } catch (cause) {
      sayError(status, cause);
    }
  }

  publish.addEventListener('click', () => void open('publish'));
  announce.addEventListener('click', () => void open('announce'));
  unpublish.addEventListener('click', () => void open('unpublish'));
  cancel.addEventListener('click', () => dialog.close());

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const repository = shown;

    if (!repository) return;

    const problem = mode === 'unpublish' ? null : composerProblem(composer.form(), composer.hits());

    if (problem) {
      sayError(error, new Error(problem));
      return;
    }

    confirm.disabled = true;
    error.hidden = true;

    void (async () => {
      try {
        if (mode === 'unpublish') await unpublishRepository(repository.id);
        else await publishRepository(repository.id, publishBody(composer.form(), composer.hits()));

        pending = mode === 'unpublish' ? 'Unpublished. It is a draft again.' : 'Release published.';
        dialog.close();
        onDone();
      } catch (cause) {
        confirm.disabled = false;

        // What the preview did not see: the API names the rows, and they have to be acknowledged.
        composer.refused(cause);

        // A public repository's releases are held apart: said with the time the next is possible.
        const tooSoon = cooldownRefusal(cause);

        if (tooSoon) say(error, tooSoon, true);
        else sayError(error, cause);
      }
    })();
  });

  return {
    clear() {
      shown = null;
      published = false;
      isPublic = false;
      buttons.hidden = true;
      publish.hidden = true;
      announce.hidden = true;
      unpublish.hidden = true;
      ownerOnly.hidden = true;
      say(status, '');
    },

    paint(repository, isPublished) {
      shown = repository;
      published = isPublished;
      showButtons();

      if (pending) {
        say(status, pending);
        pending = null;
      }
    },

    markPublic(value) {
      isPublic = value;
      showButtons();
    },

    say(message) {
      pending = message;
    },
  };
}
