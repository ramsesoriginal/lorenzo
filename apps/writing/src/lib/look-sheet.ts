// A work's look (ADR 0553): how Read and print show an Edition, or a Chapter or Scene that stands
// alone. The page you write on stays ink on white; it takes the look's type and measure only.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';

export type Look = 'plain' | 'book' | 'tome' | 'scroll' | 'newspaper';

/** Each look, with the one sentence the Look sheet says about it. */
export const LOOKS: readonly { value: Look; label: string; line: string }[] = [
  {
    value: 'plain',
    label: 'Plain',
    line: 'Your words, nothing added. Notes at the end of each chapter.',
  },
  {
    value: 'book',
    label: 'Book',
    line: 'A title page, centred headings, a drop capital. Notes at the end of each chapter.',
  },
  {
    value: 'tome',
    label: 'Tome',
    line: 'An old book: small capitals, ruled headings with an ornament, notes in the margin.',
  },
  { value: 'scroll', label: 'Scroll', line: 'One long column, no breaks between chapters.' },
  // An Edition's only: its pieces are what the look lays out (ADR 0544).
  {
    value: 'newspaper',
    label: 'Newspaper',
    line: 'Pieces side by side on a three-column page, each in its slot.',
  },
];

export const lookLabel = (look: Look) => LOOKS.find((x) => x.value === look)?.label ?? 'Plain';

/** Set the look of `id`, read first for its version; answers the look it now has. */
export async function setLook(tenant: string, id: string, look: Look): Promise<Look> {
  const current = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
      params: { path: { tenant_id: tenant, id } },
    }),
  );
  const saved = await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/look', {
      params: { path: { tenant_id: tenant, id }, header: { 'if-match': current.version } },
      body: { look },
    }),
  );
  return saved.look;
}

/** A small picture of a page in the look: a title, a few lines, and what the look adds. */
function preview(look: Look): HTMLElement {
  const page = document.createElement('span');
  page.className = 'look-preview';
  page.dataset.look = look;
  page.setAttribute('aria-hidden', 'true');
  for (const part of ['title', 'rule', 'line', 'line', 'line', 'note']) {
    const bit = document.createElement('span');
    bit.className = `look-${part}`;
    page.append(bit);
  }
  return page;
}

/** The Look sheet: the looks, each with a picture and a sentence; Newspaper only for an Edition.
 * Resolves the look chosen, or null when dismissed or when the same look is chosen again. */
export function askLook(name: string, current: Look, edition = false): Promise<Look | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'look-sheet';
    const form = document.createElement('form');
    form.className = 'stack-tight';
    const heading = document.createElement('h2');
    heading.textContent = 'Look';
    heading.id = `look-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const intro = document.createElement('p');
    intro.className = 'caption';
    intro.textContent = `How Read and print show “${name}”. The page you write on stays plain.`;
    const group = document.createElement('div');
    group.className = 'look-choices';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Look');
    for (const { value, label, line } of LOOKS) {
      if (value === 'newspaper' && !edition) continue;
      const choice = document.createElement('label');
      choice.className = 'look-choice';
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'look';
      radio.value = value;
      radio.checked = value === current;
      const words = document.createElement('span');
      words.className = 'look-words';
      const strong = document.createElement('strong');
      strong.textContent = label;
      const said = document.createElement('span');
      said.textContent = line;
      words.append(strong, said);
      choice.append(radio, preview(value), words);
      group.append(choice);
    }
    const row = document.createElement('div');
    row.className = 'row';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'btn btn-primary';
    ok.textContent = 'Use this look';
    row.append(cancel, ok);
    form.append(heading, intro, group, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: Look | null = null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const chosen = form.querySelector<HTMLInputElement>('input[name="look"]:checked')?.value;
      answer = chosen && chosen !== current ? (chosen as Look) : null;
      closeDialog(dialog);
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    form.querySelector<HTMLInputElement>('input[name="look"]:checked')?.focus();
  });
}
