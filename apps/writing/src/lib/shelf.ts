// The shelf: Writing's Home (ADR 0494, W1; ADR 0536; RFC 0058 Q1). "Write a book" at the top with the
// other ways to start beside it, Continue as the first row, the person's works with a filter and a
// search, then what has been shared with them.
import { openMenu, pageState, regionState } from '@lorenzo/app-shell';
import { client, fetchAllPages, unwrap } from './api';
import { chooseArchive, importArchive, rememberImport } from './archive-import';
import { outlineOf } from './composition';
import { BRANDING_CSS_URL } from './config';
import { importDocuments, readDocument, sortFiles } from './formats/import';
import { numberFromTheStart } from './numbering';
import { railRows, readOutlineTexts } from './outline-texts';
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
  workOf,
} from './shelf-list';

const ICONS: Record<string, string> = {
  scene: 'kind-scene',
  scene_telling: 'kind-telling',
  book: 'kind-book',
  chapter: 'kind-chapter',
  carrier: 'kind-books',
  biography: 'kind-being',
};

const svg = (name: string) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `${BRANDING_CSS_URL}/icons.svg#icon-${name}`);
  icon.append(use);
  return icon;
};

const fmt = (n: number) => n.toLocaleString(document.documentElement.lang || undefined);

const KIND_WORDS: Record<string, string> = {
  scene: 'Scene',
  scene_telling: 'Scene',
  book: 'Book',
  chapter: 'Chapter',
  carrier: 'Carrier',
  biography: 'Character biography',
};

/** Every Writing kind a work has, in words, for a reader who doesn't see the icon. */
const kindWords = (w: Work) =>
  [...new Set((w.kinds ?? [w.kind]).map((k) => KIND_WORDS[k]).filter(Boolean))].join(', ') ||
  w.kind;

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
        // Named on its own page, as the prototype does: the title is the page's heading.
        const name = 'Untitled';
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
        // Numbered from the start (ADR 0380's Addendum); the chapter is made either way, so a
        // refusal here leaves it unnumbered rather than making a second one on a retry.
        if (kind === 'chapter') await numberFromTheStart(tenant, made.id).catch(() => undefined);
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
  let numbered = false;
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
                name: 'Untitled book',
              },
            }),
          );
          bookMade = made.editions[0]?.id ?? book.edition;
        }
        if (!numbered) {
          // Numbered from the start, as the prototype's new books are (ADR 0380's Addendum).
          await numberFromTheStart(tenant, bookMade);
          numbered = true;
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

  const write = el('button', '', 'btn btn-primary');
  write.type = 'button';
  write.append(svg('add'), 'Write a book');
  write.addEventListener('click', writeBook);

  // "Write a book ▾": the other ways to start are its second half (the prototype's split button).
  const more = el('button', '', 'btn btn-primary');
  more.type = 'button';
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-label', 'Start something else');
  more.title = 'Start something else';
  more.append(svg('expand'));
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
        // Each file by its path under the folder chosen, which nests its Chapters (ADR 0565).
        const files = docs.map((doc, i) => ({
          path:
            readable[i]?.webkitRelativePath.split('/').slice(1).join('/') ||
            readable[i]?.name ||
            '',
          doc,
        }));
        const done = await importDocuments(tenant, files, folder || 'Imported writing');
        const link = el('a', done.chapters === 1 ? `Open “${done.name}”` : `Open “${done.name}”`);
        link.href = address(tenant, done.entry);
        status.replaceChildren(
          `Imported ${done.chapters} ${done.chapters === 1 ? 'Chapter' : 'Chapters'}${
            done.links ? `, with ${done.links} [[links]] to review` : ''
          }${skipped.length ? `; left out: ${skipped.join(', ')}` : ''}${
            notes.length ? `; ${notes.join('; ')}` : ''
          }${done.dropped.length ? `; front matter keys left out: ${done.dropped.join(', ')}` : ''}. `,
          link,
        );
      } catch (error) {
        status.textContent = message(error);
      } finally {
        for (const control of controls) control.disabled = false;
      }
    })();
  });
  // A Writing archive comes back in as a new copy, and its page opens (ADR 0565).
  const bringBack = async () => {
    const file = await chooseArchive();
    if (!file) return;
    for (const control of controls) control.disabled = true;
    status.textContent = `Importing “${file.name}”…`;
    try {
      const made = await importArchive(tenant, file);
      rememberImport(made);
      location.assign(address(tenant, made.open_id));
    } catch (error) {
      status.textContent = message(error);
      for (const control of controls) control.disabled = false;
    }
  };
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
        { label: 'Import a Writing archive (.zip)', run: () => void bringBack() },
      ],
      { label: 'Start something else', sprite: `${BRANDING_CSS_URL}/icons.svg` },
    ),
  );
  controls.push(write, more);

  const split = el('div', '', 'shelf-split');
  split.append(write, more);
  const row = el('div', '', 'shelf-start');
  row.append(split, picker);
  const head = el('div', '', 'shelf-head');
  head.append(heading, row);

  const body = el('div', '', 'stack');
  // Home is one centred column, as wide as a page and its gutters (the prototype's shelf).
  const page = el('div', '', 'shelf stack');
  page.append(head, status, body);
  host.replaceChildren(page);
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

  // A Book's Chapters and tellings are in the Book, not on the shelf beside it: what each Book's
  // Editions hold is read together, with the Book's words (RFC 0058 Q1).
  const placed = new Set<string>();
  const words = new Map<string, number>();
  await Promise.all(
    entities
      .filter((e) => e.kinds.includes('book'))
      .map(async (book) => {
        try {
          const editions = (await outlineOf(tenant, book.id)).editions;
          const read = await Promise.all(
            editions.map(async (edition) => railRows(await readOutlineTexts(tenant, edition.id))),
          );
          read.forEach((rows, index) => {
            for (const row of rows.slice(1)) placed.add(row.id);
            if (index === 0 && rows[0]) words.set(book.id, rows[0].words);
          });
        } catch {
          // A Book that can't be read now is listed alone, as before.
        }
      }),
  );

  const works: Work[] = [
    ...entities.filter((e) => !placed.has(e.id)).map(workOf),
    ...biographies.map((b) => ({ id: b.id, name: b.name, kind: 'biography' })),
  ];

  let filter = 'all';
  let query = '';

  const bar = el('div', '', 'segmented-control');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Show');
  const chips = FILTERS.map((f) => {
    const chip = el('button', f.label);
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

  const tools = el('div', '', 'shelf-tools');
  tools.append(bar, search);

  const list = el('ul', '', 'shelf-list');
  list.setAttribute('aria-label', 'Your works');
  // Read out, and said in the status bar's place; the list itself shows how many.
  const count = el('p', '', 'visually-hidden');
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
    // As the prototype's: the work's name, and the part on the same line after it.
    const words = el('span', '', 'grow');
    const where = el('span');
    where.append(el('span', resume.name, 'shelf-continue-name'));
    if (last.part && last.part !== resume.name)
      where.append(el('span', ` · “${last.part}”`, 'caption'));
    words.append(el('span', 'Continue where you stopped', 'caption'), where);
    resumeRow.append(svg('manuscript'), words, svg('next'));
  }

  function paint() {
    for (const { f, chip } of chips) chip.setAttribute('aria-pressed', String(f.id === filter));
    list.replaceChildren(
      ...byRecent(shown(works, filter, query)).map((w) => {
        // The row is the link's to click, but only the name is the link's name.
        const item = el('li', '', 'shelf-row');
        const link = el('a', w.name, 'shelf-name');
        link.href = address(tenant, w.id);
        item.append(svg(ICONS[w.kind] ?? 'kind-chapter'), link);
        item.append(el('span', ` ${kindWords(w)}`, 'visually-hidden'));
        const n = words.get(w.id);
        if (n !== undefined)
          item.append(el('span', ` ${fmt(n)} ${n === 1 ? 'word' : 'words'}`, 'shelf-meta'));
        const edited = editedWords(w.edited);
        if (edited) item.append(el('span', ` ${edited}`, 'shelf-meta'));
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
    const reviewList = el('ul', '', 'shelf-list');
    for (const share of shared) {
      const item = el('li', '', 'shelf-row');
      const link = el('a', share.name, 'shelf-name');
      link.href = `/?${new URLSearchParams({ tenant: share.tenant_id, review: share.edition_id })}`;
      item.append(svg('kind-book'), link, el('span', ' To review', 'shelf-meta'));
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
  body.replaceChildren(...(resume ? [resumeRow] : []), tools, count, list, empty, reviews);
  paint();
}
