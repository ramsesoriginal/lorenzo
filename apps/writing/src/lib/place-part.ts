// Placing what was written elsewhere in a work (ADR 0341, RFC 0058's "A Scene from elsewhere…"):
// a Chapter on its own, or a Scene, told here with the text the writer chooses (ADR 0552): its
// own, shared with every place that uses it, a copy to rewrite, or a new, empty text of the same
// moment. One dialog finds it by its name, then asks which text.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { outlineOf } from './composition';

export type PartKind = 'chapter' | 'scene';

type Found = { id: string; name: string };

/** The text a Scene is told with here (ADR 0552). */
export type SceneText = 'shared' | 'copy' | 'new';

const TEXTS: [SceneText, string, string][] = [
  ['shared', 'Its text, shared', 'Edits here change every place that uses this Scene.'],
  ['copy', 'A copy to rewrite', 'Its words as they are now, this place’s own from here on.'],
  [
    'new',
    'A new text of the same moment',
    'An empty text of its own: the same Scene, told again, by someone else or another way.',
  ],
];

const WORDS: Record<PartKind, { title: string; note: string; none: string; label: string }> = {
  chapter: {
    title: 'Place a chapter you wrote before',
    note: 'A chapter on its own, not yet in a book. It moves here with its text.',
    none: 'No chapter on its own has that name.',
    label: 'Find a chapter',
  },
  scene: {
    title: 'Use a Scene from elsewhere',
    note: 'Find it by its name, then choose which text to tell it with here.',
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

/** Ask which Chapter or Scene to place, and for a Scene which text; null when dismissed. */
export function choosePart(
  tenant: string,
  kind: PartKind,
  except: string,
): Promise<(Found & { text: SceneText }) | null> {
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
    let answer: (Found & { text: SceneText }) | null = null;
    /** A Scene was chosen: which text it is told with here, in place of the search. */
    const askText = (part: Found) => {
      const choice = document.createElement('fieldset');
      choice.className = 'stack-tight place-text';
      const legend = document.createElement('legend');
      legend.textContent = `Tell “${part.name}” here with`;
      choice.append(legend);
      for (const [value, label, hint] of TEXTS) {
        const option = document.createElement('label');
        option.className = 'place-text-option';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'text';
        radio.value = value;
        radio.checked = value === 'shared';
        const words = document.createElement('span');
        const strong = document.createElement('strong');
        strong.textContent = label;
        const small = document.createElement('span');
        small.className = 'caption';
        small.textContent = hint;
        words.append(strong, small);
        option.append(radio, words);
        choice.append(option);
      }
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-secondary';
      back.textContent = 'Back';
      const place = document.createElement('button');
      place.type = 'submit';
      place.className = 'btn btn-primary';
      place.textContent = 'Place it';
      const actions = document.createElement('div');
      actions.className = 'row';
      actions.append(cancel, back, place);
      const searching = [note, input, status, results, row];
      for (const node of searching) node.hidden = true;
      form.append(choice, actions);
      chosen = () => {
        const text = (form.querySelector<HTMLInputElement>('input[name="text"]:checked')?.value ??
          'shared') as SceneText;
        answer = { ...part, text };
        closeDialog(dialog);
      };
      back.addEventListener('click', () => {
        chosen = null;
        choice.remove();
        actions.remove();
        row.prepend(cancel);
        for (const node of searching) node.hidden = false;
        input.focus();
      });
      choice.querySelector<HTMLInputElement>('input:checked')?.focus();
    };
    /** What submitting the form does once a Scene is chosen: place it. */
    let chosen: (() => void) | null = null;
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
            if (kind === 'scene') return askText(part);
            answer = { ...part, text: 'shared' };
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
      if (chosen) chosen();
      else void run();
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

/**
 * Place `part` in `parent`'s outline, after its text block `after`, or at the end: a Chapter as
 * it is, a Scene as a telling of it with the text chosen, its title not shown (ADR 0552). Answers
 * the id placed and the outline as it was, for Undo.
 */
export async function placePart(
  tenant: string,
  parent: string,
  kind: PartKind,
  part: Found & { text: SceneText },
  after: string | null = null,
) {
  let placed = part.id;
  if (kind === 'scene') {
    const telling = await unwrap(
      await client.POST('/tenants/{tenant_id}/writing/tellings', {
        params: { path: { tenant_id: tenant } },
        body: {
          id: crypto.randomUUID(),
          name: part.name,
          scene_id: part.id,
          uses_scene_manuscript: part.text !== 'new',
          shows_title: false,
        },
      }),
    );
    placed = telling.id;
    // A copy: told with its text, then given a copy of it as its own (ADR 0342's independent).
    if (part.text === 'copy')
      await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/tellings/{id}/independent', {
          params: {
            path: { tenant_id: tenant, id: placed },
            header: { 'if-match': (await outlineOf(tenant, placed)).version },
          },
        }),
      );
  }
  const outline = await outlineOf(tenant, parent);
  const before = outline.elements.map((element) => element.id);
  const at = after === null || kind === 'chapter' ? -1 : before.indexOf(after);
  const next = at < 0 ? [...before, placed] : before.toSpliced(at + 1, 0, placed);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': outline.version } },
      body: { elements: next },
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
