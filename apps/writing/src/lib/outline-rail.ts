// The rail: the outline of a work beside its page (ADR 0536), built from one read of the
// outline's texts (ADR 0542). Each row has its number, its words and a menu that is always
// shown. Arrows move between rows; Alt with the arrows moves, nests and lifts out; Ctrl+J joins.
// Rows drag from anywhere on the row. Every change is made in place and offers Undo.

import {
  closeDialog,
  confirmDialog,
  fadeOnDismiss,
  type MenuItem,
  openDialog,
  openMenu,
} from '@lorenzo/app-shell';
import {
  chooseAlternative,
  confirmRemoveAlternative,
  keepThisOne,
  removeAlternative,
  restoreAlternative,
  undoKeepThisOne,
} from './alternatives';
import { alternativesWords } from './alternatives-pure';
import { client, unwrap } from './api';
import { CHAPTER_DRAG, outlineOf } from './composition';
import { BRANDING_CSS_URL } from './config';
import type { FocusPlace } from './focus-place';
import { newIssue } from './issue';
import { issueBeside, offersNewIssue } from './issue-words';
import { moveControls } from './manuscript-move';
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
  /** A part was just made: read the outline again, open it, and put the caret in its title with
   * the title selected, to type its name. */
  made(id: string): Promise<void>;
  /** Read the outline and the page again, then put focus at `place`. */
  refresh(place?: FocusPlace): Promise<void>;
  /** Save what the page holds before a change to the outline. */
  settle(): Promise<void>;
  /** A change made, with the way to take it back. */
  done(title: string, undo?: () => Promise<void>): void;
  /** A refusal or a failure, in words. */
  refuse(text: string): void;
  /** The work's own settings: its numbering, contents and Editions. */
  settings(section?: 'editions'): void;
  /** Bring an Edition's Writing archive in as this Book's newest Edition (ADR 0565); a Book's only. */
  importEdition?(): void;
  /** Hide the rail, as the head's Outline button does. */
  hide(): void;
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
  /** The number the rail shows for a part: its number, or else its place (1, 2, 2.1). */
  place(id: string): string;
  /** Mark the part the page shows. */
  current(id: string): void;
  /** The part `id` has `own` words of its own now: its row and the rows above it say so. */
  count(id: string, own: number): void;
  /** The parts directly below `id`, in order. */
  children(id: string): string[];
  /** Add a new Chapter in `parent`, at `at` (the end by default), and open it to name. */
  add(parent: string, at?: number): Promise<void>;
  /** The ⋯ menu of the part `id`, as its row's, at `anchor`. */
  menu(anchor: HTMLElement, id: string): void;
  /** Move the part `id` one place up or down among its parent's, then put focus at `place`. */
  reorder(id: string, step: -1 | 1, place?: FocusPlace): Promise<void>;
  /** Move the part `dragged` before or after its sibling `target`, as a drop on a row does. */
  drop(dragged: string, target: string, where: 'before' | 'after', place?: FocusPlace): void;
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
      .filter((row) => row.children.length || row.id === root.id)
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
  // Its heading closes it again, where the eye already is (the prototype's rail).
  const heading = el('h2', '', 'rail-heading');
  const hide = el('button', '', 'icon-button');
  hide.type = 'button';
  hide.setAttribute('aria-label', `Hide the outline (${mod()} \\)`);
  hide.title = `Hide the outline (${mod()} \\)`;
  hide.append(svg('layout-inspect'));
  hide.addEventListener('click', () => hooks.hide());
  heading.append(el('span', 'Outline', 'grow'), hide);
  const tree = el('ul', '', 'rail-tree');
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', 'Outline');
  nav.append(heading, tree);

  const drawn: HTMLElement[] = [];
  const itemOf = (id: string) => tree.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
  const siblings = (row: RailRow) =>
    row.parent ? (byId.get(row.parent)?.children ?? []) : [row.id];

  const fresh = (id: string) => outlineOf(tenant, id);

  /** Run a change to the outline: save the page, make it, read again, focus `id`'s row. One the
   * rail already `shown` is put back as the server has it when it is refused (ADR 0556). */
  const change = async (
    id: string,
    run: () => Promise<{ title: string; undo?: () => Promise<void> } | null>,
    place: FocusPlace = { kind: 'row', entry: id },
    shown = false,
  ) => {
    try {
      await hooks.settle();
      const made = await run();
      if (!made) {
        if (shown) await hooks.refresh(place);
        return;
      }
      await hooks.refresh(place);
      hooks.done(made.title, made.undo);
    } catch (error) {
      hooks.refuse(error instanceof Error ? error.message : 'This change could not be made.');
      if (shown) await hooks.refresh(place).catch(() => {});
    }
  };

  /** The row `id` and the rows of what it holds, drawn one after another. */
  const blockOf = (id: string) => {
    const item = itemOf(id);
    if (!item) return [];
    const level = Number(item.getAttribute('aria-level'));
    const block = [item];
    for (
      let next = item.nextElementSibling;
      next instanceof HTMLElement && Number(next.getAttribute('aria-level')) > level;
      next = next.nextElementSibling
    )
      block.push(next);
    return block;
  };
  /** Show `id`'s row, with what it holds, before its sibling `before` (after the last when null)
   * at once, as the server is still to make the move (ADR 0556). */
  const showRow = (id: string, before: string | null) => {
    const moving = blockOf(id);
    const parent = byId.get(id)?.parent;
    const first = moving[0];
    if (!first || !parent) return false;
    const last = (byId.get(parent)?.children ?? []).filter((x) => x !== id).at(-1);
    const anchor = before
      ? itemOf(before)
      : (blockOf(last ?? '').at(-1)?.nextElementSibling ?? null);
    if ((before && !anchor) || (!before && !last) || anchor === first) return false;
    const focused = first.contains(document.activeElement);
    for (const item of moving) tree.insertBefore(item, anchor);
    if (focused) first.focus();
    return true;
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

  const reorder = (id: string, step: -1 | 1, place?: FocusPlace) => {
    // Among its sibling parts, it shows in its new place at once.
    const parent = byId.get(id)?.parent;
    const kin = parent ? (byId.get(parent)?.children ?? []) : [];
    const at = kin.indexOf(id);
    const shown =
      at >= 0 &&
      at + step >= 0 &&
      at + step < kin.length &&
      showRow(id, step < 0 ? (kin[at - 1] as string) : (kin[at + 2] ?? null));
    return change(
      id,
      async () => {
        const row = byId.get(id);
        if (!row?.parent) return null;
        const page = await fresh(row.parent);
        const before = page.elements.map((element) => element.id);
        const parts = before.filter((x) => byId.has(x));
        const at = parts.indexOf(id);
        const other = parts[at + step];
        const parent = row.parent;
        const ids = [...before];
        if (!other) {
          // The first part can still go before its parent's own text, and the last after it: the
          // reading order mixes text and parts (ADR 0341).
          const from = before.indexOf(id);
          const past = step < 0 ? before.slice(0, from) : before.slice(from + 1);
          if (!past.length) {
            hooks.refuse(step < 0 ? 'It is already first.' : 'It is already last.');
            return null;
          }
          ids.splice(from, 1);
          if (step < 0) ids.unshift(id);
          else ids.push(id);
          await compose(parent, ids);
          return {
            title: `Moved “${name(id)}” ${step < 0 ? 'before' : 'after'} the text`,
            undo: () => compose(parent, before),
          };
        }
        ids[ids.indexOf(id)] = other;
        ids[before.indexOf(other)] = id;
        await compose(parent, ids);
        return {
          title: `Moved “${name(id)}” ${step < 0 ? 'up' : 'down'}`,
          undo: () => compose(parent, before),
        };
      },
      place,
      shown,
    );
  };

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
      // The one above it: the Chapter before it, or, for the first, the part it is in.
      const destination = into ?? list[list.indexOf(id) - 1] ?? row.parent;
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
    place?: FocusPlace,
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
    const shown = parent === source && before !== dragged && showRow(dragged, before);
    void change(
      dragged,
      async () => {
        if (parent === source) {
          // Dropped just after the part before it: it is already there.
          if (before === dragged) return null;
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
      },
      place,
      shown,
    );
  };

  /** A new Chapter in `parent` at `at` (the end by default), opened with its title to type. */
  const addChapter = async (parent: string, at?: number) => {
    try {
      await hooks.settle();
      const made = await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/chapters', {
          params: { path: { tenant_id: tenant } },
          body: { id: crypto.randomUUID(), name: 'Untitled chapter' },
        }),
      );
      // The outline as it is now, read with its version: the page's first save of a new part can
      // land in between, and then the write is refused and made once more on the outline after it.
      let before: string[] = [];
      for (let attempt = 0; ; attempt++) {
        const now = await fresh(parent);
        before = now.elements.map((element) => element.id);
        // Among the parent's parts, `at` counts parts, not its own texts.
        const parts = (byId.get(parent)?.children ?? []).filter((x) => before.includes(x));
        const ids = [...before];
        const next = at === undefined ? undefined : parts[at];
        ids.splice(next ? ids.indexOf(next) : ids.length, 0, made.id);
        const put = await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': now.version } },
          body: { elements: ids },
        });
        if (put.response.ok || attempt > 0) {
          await unwrap(put);
          break;
        }
      }
      await hooks.made(made.id);
      // Undo takes it out of the outline again; the Chapter itself is kept, as every Chapter is.
      hooks.done('Chapter added', () => compose(parent, before));
    } catch (error) {
      hooks.refuse(error instanceof Error ? error.message : 'The chapter could not be added.');
    }
  };

  /** A new Chapter straight after `id`, in the same parent. */
  const addAfter = (id: string) => {
    const row = byId.get(id);
    if (!row?.parent) return Promise.resolve();
    const siblings = byId.get(row.parent)?.children ?? [];
    return addChapter(row.parent, siblings.indexOf(id) + 1);
  };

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

  /** Move `id` out of this work, into another book or chapter, or onto Home on its own. */
  const moveElsewhere = async (id: string) => {
    await hooks.settle();
    const dialog = el('dialog', '', 'stack-tight');
    const heading = el('h2', `Move “${name(id)}” elsewhere`);
    heading.id = `move-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const close = el('button', 'Close', 'btn btn-secondary');
    close.type = 'button';
    close.addEventListener('click', () => closeDialog(dialog));
    const controls = moveControls(tenant, id, name(id), undefined, async () => {
      closeDialog(dialog);
      await hooks.refresh();
      hooks.done(`Moved “${name(id)}”`);
    });
    dialog.append(heading, controls, close);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    openDialog(dialog);
    (controls as HTMLDetailsElement).open = true;
  };

  const makeIssue = async () => {
    try {
      await hooks.settle();
      const below = rows
        .filter((row) => row.id !== root.id)
        .map((row) => ({ id: row.id, kind: kinds.get(row.id) }));
      await newIssue(tenant, work, below);
    } catch (error) {
      hooks.refuse(error instanceof Error ? error.message : 'The issue could not be made.');
    }
  };

  // Slots of alternatives (ADR 0566): the one each uses, as its own outline says.
  const isSlot = (id: string) => kinds.get(id) === 'alternatives';
  /** A slot holding more than one alternative: one of one reads as the Scene it holds, as it does
   * to whoever can't write the work, who gets only the one used (ADR 0566). */
  const hasAlternatives = (id: string) => isSlot(id) && (byId.get(id)?.children.length ?? 0) > 1;
  const usedIn = (slot: string) => outlines.get(slot)?.chosen_id ?? null;
  /** Readers get `telling` from now on, with Undo, as the counter's "Use this one" does. */
  const useAlternative = (slot: string, telling: string) => {
    const was = usedIn(slot);
    if (!was || was === telling) return;
    void change(telling, async () => {
      await chooseAlternative(tenant, slot, telling);
      return {
        title: `Readers now get “${name(telling)}”`,
        undo: async () => {
          await chooseAlternative(tenant, slot, was);
        },
      };
    });
  };
  /** `telling` leaves the slot, once asked; its Scene stays (ADR 0566). */
  const removeFromSlot = (slot: string, telling: string) =>
    void change(slot, async () => {
      if (!(await confirmRemoveAlternative(tenant, telling, name(telling)))) return null;
      const before = await removeAlternative(tenant, slot, telling);
      return {
        title: `Removed “${name(telling)}” from the alternatives`,
        undo: () => restoreAlternative(tenant, slot, telling, before),
      };
    });
  /** The slot goes, `telling` in its place; the others' Scenes stay (ADR 0566). */
  const keepInSlot = (slot: string, telling: string) =>
    void change(telling, async () => {
      const kept = await keepThisOne(tenant, slot, telling);
      return {
        title: `Kept only “${name(telling)}”`,
        undo: () => undoKeepThisOne(tenant, slot, kept),
      };
    });
  /** A slot's row, and its alternatives' rows: open, use and move, the rest is the slot's own. */
  const slotMenu = (anchor: HTMLElement, id: string) => {
    const slot = isSlot(id) ? id : (byId.get(id)?.parent ?? id);
    const used = usedIn(slot);
    const entries: MenuItem[] = [
      { label: 'Open', keys: 'Enter', run: () => hooks.open(isSlot(id) ? (used ?? id) : id) },
      ...(!isSlot(id) && used !== id
        ? [{ label: 'Use this one', icon: 'list-check', run: () => useAlternative(slot, id) }]
        : []),
      { label: 'Move up', icon: 'up', keys: 'Alt ↑', run: () => void reorder(id, -1) },
      { label: 'Move down', icon: 'down', keys: 'Alt ↓', run: () => void reorder(id, 1) },
    ];
    // The slot's own row keeps the one used; an alternative's row, that one.
    const keeping = isSlot(id) ? used : id;
    if (keeping)
      entries.push(
        { separator: true },
        {
          label: isSlot(id) ? `Keep only “${name(keeping)}”` : 'Keep only this one',
          icon: 'list-check',
          run: () => keepInSlot(slot, keeping),
        },
      );
    if (!isSlot(id) && used !== id)
      entries.push({
        label: 'Remove this alternative…',
        icon: 'unassign',
        danger: true,
        run: () => removeFromSlot(slot, id),
      });
    openMenu(anchor, entries, { label: `More for “${name(id)}”`, sprite: SPRITE });
  };

  const menuFor = (anchor: HTMLElement, id: string) => {
    const parent = byId.get(id)?.parent;
    if (isSlot(id) || (parent && isSlot(parent))) {
      slotMenu(anchor, id);
      return;
    }
    const top = id === root.id;
    const entries: MenuItem[] = [{ label: 'Open', keys: 'Enter', run: () => hooks.open(id) }];
    if (!top)
      entries.push(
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
        { label: 'Add a chapter after', icon: 'kind-chapter-add', run: () => void addAfter(id) },
        { label: 'Move to another book…', icon: 'move', run: () => void moveElsewhere(id) },
        { separator: true },
        {
          label: 'Take out of the outline (keeps the text)',
          icon: 'unassign',
          danger: true,
          run: () => void takeOut(id),
        },
      );
    if (top) {
      // The book's own row: add to it, open its page, and its settings (the prototype's).
      entries.splice(
        0,
        1,
        {
          label: 'Add a chapter',
          icon: 'kind-chapter-add',
          run: () => void addChapter(id),
        },
        {
          label: root.book_id ? 'Open the book’s page' : 'Open its page',
          icon: 'next',
          keys: 'Enter',
          run: () => hooks.open(id),
        },
        { separator: true },
        { label: 'Contents and numbering…', icon: 'list-numbered', run: () => hooks.settings() },
        ...(root.kind === 'edition'
          ? [{ label: 'Editions…', icon: 'kind-edition', run: () => hooks.settings('editions') }]
          : []),
        ...(hooks.importEdition
          ? [{ label: 'Import an Edition…', icon: 'upload', run: () => hooks.importEdition?.() }]
          : []),
        // The next issue of a newspaper, or of any numbered Edition (ADR 0545).
        ...(offersNewIssue(work)
          ? [
              {
                label: 'New issue from this one',
                icon: 'kind-edition',
                run: () => void makeIssue(),
              },
            ]
          : []),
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
  // A slot has no words of its own: it counts the alternative it uses (ADR 0566).
  const shownWords = (row: RailRow) => (row.id === root.id || isSlot(row.id) ? row.words : row.own);
  const label = (row: RailRow) => {
    const n = shownWords(row);
    const held = row.passages
      ? `, ${row.passages === 1 ? 'one passage' : `${row.passages} passages`} with readers of ${row.passages === 1 ? 'its' : 'their'} own`
      : '';
    const issue = row.id === root.id && issueBeside(name(row.id), work.issue_number);
    // A slot says how many alternatives it holds; one its slot doesn't use says so (ADR 0566).
    const what = hasAlternatives(row.id)
      ? `, ${alternativesWords(row.children.length)}`
      : row.unused
        ? ', not used'
        : '';
    return `${numberedTitle(name(row.id), shownNumber(row.id))}${issue ? `, ${issue}` : ''}${what}, ${fmt(n)} ${n === 1 ? 'word' : 'words'}${held}`;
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
      el('span', row.id === root.id ? '' : fmt(shownWords(row)), 'w'),
    );
    // An issue's number under its name (ADR 0545).
    const issue = row.id === root.id ? issueBeside(name(row.id), work.issue_number) : '';
    // A slot says how many alternatives it holds under its name, and one its slot doesn't use
    // says so (ADR 0566), as an issue's number stands under its name.
    const under = issue
      ? issue
      : hasAlternatives(row.id)
        ? alternativesWords(row.children.length)
        : row.unused
          ? 'Not used'
          : '';
    if (under) {
      const names = el('span', '', 'rail-names');
      line.querySelector('.t')?.replaceWith(names);
      names.append(el('span', name(row.id), 't'), ' ', el('span', under, 'rail-issue'));
    }
    if (row.unused) line.dataset.unused = '';
    // A part holding passages says so (ADR 0546): an icon before its count, as the prototype's
    // lock, and in words in the row's name.
    if (row.passages) {
      const mark = svg('private');
      mark.classList.add('rail-passages');
      const tip = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      tip.textContent = 'Holds passages with readers of their own';
      mark.prepend(tip);
      line.querySelector('.w')?.before(mark, ' ');
    }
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
      // A slot opens as the alternative it uses: it has no page of its own (ADR 0566).
      hooks.open(isSlot(row.id) ? (usedIn(row.id) ?? row.id) : row.id, 'row');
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
    if (row.children.length && (!isSlot(row.id) || hasAlternatives(row.id))) {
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
        if (shown && up.id !== root.id) shown.textContent = fmt(shownWords(up));
        // An alternative its slot doesn't use adds nothing above it (ADR 0566).
        if (up.unused) break;
      }
    },
    words: (id) => byId.get(id)?.words,
    number: (id) => labels[id] ?? undefined,
    place: shownNumber,
    current: mark,
    children: (id) => [...(byId.get(id)?.children ?? [])],
    add: addChapter,
    menu: menuFor,
    reorder,
    drop: (dragged, target, where, place) => drop(dragged, null, target, where, false, place),
  };
}
