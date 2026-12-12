// Entries found by name, as the link picker lists them (ADR 0536): what is typed in a search lists
// the entries whose names match, each a line with its kind's icon, its name and its kind. "This is…"
// (link-review.ts) and the Byline menu's "Find an entry…" (ADR 0564) both use it.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { kindLabel } from '@lorenzo/entry-preview';
import { client, unwrap } from './api';
import { el, svg } from './entry-dialog';
import { kindIcon } from './mention-links';

export type FoundEntry = { id: string; name: string };

/**
 * List in `list` the entries of `tenant` whose names match `search`, a moment after typing stops,
 * saying in `status` what is going on; a click on one calls `pick`. Answers `find`, to list them
 * now, and `stop`, to forget a search still waiting.
 */
export function entrySearch(
  tenant: string,
  parts: { search: HTMLInputElement; list: HTMLElement; status: HTMLElement },
  pick: (entry: FoundEntry) => void,
) {
  const { search, list, status } = parts;
  let serial = 0;
  const find = async () => {
    const mine = ++serial;
    const q = search.value.trim();
    status.textContent = 'Finding entries…';
    try {
      const found = await unwrap(
        await client.GET('/tenants/{tenant_id}/entities', {
          params: {
            path: { tenant_id: tenant },
            query: { ...(q ? { q } : {}), page: 1, size: 20 },
          },
        }),
      );
      if (mine !== serial) return;
      list.replaceChildren();
      for (const entry of found.items) {
        const choose = el('button', '', 'btn btn-text link-pick');
        choose.type = 'button';
        choose.dataset.pick = entry.id;
        choose.append(
          svg(kindIcon(entry.kinds)),
          el('span', entry.name, 'grow'),
          el('span', kindLabel(entry.kinds), 'caption'),
        );
        choose.addEventListener('click', () => pick({ id: entry.id, name: entry.name }));
        list.append(choose);
      }
      status.textContent = found.items.length
        ? ''
        : q
          ? `Nothing is called “${q}” yet.`
          : 'No people, places or things yet.';
    } catch (error) {
      if (mine === serial)
        status.textContent =
          error instanceof Error ? error.message : 'The entries could not be read.';
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void find(), 200);
  });
  return { find, stop: () => clearTimeout(timer) };
}

/** The search, its list and its status line, as the link picker draws them. */
export function entrySearchParts() {
  const search = el('input', '', 'text-input');
  search.type = 'search';
  search.placeholder = 'Search people, places and things';
  search.setAttribute('aria-label', 'Search people, places and things');
  const list = el('div', '', 'stack-tight link-picks');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Entries');
  const status = el('p', '', 'caption');
  status.setAttribute('role', 'status');
  return { search, list, status };
}

/** Ask for an entry of `tenant`, under `title`: the one chosen, or null when the dialog closes. */
export function pickEntry(tenant: string, title: string): Promise<FoundEntry | null> {
  return new Promise((resolve) => {
    const dialog = el('dialog', '', 'share-dialog link-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', title);
    heading.id = `pick-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const parts = entrySearchParts();
    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    row.append(cancel);
    form.append(heading, parts.search, parts.list, parts.status, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);

    let chosen: FoundEntry | null = null;
    const searching = entrySearch(tenant, parts, (entry) => {
      chosen = entry;
      closeDialog(dialog);
    });
    // Enter takes the first entry found.
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      parts.list.querySelector<HTMLButtonElement>('[data-pick]')?.click();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      searching.stop();
      dialog.remove();
      resolve(chosen);
    });
    openDialog(dialog);
    parts.search.focus();
    void searching.find();
  });
}
