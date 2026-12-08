// The rail: the outline of a work beside its page (ADR 0536), built from one read of the
// outline's texts (ADR 0542). Each row has its number, its words and a menu that is always
// shown. Arrows move between rows; Alt with the arrows moves, nests and lifts out; Ctrl+J joins.
// Rows drag from anywhere on the row. Every change is made in place and offers Undo.

import { confirmDialog, type MenuItem, openMenu } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { CHAPTER_DRAG, outlineOf } from './composition';
import { BRANDING_CSS_URL } from './config';
import type { FocusPlace } from './focus-place';
import { numberedTitle, numberingOf } from './numbering';
import { type RailRow, railRows, readOutlineTexts } from './outline-texts';

const ROW_DRAG = 'application/x-lorenzo-row';
const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const mod = () => (isMac() ? '⌘' : 'Ctrl');

type Entry = Awaited<ReturnType<typeof outlineOf>>;

export type RailHooks = {
  /** Open a part on the page, with focus where `focus` says. */
  open(id: string, focus?: 'page' | 'row'): void;
  /** Read the outline and the page again, then put focus at `place`. */
  refresh(place?: FocusPlace): Promise<void>;
  /** Save what the page holds before a change to the outline. */
  settle(): Promise<void>;
  /** A change made, with the way to take it back. */
  done(title: string, undo?: () => Promise<void>): void;
  /** A refusal or a failure, in words. */
  refuse(text: string): void;
  /** The work's own settings: its outline, numbering, contents and Editions. */
  settings(): void;
  /** The part `id` is about to be chosen: under the pointer, or the focused row. */
  warm?(id: string): void;
};

export type Rail = {
  element: HTMLElement;
  rows: RailRow[];
  /** The name the rail shows for a part. */
  name(id: string): string;
  /** What a part is (`chapter`, `scene`, ...), as its parent's outline says, if the rail knows. */
  kind(id: string): string | undefined;
  /** The words of a part and everything below it, as of the last read. */
  words(id: string): number | undefined;
  /** A part's number, if the work is numbered (ADR 0380). */
  number(id: string): string | undefined;
  /** Mark the part the page shows. */
  current(id: string): void;
  /** The part `id` has `own` words of its own now: its row and the rows above it say so. */
  count(id: string, own: number): void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const svg = (name: string) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `${SPRITE}#icon-${name}`);
  icon.append(use);
  return icon;
};

const fmt = (n: number) => n.toLocaleString(document.documentElement.lang || undefined);

/** The rail of the work whose top is `root`, or null when it has no outline to show. */
export async function outlineRail(
  tenant: string,
  root: Entry,
  current: string,
  hooks: RailHooks,
): Promise<Rail> {
  const [items, numbering] = await Promise.all([
    readOutlineTexts(tenant, root.id),
    numberingOf(tenant, root.id).catch(() => null),
  ]);
  const rows = railRows(items);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const names = new Map<string, string>([[root.id, root.name]]);
  const kinds = new Map<string, string>([[root.id, root.kind]]);
  const outlines = new Map<string, Entry>([[root.id, root]]);
  await Promise.all(
    rows
      // The top too: `root` is as the page first read it, and parts may have come since.
      .filter((row) => row.children.length)
      .map(async (row) => {
        const entry = await outlineOf(tenant, row.id).catch(() => null);
        if (entry) outlines.set(row.id, entry);
      }),
  );
  for (const entry of outlines.values()) {
    names.set(entry.id, names.get(entry.id) ?? entry.name);
    for (const element of entry.elements)
      if (element.kind !== 'payload') {
        kinds.set(element.id, element.kind);
        if (element.name) names.set(element.id, element.name);
      }
  }
  // The work as read now: its Editions may have changed since the page opened.
  const work = outlines.get(root.id) ?? root;
  const labels = numbering?.labels ?? {};
  const name = (id: string) => names.get(id) ?? 'Untitled';
  // Without numbering, a row still shows its place in the outline (1, 2, 2.1), as a way to find
  // it: the parts' names don't change, and Read and print number nothing.
  const places = new Map<string, string>();
  const placeAll = (id: string, trail: string) =>
    (byId.get(id)?.children ?? []).forEach((child, index) => {
      const place = trail ? `${trail}.${index + 1}` : String(index + 1);
      places.set(child, place);
      placeAll(child, place);
    });
  placeAll(root.id, '');
  const shownNumber = (id: string) => labels[id] ?? places.get(id) ?? '';

  const nav = el('nav', '', 'work-rail-in');
  nav.setAttribute('aria-label', 'Outline');
  const heading = el('h2', 'Outline', 'rail-heading');
  const tree = el('ul', '', 'rail-tree');
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', 'Outline');
  nav.append(heading, tree);

  const drawn: HTMLElement[] = [];
  const itemOf = (id: string) => tree.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
  const siblings = (row: RailRow) =>
    row.parent ? (byId.get(row.parent)?.children ?? []) : [row.id];

  const fresh = (id: string) => outlineOf(tenant, id);

  /** Run a change to the outline: save the page, make it, read again, focus `id`'s row. */
  const change = async (
    id: string,
    run: () => Promise<{ title: string; undo?: () => Promise<void> } | null>,
  ) => {
    try {
      await hooks.settle();
      const made = await run();
      if (!made) return;
      await hooks.refresh({ kind: 'row', entry: id });
      hooks.done(made.title, made.undo);
    } catch (error) {
      hooks.refuse(error instanceof Error ? error.message : 'This change could not be made.');
    }
  };

  /** Put the outline of `parent` in the order `ids`, written as the page writes it. */
  const compose = async (parent: string, ids: string[]) => {
    const page = await fresh(parent);
    await unwrap(
      await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
        params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': page.version } },
        body: { elements: ids },
      }),
    );
  };

  /** Move `id` from `from` into `to`, before the element `before` or at its end. */
  const move = async (id: string, from: string, to: string, before: string | null) => {
    const [child, source, destination] = await Promise.all([fresh(id), fresh(from), fresh(to)]);
    await unwrap(
      await client.POST('/tenants/{tenant_id}/writing/entries/{id}/moves/{operation_id}', {
        params: {
          path: { tenant_id: tenant, id, operation_id: crypto.randomUUID() },
          header: { 'if-match': child.version },
        },
        body: {
          source_parent_id: source.id,
          destination_parent_id: destination.id,
          source_version: source.version,
          destination_version: destination.version,
          before_element_id: before,
        },
      }),
    );
  };

  /** Where `id` sits in its parent now, so a move can be taken back. */
  const whereIs = async (id: string, parent: string) => {
    const page = await fresh(parent);
    const ids = page.elements.map((element) => element.id);
    return { parent, before: ids[ids.indexOf(id) + 1] ?? null };
  };

  const reorder = (id: string, step: -1 | 1) =>
    change(id, async () => {
      const row = byId.get(id);
      if (!row?.parent) return null;
      const page = await fresh(row.parent);
      const before = page.elements.map((element) => element.id);
      const parts = before.filter((x) => byId.has(x));
      const at = parts.indexOf(id);
      const other = parts[at + step];
      if (!other) {
        hooks.refuse(step < 0 ? 'It is already first.' : 'It is already last.');
        return null;
      }
      const ids = [...before];
      ids[ids.indexOf(id)] = other;
      ids[before.indexOf(other)] = id;
      await compose(row.parent, ids);
      const parent = row.parent;
      return {
        title: `Moved “${name(id)}” ${step < 0 ? 'up' : 'down'}`,
        undo: () => compose(parent, before),
      };
    });

  const nest = (id: string) =>
    change(id, async () => {
      const row = byId.get(id);
      if (!row?.parent) return null;
      const list = siblings(row);
      const into = list[list.indexOf(id) - 1];
      if (!into) {
        hooks.refuse('There is no part before it to nest it in.');
        return null;
      }
      const back = await whereIs(id, row.parent);
      await move(id, row.parent, into, null);
      return {
        title: `Moved “${name(id)}” into “${name(into)}”`,
        undo: () => move(id, into, back.parent, back.before),
      };
    });

  const lift = (id: string) =>
    change(id, async () => {
      const row = byId.get(id);
      const parent = row?.parent ? byId.get(row.parent) : undefined;
      if (!row || !parent?.parent) {
        hooks.refuse('It is already at the top of the outline.');
        return null;
      }
      const after = await whereIs(parent.id, parent.parent);
      const back = await whereIs(id, parent.id);
      await move(id, parent.id, parent.parent, after.before);
      return {
        title: `Moved “${name(id)}” out of “${name(parent.id)}”`,
        undo: () => move(id, parent.parent as string, back.parent, back.before),
      };
    });

  /** Join `id` into the part before it, or into `parent` itself. Asks first. */
  const join = (id: string, into: string | null = null) =>
    change(into ?? id, async () => {
      const row = byId.get(id);
      if (!row?.parent) return null;
      const list = siblings(row);
      const destination = into ?? list[list.indexOf(id) - 1];
      if (!destination) {
        hooks.refuse('There is no Chapter before it to join it with.');
        return null;
      }
      const parentMode = destination === row.parent;
      if (
        !(await confirmDialog({
          title: `Join “${name(id)}” into “${name(destination)}”?`,
          body: 'Its writing will take its place there, without its Chapter heading. Its name and notes remain at the old address.',
          confirm: 'Join chapters',
        }))
      )
        return null;
      const [child, source, target] = await Promise.all([
        fresh(id),
        fresh(row.parent),
        fresh(destination),
      ]);
      const operation = crypto.randomUUID();
      await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/entries/{id}/joins/{operation_id}', {
          params: {
            path: { tenant_id: tenant, id, operation_id: operation },
            header: { 'if-match': child.version },
          },
          body: {
            mode: parentMode ? 'parent' : 'previous',
            destination_id: destination,
            parent_id: source.id,
            destination_version: target.version,
            parent_version: source.version,
          },
        }),
      );
      return {
        title: `Joined “${name(id)}” into “${name(destination)}”`,
        undo: async () => {
          await unwrap(
            await client.DELETE('/tenants/{tenant_id}/writing/entries/{id}/joins/{operation_id}', {
              params: { path: { tenant_id: tenant, id, operation_id: operation } },
            }),
          );
        },
      };
    });

  /** A drop on `target`: before or after it among its siblings, or into it. */
  const drop = (
    dragged: string,
    from: string | null,
    target: string,
    where: Zone,
    alt: boolean,
  ) => {
    const row = byId.get(target);
    const source = from ?? byId.get(dragged)?.parent ?? null;
    if (!row || !source || dragged === target) return;
    if (alt) {
      void join(dragged, where === 'inside' ? target : null);
      return;
    }
    const parent = where === 'inside' ? target : row.parent;
    if (!parent) return;
    const list = byId.get(parent)?.children ?? [];
    const before =
      where === 'before'
        ? target
        : where === 'after'
          ? (list[list.indexOf(target) + 1] ?? null)
          : null;
    void change(dragged, async () => {
      if (parent === source) {
        const page = await fresh(parent);
        const old = page.elements.map((element) => element.id);
        const ids = old.filter((x) => x !== dragged);
        ids.splice(before ? ids.indexOf(before) : ids.length, 0, dragged);
        await compose(parent, ids);
        return { title: `Moved “${name(dragged)}”`, undo: () => compose(parent, old) };
      }
      const back = await whereIs(dragged, source);
      await move(dragged, source, parent, before);
      return {
        title: `Moved “${name(dragged)}” into “${name(parent)}”`,
        undo: () => move(dragged, parent, back.parent, back.before),
      };
    });
  };

  /** A new Chapter straight after `id`, in the same parent, opened to write in. */
  const addAfter = (id: string) =>
    change(id, async () => {
      const row = byId.get(id);
      if (!row?.parent) return null;
      const parent = row.parent;
      const before = (await fresh(parent)).elements.map((element) => element.id);
      const made = await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/chapters', {
          params: { path: { tenant_id: tenant } },
          body: { id: crypto.randomUUID(), name: 'Untitled chapter' },
        }),
      );
      const ids = [...before];
      ids.splice(ids.indexOf(id) + 1, 0, made.id);
      await compose(parent, ids);
      hooks.open(made.id);
      // Undo takes it out of the outline again; the Chapter itself is kept, as every Chapter is.
      return { title: 'Chapter added', undo: () => compose(parent, before) };
    });

  /** Take `id` out of its parent's outline. Its text is kept: it is a Chapter on its own again. */
  const takeOut = (id: string) =>
    change(id, async () => {
      const row = byId.get(id);
      if (!row?.parent) return null;
      const parent = row.parent;
      const before = (await fresh(parent)).elements.map((element) => element.id);
      await compose(
        parent,
        before.filter((x) => x !== id),
      );
      return {
        title: `Took “${name(id)}” out of the outline`,
        undo: () => compose(parent, before),
      };
    });

  const menuFor = (anchor: HTMLElement, id: string) => {
    const top = id === root.id;
    const entries: MenuItem[] = [{ label: 'Open', keys: 'Enter', run: () => hooks.open(id) }];
    if (!top)
      entries.push(
        { separator: true },
        { heading: 'Move' },
        { label: 'Move up', icon: 'up', keys: 'Alt ↑', run: () => void reorder(id, -1) },
        { label: 'Move down', icon: 'down', keys: 'Alt ↓', run: () => void reorder(id, 1) },
        {
          label: 'Nest under the one above',
          icon: 'indent',
          keys: 'Alt →',
          run: () => void nest(id),
        },
        { label: 'Lift out one level', icon: 'outdent', keys: 'Alt ←', run: () => void lift(id) },
        {
          label: 'Join with the one above…',
          icon: 'merge',
          keys: `${mod()} J`,
          run: () => void join(id),
        },
        { separator: true },
        { label: 'Add a chapter after', icon: 'kind-chapter-add', run: () => void addAfter(id) },
        { separator: true },
        {
          label: 'Take out of the outline (keeps the text)',
          icon: 'unassign',
          danger: true,
          run: () => void takeOut(id),
        },
      );
    if (top) {
      entries.push(
        { separator: true },
        { label: 'Outline and settings…', icon: 'settings', run: () => hooks.settings() },
      );
      for (const edition of work.editions.filter((e) => e.id !== root.id))
        entries.push({ label: `Open ${edition.name}`, run: () => hooks.open(edition.id) });
    }
    openMenu(anchor, entries, { label: `More for “${name(id)}”`, sprite: SPRITE });
  };

  type Zone = 'before' | 'after' | 'inside';
  const zone = (line: HTMLElement, event: DragEvent, nestable: boolean): Zone => {
    const box = line.getBoundingClientRect();
    const at = (event.clientY - box.top) / Math.max(box.height, 1);
    return at < 0.25 ? 'before' : at > 0.75 || !nestable ? 'after' : 'inside';
  };

  // A flat tree: every row is a sibling and `aria-level` says how deep it is, so a row's name holds
  // only what it shows, not its children's (WCAG 2.5.3).
  // A row counts its own words, as the prototype's rail does; the top counts the whole work in its
  // name only, since the status bar shows that figure.
  const shownWords = (row: RailRow) => (row.id === root.id ? row.words : row.own);
  const label = (row: RailRow) => {
    const n = shownWords(row);
    return `${numberedTitle(name(row.id), shownNumber(row.id))}, ${fmt(n)} ${n === 1 ? 'word' : 'words'}`;
  };
  const draw = (row: RailRow, into: HTMLElement, at = 1, of = 1) => {
    const item = el('li', '', 'rail-item');
    item.setAttribute('role', 'treeitem');
    item.setAttribute('aria-level', String(row.level));
    item.setAttribute('aria-posinset', String(at));
    item.setAttribute('aria-setsize', String(of));
    item.style.setProperty('--level', String(row.level));
    item.setAttribute('aria-label', label(row));
    item.dataset.row = row.id;
    item.tabIndex = -1;
    const line = el('div', '', `rail-row${row.id === root.id ? ' rail-root' : ''}`);
    // Spaces between the parts, so that what the row shows reads as words of its name.
    line.append(
      el('span', shownNumber(row.id), 'n'),
      ' ',
      el('span', name(row.id), 't'),
      ' ',
      el('span', row.id === root.id ? '' : fmt(row.own), 'w'),
    );
    const more = el('button', '', 'icon-button more');
    more.type = 'button';
    more.tabIndex = -1;
    more.setAttribute('aria-label', `More for “${name(row.id)}”`);
    more.setAttribute('aria-haspopup', 'menu');
    more.append(svg('more'));
    more.addEventListener('click', (event) => {
      event.stopPropagation();
      menuFor(more, row.id);
    });
    line.append(more);
    line.addEventListener('pointerenter', () => {
      if (row.id !== current) hooks.warm?.(row.id);
    });
    line.addEventListener('click', () => {
      focusRow(row.id);
      hooks.open(row.id, 'row');
    });
    if (row.id !== root.id) {
      line.draggable = true;
      line.addEventListener('dragstart', (event) => {
        event.dataTransfer?.setData(ROW_DRAG, row.id);
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        line.dataset.dragging = '';
      });
      line.addEventListener('dragend', () => {
        delete line.dataset.dragging;
      });
    }
    line.addEventListener('dragover', (event) => {
      const types = event.dataTransfer?.types ?? [];
      if (!types.includes(ROW_DRAG) && !types.includes(CHAPTER_DRAG)) return;
      event.preventDefault();
      line.dataset.drop = row.id === root.id ? 'inside' : zone(line, event, true);
    });
    line.addEventListener('dragleave', () => {
      delete line.dataset.drop;
    });
    line.addEventListener('drop', (event) => {
      const where: Zone = row.id === root.id ? 'inside' : zone(line, event, true);
      delete line.dataset.drop;
      const fromRail = event.dataTransfer?.getData(ROW_DRAG);
      const [from, page] = (event.dataTransfer?.getData(CHAPTER_DRAG) ?? '').split('|');
      const dragged = fromRail || page;
      if (!dragged) return;
      event.preventDefault();
      drop(dragged, fromRail ? null : (from ?? null), row.id, where, event.altKey);
    });
    item.append(line);
    drawn.push(item);
    into.append(item);
    if (row.children.length) {
      item.setAttribute('aria-expanded', 'true');
      const kids = row.children.flatMap((child) => byId.get(child) ?? []);
      kids.forEach((kid, index) => {
        draw(kid, into, index + 1, kids.length);
      });
    }
  };
  const top = byId.get(root.id) ?? rows[0];
  if (top) draw(top, tree);

  // The other Editions of the same Book: a Chapter dragged onto one moves there.
  const others = work.editions.filter((edition) => edition.id !== root.id);
  if (others.length) {
    const label = el('h2', 'Other Editions', 'rail-heading');
    const group = el('ul', '', 'rail-tree');
    group.setAttribute('aria-label', 'Other Editions');
    for (const edition of others) {
      const item = el('li', '', 'rail-item');
      const line = el('a', edition.name, 'rail-row');
      line.setAttribute('href', `/write/?${new URLSearchParams({ tenant, entry: edition.id })}`);
      line.addEventListener('dragover', (event) => {
        if (
          !event.dataTransfer?.types.includes(ROW_DRAG) &&
          !event.dataTransfer?.types.includes(CHAPTER_DRAG)
        )
          return;
        event.preventDefault();
        line.dataset.drop = 'inside';
      });
      line.addEventListener('dragleave', () => {
        delete line.dataset.drop;
      });
      line.addEventListener('drop', (event) => {
        delete line.dataset.drop;
        const fromRail = event.dataTransfer?.getData(ROW_DRAG);
        const [from, page] = (event.dataTransfer?.getData(CHAPTER_DRAG) ?? '').split('|');
        const dragged = fromRail || page;
        const source = fromRail ? byId.get(fromRail)?.parent : from;
        if (!dragged || !source) return;
        event.preventDefault();
        void change(dragged, async () => {
          await move(dragged, source, edition.id, null);
          return { title: `Moved “${name(dragged)}” to ${edition.name}` };
        });
      });
      item.append(line);
      group.append(item);
    }
    nav.append(label, group);
  }

  // In the tree now (a folded part's rows are taken out), even before the rail is on the page.
  const visible = () => drawn.filter((item) => tree.contains(item));
  const focusRow = (id: string) => {
    for (const item of visible()) item.tabIndex = item.dataset.row === id ? 0 : -1;
    itemOf(id)?.focus();
  };
  const mark = (id: string) => {
    let marked = false;
    for (const item of visible()) {
      const here = item.dataset.row === id;
      item.querySelector(':scope > .rail-row')?.toggleAttribute('aria-current', false);
      if (here) {
        item.querySelector(':scope > .rail-row')?.setAttribute('aria-current', 'page');
        marked = true;
      }
    }
    const roving = marked ? id : root.id;
    for (const item of visible()) item.tabIndex = item.dataset.row === roving ? 0 : -1;
  };
  mark(current);

  tree.addEventListener('keydown', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
    const id = item?.dataset.row;
    if (!item || !id) return;
    const list = visible();
    const at = list.indexOf(item);
    const row = byId.get(id);
    const go = (next: HTMLElement | undefined) => {
      if (!next?.dataset.row) return;
      event.preventDefault();
      focusRow(next.dataset.row);
    };
    const command = event.ctrlKey || event.metaKey;
    if (event.altKey && !command) {
      const moves: Record<string, () => Promise<void>> = {
        ArrowUp: () => reorder(id, -1),
        ArrowDown: () => reorder(id, 1),
        ArrowRight: () => nest(id),
        ArrowLeft: () => lift(id),
      };
      const run = moves[event.key];
      if (run) {
        event.preventDefault();
        void run();
      }
      return;
    }
    if (command && event.key.toLowerCase() === 'j') {
      event.preventDefault();
      void join(id);
      return;
    }
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      menuFor(item.querySelector<HTMLElement>('.more') ?? item, id);
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        return go(list[at + 1]);
      case 'ArrowUp':
        return go(list[at - 1]);
      case 'Home':
        return go(list[0]);
      case 'End':
        return go(list[list.length - 1]);
      case 'ArrowRight':
        return go(row?.children[0] ? (itemOf(row.children[0]) ?? undefined) : undefined);
      case 'ArrowLeft':
        return go(row?.parent ? (itemOf(row.parent) ?? undefined) : undefined);
      case 'Enter':
      case ' ':
        event.preventDefault();
        hooks.open(id, event.key === 'Enter' ? 'page' : 'row');
        return;
    }
  });

  return {
    element: nav,
    rows,
    name,
    kind: (id) => kinds.get(id),
    count(id, own) {
      const row = byId.get(id);
      const change = row ? own - row.own : 0;
      if (!row || !change) return;
      row.own = own;
      for (
        let up: RailRow | undefined = row;
        up;
        up = up.parent ? byId.get(up.parent) : undefined
      ) {
        up.words += change;
        const item = itemOf(up.id);
        item?.setAttribute('aria-label', label(up));
        const shown = item?.querySelector(':scope > .rail-row > .w');
        if (shown && up.id !== root.id) shown.textContent = fmt(up.own);
      }
    },
    words: (id) => byId.get(id)?.words,
    number: (id) => labels[id] ?? undefined,
    current: mark,
  };
}
