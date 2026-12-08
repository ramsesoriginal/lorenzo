// The shelf: Writing's Home (ADR 0494, W1; ADR 0536; RFC 0058 Q1). "Write a book" at the top with the
// other ways to start beside it, Continue as the first row, the person's works with a filter and a
// search, then what has been shared with them.
import { openMenu, pageState, regionState } from '@lorenzo/app-shell';
import { client, fetchAllPages, unwrap } from './api';
import { BRANDING_CSS_URL } from './config';
import { importDocuments, readDocument, sortFiles } from './formats/import';
import {
  byRecent,
  editedWords,
  FILTERS,
  type Kind,
  lastWork,
  markFresh,
  STARTS,
  shown,
  type Work,
} from './shelf-list';

const KIND_WORDS: Record<string, string> = {
  scene: 'Scene',
  scene_telling: 'Scene',
  book: 'Book',
  chapter: 'Chapter',
  carrier: 'Carrier',
  biography: 'Character biography',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

const address = (tenant: string, entry?: string) =>
  `${entry ? '/write/' : '/'}?${new URLSearchParams({ tenant, ...(entry ? { entry } : {}) })}`;

const message = (error: unknown) =>
  error instanceof Error ? error.message : 'This could not be completed.';

export async function shelf(host: HTMLElement, tenant: string) {
  const heading = el('h1', 'Your writing');

  const title = el('input', '', 'text-input');
  title.placeholder = 'Untitled';
  title.maxLength = 300;
  title.setAttribute('aria-label', 'New draft title');

  const status = el('p', '', 'caption');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-label', 'Save status');

  let creationId = crypto.randomUUID();
  const firstEditionId = crypto.randomUUID();
  const controls: HTMLButtonElement[] = [];

  /** Open what was just made, with the caret in its first text. */
  const opened = (entry: string) => {
    markFresh(entry);
    location.assign(address(tenant, entry));
  };

  const start = (kind: Kind) => {
    for (const control of controls) control.disabled = true;
    void (async () => {
      try {
        const name = title.value.trim() || 'Untitled';
        if (kind === 'scene') {
          const scene = await unwrap(
            await client.POST('/tenants/{tenant_id}/scenes', {
              params: { path: { tenant_id: tenant } },
              body: { id: creationId, name, is_public: false },
            }),
          );
          opened(scene.id);
          return;
        }
        const route =
          kind === 'carrier'
            ? '/tenants/{tenant_id}/writing/carriers'
            : kind === 'biography'
              ? '/tenants/{tenant_id}/writing/biographies'
              : '/tenants/{tenant_id}/writing/chapters';
        const made = await unwrap(
          await client.POST(route, {
            params: { path: { tenant_id: tenant } },
            body: { id: creationId, first_edition_id: firstEditionId, name },
          }),
        );
        opened(made.id);
      } catch (error) {
        status.textContent = message(error);
        creationId = crypto.randomUUID();
        for (const control of controls) control.disabled = false;
      }
    })();
  };

  // "Write a book" (Q1): a Book, its first Edition and Chapter 1, opened with the caret in Chapter 1.
  // Each step is kept once done, so that trying again goes on from where it stopped.
  const book = { id: crypto.randomUUID(), edition: firstEditionId, chapter: crypto.randomUUID() };
  let bookMade: string | null = null;
  let chapterMade = false;
  const writeBook = () => {
    for (const control of controls) control.disabled = true;
    void (async () => {
      try {
        if (!bookMade) {
          const made = await unwrap(
            await client.POST('/tenants/{tenant_id}/writing/books', {
              params: { path: { tenant_id: tenant } },
              body: {
                id: book.id,
                first_edition_id: book.edition,
                name: title.value.trim() || 'Untitled book',
              },
            }),
          );
          bookMade = made.editions[0]?.id ?? book.edition;
        }
        if (!chapterMade) {
          await unwrap(
            await client.POST('/tenants/{tenant_id}/writing/chapters', {
              params: { path: { tenant_id: tenant } },
              body: { id: book.chapter, name: 'Chapter 1' },
            }),
          );
          chapterMade = true;
        }
        const edition = await unwrap(
          await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: { path: { tenant_id: tenant, id: bookMade } },
          }),
        );
        if (!edition.elements.some((element) => element.id === book.chapter))
          await unwrap(
            await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
              params: {
                path: { tenant_id: tenant, id: bookMade },
                header: { 'if-match': edition.version },
              },
              body: { elements: [...edition.elements.map((element) => element.id), book.chapter] },
            }),
          );
        opened(book.chapter);
      } catch (error) {
        status.textContent = message(error);
        for (const control of controls) control.disabled = false;
      }
    })();
  };

  const write = el('button', 'Write a book', 'btn btn-primary');
  write.type = 'button';
  write.addEventListener('click', writeBook);

  const more = el('button', 'Start something else', 'btn btn-secondary');
  more.type = 'button';
  more.setAttribute('aria-haspopup', 'menu');
  // Bring documents in (ADR 0521): Markdown files, or a whole folder of them from a vault.
  const picker = el('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.hidden = true;
  picker.accept =
    '.md,.markdown,.txt,.docx,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  picker.setAttribute('aria-label', 'Choose files to import');
  const pick = (folder: boolean) => {
    picker.value = '';
    picker.webkitdirectory = folder;
    picker.click();
  };
  picker.addEventListener('change', () => {
    const { readable, skipped } = sortFiles(Array.from(picker.files ?? []));
    if (readable.length === 0) {
      status.textContent = 'No Markdown, text or Word files were found to import.';
      return;
    }
    for (const control of controls) control.disabled = true;
    status.textContent = `Importing ${readable.length} ${readable.length === 1 ? 'file' : 'files'}…`;
    void (async () => {
      try {
        const docs = await Promise.all(readable.map((file) => readDocument(file)));
        const notes = docs.flatMap((doc, i) =>
          doc.notes.map((note) => `${readable[i]?.name ?? 'a file'}: ${note}`),
        );
        const folder = readable[0]?.webkitRelativePath.split('/')[0];
        const done = await importDocuments(tenant, docs, folder || 'Imported writing');
        const link = el('a', done.chapters === 1 ? `Open “${done.name}”` : `Open “${done.name}”`);
        link.href = address(tenant, done.entry);
        status.replaceChildren(
          `Imported ${done.chapters} ${done.chapters === 1 ? 'Chapter' : 'Chapters'}${
            done.links ? `, with ${done.links} [[links]] to review` : ''
          }${skipped.length ? `; left out: ${skipped.join(', ')}` : ''}${
            notes.length ? `; ${notes.join('; ')}` : ''
          }. `,
          link,
        );
      } catch (error) {
        status.textContent = message(error);
      } finally {
        for (const control of controls) control.disabled = false;
      }
    })();
  });
  more.addEventListener('click', () =>
    openMenu(
      more,
      [
        ...STARTS.map((s) => ({
          label: `${s.label}: ${s.line}`,
          run: () => start(s.kind),
        })),
        { label: 'Import Markdown or Word files', run: () => pick(false) },
        { label: 'Import a folder of Markdown or Word files', run: () => pick(true) },
      ],
      { label: 'Start something else', sprite: `${BRANDING_CSS_URL}/icons.svg` },
    ),
  );
  controls.push(write, more);

  const row = el('div', '', 'row');
  row.append(title, write, more, picker);

  const body = el('div', '', 'stack');
  host.replaceChildren(heading, row, status, body);
  body.append(regionState(`${BRANDING_CSS_URL}/icons.svg`, { kind: 'loading' }));

  const [entities, biographies, shared] = await Promise.all([
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/entities', {
          params: {
            path: { tenant_id: tenant },
            query: {
              page,
              size: 100,
              kind: ['scene', 'book', 'chapter', 'scene_telling', 'carrier'],
            },
          },
        }),
      ),
    ),
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/writing/biographies', {
          params: { path: { tenant_id: tenant }, query: { page, size: 100 } },
        }),
      ),
    ),
    unwrap(await client.GET('/me/writing-reviews')).catch(() => []),
  ]);

  const works: Work[] = [
    ...entities.map((e) => ({
      id: e.id,
      name: e.name,
      kind: e.kinds[0] ?? 'scene',
      edited: e.updated_at,
    })),
    ...biographies.map((b) => ({ id: b.id, name: b.name, kind: 'biography' })),
  ];

  let filter = 'all';
  let query = '';

  const bar = el('div', '', 'row');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Show');
  const chips = FILTERS.map((f) => {
    const chip = el('button', f.label, 'btn btn-secondary');
    chip.type = 'button';
    chip.addEventListener('click', () => {
      filter = f.id;
      paint();
    });
    return { f, chip };
  });
  bar.append(...chips.map((c) => c.chip));

  const search = el('input', '', 'text-input');
  search.type = 'search';
  search.placeholder = 'Search your writing';
  search.setAttribute('aria-label', 'Search your writing');
  search.addEventListener('input', () => {
    query = search.value;
    paint();
  });

  const list = el('ul', '', 'list');
  list.setAttribute('aria-label', 'Your works');
  const count = el('p', '', 'caption');
  count.setAttribute('role', 'status');
  count.setAttribute('aria-label', 'Works shown');
  const empty = el('div');

  // Continue is the first row: the part last opened here, under the work the shelf lists (Q1).
  const last = lastWork();
  const resume =
    last && last.tenant === tenant ? works.find((w) => w.id === (last.work ?? last.entry)) : null;
  const resumeRow = el('a', '', 'shelf-continue');
  if (last && resume) {
    resumeRow.href = address(tenant, last.entry);
    const words = el('span', '', 'grow');
    words.append(
      el('span', 'Continue where you stopped', 'caption'),
      el('span', resume.name, 'shelf-continue-name'),
    );
    if (last.part && last.part !== resume.name) words.append(el('span', last.part, 'caption'));
    resumeRow.append(words);
  }

  function paint() {
    for (const { f, chip } of chips) chip.setAttribute('aria-pressed', String(f.id === filter));
    list.replaceChildren(
      ...byRecent(shown(works, filter, query)).map((w) => {
        const item = el('li');
        const link = el('a', w.name);
        link.href = address(tenant, w.id);
        item.append(link, el('span', ` ${KIND_WORDS[w.kind] ?? w.kind}`, 'caption'));
        const edited = editedWords(w.edited);
        if (edited) item.append(el('span', ` · ${edited}`, 'caption'));
        return item;
      }),
    );
    count.textContent = `${list.children.length} of ${works.length} ${works.length === 1 ? 'work' : 'works'}`;
    empty.replaceChildren();
    if (works.length > 0 && list.children.length === 0)
      empty.append(
        regionState(`${BRANDING_CSS_URL}/icons.svg`, { kind: 'empty-search', noun: 'writing' }),
      );
  }

  // Shared with you, below the person's own works (ADR 0536): what others ask them to read.
  const reviews = el('section', '', 'stack-tight');
  if (shared.length > 0) {
    const heading = el('h2', 'Shared with you');
    heading.id = 'shelf-shared';
    reviews.setAttribute('aria-labelledby', heading.id);
    reviews.append(
      heading,
      el('p', 'Editions other people ask you to read and review.', 'caption'),
    );
    const reviewList = el('ul', '', 'list');
    for (const share of shared) {
      const item = el('li');
      const link = el('a', share.name);
      link.href = `/?${new URLSearchParams({ tenant: share.tenant_id, review: share.edition_id })}`;
      item.append(link, el('span', ' To review', 'caption'));
      reviewList.append(item);
    }
    reviews.append(reviewList);
  }

  if (works.length === 0) {
    // A new account: the mascot, and "Write a book" above it (Q1).
    body.replaceChildren(
      pageState(BRANDING_CSS_URL, {
        art: 'empty-manuscript',
        level: 2,
        alt: 'Catileo asleep on a blank page, beside a closed ink bottle',
        title: 'Begin with a sentence',
        text: 'Write a book, and it opens at its first chapter, ready to type. Chapters, scenes and pictures can be added as you go.',
      }),
      reviews,
    );
    return;
  }
  body.replaceChildren(...(resume ? [resumeRow] : []), bar, search, count, list, empty, reviews);
  paint();
}
