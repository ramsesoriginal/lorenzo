// Who wrote a part, in the world (ADR 0564): its bylines, in order, each an entry or a name typed
// for it. Write shows them in a quiet chip under the part's title, which opens the Byline menu;
// Read and print set them in a line under the part's title, whose entries open their cards.
import {
  closeDialog,
  fadeOnDismiss,
  type MenuItem,
  openDialog,
  openMenu,
} from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { type Byline, bylineWords } from './byline-words';
import { BRANDING_CSS_URL } from './config';
import { cardOpenFor, closeEntryDialog, el } from './entry-dialog';
import { pickEntry } from './entry-picker';
import { openEntryCard } from './mentions';
import { readOutlineTexts } from './outline-texts';

const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;

/** The parts that carry bylines; an Edition or a Book has none. */
export const CARRIES_BYLINES: ReadonlySet<string> = new Set([
  'chapter',
  'scene_telling',
  'scene',
  'carrier',
]);

/** The line Read and print set under a part's title: each entry's name opens its card. */
export function bylineLine(tenant: string, bylines: readonly Byline[]) {
  const line = el('p', '', 'read-byline');
  line.append('by ');
  bylines.forEach((byline, i) => {
    if (i) line.append(i === bylines.length - 1 ? ' and ' : ', ');
    const id = byline.entity_id;
    if (!id) {
      line.append(byline.name);
      return;
    }
    const name = el('button', byline.name, 'byline-name');
    name.type = 'button';
    name.addEventListener('click', (event) => {
      if (cardOpenFor(name)) closeEntryDialog();
      // Opened by a key, the card takes focus, and gives it back to the name.
      else {
        const key = event.detail === 0;
        void openEntryCard(name, tenant, id, key, key ? name : null);
      }
    });
    line.append(name);
  });
  return line;
}

/** Set the bylines of `id`, read first for its version; answers those it now has. */
export async function setBylines(tenant: string, id: string, bylines: readonly Byline[]) {
  const path = { tenant_id: tenant, id };
  const current = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', { params: { path } }),
  );
  const saved = await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/bylines', {
      params: { path, header: { 'if-match': current.version } },
      body: {
        bylines: bylines.map((b) => (b.entity_id ? { entity_id: b.entity_id } : { name: b.name })),
      },
    }),
  );
  return saved.bylines;
}

/** The entries the bylines of the work `work` name, each once, in the order the work has them. */
export async function namedInWork(tenant: string, work: string): Promise<Byline[]> {
  const found = new Map<string, Byline>();
  for (const part of await readOutlineTexts(tenant, work))
    for (const byline of part.bylines ?? [])
      if (byline.entity_id && !found.has(byline.entity_id)) found.set(byline.entity_id, byline);
  return [...found.values()];
}

/** Ask for a name that is no entry: the name, trimmed, or null when the dialog closes. */
function askName(): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = el('dialog', '', 'share-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', 'A name that is no entry');
    heading.id = `byline-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const input = el('input', '', 'text-input');
    input.maxLength = 200;
    input.required = true;
    input.setAttribute('aria-label', 'Name');
    const note = el('p', 'Such as “A friend of the paper” or “The Editor”.', 'caption');
    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    const ok = el('button', 'Add byline', 'btn btn-primary');
    ok.type = 'submit';
    row.append(cancel, ok);
    form.append(heading, input, note, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: string | null = null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      answer = input.value.replace(/\s+/g, ' ').trim() || null;
      closeDialog(dialog);
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    input.focus();
  });
}

/**
 * The chip under a part's title in Write: its bylines, or "Add a byline", and the Byline menu.
 * `work` is the work the part is in, whose named entries the menu offers first. Each change says
 * itself with `done`, with Undo (ADR 0540); one that fails says why with `failed`.
 */
export function bylineChip(options: {
  tenant: string;
  part: string;
  work: string;
  bylines: readonly Byline[];
  done(title: string, undo: () => Promise<void>): void;
  failed(text: string): void;
}) {
  const { tenant, part, work } = options;
  const chip = el('button', '', 'byline-chip');
  chip.type = 'button';
  chip.setAttribute('aria-haspopup', 'menu');
  let now: readonly Byline[] = [];
  const show = (bylines: readonly Byline[]) => {
    now = bylines;
    chip.textContent = bylines.length ? bylineWords(bylines) : 'Add a byline';
    chip.dataset.empty = String(!bylines.length);
  };
  show(options.bylines);

  const change = async (next: readonly Byline[], title: string) => {
    const before = now;
    try {
      show(await setBylines(tenant, part, next));
      options.done(title, async () => show(await setBylines(tenant, part, before)));
    } catch (error) {
      options.failed(error instanceof Error ? error.message : 'The byline could not be changed.');
    }
  };
  const named = (byline: Byline) => `“${byline.name}”`;
  const add = (byline: Byline) => void change([...now, byline], `Byline: ${byline.name}`);
  const move = (from: number, to: number) => {
    const next = [...now];
    const [byline] = next.splice(from, 1);
    if (!byline) return;
    next.splice(to, 0, byline);
    void change(next, `Moved ${named(byline)} ${to < from ? 'up' : 'down'}`);
  };

  chip.addEventListener('click', async () => {
    const mine = new Set(now.flatMap((b) => (b.entity_id ? [b.entity_id] : [])));
    // The entries this work's bylines name already come first: who usually signs in it.
    const offered = (await namedInWork(tenant, work).catch(() => [])).filter(
      (b) => b.entity_id && !mine.has(b.entity_id),
    );
    const items: MenuItem[] = [
      { heading: 'Who wrote it, in the world' },
      ...offered.map((byline) => ({ label: byline.name, run: () => add(byline) })),
      {
        label: 'Find an entry…',
        icon: 'search',
        run: async () => {
          const found = await pickEntry(tenant, 'Who wrote it, in the world');
          if (found && !mine.has(found.id)) add({ entity_id: found.id, name: found.name });
        },
      },
      {
        label: 'Type a name…',
        run: async () => {
          const name = await askName();
          if (name) add({ name });
        },
      },
    ];
    if (now.length) {
      items.push({ separator: true }, { heading: 'In use' });
      now.forEach((byline, i) => {
        const id = byline.entity_id;
        if (id)
          items.push({
            label: `Card of ${named(byline)}`,
            run: () => void openEntryCard(chip, tenant, id, true, chip),
          });
        if (i > 0) items.push({ label: `Move ${named(byline)} up`, run: () => move(i, i - 1) });
        if (i < now.length - 1)
          items.push({ label: `Move ${named(byline)} down`, run: () => move(i, i + 1) });
        items.push({
          label: `Remove ${named(byline)}`,
          icon: 'delete',
          run: () =>
            void change(
              now.filter((_, at) => at !== i),
              `Removed the byline ${named(byline)}`,
            ),
        });
      });
      items.push(
        { separator: true },
        { label: 'No byline', run: () => void change([], 'No byline') },
      );
    }
    openMenu(chip, items, { label: 'Byline', sprite: SPRITE });
  });
  return chip;
}
