// Placing what was written elsewhere in a work (ADR 0341, RFC 0058's "A Scene from elsewhere…"):
// a Chapter on its own, or a Scene, which is told here and stays shared with every place that
// uses it. One dialog finds it by its name.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { outlineOf } from './composition';

export type PartKind = 'chapter' | 'scene';

type Found = { id: string; name: string };

const WORDS: Record<PartKind, { title: string; note: string; none: string; label: string }> = {
  chapter: {
    title: 'Place a chapter you wrote before',
    note: 'A chapter on its own, not yet in a book. It moves here with its text.',
    none: 'No chapter on its own has that name.',
    label: 'Find a chapter',
  },
  scene: {
    title: 'Use a Scene from elsewhere',
    note: 'It is shared: edits to it change every place that uses it.',
    none: 'No Scene has that name.',
    label: 'Find a Scene',
  },
};

/** What can be placed: Chapters that are in no outline yet, or any Scene, by name. */
async function search(tenant: string, kind: PartKind, q: string, except: string): Promise<Found[]> {
  const found = await unwrap(
    await client.GET('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id: tenant }, query: { page: 1, size: 10, kind: [kind], q } },
    }),
  );
  if (kind === 'scene') return found.items.map(({ id, name }) => ({ id, name }));
  const free = await Promise.all(
    found.items
      .filter((item) => item.id !== except)
      .map(async (item) => ((await outlineOf(tenant, item.id)).parent_id ? null : item)),
  );
  return free.flatMap((item) => (item ? [{ id: item.id, name: item.name }] : []));
}

/** Ask which Chapter or Scene to place; resolves it, or null when dismissed. */
export function choosePart(tenant: string, kind: PartKind, except: string): Promise<Found | null> {
  const words = WORDS[kind];
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    const form = document.createElement('form');
    form.className = 'stack-tight';
    const heading = document.createElement('h2');
    heading.textContent = words.title;
    heading.id = `place-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const note = document.createElement('p');
    note.className = 'caption';
    note.textContent = words.note;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'text-input';
    input.setAttribute('aria-label', words.label);
    input.placeholder = 'Its name';
    const results = document.createElement('ul');
    results.className = 'place-results';
    results.setAttribute('aria-label', 'Found');
    const status = document.createElement('p');
    status.className = 'caption';
    status.setAttribute('role', 'status');
    const row = document.createElement('div');
    row.className = 'row';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    const find = document.createElement('button');
    find.type = 'submit';
    find.className = 'btn btn-primary';
    find.textContent = 'Find';
    row.append(cancel, find);
    form.append(heading, note, input, status, results, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: Found | null = null;
    // Only the last search shows its answer: one typed while another is under way replaces it.
    let asked = 0;
    const run = async () => {
      const mine = ++asked;
      status.textContent = 'Finding…';
      results.replaceChildren();
      try {
        const found = await search(tenant, kind, input.value.trim(), except);
        if (mine !== asked) return;
        status.textContent = found.length
          ? `${found.length} found. Choose one to place it here.`
          : words.none;
        for (const part of found) {
          const item = document.createElement('li');
          const choose = document.createElement('button');
          choose.type = 'button';
          choose.className = 'btn btn-text';
          choose.textContent = part.name;
          choose.addEventListener('click', () => {
            answer = part;
            closeDialog(dialog);
          });
          item.append(choose);
          results.append(item);
        }
      } catch (error) {
        if (mine !== asked) return;
        status.textContent = error instanceof Error ? error.message : 'Nothing could be found.';
      }
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    input.focus();
    void run();
  });
}

/** Place `part` at the end of `parent`'s outline: a Chapter as it is, a Scene as a telling of it.
 * Answers the id placed and the outline as it was, for Undo. */
export async function placePart(tenant: string, parent: string, kind: PartKind, part: Found) {
  const placed =
    kind === 'chapter'
      ? part.id
      : (
          await unwrap(
            await client.POST('/tenants/{tenant_id}/writing/tellings', {
              params: { path: { tenant_id: tenant } },
              body: {
                id: crypto.randomUUID(),
                name: part.name,
                scene_id: part.id,
                uses_scene_manuscript: true,
                shows_title: true,
              },
            }),
          )
        ).id;
  const outline = await outlineOf(tenant, parent);
  const before = outline.elements.map((element) => element.id);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': outline.version } },
      body: { elements: [...before, placed] },
    }),
  );
  return { placed, before };
}

/** Put `parent`'s outline back as `before`. */
export async function composeAs(tenant: string, parent: string, before: string[]) {
  const outline = await outlineOf(tenant, parent);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': outline.version } },
      body: { elements: before },
    }),
  );
}
