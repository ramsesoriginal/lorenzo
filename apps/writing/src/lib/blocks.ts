// What a part of a page can do from its menu and from the selection bar (ADR 0494, W3): split
// here, make a Chapter or a Scene, copy a link. The checks and the operations are the API's; this
// only asks, and says in words why a thing cannot be done.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { boundaryBefore } from './blocks-pure';
import { sourceOffset } from './manuscript-split';

/** A plain question for a title. Resolves the trimmed words, or null when dismissed. */
export function askTitle(
  question: string,
  confirm: string,
  initial = '',
  /** A line under the field: where the name shows. */
  note = '',
  /** What the name is for, marked on the page while the question is open, with no scrim over it. */
  marks: HTMLElement[] = [],
): Promise<string | null> {
  return ask({ question, confirm, initial, note, marks }).then((answer) => answer?.title || null);
}

/**
 * The name of a Scene made from blocks (ADR 0552): it may be left blank, and a check says whether
 * it is shown above the Scene's text, off at first. Resolves null when dismissed.
 */
export function askScene(
  marks: HTMLElement[] = [],
): Promise<{ title: string; showsTitle: boolean } | null> {
  return ask({
    question: 'Name the new Scene',
    confirm: 'Make a Scene',
    note: 'Left blank, it is named after its first words.',
    marks,
    optional: true,
    toggle: 'Show its title in the text',
  }).then((answer) => answer && { title: answer.title, showsTitle: answer.toggled });
}

function ask(options: {
  question: string;
  confirm: string;
  initial?: string;
  note?: string;
  marks?: HTMLElement[];
  /** The name may be left blank. */
  optional?: boolean;
  /** A check under the name, off at first. */
  toggle?: string;
}): Promise<{ title: string; toggled: boolean } | null> {
  const { question, confirm, initial = '', note = '', marks = [] } = options;
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    if (marks.length) {
      dialog.classList.add('ask-marked');
      for (const mark of marks) mark.dataset.making = '';
      marks[0]?.scrollIntoView({ block: 'center' });
    }
    const form = document.createElement('form');
    form.className = 'stack-tight';
    const heading = document.createElement('h2');
    heading.textContent = question;
    heading.id = `ask-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const input = document.createElement('input');
    input.className = 'text-input';
    input.maxLength = 300;
    input.required = !options.optional;
    input.value = initial;
    input.setAttribute('aria-label', 'Title');
    const row = document.createElement('div');
    row.className = 'row';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'btn btn-primary';
    ok.textContent = confirm;
    row.append(cancel, ok);
    form.append(heading, input);
    if (note) {
      const line = document.createElement('p');
      line.className = 'caption';
      line.textContent = note;
      form.append(line);
    }
    const check = document.createElement('input');
    check.type = 'checkbox';
    if (options.toggle) {
      const label = document.createElement('label');
      label.className = 'row';
      label.append(check, document.createTextNode(` ${options.toggle}`));
      form.append(label);
    }
    form.append(row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: { title: string; toggled: boolean } | null = null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = input.value.trim();
      answer = title || options.optional ? { title, toggled: check.checked } : null;
      closeDialog(dialog);
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      for (const mark of marks) delete mark.dataset.making;
      resolve(answer);
    });
    openDialog(dialog);
    input.focus();
  });
}

export type Outline = { version: string; elements: { id: string }[] };

/** Make the chosen parts, which must follow one another, into a new Chapter or Scene. */
export async function extractParts(
  tenant: string,
  entry: string,
  outline: Outline,
  ids: string[],
  kind: 'Chapter' | 'Scene',
  title: string,
  /** A Scene's title shown above its text (ADR 0552). */
  showsTitle = false,
): Promise<string> {
  const at = ids.map((id) => outline.elements.findIndex((e) => e.id === id));
  if (at.some((i) => i < 0))
    throw new Error('Save this page first: a part that is not saved yet cannot be moved.');
  const sorted = [...at].sort((a, b) => a - b);
  const first = sorted[0] as number;
  const last = sorted[sorted.length - 1] as number;
  if (last - first + 1 !== sorted.length)
    throw new Error(
      `Choose parts that follow one another: ${kind === 'Chapter' ? 'a Chapter' : 'a Scene'} is made from a run of the page.`,
    );
  const elements = outline.elements.slice(first, last + 1).map((e) => e.id);
  const operation = crypto.randomUUID();
  const params = {
    path: { tenant_id: tenant, id: entry, operation_id: operation },
    header: { 'if-match': outline.version },
  };
  if (kind === 'Scene')
    await unwrap(
      await client.POST(
        '/tenants/{tenant_id}/writing/entries/{id}/scene-extractions/{operation_id}',
        {
          params,
          body: {
            scene_id: crypto.randomUUID(),
            telling_id: crypto.randomUUID(),
            name: title,
            elements,
            shows_title: showsTitle,
          },
        },
      ),
    );
  else
    await unwrap(
      await client.POST('/tenants/{tenant_id}/writing/entries/{id}/extractions/{operation_id}', {
        params,
        body: { chapter_id: crypto.randomUUID(), name: title, elements },
      }),
    );
  return operation;
}

/** Split a saved text block at the start of the section the caret is in. */
export async function splitAtCaret(
  tenant: string,
  entry: string,
  payload: string,
  caret: number,
): Promise<{ operation: string; second: string }> {
  const available = await unwrap(
    await client.GET(
      '/tenants/{tenant_id}/writing/entries/{id}/payloads/{payload_id}/split-points',
      {
        params: { path: { tenant_id: tenant, id: entry, payload_id: payload } },
      },
    ),
  );
  if (!available.points.length)
    throw new Error(available.explanation ?? 'There is no safe place to split this text.');
  const boundary = boundaryBefore(available.source, caret);
  const offset = boundary === null ? -1 : sourceOffset(available.source, boundary);
  const point = available.points.find((item) => item.offset === offset);
  if (!point)
    throw new Error(
      'Put the cursor in the section that should start the second block. A split falls between whole sections, after a blank line, never inside a list, a quotation or a footnote.',
    );
  const operation = crypto.randomUUID();
  const second = crypto.randomUUID();
  await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/splits/{operation_id}', {
      params: {
        path: { tenant_id: tenant, id: entry, operation_id: operation },
        header: { 'if-match': available.version },
      },
      body: { payload_id: payload, second_payload_id: second, offset },
    }),
  );
  return { operation, second };
}

/** Split a text block where its section at `at` (in the text as the page shows it) starts. */
export async function splitAtOffset(
  tenant: string,
  entry: string,
  payload: string,
  at: number,
): Promise<{ operation: string; second: string }> {
  const available = await unwrap(
    await client.GET(
      '/tenants/{tenant_id}/writing/entries/{id}/payloads/{payload_id}/split-points',
      {
        params: { path: { tenant_id: tenant, id: entry, payload_id: payload } },
      },
    ),
  );
  const offset = sourceOffset(available.source, at);
  if (!available.points.some((item) => item.offset === offset))
    throw new Error(
      available.explanation ??
        'These paragraphs can’t be split from the rest of their block: a list, a quotation or a footnote holds them together. Choose the whole block.',
    );
  const operation = crypto.randomUUID();
  const second = crypto.randomUUID();
  await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/splits/{operation_id}', {
      params: {
        path: { tenant_id: tenant, id: entry, operation_id: operation },
        header: { 'if-match': available.version },
      },
      body: { payload_id: payload, second_payload_id: second, offset },
    }),
  );
  return { operation, second };
}

/**
 * Split a saved text block where the section after the caret starts, so that what follows the
 * caret's paragraph can be placed there (ADR 0552). Null when the caret is in its last section,
 * or no safe place follows it: then there is nothing to split.
 */
export async function splitAfterCaret(
  tenant: string,
  entry: string,
  payload: string,
  caret: number,
): Promise<{ operation: string; second: string } | null> {
  const available = await unwrap(
    await client.GET(
      '/tenants/{tenant_id}/writing/entries/{id}/payloads/{payload_id}/split-points',
      {
        params: { path: { tenant_id: tenant, id: entry, payload_id: payload } },
      },
    ),
  );
  const at = sourceOffset(available.source, caret);
  const offsets = available.points.map((point) => point.offset).filter((offset) => offset > at);
  if (!offsets.length) return null;
  const operation = crypto.randomUUID();
  const second = crypto.randomUUID();
  await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/splits/{operation_id}', {
      params: {
        path: { tenant_id: tenant, id: entry, operation_id: operation },
        header: { 'if-match': available.version },
      },
      body: { payload_id: payload, second_payload_id: second, offset: Math.min(...offsets) },
    }),
  );
  return { operation, second };
}

const SPLIT = 'lorenzo:writing:split';

/** Keep the receipt of a split for this tab, so the page it reloads to can offer Undo. */
export function rememberSplit(
  entry: string,
  operation: string,
  kind: 'splits' | 'extractions' = 'splits',
  part: 'Chapter' | 'Scene' = 'Chapter',
) {
  try {
    sessionStorage.setItem(SPLIT, JSON.stringify({ entry, operation, kind, part }));
  } catch {
    // Undo is a convenience.
  }
}

/** The split this tab made on `entry`, once: reading it forgets it. */
export function takeSplit(
  entry: string,
): { operation: string; kind: 'splits' | 'extractions'; part: 'Chapter' | 'Scene' } | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(SPLIT) ?? 'null');
    sessionStorage.removeItem(SPLIT);
    return value?.entry === entry && typeof value.operation === 'string'
      ? {
          operation: value.operation,
          kind: value.kind === 'extractions' ? 'extractions' : 'splits',
          part: value.part === 'Scene' ? 'Scene' : 'Chapter',
        }
      : null;
  } catch {
    return null;
  }
}

/** Join the two texts a split made, while the entry is as `version` says. */
export async function undoSplit(
  tenant: string,
  entry: string,
  operation: string,
  /**
   * The entry's version, to undo whatever its texts are now. Without one the server checks that the
   * texts are as the operation left them, and refuses if not (ADR 0543): the page's history does so.
   */
  version: string | null,
  kind: 'splits' | 'extractions' = 'splits',
): Promise<void> {
  const params = {
    path: { tenant_id: tenant, id: entry, operation_id: operation },
    ...(version ? { header: { 'if-match': version } } : {}),
  };
  if (kind === 'extractions')
    await unwrap(
      await client.DELETE('/tenants/{tenant_id}/writing/entries/{id}/extractions/{operation_id}', {
        params,
      }),
    );
  else
    await unwrap(
      await client.DELETE('/tenants/{tenant_id}/writing/entries/{id}/splits/{operation_id}', {
        params,
      }),
    );
}

/** Choose the Chapter or Edition a part is to move to. Resolves it, or null when dismissed. */
export function askDestination(
  tenant: string,
  current: string,
): Promise<{ id: string; name: string } | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    const form = document.createElement('form');
    form.className = 'stack-tight';
    const heading = document.createElement('h2');
    heading.textContent = 'Move to another Chapter';
    heading.id = `destination-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'text-input';
    input.placeholder = 'Chapter or Edition title';
    input.setAttribute('aria-label', 'Destination title');
    const found = document.createElement('div');
    found.className = 'stack-tight';
    const status = document.createElement('p');
    status.className = 'caption';
    status.setAttribute('role', 'status');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    form.append(heading, input, found, status, cancel);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: { id: string; name: string } | null = null;
    const search = async () => {
      status.textContent = 'Searching…';
      found.replaceChildren();
      try {
        const page = await unwrap(
          await client.GET('/tenants/{tenant_id}/entities', {
            params: {
              path: { tenant_id: tenant },
              query: { kind: ['edition', 'chapter'], q: input.value.trim(), size: 10 },
            },
          }),
        );
        for (const candidate of page.items.filter((item) => item.id !== current)) {
          const choice = document.createElement('button');
          choice.type = 'button';
          choice.className = 'btn btn-secondary';
          choice.textContent = candidate.name;
          choice.addEventListener('click', () => {
            answer = { id: candidate.id, name: candidate.name };
            closeDialog(dialog);
          });
          found.append(choice);
        }
        status.textContent = found.children.length
          ? ''
          : 'No matching Chapters. Try another title.';
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'The search failed.';
      }
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void search();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    input.focus();
    void search();
  });
}

/** Move one text or picture to the end of another Chapter, while both are as the outlines say. */
export async function moveBlock(
  tenant: string,
  entry: string,
  payload: string,
  sourceVersion: string,
  destination: string,
  destinationVersion: string,
  /** The element it lands before; at the end without one. */
  before: string | null = null,
) {
  return unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/payloads/{payload_id}/move', {
      params: {
        path: { tenant_id: tenant, id: entry, payload_id: payload },
        header: { 'if-match': sourceVersion },
      },
      body: {
        destination_id: destination,
        destination_version: destinationVersion,
        before_element_id: before,
      },
    }),
  );
}
