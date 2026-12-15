// "This is…" (the prototype's, RFC 0058): link the selected words to an entry. The selection is
// taken when it opens, from the text's source, so the dialog keeps it whatever has the focus, in
// the formatted layout as in the source. It lists the entries whose names match what is typed in
// its search, the selected words to begin with; Enter takes the first. The link is written into
// the text as typing is, so Undo takes it back.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import type { Editor } from '@lorenzo/lorenzoscript-editor';
import { client, unwrap } from './api';
import { el } from './entry-dialog';
import { entrySearch, entrySearchParts } from './entry-picker';
import { linked, trimmed } from './link-words';
import { reviewedLink } from './reviewed-link';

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
    const { search, list, status } = entrySearchParts();
    search.value = words;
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

    const searching = entrySearch(tenant, { search, list, status }, (entry) => {
      pick(entry.id).catch((error) => {
        status.textContent =
          error instanceof Error ? error.message : 'The entry could not be read.';
      });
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
      searching.stop();
      dialog.remove();
      // Back in the text, the words still selected.
      if (!done) editor.select(start, end);
    });
    openDialog(dialog);
    search.focus();
    search.select();
    void searching.find();
  }

  return { open };
}

/**
 * "Link to a part…" (ADR 0568): the selected words become a cross-reference to a part of the
 * work, `[[#id|words]]`, or with nothing selected `[[#id]]` is written at the caret, showing the
 * part's number. It lists the parts in reading order, with their numbers, narrowed by its search.
 */
export function partLinker(
  text: HTMLTextAreaElement,
  editor: Editor,
  parts: () => { id: string; label: string }[],
  options: { linked?(title: string): void } = {},
) {
  function open() {
    const source = text.value;
    const [start, end] = trimmed(source, text.selectionStart, text.selectionEnd);
    const words = source.slice(start, end);

    const dialog = el('dialog', '', 'share-dialog link-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', words ? `Link “${words}” to a part` : 'Link to a part');
    heading.id = `part-link-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const search = el('input', '', 'text-input');
    search.type = 'search';
    search.setAttribute('aria-label', 'Find a part');
    search.placeholder = 'A number or a title';
    const list = el('div', '', 'stack-tight link-picks');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Parts');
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
    const pick = async (id: string, label: string) => {
      if (text.value !== source) {
        status.textContent = 'The text changed while this was open. Close it and select again.';
        return;
      }
      const markup = start === end ? `[[#${id}]]` : reviewedLink(source, start, end, `#${id}`);
      if (!markup) {
        status.textContent = 'These words can’t hold a link: select words in plain text.';
        return;
      }
      done = true;
      closeDialog(dialog);
      text.value = source.slice(0, start) + markup + source.slice(end);
      await editor.refresh();
      text.dispatchEvent(new Event('input', { bubbles: true }));
      editor.select(start + markup.length);
      options.linked?.(words ? `“${words}” links to ${label}` : `Linked ${label}`);
    };
    const show = () => {
      const query = search.value.trim().toLowerCase();
      const found = parts().filter((part) => part.label.toLowerCase().includes(query));
      list.replaceChildren(
        ...found.map((part) => {
          const button = el('button', part.label, 'btn btn-text link-pick');
          button.type = 'button';
          button.dataset.pick = part.id;
          button.addEventListener('click', () => void pick(part.id, part.label));
          return button;
        }),
      );
      status.textContent = found.length
        ? `${found.length} ${found.length === 1 ? 'part' : 'parts'}`
        : 'No part of this work has these words.';
    };
    search.addEventListener('input', show);
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeDialog(dialog);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      list.querySelector<HTMLButtonElement>('[data-pick]')?.click();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!done) editor.select(start, end);
    });
    show();
    openDialog(dialog);
    search.focus();
  }
  return { open };
}
