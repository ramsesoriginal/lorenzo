// The notice on a published repository's Overview about what its edits do to the libraries that read
// it: a private repository is read live, a protected or public one through its current release
// (ADR 0286, ADR 0434). Every member reads it, whatever their role, since an Organizer edits too, so
// the visibility comes from the profile (any member's) and not from the Owner's switch. The words are
// lib/studio.ts's. Nothing is shown where the profile cannot be read, and the notice is a notice: a
// wrong one is worse than none, and the rest of the Overview does not depend on it.

import { getRepositoryProfile } from '../../lib/repositories';
import { liveNoticeFor } from '../../lib/studio';
import { requiredIn } from '../../lib/template';
import type { TenantSummaryOut } from '../../lib/types';

const required = requiredIn('Repository');

export type LiveNoticeBox = {
  clear(): void;
  paint(repository: TenantSummaryOut, published: boolean): Promise<void>;
};

// `root` is the <Repository /> article.
export function createLiveNotice(root: HTMLElement): LiveNoticeBox {
  const box = required<HTMLElement>(root, '[data-live]');
  const pill = required<HTMLElement>(box, '[data-live-pill]');
  const text = required<HTMLElement>(box, '[data-live-text]');
  let shown: TenantSummaryOut | null = null;

  return {
    clear() {
      shown = null;
      box.hidden = true;
    },

    async paint(repository, published) {
      shown = repository;
      box.hidden = true;

      // A draft has nobody to be live for.
      if (!published) return;

      try {
        const profile = await getRepositoryProfile(repository.id, { fresh: true });

        if (shown !== repository) return;

        const notice = liveNoticeFor(profile.visibility);

        pill.textContent = notice.pill;
        pill.className = notice.live ? 'pill pill-warning' : 'pill';
        text.textContent = notice.text;
        box.hidden = false;
      } catch {
        // A notice that cannot be read is not shown; the Overview does not depend on it.
      }
    },
  };
}
