// History and compare, a place of the work's page (RFC 0058 M13, ADR 0536): a part's saved
// versions by date, any two compared word by word on the source, and the older one's paragraphs
// restored by selection, or the whole version loaded as the page's draft. Restoring and loading are
// steps of the page's one history (ADR 0540).

import type { DraftPayload } from '@lorenzo/information-editor';
import { listRevisions, type Revision, readRevision } from './revisions';
import { compare, type Piece, restoreParagraphs, type Shown } from './word-diff';

export type HistoryHooks = {
  tenant: string;
  information: string;
  title: string;
  /** The part's blocks as they are on the page now, unsaved typing included. */
  current(): DraftPayload[];
  /** Put texts back, as one step of the page's history. */
  restore(changes: { payload: string; text: string }[], title: string): void;
  /** The whole version as the page's draft, as one step; the place is left. A passage's History
   * restores words only. */
  load?(payloads: DraftPayload[], title: string): void;
  /** Say what happened, as a quiet message or an error. */
  tell(kind: 'ok' | 'error', title: string): void;
  /** Which text's history this is, where the part has passages of its own: shown first among
   * the picks, labelled Text. */
  texts?: HTMLSelectElement;
};

const NOW = 'now';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const texts = (payloads: DraftPayload[]) =>
  payloads.flatMap((p) => (p.kind === 'description' ? [{ id: p.id, content: p.content }] : []));

/** The texts of both versions, in the newer one's order, each one only in the older where it was. */
function blocksOf(older: DraftPayload[], newer: DraftPayload[]) {
  const was = texts(older);
  const is = texts(newer);
  const order = is.map((t) => t.id);
  for (const [k, t] of was.entries()) {
    if (order.includes(t.id)) continue;
    const before = was
      .slice(0, k)
      .map((x) => x.id)
      .findLast((id) => order.includes(id));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, t.id);
  }
  return order.map((id) => ({
    id,
    older: was.find((t) => t.id === id)?.content ?? null,
    newer: is.find((t) => t.id === id)?.content ?? null,
  }));
}

/** A paragraph's pieces as text, struck through or underlined. */
function drawPieces(node: HTMLElement, pieces: Piece[]) {
  for (const piece of pieces)
    node.append(
      piece.kind === 'same'
        ? document.createTextNode(piece.text)
        : el(piece.kind === 'del' ? 'del' : 'ins', piece.text),
    );
}

export async function historyPlace(host: HTMLElement, hooks: HistoryHooks) {
  const wide = window.matchMedia('(min-width: 1100px)');
  const place = el('div', '', 'work-place stack');
  const title = el('h1', `History of “${hooks.title}”`);
  title.tabIndex = -1;
  title.dataset.placeTitle = '';
  const intro = el(
    'p',
    'Every saved version, as written: markup and footnotes included. Removed words are struck through, added words underlined.',
    'caption',
  );
  const picks = el('div', '', 'row history-pick');
  const older = el('select', '', 'text-input');
  older.setAttribute('aria-label', 'Older version');
  older.dataset.fk = 'history-older';
  const newer = el('select', '', 'text-input');
  newer.setAttribute('aria-label', 'Newer version');
  newer.dataset.fk = 'history-newer';
  const pickLabel = (text: string, select: HTMLSelectElement) => {
    const label = el('label', text, 'row');
    label.append(select);
    return label;
  };
  if (hooks.texts) picks.append(pickLabel('Text', hooks.texts));
  picks.append(pickLabel('Compare', older), pickLabel('with', newer));
  const acts = el('div', '', 'row history-acts');
  const restore = el('button', 'Restore the selected words', 'btn btn-secondary');
  restore.type = 'button';
  restore.dataset.fk = 'history-restore';
  const load = el('button', 'Load this version as a draft', 'btn btn-text');
  load.type = 'button';
  load.dataset.fk = 'history-load';
  const how = el(
    'p',
    'Select words in the older version, or Tab to one of its paragraphs and press Enter, to restore the paragraphs they are in.',
    'caption',
  );
  // Until the versions are read, there is nothing to restore or load.
  restore.disabled = true;
  load.disabled = true;
  acts.append(restore, ...(hooks.load ? [load] : []));
  const view = el('div', '', 'history-view');
  view.setAttribute('aria-live', 'polite');
  place.append(title, intro, picks, acts, how, view);
  host.replaceChildren(place);

  let revisions: Revision[] = [];
  try {
    revisions = await listRevisions(hooks.tenant, hooks.information);
  } catch (error) {
    view.textContent =
      error instanceof Error ? error.message : 'The saved versions could not be read.';
    return;
  }
  const date = (r: Revision) =>
    new Date(r.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  for (const select of [older, newer]) {
    select.append(new Option('Now, on this page', NOW));
    for (const r of revisions) select.append(new Option(date(r), r.id));
  }
  if (!revisions.length) {
    view.replaceChildren(
      el('p', 'Saved versions appear here once this text has changed.', 'caption'),
    );
    for (const control of [older, newer, restore, load]) control.disabled = true;
    return;
  }
  older.value = revisions[0]?.id ?? NOW;
  newer.value = NOW;

  const read = new Map<string, Promise<DraftPayload[]>>();
  const versionOf = (id: string) => {
    if (id === NOW) return Promise.resolve(hooks.current());
    let found = read.get(id);
    if (!found) {
      found = readRevision(hooks.tenant, hooks.information, id);
      read.set(id, found);
      found.catch(() => read.delete(id));
    }
    return found;
  };
  const label = (select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '';

  // Narrow: one column with a switch between the changes, the older and the newer version.
  let narrow: 'changes' | 'old' | 'new' = 'changes';
  let lastParagraph: { block: string; index: number } | null = null;
  let shown: ReturnType<typeof blocksOf> = [];

  /** One side of the comparison: each text, its paragraphs, the older ones reachable to restore. */
  const column = (side: 'old' | 'new' | 'one', heading: string | null) => {
    const box = el('div', '', 'history-column');
    if (side === 'old') box.dataset.older = '';
    if (heading) box.append(el('h2', heading));
    for (const [k, block] of shown.entries()) {
      const part = el('div', '', 'history-block');
      if (shown.length > 1) part.append(el('p', `Text ${k + 1}`, 'caption'));
      const c = compare(block.older ?? '', block.newer ?? '');
      const paragraphs: Shown[] = side === 'old' ? c.old : side === 'new' ? c.now : c.one;
      const absent =
        side === 'old' ? block.older === null : side === 'new' ? block.newer === null : false;
      if (absent) part.append(el('p', 'Not in this version.', 'caption'));
      for (const shownParagraph of paragraphs) {
        const p = el('p', '', 'history-p');
        drawPieces(p, shownParagraph.pieces);
        if (side === 'old') {
          p.dataset.block = block.id;
          p.dataset.pi = String(shownParagraph.index);
          p.tabIndex = 0;
          p.setAttribute(
            'aria-label',
            `Paragraph ${shownParagraph.index + 1} of the older version. Enter restores it.`,
          );
        }
        part.append(p);
      }
      box.append(part);
    }
    return box;
  };

  let drawing = 0;
  const draw = async () => {
    const turn = ++drawing;
    view.setAttribute('aria-busy', 'true');
    try {
      const [a, b] = await Promise.all([versionOf(older.value), versionOf(newer.value)]);
      if (turn !== drawing) return;
      shown = blocksOf(a, b);
      const same = shown.every((block) => block.older === block.newer);
      restore.disabled = older.value === NOW;
      load.disabled = older.value === NOW;
      if (same) {
        view.replaceChildren(el('p', 'These two versions read the same.', 'caption'));
        return;
      }
      if (wide.matches) {
        const two = el('div', '', 'history-two');
        two.append(column('old', label(older)), column('new', label(newer)));
        view.replaceChildren(two);
        return;
      }
      const switcher = el('div', '', 'segmented-control');
      switcher.setAttribute('role', 'group');
      switcher.setAttribute('aria-label', 'Show');
      for (const [value, text] of [
        ['changes', 'Changes'],
        ['old', 'Older'],
        ['new', 'Newer'],
      ] as const) {
        const button = el('button', text);
        button.type = 'button';
        button.dataset.fk = `history-${value}`;
        button.setAttribute('aria-pressed', String(narrow === value));
        button.addEventListener('click', () => {
          narrow = value;
          void draw().then(() =>
            view.querySelector<HTMLElement>(`[data-fk="history-${value}"]`)?.focus(),
          );
        });
        switcher.append(button);
      }
      view.replaceChildren(
        switcher,
        column(narrow === 'old' ? 'old' : narrow === 'new' ? 'new' : 'one', null),
      );
    } catch (error) {
      if (turn === drawing)
        view.textContent =
          error instanceof Error ? error.message : 'This version could not be read.';
    } finally {
      if (turn === drawing) view.removeAttribute('aria-busy');
    }
  };
  older.addEventListener('change', () => void draw());
  newer.addEventListener('change', () => void draw());
  wide.addEventListener('change', () => void draw());

  /** The older paragraphs chosen: those the selection touches, or the one last reached by Tab. */
  const chosen = () => {
    const picked = new Map<string, Set<number>>();
    const add = (block: string, index: number) => {
      const set = picked.get(block) ?? new Set<number>();
      set.add(index);
      picked.set(block, set);
    };
    const selection = document.getSelection();
    const column = view.querySelector('[data-older]');
    if (selection && !selection.isCollapsed && column?.contains(selection.anchorNode))
      for (const p of column.querySelectorAll<HTMLElement>('[data-pi]'))
        if (selection.containsNode(p, true)) add(p.dataset.block ?? '', Number(p.dataset.pi));
    if (!picked.size && lastParagraph) add(lastParagraph.block, lastParagraph.index);
    return picked;
  };

  const restoreChosen = async (picked = chosen()) => {
    if (!picked.size) {
      hooks.tell('error', 'Select words in the older version first.');
      return;
    }
    const was = await versionOf(older.value);
    const now = hooks.current();
    const changes: { payload: string; text: string }[] = [];
    let count = 0;
    let missing = false;
    for (const [block, set] of picked) {
      const before = texts(was).find((t) => t.id === block)?.content;
      const current = texts(now).find((t) => t.id === block)?.content;
      if (before === undefined) continue;
      if (current === undefined) {
        missing = true;
        continue;
      }
      const result = restoreParagraphs(before, current, set);
      if (result.restored) {
        count += result.restored;
        changes.push({ payload: block, text: result.text });
      }
    }
    if (!changes.length) {
      hooks.tell(
        missing ? 'error' : 'ok',
        missing
          ? 'That text is not on the page now. Load this version as a draft to bring it back.'
          : 'Those paragraphs read the same now.',
      );
      return;
    }
    hooks.restore(changes, `Restored ${count} ${count === 1 ? 'paragraph' : 'paragraphs'}`);
    await draw();
    restore.focus();
  };

  restore.addEventListener('click', () => void restoreChosen());
  load.addEventListener('click', () => {
    void versionOf(older.value).then((payloads) =>
      hooks.load?.(structuredClone(payloads), `Loaded the version of ${label(older)}`),
    );
  });
  view.addEventListener('focusin', (event) => {
    const p = (event.target as Element).closest<HTMLElement>('[data-older] [data-pi]');
    if (p) lastParagraph = { block: p.dataset.block ?? '', index: Number(p.dataset.pi) };
  });
  view.addEventListener('keydown', (event) => {
    const p = (event.target as Element).closest<HTMLElement>('[data-older] [data-pi]');
    if (!p || event.key !== 'Enter') return;
    event.preventDefault();
    void restoreChosen(new Map([[p.dataset.block ?? '', new Set([Number(p.dataset.pi)])]]));
  });

  await draw();
}
