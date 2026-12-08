import { openMenu } from '@lorenzo/app-shell';
import { parse, render } from '@lorenzo/lorenzoscript';
import { client, LorenzoApiError, loadFile, unwrap } from './api';
import { carrierOutline } from './carriers';
import { compositionReview } from './composition-review';
import { BRANDING_CSS_URL } from './config';
import { type Contents, contentsControls, contentsNavigation, contentsOf } from './contents';
import { exportControls } from './manuscript-export';
import { extractionControls } from './manuscript-extraction';
import { joinControls, takeJoin, undoJoin } from './manuscript-join';
import { moveControls } from './manuscript-move';
import { splitControls } from './manuscript-split';
import { numberedTitle, numberingControls, numberingOf } from './numbering';
import { gatherNotes, notesInPlace } from './read-notes';
import { reviewAddress } from './review';
import { sharedRead } from './shared-read';
import { readingCount } from './word-count';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
/** The drag type of a Chapter dragged from an outline page: its page, then the Chapter. */
export const CHAPTER_DRAG = 'application/x-lorenzo-chapter';
export const writingAddress = (tenant: string, entry: string, view = '') =>
  view === 'read'
    ? `/read/?${new URLSearchParams({ tenant, entry })}`
    : `/write/?${new URLSearchParams({ tenant, entry, ...(view ? { view } : {}) })}`;
const link = (title: string, href: string) => {
  const a = node('a', title);
  a.href = href;
  return a;
};
const button = (title: string, action: () => Promise<void>) => {
  const b = node('button', title);
  b.type = 'button';
  b.className = 'btn btn-secondary';
  b.addEventListener('click', () => {
    b.disabled = true;
    void action().finally(() => {
      b.disabled = false;
    });
  });
  return b;
};
export const outlineOf = (tenant: string, id: string) =>
  sharedRead(`outline:${tenant}:${id}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant, id } },
      }),
    ),
  );

/** What the last reorder replaced, so that it can be undone on the page it was made on. */
let lastOrder: { entry: string; before: string[]; what: string } | null = null;

/**
 * A part's outline and settings, or its assembled reading. `embedded` draws it inside a work's page
 * (ADR 0536), which has its own head, so it leaves out the links between the views; `changed` is
 * what a change made here asks the page to do, in place of drawing itself again.
 */
/** Ask for the outline and the entry of every part below `outline`, and of theirs in turn, at once:
 * Read then finds each part already read, or on its way, when it draws it. */
function warmBelow(tenant: string, outline: Awaited<ReturnType<typeof outlineOf>>, depth = 0) {
  if (depth > 8) return;
  for (const item of outline.elements) {
    const below =
      item.kind === 'coverage' ? item.target_id : item.kind === 'payload' ? null : item.id;
    if (!below) continue;
    void outlineOf(tenant, below)
      .then((part) => {
        void entityOf(tenant, part.manuscript_source_id ?? below).catch(() => {});
        warmBelow(tenant, part, depth + 1);
      })
      .catch(() => {});
  }
}

export async function compositionScreen(
  host: HTMLElement,
  tenant: string,
  id: string,
  reading: boolean,
  options: { embedded?: boolean; changed?: () => Promise<void> } = {},
) {
  const again = options.changed ?? (() => compositionScreen(host, tenant, id, reading, options));
  const current = await outlineOf(tenant, id);
  const actual = current.kind === 'book' ? current.editions[0]?.id : id;
  if (!actual) throw new Error('This Book has no Edition to open.');
  if (actual !== id) {
    location.replace(writingAddress(tenant, actual, reading ? 'read' : 'outline'));
    return;
  }
  // Numbering and contents together: each is a round trip before the page can show.
  const numbered = ['edition', 'chapter'].includes(current.kind) && !current.joined;
  const [numbering, presentation] = numbered
    ? await Promise.all([numberingOf(tenant, id), contentsOf(tenant, id)])
    : [null, null];
  const heading = node('h1', numberedTitle(current.name, numbering?.labels[id]));
  const nav = node('nav');
  nav.setAttribute('aria-label', 'Manuscript views');
  nav.className = 'row';
  if (!options.embedded) {
    nav.append(
      link('Write', writingAddress(tenant, id)),
      link(reading ? 'Outline' : 'Read', writingAddress(tenant, id, reading ? 'outline' : 'read')),
    );
    if (current.parent_id)
      nav.append(link('Up to parent', writingAddress(tenant, current.parent_id, 'outline')));
  }
  if (current.kind === 'edition')
    nav.append(link('Review and reviewers', reviewAddress(tenant, id)));
  // One menu for the sections of this outline page (ADR 0494, W6): each opens and is shown.
  if (!reading && !current.joined && ['edition', 'chapter'].includes(current.kind)) {
    const menu = button(current.kind === 'edition' ? 'Edition menu' : 'Chapter menu', async () => {
      const sections = [...host.querySelectorAll<HTMLDetailsElement>('details')].filter((d) =>
        [
          'Composition updates',
          'Numbering',
          'Contents',
          'Export',
          'Move',
          'Extract a Chapter',
          'Extract a Scene',
        ].includes(d.querySelector(':scope > summary')?.textContent ?? ''),
      );
      openMenu(
        menu,
        sections.map((d) => ({
          label: d.querySelector(':scope > summary')?.textContent ?? '',
          run: () => {
            d.open = true;
            d.scrollIntoView({ block: 'start' });
            d.querySelector('summary')?.focus();
          },
        })),
        { label: 'Sections', sprite: `${BRANDING_CSS_URL}/icons.svg` },
      );
    });
    menu.setAttribute('aria-haspopup', 'menu');
    nav.append(menu);
  }
  const status = node('p');
  status.setAttribute('role', 'status');
  const report = (error: unknown) => {
    status.textContent = error instanceof Error ? error.message : 'This could not be completed.';
  };
  const review = compositionReview(tenant, id);
  const exporting = exportControls(tenant, id);
  host.replaceChildren(heading, nav, status, review, exporting);
  if (current.joined) {
    nav.replaceChildren(link('All drafts', `/?${new URLSearchParams({ tenant })}`));
    status.textContent = 'This Chapter was joined. Its notes remain here.';
    const target = current.joined_destination;
    if (target)
      host.append(
        link(
          `Open joined section in ${target.name}`,
          `${writingAddress(tenant, target.id, 'read')}#element-${target.element_id}`,
        ),
      );
    else host.append(node('p', 'The joined section is not available here.'));
    const source = await entityOf(tenant, id);
    for (const info of source.information.filter((item) => item.type !== 'manuscript')) {
      const section = node('section');
      section.append(node('h2', info.title));
      for (const payload of info.payloads) {
        if (payload.kind === 'description') {
          const text = node('div');
          text.className = 'ls-content';
          text.innerHTML = render(parse(payload.content), { externalImages: false });
          section.append(text);
        } else if (payload.kind === 'picture') {
          const picture = node('img');
          picture.alt = 'Note illustration';
          picture.src = await loadFile(payload);
          section.append(picture);
        }
      }
      host.append(section);
    }
    return;
  }
  if (!reading && presentation)
    host.append(
      contentsControls(tenant, id, current.kind === 'chapter', presentation, () => again()),
    );
  if (!reading && numbering)
    host.append(
      numberingControls(tenant, id, current.kind === 'chapter', numbering, () => again()),
    );
  const moving =
    current.kind === 'chapter' || current.kind === 'scene_telling'
      ? moveControls(tenant, id, current.name, undefined, () => again())
      : null;
  if (moving) host.append(moving);
  if (!reading && current.kind === 'carrier') {
    await carrierOutline(host, tenant, current, () => again());
    return;
  }
  if (reading || !['edition', 'chapter'].includes(current.kind)) {
    const passages: HTMLElement[] = [];
    const article = node('article');
    article.className = 'ls-content';
    host.append(article);
    // Iterative, depth-first assembly; every entry and bundle is authorized by the API.
    const tasks: (
      | {
          kind: 'entry';
          id: string;
          payloadId?: string;
          contents?: Contents | null;
          depth?: number;
        }
      | {
          kind: 'payload';
          payload: Awaited<ReturnType<typeof entityOf>>['information'][number]['payloads'][number];
        }
    )[] = [{ kind: 'entry', id, contents: presentation }];
    while (tasks.length) {
      const task = tasks.pop();
      if (!task) continue;
      if (task.kind === 'entry') {
        try {
          const outline = await outlineOf(tenant, task.id);
          // Every part below is asked for now, together, not one after another as it is drawn.
          warmBelow(tenant, outline);
          const entry = await entityOf(tenant, outline.manuscript_source_id ?? task.id);
          if (task.id !== id) {
            const numbers =
              numbering ??
              (['edition', 'chapter'].includes(outline.kind) && !outline.joined
                ? await numberingOf(tenant, task.id)
                : null);
            const heading = node('h2', numberedTitle(outline.name, numbers?.labels[task.id]));
            heading.id = `element-${task.id}`;
            // How deep the part is below the work: a part below a part is set smaller.
            if (task.depth) heading.dataset.depth = String(task.depth);
            article.append(heading);
          }
          if (outline.joined) {
            if (outline.joined_destination) {
              const target = outline.joined_destination;
              article.append(
                link(
                  `Open joined section in ${target.name}`,
                  `${writingAddress(tenant, target.id, 'read')}#element-${target.element_id}`,
                ),
              );
            }
            continue;
          }
          const payloads = new Map(
            entry.information
              .filter((i) => i.type === 'manuscript')
              .flatMap((i) => i.payloads)
              .map((p) => [p.id, p]),
          );
          if (task.payloadId) {
            const payload = payloads.get(task.payloadId);
            if (payload) tasks.push({ kind: 'payload', payload });
            continue;
          }
          const contents =
            task.contents ??
            (['edition', 'chapter'].includes(outline.kind)
              ? await contentsOf(tenant, task.id)
              : null);
          if (
            contents &&
            ((task.id === contents.root_id && contents.root_enabled) ||
              contents.contents_chapters.includes(task.id))
          )
            article.append(
              contentsNavigation(
                contents.rows.filter((row) => row.id !== task.id),
                (target) => `${writingAddress(tenant, contents.root_id, 'read')}#element-${target}`,
                task.id === contents.root_id,
              ),
            );
          for (const item of [...outline.elements].reverse()) {
            if (item.kind === 'coverage') {
              if (item.target_id)
                tasks.push({
                  kind: 'entry',
                  id: item.target_id,
                  payloadId: item.payload_id ?? undefined,
                  depth: (task.depth ?? 0) + 1,
                });
            } else if (item.kind !== 'payload')
              tasks.push({ kind: 'entry', id: item.id, contents, depth: (task.depth ?? 0) + 1 });
            else {
              const payload = payloads.get(item.id);
              if (payload) tasks.push({ kind: 'payload', payload });
            }
          }
        } catch (error) {
          if (error instanceof LorenzoApiError && error.status === 404) continue;
          throw error;
        }
      } else if (task.payload.kind === 'description') {
        const part = node('section');
        part.id = `element-${task.payload.id}`;
        part.innerHTML = render(parse(task.payload.content), { externalImages: false });
        article.append(part);
        passages.push(part);
      } else if (task.payload.kind === 'picture') {
        const img = node('img');
        img.id = `element-${task.payload.id}`;
        img.alt = 'Manuscript illustration';
        img.src = await loadFile(task.payload);
        article.append(img);
      }
    }
    // Each chapter ends with its notes, and a note's number opens it in place (ADR 0536).
    const notes = gatherNotes(article);
    notesInPlace(article);
    const count = readingCount(article, passages, { tenant, id, scope: 'assembled' }, notes);
    if (options.embedded) {
      // On a work's page Read starts with the text, as a book does; what else a reading offers
      // waits under it, quietly (RFC 0058's prototype).
      const tools = node('footer');
      tools.className = 'read-tools stack';
      tools.append(
        ...[nav, review, exporting, moving, count].filter((part): part is HTMLElement =>
          Boolean(part && (part !== nav || part.childElementCount)),
        ),
      );
      article.after(tools);
    } else article.before(count);
    if (location.hash.startsWith('#element-'))
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return;
  }
  const list = node('ol');
  host.append(list);
  const own = await entityOf(tenant, id);
  const payloads = new Map(
    own.information
      .filter((i) => i.type === 'manuscript')
      .flatMap((i) => i.payloads)
      .map((p) => [p.id, p]),
  );
  if (current.elements.length) {
    for (const kind of ['Chapter', 'Scene'] as const)
      host.append(
        extractionControls(
          tenant,
          id,
          current.version,
          current.elements.map((item) => {
            const payload = payloads.get(item.id);
            return {
              id: item.id,
              label:
                item.name ??
                (payload?.kind === 'description'
                  ? payload.content.slice(0, 80) || 'Empty text'
                  : 'Picture'),
            };
          }),
          () => again(),
          kind,
        ),
      );
  }
  const saveOrder = async (ids: string[], what = 'Reordered') => {
    try {
      const before = current.elements.map((x) => x.id);
      await unwrap(
        await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { tenant_id: tenant, id }, header: { 'if-match': current.version } },
          body: { elements: ids },
        }),
      );
      lastOrder = { entry: id, before, what };
      await again();
    } catch (error) {
      report(error);
    }
  };
  // The last reorder of this page can be undone, while nothing else has changed it (the version
  // check of the write is what says so). The structural operations have no undo yet.
  if (lastOrder && lastOrder.entry === id) {
    const undo = lastOrder;
    lastOrder = null;
    const line = node('p');
    line.setAttribute('role', 'status');
    line.append(`${undo.what}. `);
    line.append(
      button('Undo', async () => {
        try {
          await unwrap(
            await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
              params: { path: { tenant_id: tenant, id }, header: { 'if-match': current.version } },
              body: { elements: undo.before },
            }),
          );
          await again();
        } catch (error) {
          report(error);
        }
      }),
    );
    host.append(line);
  }
  const joined = takeJoin(id);
  if (joined) {
    const line = node('p');
    line.setAttribute('role', 'status');
    line.append('Chapters joined. ');
    line.append(
      button('Undo join', async () => {
        try {
          await undoJoin(tenant, joined);
          await again();
        } catch (error) {
          report(error);
        }
      }),
    );
    host.append(line);
  }
  for (const [index, item] of current.elements.entries()) {
    const li = node('li');
    li.className = 'stack-tight';
    const p = payloads.get(item.id);
    const label =
      item.kind !== 'payload'
        ? numberedTitle(item.name ?? 'Chapter', numbering?.labels[item.id])
        : p?.kind === 'description'
          ? p.content.slice(0, 80) || 'Empty text'
          : 'Picture';
    li.append(
      item.kind !== 'payload' ? link(label, writingAddress(tenant, item.id)) : node('span', label),
    );
    // Drag a part by its grip to a new place on the page (ADR 0494, W5). The Up and Down buttons
    // remain the keyboard way; the drop says what will happen as it is hovered.
    const grip = button('⋮⋮', async () => {});
    grip.setAttribute('aria-label', `Drag: ${item.name ?? 'text or picture'}`);
    grip.title = 'Drag to move';
    grip.addEventListener('pointerdown', () => {
      li.draggable = true;
    });
    for (const end of ['pointerup', 'pointercancel'])
      grip.addEventListener(end, () => {
        li.draggable = false;
      });
    li.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/plain', item.id);
      // A Chapter can also be dropped on the outline tree beside the page, to nest it there.
      if (item.kind === 'chapter') event.dataTransfer?.setData(CHAPTER_DRAG, `${id}|${item.id}`);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      li.dataset.dragging = 'true';
    });
    li.addEventListener('dragend', () => {
      li.draggable = false;
      delete li.dataset.dragging;
      for (const other of list.querySelectorAll('[data-drop]')) other.removeAttribute('data-drop');
    });
    li.addEventListener('dragover', (event) => {
      if (!list.querySelector('[data-dragging]')) return;
      event.preventDefault();
      const box = li.getBoundingClientRect();
      const after = event.clientY > box.top + box.height / 2;
      for (const other of list.querySelectorAll('[data-drop]')) other.removeAttribute('data-drop');
      li.dataset.drop = after ? 'after' : 'before';
      status.textContent = `Drop to place it ${after ? 'after' : 'before'} ${label}.`;
    });
    li.addEventListener('drop', (event) => {
      const moved = event.dataTransfer?.getData('text/plain');
      const after = li.dataset.drop === 'after';
      event.preventDefault();
      if (!moved || moved === item.id) return;
      const ids = current.elements.map((x) => x.id).filter((x) => x !== moved);
      const at = ids.indexOf(item.id) + (after ? 1 : 0);
      ids.splice(at, 0, moved);
      void saveOrder(ids, 'Moved by dragging');
    });
    const controls = node('div');
    controls.className = 'row';
    controls.append(grip);
    for (const [label, delta] of [
      ['Up', -1],
      ['Down', 1],
    ] as const) {
      const move = button(label, async () => {
        const ids = current.elements.map((x) => x.id);
        const target = index + delta;
        [ids[index], ids[target]] = [ids[target], ids[index]];
        await saveOrder(ids, `Moved ${delta < 0 ? 'up' : 'down'}`);
      });
      move.setAttribute('aria-label', `${label}: ${item.name ?? 'text or picture'}`);
      move.disabled = index + delta < 0 || index + delta >= current.elements.length;
      controls.append(move);
    }
    if (item.kind !== 'payload')
      controls.append(
        ...(item.kind === 'chapter'
          ? [link('Subchapters', writingAddress(tenant, item.id, 'outline'))]
          : []),
        button('Remove from outline', async () =>
          saveOrder(
            current.elements.filter((x) => x.id !== item.id).map((x) => x.id),
            'Removed from the outline',
          ),
        ),
      );
    li.append(controls);
    if (item.kind !== 'payload')
      li.append(moveControls(tenant, item.id, label, current, () => again()));
    if (p?.kind === 'description') li.append(splitControls(tenant, id, p.id, () => again()));
    const previous = current.elements[index - 1];
    if (item.kind === 'chapter' && previous?.kind === 'chapter')
      li.append(joinControls(tenant, id, current.version, item, previous, () => again()));
    if (item.kind === 'chapter' && (current.kind === 'chapter' || current.kind === 'edition'))
      li.append(joinControls(tenant, id, current.version, item, current, () => again(), 'parent'));
    list.append(li);
  }
  const name = node('input');
  name.className = 'text-input';
  name.placeholder = 'Chapter title';
  name.setAttribute('aria-label', 'New chapter title');
  name.maxLength = 300;
  const creationId = crypto.randomUUID();
  host.append(
    name,
    button('Add chapter', async () => {
      try {
        const made = await unwrap(
          await client.POST('/tenants/{tenant_id}/writing/chapters', {
            params: { path: { tenant_id: tenant } },
            body: { id: creationId, name: name.value.trim() || 'Untitled chapter' },
          }),
        );
        await saveOrder([...current.elements.map((x) => x.id), made.id]);
      } catch (error) {
        report(error);
      }
    }),
  );
  const existing = node('details');
  existing.append(node('summary', 'Place an existing Chapter'));
  host.append(existing);
  const search = node('input');
  search.type = 'search';
  search.className = 'text-input';
  search.setAttribute('aria-label', 'Find a Chapter');
  search.placeholder = 'Chapter title';
  const matches = node('div');
  matches.className = 'stack-tight';
  existing.append(
    search,
    button('Find Chapters', async () => {
      try {
        matches.replaceChildren();
        const chapters = await unwrap(
          await client.GET('/tenants/{tenant_id}/entities', {
            params: {
              path: { tenant_id: tenant },
              query: { page: 1, size: 10, kind: ['chapter'], q: search.value.trim() },
            },
          }),
        );
        for (const chapter of chapters.items) {
          if (chapter.id === id) continue;
          const outline = await outlineOf(tenant, chapter.id);
          if (!outline.parent_id)
            matches.append(
              button(chapter.name, async () =>
                saveOrder([...current.elements.map((x) => x.id), chapter.id]),
              ),
            );
        }
        if (!matches.children.length)
          matches.append(node('p', 'No unassigned Chapters found. Try another title.'));
        if (chapters.total > 10)
          matches.append(
            node('p', 'Showing the first ten matches. Refine the title to find more.'),
          );
      } catch (error) {
        report(error);
      }
    }),
    matches,
  );
  const scenes = node('details');
  scenes.append(node('summary', 'Use a Scene'));
  host.append(scenes);
  const sceneSearch = node('input');
  sceneSearch.type = 'search';
  sceneSearch.className = 'text-input';
  sceneSearch.setAttribute('aria-label', 'Find a Scene');
  const sceneMatches = node('div');
  sceneMatches.className = 'stack-tight';
  scenes.append(
    sceneSearch,
    button('Find Scenes', async () => {
      try {
        const found = await unwrap(
          await client.GET('/tenants/{tenant_id}/entities', {
            params: {
              path: { tenant_id: tenant },
              query: { kind: ['scene'], q: sceneSearch.value.trim(), size: 10 },
            },
          }),
        );
        sceneMatches.replaceChildren();
        for (const scene of found.items) {
          const tellingId = crypto.randomUUID();
          sceneMatches.append(
            button(scene.name, async () => {
              try {
                const made = await unwrap(
                  await client.POST('/tenants/{tenant_id}/writing/tellings', {
                    params: { path: { tenant_id: tenant } },
                    body: {
                      id: tellingId,
                      name: scene.name,
                      scene_id: scene.id,
                      uses_scene_manuscript: true,
                    },
                  }),
                );
                await saveOrder([...current.elements.map((x) => x.id), made.id]);
              } catch (error) {
                report(error);
              }
            }),
          );
        }
        if (!found.items.length) sceneMatches.append(node('p', 'No Scenes found.'));
        if (found.total > 10)
          sceneMatches.append(node('p', 'Refine the title to find more Scenes.'));
      } catch (error) {
        report(error);
      }
    }),
    sceneMatches,
  );
  if (current.kind === 'edition') {
    const editions = node('details');
    editions.append(node('summary', 'Editions'));
    host.append(editions);
    for (const edition of current.editions)
      editions.append(
        link(edition.name, writingAddress(tenant, edition.id, 'outline')),
        node('br'),
      );
    const name = node('input');
    name.className = 'text-input';
    name.setAttribute('aria-label', 'New edition title');
    name.maxLength = 300;
    const copyId = crypto.randomUUID();
    editions.append(
      name,
      button('Create independent edition', async () => {
        try {
          const made = await unwrap(
            await client.POST('/tenants/{tenant_id}/writing/editions', {
              params: { path: { tenant_id: tenant } },
              body: { id: copyId, name: name.value.trim() || 'New edition', source_edition_id: id },
            }),
          );
          location.assign(writingAddress(tenant, made.id, 'outline'));
        } catch (error) {
          report(error);
        }
      }),
    );
  }
}
/** An entry as read, with its version, shared by the reads of one moment (ADR 0536). */
export const entityRead = (tenant: string, id: string) =>
  sharedRead(`entity:${tenant}:${id}`, async () => {
    const result = await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
      params: { path: { tenant_id: tenant, entity_id: id } },
    });
    return { entity: await unwrap(result), etag: result.response.headers.get('etag') ?? '' };
  });

export function entityOf(tenant: string, id: string) {
  return entityRead(tenant, id).then(({ entity }) => entity);
}
