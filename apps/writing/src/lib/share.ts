// Share, in the page head (ADR 0536, ADR 0546 R3): names who reads the work in words, and chooses
// them. A work's readers are the audience of its entries and of their manuscripts, part by part;
// Share sets the same readers on all of them. A restricted passage keeps its own readers (ADR
// 0546): Share says how many the work holds, so that narrowing the work never quietly leaves one
// wider than it.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, fetchAllPages, LorenzoApiError, unwrap } from './api';
import { entityOf } from './composition';
import { readOutlineTexts } from './outline-texts';
import { entryReaches } from './passages';
import { type Choice, choiceOf, passagesLine, type Readers, readersInWords } from './share-words';

export { choiceOf, type Readers };

export type WorkShare = {
  /** The work's readers, as its top part's manuscript has them, or its entry without one. */
  readers: Readers;
  words: string;
  names: Map<string, string>;
  /** Every entry the work is made of, the Book first when there is one. */
  entries: string[];
  passages: number;
};

const path = (tenant: string) => ({ tenant_id: tenant });

async function manuscriptOf(tenant: string, entry: string): Promise<string | null> {
  const entity = await entityOf(tenant, entry);
  return entity.information.find((i) => i.type === 'manuscript')?.id ?? null;
}

/** Reads who reads the work whose top part is `root`, and what it is made of. */
export async function readWorkShare(
  tenant: string,
  root: string,
  book: string | null,
): Promise<WorkShare> {
  // What the work holds and which manuscript speaks for it are read together, then its readers
  // and who they are: each step waits only on what it needs.
  const [items, info] = await Promise.all([
    readOutlineTexts(tenant, root),
    manuscriptOf(tenant, root),
  ]);
  const passages = new Set(items.flatMap((i) => i.texts.flatMap((t) => t.passage_id ?? [])));
  const [readers, knowers] = info
    ? await Promise.all([
        client
          .GET('/tenants/{tenant_id}/information/{information_id}/audience', {
            params: { path: { ...path(tenant), information_id: info } },
          })
          .then(unwrap),
        client
          .GET('/tenants/{tenant_id}/information/{information_id}/knowers', {
            params: { path: { ...path(tenant), information_id: info } },
          })
          .then(unwrap),
      ])
    : await Promise.all([
        client
          .GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
            params: { path: { ...path(tenant), entity_id: root } },
          })
          .then(unwrap),
        client
          .GET('/tenants/{tenant_id}/entities/{entity_id}/knowers', {
            params: { path: { ...path(tenant), entity_id: root } },
          })
          .then(unwrap),
      ]);
  const names = new Map<string, string>();
  for (const k of knowers) {
    const id = k.knower_entity_id ?? k.player_id;
    if (id) names.set(id, k.name ?? 'someone');
  }
  const now: Readers = {
    is_public: readers.is_public,
    entity_ids: readers.entity_ids ?? [],
    player_ids: readers.player_ids ?? [],
  };
  const entries = [...(book ? [book] : []), ...new Set(items.map((i) => i.entry_id))];
  return {
    readers: now,
    words: readersInWords(now, names),
    names,
    entries,
    passages: passages.size,
  };
}

/** Who reads the entry `entity` itself, in words: who would read a Scene, for example, once a
 * work no longer places it (ADR 0566). */
export async function entryReadersInWords(tenant: string, entity: string): Promise<string> {
  const [readers, knowers] = await Promise.all([
    client
      .GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
        params: { path: { ...path(tenant), entity_id: entity } },
      })
      .then(unwrap),
    client
      .GET('/tenants/{tenant_id}/entities/{entity_id}/knowers', {
        params: { path: { ...path(tenant), entity_id: entity } },
      })
      .then(unwrap),
  ]);
  const names = new Map<string, string>();
  for (const k of knowers) {
    const id = k.knower_entity_id ?? k.player_id;
    if (id) names.set(id, k.name ?? 'someone');
  }
  return readersInWords(
    {
      is_public: readers.is_public,
      entity_ids: readers.entity_ids ?? [],
      player_ids: readers.player_ids ?? [],
    },
    names,
  );
}

/** Who can be chosen: characters, groups and the players of every campaign, by name. */
export async function candidates(tenant: string) {
  const [characters, groups, campaigns] = await Promise.all([
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/characters', {
          params: { path: path(tenant), query: { page, size: 100 } },
        }),
      ),
    ),
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/groups', {
          params: { path: path(tenant), query: { page, size: 100 } },
        }),
      ),
    ),
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/campaigns', {
          params: { path: path(tenant), query: { page, size: 100 } },
        }),
      ),
    ),
  ]);
  const players = (
    await Promise.all(
      campaigns.map(async (campaign) =>
        fetchAllPages(async (page) =>
          unwrap(
            await client.GET('/tenants/{tenant_id}/campaigns/{campaign_id}/players', {
              params: {
                path: { ...path(tenant), campaign_id: campaign.id },
                query: { page, size: 100 },
              },
            }),
          ),
        ).catch(() => []),
      ),
    )
  ).flat();
  // Each is listed by name, with what it is beside it in words.
  return [
    ...characters.map((c) => ({
      id: c.entity_id,
      name: c.name,
      kind: 'entity' as const,
      what: 'Character',
    })),
    ...groups.map((g) => ({ id: g.id, name: g.name, kind: 'entity' as const, what: 'Group' })),
    ...players.map((p) => ({
      id: p.id,
      name: p.display_name ?? p.nickname ?? 'A player',
      kind: 'player' as const,
      what: 'Player',
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}

export type Candidate = Awaited<ReturnType<typeof candidates>>[number];

/** One name of the list: a checkbox, the name, and what it is, quietly. */
export function candidateRow(person: Candidate, checked: boolean, change: (on: boolean) => void) {
  const label = el('label', '', 'settings-check share-name');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = checked;
  box.addEventListener('change', () => change(box.checked));
  label.append(box, el('span', person.name), el('span', person.what, 'caption'));
  return label;
}

/** Who each entry of the work, and its manuscript, are read by now: what Undo puts back. */
export type ReadersBefore = {
  entry: string;
  readers: Readers;
  manuscript: { id: string; readers: Readers } | null;
}[];

const plain = (a: { is_public: boolean; entity_ids?: string[]; player_ids?: string[] }) => ({
  is_public: a.is_public,
  entity_ids: a.entity_ids ?? [],
  player_ids: a.player_ids ?? [],
});

/** Put the readers each entry and manuscript had back, as Share's Undo. */
export async function restoreReaders(tenant: string, before: ReadersBefore) {
  for (const was of before) {
    const entryPath = { ...path(tenant), entity_id: was.entry };
    const read = await client.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: entryPath },
    });
    await unwrap(read);
    await unwrap(
      await client.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
        params: {
          path: entryPath,
          header: { 'if-match': read.response.headers.get('etag') ?? '' },
        },
        body: was.readers,
      }),
    );
    if (!was.manuscript) continue;
    const infoPath = { ...path(tenant), information_id: was.manuscript.id };
    const current = await client.GET('/tenants/{tenant_id}/information/{information_id}/audience', {
      params: { path: infoPath },
    });
    const now = await unwrap(current);
    await unwrap(
      await client.PUT('/tenants/{tenant_id}/information/{information_id}/audience', {
        params: {
          path: infoPath,
          header: { 'if-match': current.response.headers.get('etag') ?? '' },
        },
        body: {
          ...was.manuscript.readers,
          ...(now.shared_with_participants === undefined
            ? {}
            : { shared_with_participants: now.shared_with_participants }),
        },
      }),
    );
  }
}

/** Gives every entry of the work, and each one's manuscript, the chosen readers. */
export async function applyReaders(
  tenant: string,
  entries: string[],
  readers: Readers,
): Promise<ReadersBefore> {
  const before: ReadersBefore = [];
  const body = {
    is_public: readers.is_public,
    entity_ids: [...new Set(readers.entity_ids)].sort(),
    player_ids: [...new Set(readers.player_ids)].sort(),
  };
  for (const entry of entries) {
    const entryPath = { ...path(tenant), entity_id: entry };
    const entryWas = plain(
      await unwrap(
        await client.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
          params: { path: entryPath },
        }),
      ),
    );
    // The entry itself reaches the work's readers, and its passages' readers too (ADR 0546).
    await entryReaches(tenant, entry, { readers: body });
    const info = await manuscriptOf(tenant, entry);
    if (!info) {
      before.push({ entry, readers: entryWas, manuscript: null });
      continue;
    }
    const infoPath = { ...path(tenant), information_id: info };
    const current = await client.GET('/tenants/{tenant_id}/information/{information_id}/audience', {
      params: { path: infoPath },
    });
    const was = await unwrap(current);
    before.push({ entry, readers: entryWas, manuscript: { id: info, readers: plain(was) } });
    await unwrap(
      await client.PUT('/tenants/{tenant_id}/information/{information_id}/audience', {
        params: {
          path: infoPath,
          header: { 'if-match': current.response.headers.get('etag') ?? '' },
        },
        body: {
          ...body,
          ...(was.shared_with_participants === undefined
            ? {}
            : { shared_with_participants: was.shared_with_participants }),
        },
      }),
    );
  }
  return before;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

/** Share “title”: who reads the work. Resolves the readers chosen and saved, with who read each
 * part before, for Undo, and the names of everyone it offered; or null. */
export function openShare(options: {
  tenant: string;
  title: string;
  share: WorkShare;
}): Promise<{ readers: Readers; before: ReadersBefore; names: Map<string, string> } | null> {
  const { tenant, share } = options;
  return new Promise((resolve) => {
    const dialog = el('dialog', '', 'share-dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', `Share “${options.title}”`);
    heading.id = `share-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const who = el('fieldset', '', 'stack-tight share-choice');
    who.append(el('legend', 'Who can read it'));
    let choice = choiceOf(share.readers);
    const chosen = new Set([...share.readers.entity_ids, ...share.readers.player_ids]);
    const names = new Map(share.names);
    const kinds = new Map<string, 'entity' | 'player'>([
      ...share.readers.entity_ids.map((id) => [id, 'entity'] as const),
      ...share.readers.player_ids.map((id) => [id, 'player'] as const),
    ]);
    const people = el('fieldset', '', 'stack-tight share-people');
    people.append(el('legend', 'Characters, groups and players'));
    const option = (value: Choice, label: string, hint = '') => {
      const row = el('label', '', 'settings-check');
      const input = el('input');
      input.type = 'radio';
      input.name = 'share';
      input.value = value;
      input.checked = value === choice;
      input.addEventListener('change', () => {
        choice = value;
        people.hidden = choice !== 'some';
      });
      const text = el('span', '', 'stack-tight');
      text.append(el('span', label));
      if (hint) text.append(el('span', hint, 'caption'));
      row.append(input, text);
      return row;
    };
    who.append(
      option('staff', 'GMs and Authors only', 'They read everything in the library.'),
      option('everyone', 'Everyone in this library'),
      option(
        'some',
        'Some people',
        'Choose characters, groups, or players of the campaigns you run.',
      ),
    );
    people.hidden = choice !== 'some';
    const search = el('input', '', 'text-input');
    search.type = 'search';
    search.placeholder = 'Find a name';
    search.setAttribute('aria-label', 'Find a character, group or player');
    const list = el('div', 'Loading names…', 'stack-tight share-names');
    people.append(search, list);
    form.append(heading, who, people);
    const line = passagesLine(share.passages);
    if (line) form.append(el('p', line, 'caption share-passages'));
    const status = el('p', '', 'caption');
    status.setAttribute('role', 'status');
    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    const done = el('button', 'Done', 'btn btn-primary');
    done.type = 'submit';
    row.append(cancel, done);
    form.append(status, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);

    void candidates(tenant)
      .then((all) => {
        const known = new Set(all.map((c) => c.id));
        // A reader already chosen that the lists don't hold is kept, and shown by name.
        const kept = [...chosen]
          .filter((id) => !known.has(id))
          .map((id) => ({
            id,
            name: share.names.get(id) ?? 'someone',
            kind: kinds.get(id) ?? ('entity' as const),
            what: kinds.get(id) === 'player' ? 'Player' : 'Chosen before',
          }));
        list.replaceChildren();
        for (const person of [...kept, ...all]) {
          kinds.set(person.id, person.kind);
          names.set(person.id, person.name);
          list.append(
            candidateRow(person, chosen.has(person.id), (on) =>
              on ? chosen.add(person.id) : chosen.delete(person.id),
            ),
          );
        }
        if (!list.childElementCount)
          list.append(el('p', 'No characters, groups or players yet.', 'caption'));
      })
      .catch(() => {
        list.textContent = 'The names could not be read. Close and open Share to try again.';
      });
    search.addEventListener('input', () => {
      const term = search.value.trim().toLowerCase();
      for (const label of list.querySelectorAll('label'))
        label.hidden = !label.textContent?.toLowerCase().includes(term);
    });

    let answer: { readers: Readers; before: ReadersBefore; names: Map<string, string> } | null =
      null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next: Readers =
        choice === 'some'
          ? {
              is_public: false,
              entity_ids: [...chosen].filter((id) => kinds.get(id) !== 'player'),
              player_ids: [...chosen].filter((id) => kinds.get(id) === 'player'),
            }
          : { is_public: choice === 'everyone', entity_ids: [], player_ids: [] };
      if (choice === 'some' && !chosen.size) {
        status.textContent = 'Choose at least one name, or GMs and Authors only.';
        return;
      }
      done.disabled = true;
      status.textContent = 'Saving…';
      void applyReaders(tenant, share.entries, next)
        .then((before) => {
          answer = { readers: next, before, names };
          closeDialog(dialog);
        })
        .catch((error) => {
          done.disabled = false;
          status.textContent =
            error instanceof LorenzoApiError && error.status === 412
              ? 'Someone changed who reads part of this work. Close and open Share to review it.'
              : error instanceof Error
                ? `${error.message} Some parts may already have the new readers; Done again finishes them.`
                : 'This could not be saved.';
        });
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    dialog.querySelector<HTMLInputElement>('input[name="share"]:checked')?.focus();
  });
}
