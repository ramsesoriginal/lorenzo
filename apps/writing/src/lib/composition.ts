import { client, LorenzoApiError, loadFile, unwrap } from './api';
import { bylineLine } from './bylines';
import { carrierOutline } from './carriers';
import { compositionReview } from './composition-review';
import { type Contents, contentsNavigation, contentsOf } from './contents';
import { dateline } from './issue-words';
import { prose, words } from './manuscript-count';
import { exportControls } from './manuscript-export';
import { moveControls } from './manuscript-move';
import { renderWithMentions } from './mentions';
import { numberedTitle, numberingOf } from './numbering';
import { gatherNotes, marginNotes, notesInPlace } from './read-notes';
import { reviewAddress } from './review';
import { sharedRead } from './shared-read';
import { readingCount } from './word-count';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
/** The drag type of a part dragged from the list on its parent's page: the parent, then the part. */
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
/** A part's outline, as the caller reads it, or as one of the work's readers does (ADR 0569):
 * kept apart by the reader, so that a reader's copy and the writer's never mix. */
export const outlineOf = (tenant: string, id: string, reader?: string) =>
  sharedRead(`outline:${tenant}:${id}${reader ? `:as:${reader}` : ''}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant, id }, query: reader ? { as: reader } : {} },
      }),
    ),
  );

/** Who Read reads as (ADR 0569): one of the readers the work's Share names, by its name. */
export type ReadingAs = { reader: string; name: string };

/**
 * A part's outline and settings, or its assembled reading. `embedded` draws it inside a work's page
 * (ADR 0536), which has its own head, so it leaves out the links between the views; `changed` is
 * what a change made here asks the page to do, in place of drawing itself again.
 */
/** Ask for the outline and the entry of every part below `outline`, and of theirs in turn, at once:
 * Read then finds each part already read, or on its way, when it draws it. */
function warmBelow(
  tenant: string,
  outline: Awaited<ReturnType<typeof outlineOf>>,
  depth = 0,
  reader?: string,
) {
  if (depth > 8) return;
  for (const item of outline.elements) {
    const below =
      item.kind === 'coverage'
        ? item.target_id
        : item.kind === 'payload' || item.kind === 'passage'
          ? null
          : item.id;
    if (!below) continue;
    if (reader) void outlineOf(tenant, below, reader).catch(() => {});
    void outlineOf(tenant, below)
      .then((part) => {
        void entityOf(tenant, part.manuscript_source_id ?? below).catch(() => {});
        warmBelow(tenant, part, depth + 1, reader);
      })
      .catch(() => {});
  }
}

export async function compositionScreen(
  host: HTMLElement,
  tenant: string,
  id: string,
  reading: boolean,
  options: {
    embedded?: boolean;
    changed?: () => Promise<void>;
    as?: ReadingAs;
    stale?: () => boolean;
  } = {},
): Promise<{ words: number } | undefined> {
  // A draw a newer one has replaced stops at its next step: what it would still read is read for a
  // page no one will see, and the newer draw waits for it (work-page.ts).
  const stale = options.stale ?? (() => false);
  const again =
    options.changed ??
    (async () => {
      await compositionScreen(host, tenant, id, reading, options);
    });
  const current = await outlineOf(tenant, id);
  const actual = current.kind === 'book' ? current.editions[0]?.id : id;
  if (!actual) throw new Error('This Book has no Edition to open.');
  if (actual !== id) {
    location.replace(writingAddress(tenant, actual, reading ? 'read' : 'outline'));
    return;
  }
  // Read as one of the work's readers (ADR 0569): the writer's copy is walked, and what the
  // reader's own outline of each part doesn't hold is left out, with a quiet line in its place.
  // Numbers and Contents are the reader's, from the reader's own tree.
  const as = options.as;
  // Numbering and contents together: each is a round trip before the page can show.
  const numbered = ['edition', 'chapter'].includes(current.kind) && !current.joined;
  const [numbering, presentation] = numbered
    ? await Promise.all([numberingOf(tenant, id, as?.reader), contentsOf(tenant, id, as?.reader)])
    : [null, null];
  if (stale()) return;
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
  const status = node('p');
  status.setAttribute('role', 'status');
  const review = compositionReview(tenant, id);
  const exporting = exportControls(tenant, id, false, () => current.look ?? 'plain');
  // An issue's number and date under its name (ADR 0545): under the masthead, on the title page.
  const issueLine =
    current.kind === 'edition' ? dateline(current.issue_number, current.issue_date?.name) : '';
  const dated = issueLine ? node('p', issueLine) : null;
  if (dated) dated.className = 'read-dateline';
  host.replaceChildren(heading, ...(dated ? [dated] : []), nav, status, review, exporting);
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
          text.innerHTML = await renderWithMentions(tenant, payload.content, id, true);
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
  const moving =
    current.kind === 'chapter' || current.kind === 'scene_telling'
      ? moveControls(tenant, id, current.name, undefined, () => again())
      : null;
  if (moving) host.append(moving);
  if (!reading && current.kind === 'carrier') {
    await carrierOutline(host, tenant, current, () => again());
    return;
  }
  const passages: HTMLElement[] = [];
  const article = node('article');
  article.className = 'ls-content';
  // A part read on its own says who wrote it at its start, under the page's title (ADR 0564).
  if (current.bylines.length) article.append(bylineLine(tenant, current.bylines));
  host.append(article);
  // The Newspaper look sets an Edition's pieces, the parts placed directly in it, side by side on
  // a grid, each in its slot (ADR 0544); the Edition's own text stays above it.
  const paper = current.kind === 'edition' && current.look === 'newspaper';
  const grid = node('div');
  grid.className = 'np';
  if (paper) article.append(grid);
  /** Put `part` where it belongs: in its piece, or in the article, above the grid. */
  const put = (into: HTMLElement | undefined, part: HTMLElement) => {
    if (into) into.append(part);
    else if (paper) grid.before(part);
    else article.append(part);
  };
  const pieces: HTMLElement[] = [];
  // Iterative, depth-first assembly; every entry and bundle is authorized by the API.
  const tasks: (
    | {
        kind: 'entry';
        id: string;
        payloadId?: string;
        contents?: Contents | null;
        depth?: number;
        into?: HTMLElement;
      }
    | {
        kind: 'payload';
        payload: Awaited<ReturnType<typeof entityOf>>['information'][number]['payloads'][number];
        into?: HTMLElement;
      }
    | { kind: 'gap'; into?: HTMLElement }
  )[] = [{ kind: 'entry', id, contents: presentation }];
  /** What was put last where `into` puts: a gap after a gap says nothing more. */
  const lastPut = (into: HTMLElement | undefined) =>
    into ? into.lastElementChild : paper ? grid.previousElementSibling : article.lastElementChild;
  while (tasks.length) {
    if (stale()) return;
    const task = tasks.pop();
    if (!task) continue;
    if (task.kind === 'entry') {
      try {
        const outline = await outlineOf(tenant, task.id);
        // Every part below is asked for now, together, not one after another as it is drawn.
        warmBelow(tenant, outline, 0, as?.reader);
        // The reader's own outline of the part: what of the writer's the reader's copy holds.
        let holds: Set<string> | null = null;
        if (as) {
          try {
            const theirs = await outlineOf(tenant, task.id, as.reader);
            holds = new Set(theirs.elements.map((item) => item.id));
          } catch (error) {
            if (!(error instanceof LorenzoApiError && error.status === 404)) throw error;
            tasks.push({ kind: 'gap', into: task.into });
            continue;
          }
        }
        const entry = await entityOf(tenant, outline.manuscript_source_id ?? task.id);
        let into = task.into;
        if (paper && task.depth === 1 && !task.payloadId) {
          // A piece: its title, its byline, its text and its own parts, and its notes at its end.
          into = node('section');
          into.className = 'piece';
          into.dataset.slot = outline.slot ?? 'column';
          grid.append(into);
          pieces.push(into);
        }
        if (task.id !== id) {
          const numbers =
            numbering ??
            (['edition', 'chapter'].includes(outline.kind) && !outline.joined
              ? await numberingOf(tenant, task.id, as?.reader)
              : null);
          // A Scene whose title isn't shown reads as part of the text around it; an empty mark
          // keeps the place links and Contents land on (ADR 0552).
          const heading =
            outline.shows_title === false
              ? node('span')
              : node('h2', numberedTitle(outline.name, numbers?.labels[task.id]));
          heading.id = `element-${task.id}`;
          // How deep the part is below the work: a part below a part is set smaller.
          if (task.depth) heading.dataset.depth = String(task.depth);
          put(into, heading);
          // Who wrote it, in the world, under its title, or at its start when that isn't shown.
          if (outline.bylines.length) put(into, bylineLine(tenant, outline.bylines));
        }
        if (outline.joined) {
          if (outline.joined_destination) {
            const target = outline.joined_destination;
            put(
              into,
              link(
                `Open joined section in ${target.name}`,
                `${writingAddress(tenant, target.id, 'read')}#element-${target.element_id}`,
              ),
            );
          }
          continue;
        }
        // A passage the reader reads is a text of the entry's own (ADR 0546); one they don't read
        // is neither in the outline nor among the entry's information.
        const payloads = new Map(
          entry.information
            .filter((i) => i.type === 'manuscript' || i.type === 'manuscript_passage')
            .flatMap((i) => i.payloads)
            .map((p) => [p.id, p]),
        );
        if (task.payloadId) {
          const payload = payloads.get(task.payloadId);
          if (payload) tasks.push({ kind: 'payload', payload, into });
          continue;
        }
        const contents =
          task.contents ??
          (['edition', 'chapter'].includes(outline.kind)
            ? await contentsOf(tenant, task.id, as?.reader)
            : null);
        if (
          contents &&
          ((task.id === contents.root_id && contents.root_enabled) ||
            contents.contents_chapters.includes(task.id))
        )
          put(
            into,
            contentsNavigation(
              contents.rows.filter((row) => row.id !== task.id),
              (target) => `${writingAddress(tenant, contents.root_id, 'read')}#element-${target}`,
              task.id === contents.root_id,
            ),
          );
        for (const item of [...outline.elements].reverse()) {
          if (holds && !holds.has(item.id)) tasks.push({ kind: 'gap', into });
          else if (item.kind === 'coverage') {
            if (item.target_id)
              tasks.push({
                kind: 'entry',
                id: item.target_id,
                payloadId: item.payload_id ?? undefined,
                depth: (task.depth ?? 0) + 1,
                into,
              });
          } else if (item.kind === 'passage') {
            // Read and print draw a passage in its place, as the rest of the text, without a badge.
            for (const block of [...(item.payloads ?? [])].reverse()) {
              const payload = payloads.get(block);
              if (payload) tasks.push({ kind: 'payload', payload, into });
            }
          } else if (item.kind === 'alternatives') {
            // A slot reads as the alternative it uses, in its place, with nothing of the others
            // and no title of its own (ADR 0566).
            if (item.chosen_id)
              tasks.push({
                kind: 'entry',
                id: item.chosen_id,
                contents,
                depth: (task.depth ?? 0) + 1,
                into,
              });
          } else if (item.kind !== 'payload')
            tasks.push({
              kind: 'entry',
              id: item.id,
              contents,
              depth: (task.depth ?? 0) + 1,
              into,
            });
          else {
            const payload = payloads.get(item.id);
            if (payload) tasks.push({ kind: 'payload', payload, into });
          }
        }
      } catch (error) {
        if (error instanceof LorenzoApiError && error.status === 404) continue;
        throw error;
      }
    } else if (task.kind === 'gap') {
      if (!as || lastPut(task.into)?.classList.contains('read-gap')) continue;
      const gap = node('p', `Not in ${as.name}’s copy`);
      gap.className = 'read-gap';
      put(task.into, gap);
    } else if (task.payload.kind === 'description') {
      const part = node('section');
      part.id = `element-${task.payload.id}`;
      part.innerHTML = await renderWithMentions(tenant, task.payload.content, undefined, true);
      put(task.into, part);
      passages.push(part);
    } else if (task.payload.kind === 'picture') {
      const img = node('img');
      img.id = `element-${task.payload.id}`;
      img.alt = 'Manuscript illustration';
      img.src = await loadFile(task.payload);
      put(task.into, img);
    }
  }
  // Each chapter ends with its notes, and a note's number opens it in place (ADR 0536).
  // On the Newspaper's page, each piece ends with its own notes.
  const notes = gatherNotes(article);
  pieces.forEach((piece, n) => {
    for (const [part, taken] of gatherNotes(piece, `p${n}-`)) notes.set(part, taken);
  });
  if (paper && !grid.childElementCount) grid.remove();
  notesInPlace(article);
  const count = readingCount(article, passages, { tenant, id, scope: 'assembled' }, notes);
  marginNotes(article);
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
  return { words: passages.reduce((sum, part) => sum + words(prose(part)), 0) };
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

/** A text as the editor reads it, shared by the reads of one moment (ADR 0536). */
export const editorOf = (tenant: string, information: string) =>
  sharedRead(`editor:${tenant}:${information}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/information/{information_id}/editor', {
        params: { path: { tenant_id: tenant, information_id: information } },
      }),
    ),
  );

/** Start the reads a Scene told in a part makes to draw itself: its outline, the entry whose
 * text it reads, and that text, each as soon as the one before names it (ADR 0556). */
export function warmTelling(tenant: string, id: string) {
  void outlineOf(tenant, id)
    .then(async (outline) => {
      if (!outline.manuscript_source_id) return;
      const entity = await entityOf(tenant, outline.manuscript_source_id);
      const text = entity.information.find((i) => i.type === 'manuscript');
      if (text) await editorOf(tenant, text.id);
    })
    .catch(() => {});
}
