// "This is…" (the prototype's, RFC 0058): link the selected words to an entry. The selection is
// taken when it opens, from the text's source, so the dialog keeps it whatever has the focus, in
// the formatted layout as in the source. It lists the entries whose names match what is typed in
// its search, the selected words to begin with; Enter takes the first. The link is written into
// the text as typing is, so Undo takes it back.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { kindLabel } from '@lorenzo/entry-preview';
import type { Editor } from '@lorenzo/lorenzoscript-editor';
import { client, unwrap } from './api';
import { BRANDING_CSS_URL } from './config';
import { linked, trimmed } from './link-words';
import { kindIcon } from './mention-links';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const svg = (name: string) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `${BRANDING_CSS_URL}/icons.svg#icon-${name}`);
  icon.append(use);
  return icon;
};

export function linkReview(
  tenant: string,
  text: HTMLTextAreaElement,
  editor: Editor,
  options: { linked?(title: string): void } = {},
) {
  const path = { tenant_id: tenant };

  function open() {
    // The selection, now: the dialog takes the focus, and a formatted text closes its paragraph.
    const source = text.value;
    const [start, end] = trimmed(source, text.selectionStart, text.selectionEnd);
    const words = source.slice(start, end);

    const dialog = el('dialog', '', 'share-dialog link-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', words ? `Link “${words}”` : 'Link to a person, a place or a thing');
    heading.id = `link-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const search = el('input', '', 'text-input');
    search.type = 'search';
    search.value = words;
    search.placeholder = 'Search people, places and things';
    search.setAttribute('aria-label', 'Search people, places and things');
    const list = el('div', '', 'stack-tight link-picks');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Entries');
    const status = el('p', '', 'caption');
    status.setAttribute('role', 'status');
    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    row.append(cancel);
    form.append(heading, search, list, status, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);

    let done = false;
    const pick = async (id: string) => {
      status.textContent = 'Checking the entry…';
      const entry = await unwrap(
        await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
          params: { path: { ...path, entity_id: id } },
        }),
      );
      if (!entry.slug) {
        status.textContent = `“${entry.name}” has no link name yet: give it one on its page first.`;
        return;
      }
      if (text.value !== source) {
        status.textContent = 'The text changed while this was open. Close it and select again.';
        return;
      }
      const next = linked(source, start, end, entry.slug, entry.name);
      if (!next) {
        status.textContent = 'These words can’t hold a link: select one name in plain text.';
        return;
      }
      done = true;
      closeDialog(dialog);
      text.value = next.text;
      await editor.refresh();
      text.dispatchEvent(new Event('input', { bubbles: true }));
      editor.select(next.caret);
      options.linked?.(words ? `“${words}” is ${entry.name}` : `Linked ${entry.name}`);
    };

    let serial = 0;
    const find = async () => {
      const mine = ++serial;
      const q = search.value.trim();
      status.textContent = 'Finding entries…';
      try {
        const found = await unwrap(
          await client.GET('/tenants/{tenant_id}/entities', {
            params: { path, query: { ...(q ? { q } : {}), page: 1, size: 20 } },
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
          choose.addEventListener('click', () => {
            pick(entry.id).catch((error) => {
              status.textContent =
                error instanceof Error ? error.message : 'The entry could not be read.';
            });
          });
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
    // Escape closes, even from the search, where the browser would only empty it.
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      // Only this dialog's: the formatting bar under it would put an older selection back.
      event.preventDefault();
      event.stopPropagation();
      closeDialog(dialog);
    });
    // Enter takes the first entry found, as in the prototype.
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      list.querySelector<HTMLButtonElement>('[data-pick]')?.click();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    });
    dialog.addEventListener('close', () => {
      clearTimeout(timer);
      dialog.remove();
      // Back in the text, the words still selected.
      if (!done) editor.select(start, end);
    });
    openDialog(dialog);
    search.focus();
    search.select();
    void find();
  }

  return { open };
}
