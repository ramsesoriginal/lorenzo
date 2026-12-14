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
