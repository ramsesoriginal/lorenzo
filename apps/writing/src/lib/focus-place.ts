// The focus contract of a work's page (ADR 0539). The page keeps a description of the last place
// that had focus, not the element itself, and finds it again after any redraw: a text block with
// its selection, an outline row, a keyed control (`data-fk`), or the title.

export type FocusPlace = (
  | { kind: 'text'; payload: string; start: number; end: number }
  | { kind: 'row'; entry: string }
  | { kind: 'key'; key: string }
  | { kind: 'title' }
) & {
  /** Where focus goes if this place is gone: its neighbours, nearest first. */
  near?: string[];
};

// A text of the part, or of a Scene drawn in it (ADR 0552).
const ofText = (payload: string, inside = '') =>
  `[data-payload="${CSS.escape(payload)}"]${inside}, [data-scene-payload="${CSS.escape(payload)}"]${inside}`;
const ofRow = (entry: string) => `[data-row="${CSS.escape(entry)}"]`;

/** The ids of the siblings of `item` that carry `attribute`, nearest first, the later one first. */
function neighbours(item: HTMLElement, attribute: 'payload' | 'row'): string[] {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-${attribute}]`)];
  const at = all.indexOf(item);
  const near: string[] = [];
  for (let step = 1; step < all.length; step++)
    for (const other of [all[at + step], all[at - step]])
      if (other?.dataset[attribute]) near.push(other.dataset[attribute] as string);
  return near.slice(0, 6);
}

/** Where `element` is, as a description that survives a redraw, or null for a place without one. */
export function describeFocus(element: Element | null): FocusPlace | null {
  if (!(element instanceof HTMLElement)) return null;
  const block = element.closest<HTMLElement>('[data-payload], [data-scene-payload]');
  const payload = block?.dataset.payload ?? block?.dataset.scenePayload;
  if (block && payload && element instanceof HTMLTextAreaElement)
    return {
      kind: 'text',
      payload,
      start: element.selectionStart,
      end: element.selectionEnd,
      near: neighbours(block, 'payload'),
    };
  const row = element.closest<HTMLElement>('[data-row]');
  if (row?.dataset.row)
    return { kind: 'row', entry: row.dataset.row, near: neighbours(row, 'row') };
  const keyed = element.closest<HTMLElement>('[data-fk]');
  if (keyed?.dataset.fk) return { kind: 'key', key: keyed.dataset.fk };
  if (element.closest('[data-page-title]')) return { kind: 'title' };
  return null;
}

/** The element a description names, in `root`, or null when it is gone. */
export function find(root: ParentNode, place: FocusPlace): HTMLElement | null {
  const pick = (selector: string) => root.querySelector<HTMLElement>(selector);
  switch (place.kind) {
    case 'text':
      return pick(ofText(place.payload, ' textarea')) ?? pick(ofText(place.payload));
    case 'row':
      return pick(ofRow(place.entry));
    case 'key':
      return pick(`[data-fk="${CSS.escape(place.key)}"]`);
    case 'title':
      return pick('[data-page-title]');
  }
}

/** Focus the first focusable thing in `element`, or `element` itself. */
function focusIn(element: HTMLElement) {
  const target =
    element.matches('textarea, input, button, a[href], [tabindex]') || element.isContentEditable
      ? element
      : (element.querySelector<HTMLElement>('textarea, input, button, a[href], [tabindex]') ??
        element);
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: 'nearest' });
  return target;
}

/**
 * Put focus where `place` says, with the selection it had. If that place is gone, focus goes to its
 * nearest neighbour, then to the title. Answers whether focus landed somewhere.
 */
export function restore(root: ParentNode, place: FocusPlace): boolean {
  const found = find(root, place);
  if (found) {
    const target = focusIn(found);
    if (place.kind === 'text' && target instanceof HTMLTextAreaElement) {
      const length = target.value.length;
      target.setSelectionRange(Math.min(place.start, length), Math.min(place.end, length));
    }
    return document.activeElement === target;
  }
  for (const id of place.near ?? []) {
    const other =
      place.kind === 'text'
        ? root.querySelector<HTMLElement>(ofText(id, ' textarea'))
        : root.querySelector<HTMLElement>(ofRow(id));
    if (other) {
      focusIn(other);
      return true;
    }
  }
  const title = root.querySelector<HTMLElement>('[data-page-title]');
  if (title) {
    focusIn(title);
    return true;
  }
  return false;
}

export type FocusKeeper = {
  /** The place that has focus now, or the last one that had it. */
  current(): FocusPlace | null;
  /** Remember `place` as the last place, as an action that knows its result does. */
  remember(place: FocusPlace): void;
  /**
   * Run a redraw, then put focus back where `place` says (by default, where it is now). While it
   * runs the safety net does not move focus: the action's own restore wins.
   */
  around<T>(run: () => Promise<T> | T, place?: FocusPlace | null): Promise<T>;
  stop(): void;
};

/**
 * The page's memory of focus, and its safety net: if focus falls to the page or `body` with no
 * pointer down, it goes back to the last known place.
 */
export function keepFocus(root: HTMLElement): FocusKeeper {
  let last: FocusPlace | null = null;
  let pending = 0;
  let pointer = false;
  const note = () => {
    const active = document.activeElement;
    if (active && root.contains(active)) last = describeFocus(active) ?? last;
  };
  const down = () => {
    pointer = true;
  };
  const up = () => {
    setTimeout(() => {
      pointer = false;
    }, 0);
  };
  const lost = () =>
    !pointer &&
    !pending &&
    last !== null &&
    (document.activeElement === document.body || document.activeElement === null);
  const net = new MutationObserver(() => {
    if (lost() && last) restore(root, last);
  });
  const fell = () => {
    setTimeout(() => {
      if (lost() && last) restore(root, last);
    }, 0);
  };
  document.addEventListener('focusin', note);
  document.addEventListener('selectionchange', note);
  document.addEventListener('keyup', note);
  document.addEventListener('focusout', fell);
  document.addEventListener('pointerdown', down, true);
  document.addEventListener('pointerup', up, true);
  document.addEventListener('pointercancel', up, true);
  net.observe(root, { childList: true, subtree: true });
  return {
    current: () => describeFocus(document.activeElement) ?? last,
    remember(place) {
      last = place;
    },
    async around(run, place = describeFocus(document.activeElement) ?? last) {
      pending++;
      try {
        return await run();
      } finally {
        pending--;
        if (place) {
          last = place;
          restore(root, place);
          note();
        }
      }
    },
    stop() {
      net.disconnect();
      document.removeEventListener('focusin', note);
      document.removeEventListener('selectionchange', note);
      document.removeEventListener('keyup', note);
      document.removeEventListener('focusout', fell);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
    },
  };
}
