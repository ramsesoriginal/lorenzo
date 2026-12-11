import { type LorenzoClient, type Schema, unwrap } from '@lorenzo/api-client';

type Links = Schema<'InformationLinks'>;
type Verdict = Links['verdicts_on_claim'][number];
type Derivation = Links['derived_from'][number];
export type Outcome = Links['outcome'];
export type VerdictValue = Verdict['verdict'];

/** The reader's outcome of a claim, in words (ADR 0549, addendum of 2026-12-11). */
export const OUTCOME_LABELS: Record<Outcome, string> = {
  unresolved: 'Unresolved',
  confirmed: 'Confirmed',
  refuted: 'Refuted',
  partial: 'Partly true',
  moot: 'Moot',
  contested: 'Contested',
};

/** A verdict, as a verb. */
export const VERDICT_LABELS: Record<VerdictValue, string> = {
  confirms: 'Confirms',
  refutes: 'Refutes',
  partial: 'Partly true',
  moot: 'Moot',
};

/** The verdicts no other listed verdict supersedes: the heads the reader can see. */
export function verdictHeads(verdicts: Verdict[]): Verdict[] {
  const superseded = new Set(verdicts.map((v) => v.supersedes_verdict_id).filter(Boolean));
  return verdicts.filter((v) => !superseded.has(v.id));
}

export type LinksOptions = {
  client: LorenzoClient;
  tenantId: string;
  informationId: string;
  /** The note's entry, so the picker can offer its other notes first. */
  entityId?: string;
  readOnly?: boolean;
};

type Note = { id: string; title: string };
const PAGE_SIZE = 50;

/** Verdicts and retellings of one saved note; read once when called, re-read after each write. */
export async function renderLinks(options: LinksOptions): Promise<HTMLElement> {
  const { client, tenantId, informationId } = options;
  const section = document.createElement('section');
  section.className = 'stack-tight epistemic-links';
  const heading = document.createElement('h3');
  heading.textContent = 'Verdicts and retellings';
  const lists = document.createElement('div');
  lists.className = 'stack-tight';
  const status = document.createElement('p');
  status.className = 'caption';
  status.setAttribute('aria-live', 'polite');
  section.append(heading, lists);

  const titles = new Map<string, Promise<string>>();
  const titleOf = (id: string) => {
    let title = titles.get(id);
    if (!title) {
      title = (async () => {
        try {
          const row = await unwrap(
            await client.GET('/tenants/{tenant_id}/information/{information_id}', {
              params: { path: { tenant_id: tenantId, information_id: id } },
            }),
          );
          return row.title;
        } catch {
          return 'a note you cannot open';
        }
      })();
      titles.set(id, title);
    }
    return title;
  };
  const remember = (notes: Note[]) => {
    for (const note of notes)
      if (!titles.has(note.id)) titles.set(note.id, Promise.resolve(note.title));
  };

  let links: Links;
  try {
    links = await readLinks();
  } catch (error) {
    lists.textContent = `${messageOf(error)} Close and reopen to try again.`;
    return section;
  }

  async function readLinks(): Promise<Links> {
    return unwrap(
      await client.GET('/tenants/{tenant_id}/information/{information_id}/links', {
        params: { path: { tenant_id: tenantId, information_id: informationId } },
      }),
    );
  }

  async function act(run: () => Promise<unknown>, done: string) {
    status.textContent = 'Saving…';
    try {
      await run();
      links = await readLinks();
      await show();
      status.textContent = done;
    } catch (error) {
      status.textContent = messageOf(error);
    }
  }

  const removeVerdict = (id: string) =>
    act(
      async () =>
        unwrap(
          await client.DELETE('/tenants/{tenant_id}/information-verdicts/{verdict_id}', {
            params: { path: { tenant_id: tenantId, verdict_id: id } },
          }),
        ),
      'Verdict removed.',
    );
  const removeDerivation = (id: string) =>
    act(
      async () =>
        unwrap(
          await client.DELETE('/tenants/{tenant_id}/information-derivations/{derivation_id}', {
            params: { path: { tenant_id: tenantId, derivation_id: id } },
          }),
        ),
      'Retelling removed.',
    );

  let verdictButton: HTMLButtonElement | null = null;
  let verdictLegend: HTMLLegendElement | null = null;

  async function show() {
    const outcome = document.createElement('p');
    outcome.textContent = `Outcome: ${OUTCOME_LABELS[links.outcome] ?? links.outcome}`;
    const blocks: HTMLElement[] = [outcome];
    const heads = new Set(verdictHeads(links.verdicts_on_claim).map((v) => v.id));
    const evidenceHeads = new Set(verdictHeads(links.verdicts_as_evidence).map((v) => v.id));
    const groups: [string, Promise<Row[]>][] = [
      [
        'Verdicts on this note',
        Promise.all(
          links.verdicts_on_claim.map(async (v) => ({
            text: `${VERDICT_LABELS[v.verdict]} — judged by «${await titleOf(v.evidence_information_id)}»${heads.has(v.id) ? ' (current)' : ''}`,
            remove: () => removeVerdict(v.id),
          })),
        ),
      ],
      [
        'Used as evidence for',
        Promise.all(
          links.verdicts_as_evidence.map(async (v) => ({
            text: `${VERDICT_LABELS[v.verdict]} «${await titleOf(v.claim_information_id)}»${evidenceHeads.has(v.id) ? ' (current)' : ''}`,
            remove: () => removeVerdict(v.id),
          })),
        ),
      ],
      [
        'Retells',
        Promise.all(
          links.derived_from.map(async (d: Derivation) => ({
            text: `«${await titleOf(d.to_information_id)}»`,
            remove: () => removeDerivation(d.id),
          })),
        ),
      ],
      [
        'Retold by',
        Promise.all(
          links.retold_by.map(async (d: Derivation) => ({
            text: `«${await titleOf(d.from_information_id)}»`,
            remove: () => removeDerivation(d.id),
          })),
        ),
      ],
    ];
    for (const [title, pending] of groups) {
      const rows = await pending;
      if (rows.length) blocks.push(renderList(title, rows, !options.readOnly));
    }
    lists.replaceChildren(...blocks);
    const replacing = heads.size > 0;
    if (verdictButton && verdictLegend) {
      verdictLegend.textContent = replacing ? 'Replace verdict' : 'Add verdict';
      verdictButton.textContent = replacing ? 'Replace verdict' : 'Add verdict';
    }
  }

  if (!options.readOnly) {
    const source = noteSource(options, remember);

    const verdictForm = document.createElement('fieldset');
    verdictLegend = document.createElement('legend');
    const verbId = `${uid()}-verb`;
    const verbLabel = document.createElement('label');
    verbLabel.htmlFor = verbId;
    verbLabel.textContent = 'Verdict';
    const verb = document.createElement('select');
    verb.id = verbId;
    verb.className = 'text-input';
    for (const [value, label] of Object.entries(VERDICT_LABELS)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      verb.append(option);
    }
    const evidence = renderNotePicker(source, 'Evidence note');
    verdictButton = document.createElement('button');
    verdictButton.type = 'button';
    verdictButton.className = 'btn btn-secondary';
    verdictButton.addEventListener('click', () => {
      const chosen = evidence.value();
      if (!chosen) {
        status.textContent = 'Choose the evidence note first.';
        return;
      }
      // The newest visible verdict nothing visible supersedes (ADR 0549).
      const head = verdictHeads(links.verdicts_on_claim)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .at(-1);
      void act(
        async () =>
          unwrap(
            await client.POST('/tenants/{tenant_id}/information/{information_id}/verdicts', {
              params: { path: { tenant_id: tenantId, information_id: informationId } },
              body: {
                evidence_information_id: chosen,
                verdict: verb.value as VerdictValue,
                ...(head ? { supersedes_verdict_id: head.id } : {}),
              },
            }),
          ),
        'Verdict saved.',
      );
    });
    verdictForm.append(verdictLegend, verbLabel, verb, evidence.element, verdictButton);

    const retellForm = document.createElement('fieldset');
    const retellLegend = document.createElement('legend');
    retellLegend.textContent = 'Add retelling source';
    const retold = renderNotePicker(source, 'This note retells…');
    const retellButton = document.createElement('button');
    retellButton.type = 'button';
    retellButton.className = 'btn btn-secondary';
    retellButton.textContent = 'Add retelling source';
    retellButton.addEventListener('click', () => {
      const chosen = retold.value();
      if (!chosen) {
        status.textContent = 'Choose the note it retells first.';
        return;
      }
      void act(
        async () =>
          unwrap(
            await client.POST('/tenants/{tenant_id}/information/{information_id}/derivations', {
              params: { path: { tenant_id: tenantId, information_id: informationId } },
              body: { to_information_id: chosen },
            }),
          ),
        'Retelling saved.',
      );
    });
    retellForm.append(retellLegend, retold.element, retellButton);
    section.append(verdictForm, retellForm);
    await Promise.all([evidence.ready, retold.ready]);
  }
  section.append(status);
  await show();
  return section;
}

type Row = { text: string; remove: () => void };

function renderList(title: string, rows: Row[], editable: boolean): HTMLElement {
  const block = document.createElement('div');
  const heading = document.createElement('h4');
  heading.textContent = title;
  const list = document.createElement('ul');
  for (const row of rows) {
    const item = document.createElement('li');
    const text = document.createElement('span');
    text.id = uid();
    text.textContent = row.text;
    item.append(text);
    if (editable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-ghost';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-describedby', text.id);
      remove.addEventListener('click', row.remove);
      item.append(' ', remove);
    }
    list.append(item);
  }
  block.append(heading, list);
  return block;
}

type NoteSource = {
  entityNotes(): Promise<Note[]>;
  libraryPage(kind: string, page: number): Promise<{ notes: Note[]; more: boolean }>;
};

/** Reads shared by a section's pickers, each asked at most once per render. */
function noteSource(options: LinksOptions, remember: (notes: Note[]) => void): NoteSource {
  const { client, tenantId, informationId } = options;
  const notSelf = (notes: Note[]) => notes.filter((note) => note.id !== informationId);
  let entity: Promise<Note[]> | null = null;
  const pages = new Map<string, Promise<{ notes: Note[]; more: boolean }>>();
  return {
    entityNotes() {
      const entityId = options.entityId;
      if (!entityId) return Promise.resolve([]);
      entity ??= (async () => {
        const page = await unwrap(
          await client.GET('/tenants/{tenant_id}/entities/{entity_id}/information', {
            params: {
              path: { tenant_id: tenantId, entity_id: entityId },
              query: { page: 1, size: 100 },
            },
          }),
        );
        remember(page.items);
        return notSelf(page.items.map(({ id, title }) => ({ id, title })));
      })();
      return entity;
    },
    libraryPage(kind, page) {
      const key = `${kind}\u0000${page}`;
      let pending = pages.get(key);
      if (!pending) {
        pending = (async () => {
          const result = await unwrap(
            await client.GET('/tenants/{tenant_id}/information', {
              params: {
                path: { tenant_id: tenantId },
                query: { page, size: PAGE_SIZE, ...(kind ? { epistemic_kind: [kind] } : {}) },
              },
            }),
          );
          remember(result.items);
          return {
            notes: notSelf(result.items.map(({ id, title }) => ({ id, title }))),
            more: result.page < result.pages,
          };
        })();
        pages.set(key, pending);
      }
      return pending;
    },
  };
}

/** A labelled select of other notes: this entry's first, then the library newest first,
 * narrowed by an optional kind, with "More notes" for the next page. Never the note itself. */
function renderNotePicker(source: NoteSource, label: string) {
  const id = uid();
  const element = document.createElement('div');
  element.className = 'stack-tight';
  const kindLabel = document.createElement('label');
  kindLabel.htmlFor = `${id}-kind`;
  kindLabel.textContent = 'Narrow by kind';
  const kind = document.createElement('input');
  kind.id = `${id}-kind`;
  kind.className = 'text-input';
  const pickLabel = document.createElement('label');
  pickLabel.htmlFor = `${id}-note`;
  pickLabel.textContent = label;
  const select = document.createElement('select');
  select.id = `${id}-note`;
  select.className = 'text-input';
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'btn btn-ghost';
  more.textContent = 'More notes';
  const note = document.createElement('p');
  note.className = 'caption';
  note.setAttribute('aria-live', 'polite');
  element.append(kindLabel, kind, pickLabel, select, more, note);

  let library = document.createElement('optgroup');
  let page = 1;
  let generation = 0;

  const option = (n: Note) => {
    const o = document.createElement('option');
    o.value = n.id;
    o.textContent = n.title;
    return o;
  };

  async function loadPage(current: number) {
    const result = await source.libraryPage(kind.value.trim(), page);
    if (current !== generation) return;
    library.append(...result.notes.map(option));
    more.hidden = !result.more;
  }

  async function reset() {
    const current = ++generation;
    page = 1;
    note.textContent = '';
    try {
      const entityNotes = await source.entityNotes();
      if (current !== generation) return;
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Choose a note';
      const groups: HTMLElement[] = [placeholder];
      if (entityNotes.length) {
        const entry = document.createElement('optgroup');
        entry.label = 'On this entry';
        entry.append(...entityNotes.map(option));
        groups.push(entry);
      }
      library = document.createElement('optgroup');
      library.label = 'Library, newest first';
      groups.push(library);
      select.replaceChildren(...groups);
      await loadPage(current);
    } catch (error) {
      note.textContent = messageOf(error);
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  kind.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void reset(), 250);
  });
  kind.addEventListener('change', () => {
    clearTimeout(timer);
    void reset();
  });
  more.addEventListener('click', async () => {
    page += 1;
    try {
      await loadPage(generation);
    } catch (error) {
      note.textContent = messageOf(error);
    }
  });

  return { element, value: () => select.value || null, ready: reset() };
}

let counter = 0;
const uid = () => `epistemic-link-${++counter}`;
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'That could not be done.';
