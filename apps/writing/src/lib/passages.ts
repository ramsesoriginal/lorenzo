// Restricted passages on the page (ADR 0546 R4): "Who can see this…" makes blocks a passage in
// their place, chooses its readers, or returns it to the text; each is one step of the page's
// history. A passage is a text of the work with readers of its own: the page draws it where it
// stands, edited like any other text, with a neutral badge in words beside it.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, LorenzoApiError, unwrap } from './api';
import { splitAtOffset } from './blocks';
import { type Audience, entryAudience } from './passages-pure';
import { type Candidate, candidateRow, candidates } from './share';
import type { Readers } from './share-words';
import { readersInWords } from './share-words';

export type PassageReaders = { readers: Readers; words: string; names: Map<string, string> };

const path = (tenant: string, information: string) => ({
  tenant_id: tenant,
  information_id: information,
});

/** Who reads the passage, and the badge's words for it. */
export async function readPassage(tenant: string, passage: string): Promise<PassageReaders> {
  const [audience, knowers] = await Promise.all([
    client
      .GET('/tenants/{tenant_id}/information/{information_id}/audience', {
        params: { path: path(tenant, passage) },
      })
      .then(unwrap),
    client
      .GET('/tenants/{tenant_id}/information/{information_id}/knowers', {
        params: { path: path(tenant, passage) },
      })
      .then(unwrap),
  ]);
  const names = new Map<string, string>();
  for (const k of knowers) {
    const id = k.knower_entity_id ?? k.player_id;
    if (id) names.set(id, k.name ?? 'someone');
  }
  const readers: Readers = {
    is_public: audience.is_public,
    entity_ids: audience.entity_ids ?? [],
    player_ids: audience.player_ids ?? [],
  };
  return { readers, words: readersInWords(readers, names), names };
}

/** Give the passage these readers. */
export async function setPassageReaders(tenant: string, passage: string, readers: Readers) {
  const read = await client.GET('/tenants/{tenant_id}/information/{information_id}/audience', {
    params: { path: path(tenant, passage) },
  });
  await unwrap(read);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/information/{information_id}/audience', {
      params: {
        path: path(tenant, passage),
        header: { 'if-match': read.response.headers.get('etag') ?? '' },
      },
      body: {
        is_public: readers.is_public,
        entity_ids: [...new Set(readers.entity_ids)].sort(),
        player_ids: [...new Set(readers.player_ids)].sort(),
      },
    }),
  );
}

async function audienceOf(tenant: string, information: string): Promise<Audience> {
  const found = await unwrap(
    await client.GET('/tenants/{tenant_id}/information/{information_id}/audience', {
      params: { path: path(tenant, information) },
    }),
  );
  return {
    is_public: found.is_public,
    entity_ids: found.entity_ids ?? [],
    player_ids: found.player_ids ?? [],
  };
}

/**
 * The entry reaches its passages' readers (ADR 0546): each reads the entry's name and the passages
 * that are theirs, and nothing else of its text. `work` is the entry's text; `dropped`, readers a
 * passage no longer gives the entry. `readers`, when given, is the text's audience as it will be.
 */
export async function entryReaches(
  tenant: string,
  entry: string,
  options: { work?: string | null; readers?: Audience; dropped?: Audience | null } = {},
) {
  // An entry without an outline of its own (a Book) holds no passages.
  const outline = await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
    params: { path: { tenant_id: tenant, id: entry } },
  });
  const elements = outline.response.status === 404 ? [] : (await unwrap(outline)).elements;
  const passages = await Promise.all(
    elements.filter((e) => e.kind === 'passage').map((e) => audienceOf(tenant, e.id)),
  );
  const none: Audience = { is_public: false, entity_ids: [], player_ids: [] };
  const work = options.readers ?? (options.work ? await audienceOf(tenant, options.work) : none);
  const entryPath = { tenant_id: tenant, entity_id: entry };
  const read = await client.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
    params: { path: entryPath },
  });
  const found = await unwrap(read);
  const current: Audience = options.readers
    ? options.readers
    : {
        is_public: found.is_public,
        entity_ids: found.entity_ids ?? [],
        player_ids: found.player_ids ?? [],
      };
  const wanted = entryAudience(current, work, passages, options.dropped ?? null);
  const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();
  if (
    wanted.is_public === found.is_public &&
    same(wanted.entity_ids, found.entity_ids ?? []) &&
    same(wanted.player_ids, found.player_ids ?? [])
  )
    return;
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: entryPath, header: { 'if-match': read.response.headers.get('etag') ?? '' } },
      body: wanted,
    }),
  );
}

const entryPath = (tenant: string, entry: string, operation: string) => ({
  tenant_id: tenant,
  id: entry,
  operation_id: operation,
});

/** Make the blocks, which follow one another, a passage in their place. */
export async function makePassage(
  tenant: string,
  entry: string,
  version: string,
  blocks: string[],
): Promise<{ operation: string; passage: string; version: string }> {
  const operation = crypto.randomUUID();
  const passage = crypto.randomUUID();
  const made = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/passages/{operation_id}', {
      params: { path: entryPath(tenant, entry, operation), header: { 'if-match': version } },
      body: { passage_id: passage, payload_ids: blocks },
    }),
  );
  return { operation, passage, version: made.version };
}

/** Undo making a passage: its blocks return to the text, while they are as it left them. */
export async function undoMakePassage(tenant: string, entry: string, operation: string) {
  await unwrap(
    await client.DELETE('/tenants/{tenant_id}/writing/entries/{id}/passages/{operation_id}', {
      params: { path: entryPath(tenant, entry, operation) },
    }),
  );
}

/** Return the passage's blocks to the text in its place. */
export async function returnPassage(
  tenant: string,
  entry: string,
  version: string,
  passage: string,
): Promise<string> {
  const operation = crypto.randomUUID();
  await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/entries/{id}/passage-returns/{operation_id}', {
      params: { path: entryPath(tenant, entry, operation), header: { 'if-match': version } },
      body: { passage_id: passage },
    }),
  );
  return operation;
}

/** Undo returning a passage: it is made again, with its readers. */
export async function undoReturnPassage(tenant: string, entry: string, operation: string) {
  await unwrap(
    await client.DELETE(
      '/tenants/{tenant_id}/writing/entries/{id}/passage-returns/{operation_id}',
      { params: { path: entryPath(tenant, entry, operation) } },
    ),
  );
}

/**
 * The whole paragraphs a selection in one text block touches, made a block of their own (ADR 0546,
 * answer 2): the block is split at the paragraph boundaries around the selection, by the split
 * rules of ADR 0346 and ADR 0347. Answers the block that holds them and the splits made, newest
 * last, for an undo to take back.
 */
export async function paragraphsOf(
  tenant: string,
  entry: string,
  block: string,
  text: string,
  start: number,
  end: number,
): Promise<{ block: string; splits: string[] }> {
  const gaps = [...text.matchAll(/\n[ \t]*\n(?:[ \t]*\n)*/g)];
  // The paragraph the selection starts in begins after the last blank line before it; the one it
  // ends in finishes at the first blank line after it.
  const from = gaps
    .map((g) => g.index + g[0].length)
    .filter((at) => at <= start)
    .at(-1);
  const to = gaps.map((g) => g.index).find((at) => at >= Math.max(start, end - 1));
  const splits: string[] = [];
  let current = block;
  if (from !== undefined && from > 0) {
    const made = await splitAtOffset(tenant, entry, current, from);
    splits.push(made.operation);
    current = made.second;
  }
  if (to !== undefined) {
    const after = gaps.find((g) => g.index === to);
    const next = to + (after?.[0].length ?? 0) - (from ?? 0);
    if (next < text.length - (from ?? 0)) {
      const made = await splitAtOffset(tenant, entry, current, next);
      splits.push(made.operation);
    }
  }
  return { block: current, splits };
}

export type WhoChoice =
  /** `words`: who can see it, as a sentence goes on: "only GMs and Authors", "Mira and the GMs". */
  { kind: 'readers'; readers: Readers; words: string } | { kind: 'work' } | { kind: 'cancel' };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

/**
 * "Who can see this…": GMs and Authors only, chosen characters, groups and players by name, or, on
 * a passage that exists, everyone who reads the work, which returns its blocks to the text.
 * `workReaders` are the work's, to say when a chosen reader doesn't read the rest of it.
 */
export function whoCanSee(options: {
  tenant: string;
  /** The part the passage stands in, by name. */
  part: string;
  current: PassageReaders | null;
  workReaders: Readers | null;
}): Promise<WhoChoice> {
  const { tenant, current } = options;
  return new Promise((resolve) => {
    const dialog = el('dialog', '', 'share-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', 'Who can see this passage');
    heading.id = `who-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    // What the choice means, before it is made (the prototype's words).
    const intro = el(
      'p',
      `It stays in its place in “${options.part}”. Anyone else reads “${options.part}” without it, and nothing shows that it is missing.`,
      'caption',
    );
    intro.id = `${heading.id}-intro`;
    dialog.setAttribute('aria-describedby', intro.id);
    form.append(heading, intro);
    const choices = el('fieldset', '', 'stack-tight share-choice');
    choices.append(el('legend', 'Who reads this passage'));
    const chosen = new Set([
      ...(current?.readers.entity_ids ?? []),
      ...(current?.readers.player_ids ?? []),
    ]);
    const kinds = new Map<string, 'entity' | 'player'>([
      ...(current?.readers.entity_ids ?? []).map((id) => [id, 'entity'] as const),
      ...(current?.readers.player_ids ?? []).map((id) => [id, 'player'] as const),
    ]);
    const names = new Map(current?.names ?? []);
    let choice: 'staff' | 'some' | 'work' = chosen.size ? 'some' : 'staff';
    const people = el('fieldset', '', 'stack-tight share-people');
    people.append(el('legend', 'Characters, groups and players'));
    const alone = el('p', '', 'caption passage-alone');
    alone.setAttribute('role', 'status');
    // A chosen reader the work isn't given reads this passage on its own: the dialog says so
    // before it is saved (ADR 0546). Saving lets them see the part's entry, its name only, so
    // that the passage can be read at all (entryReaches); the rest of its text stays hidden.
    const sayAlone = () => {
      const work = options.workReaders;
      if (choice !== 'some' || !work || work.is_public) {
        alone.textContent = '';
        return;
      }
      const reads = new Set([...work.entity_ids, ...work.player_ids]);
      const outside = [...chosen].filter((id) => !reads.has(id)).map((id) => names.get(id));
      alone.textContent = outside.length
        ? `${outside.map((n) => n ?? 'someone').join(', ')} ${outside.length === 1 ? 'doesn’t' : 'don’t'} read the rest of this work, and will read this passage on its own, under the name “${options.part}”.`
        : '';
    };
    const option = (value: typeof choice, label: string, hint = '') => {
      const row = el('label', '', 'settings-check');
      const input = el('input');
      input.type = 'radio';
      input.name = 'who';
      input.checked = value === choice;
      input.addEventListener('change', () => {
        choice = value;
        people.hidden = choice !== 'some';
        sayAlone();
      });
      const text = el('span', '', 'stack-tight');
      text.append(el('span', label));
      if (hint) text.append(el('span', hint, 'caption'));
      row.append(input, text);
      return row;
    };
    choices.append(
      option('staff', 'GMs and Authors only', 'Everyone else reads the work without it.'),
      option('some', 'Chosen people', 'Characters, groups, or players of the campaigns you run.'),
    );
    if (current)
      choices.append(
        option('work', 'Everyone who reads this work', 'Its text returns to the work, in place.'),
      );
    people.hidden = choice !== 'some';
    const search = el('input', '', 'text-input');
    search.type = 'search';
    search.placeholder = 'Find a name';
    search.setAttribute('aria-label', 'Find a character, group or player');
    const list = el('div', 'Loading names…', 'stack-tight share-names');
    people.append(search, list);
    const status = el('p', '', 'caption');
    status.setAttribute('role', 'status');
    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    const done = el('button', 'Save', 'btn btn-primary');
    done.type = 'submit';
    row.append(cancel, done);
    form.append(choices, people, alone, status, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);

    void candidates(tenant)
      .then((all) => {
        const known = new Set(all.map((c) => c.id));
        const kept = [...chosen]
          .filter((id) => !known.has(id))
          .map(
            (id): Candidate => ({
              id,
              name: names.get(id) ?? 'someone',
              kind: kinds.get(id) ?? 'entity',
              what: kinds.get(id) === 'player' ? 'Player' : 'Chosen before',
            }),
          );
        list.replaceChildren();
        for (const person of [...kept, ...all]) {
          kinds.set(person.id, person.kind);
          names.set(person.id, person.name);
          list.append(
            candidateRow(person, chosen.has(person.id), (on) => {
              if (on) chosen.add(person.id);
              else chosen.delete(person.id);
              sayAlone();
            }),
          );
        }
        if (!list.childElementCount)
          list.append(el('p', 'No characters, groups or players yet.', 'caption'));
        sayAlone();
      })
      .catch(() => {
        list.textContent = 'The names could not be read. Close and open this again to try again.';
      });
    search.addEventListener('input', () => {
      const term = search.value.trim().toLowerCase();
      for (const label of list.querySelectorAll('label'))
        label.hidden = !label.textContent?.toLowerCase().includes(term);
    });

    let answer: WhoChoice = { kind: 'cancel' };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (choice === 'some' && !chosen.size) {
        status.textContent = 'Choose at least one name, or GMs and Authors only.';
        return;
      }
      const readers: Readers = {
        is_public: false,
        entity_ids: choice === 'some' ? [...chosen].filter((id) => kinds.get(id) !== 'player') : [],
        player_ids: choice === 'some' ? [...chosen].filter((id) => kinds.get(id) === 'player') : [],
      };
      answer =
        choice === 'work'
          ? { kind: 'work' }
          : {
              kind: 'readers',
              readers,
              words: choice === 'some' ? readersInWords(readers, names) : 'only GMs and Authors',
            };
      closeDialog(dialog);
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    dialog.querySelector<HTMLInputElement>('input[name="who"]:checked')?.focus();
  });
}

/** An error as the page says it: a refusal's own words. */
export const refusal = (error: unknown) =>
  error instanceof LorenzoApiError || error instanceof Error
    ? error.message
    : 'This could not be done.';
