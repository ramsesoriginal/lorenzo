// A slot of alternatives drawn in the text (ADR 0566): one alternative at a time in the slot's
// place, edited there, and beside it, in the right gutter, a quiet counter, "‹ 1 of 3 ›", with
// "Used" or "Not used" under it. Switching shows another alternative; only "Use this one" chooses
// it. ‹ and ›, Ctrl+[ and Ctrl+] while the caret is in it, and a swipe on touch switch.

import {
  counterWords,
  rememberAlternative,
  rememberedAlternative,
  shownAlternative,
  stepAlternative,
  swipeStep,
} from './alternatives-pure';

export type SlotView = {
  id: string;
  element: HTMLElement;
  /** The alternative shown now. */
  shown(): string | undefined;
  alternatives(): string[];
  chosen(): string | null;
  /** The slot as the outline has it now. */
  update(alternatives: readonly string[], chosen: string | null): void;
  /** Show `telling`, one of its alternatives, with the caret in it when `focus`. */
  show(telling: string, focus?: boolean): void;
  /** Show the next (1) or the previous (-1) one. */
  step(step: -1 | 1): void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const mod = () => (isMac() ? '⌘' : 'Ctrl');

/** The keys that switch, as the menus and the palette spell them. */
export const alternativeKeys = () => ({ previous: `${mod()} [`, next: `${mod()} ]` });

/** The slot the caret was last in, for the palette's "Show the next alternative". */
let lastSlot: SlotView | null = null;
const viewOf = new WeakMap<Element, SlotView>();

/** The slot the caret is in, or was last in while it is still on the page. */
export function currentSlot(): SlotView | null {
  const active = document.activeElement?.closest<HTMLElement>('.work-slot');
  if (active) return viewOf.get(active) ?? null;
  return lastSlot?.element.isConnected ? lastSlot : null;
}

/** The first slot on the page with more than one alternative. */
export function firstSlot(): SlotView | null {
  const first = document.querySelector('.work-slot[data-alternatives]');
  return first ? (viewOf.get(first) ?? null) : null;
}

export function slotView(options: {
  tenant: string;
  id: string;
  sprite: string;
  alternatives: readonly string[];
  chosen: string | null;
  /** The view of the telling `telling`, drawn as a Scene is. */
  scene(telling: string): HTMLElement;
  /** Its name, as its Scene's view has it. */
  name(telling: string): string;
  /** "Use this one" was chosen for `telling`. */
  onUse(view: SlotView, telling: string): void;
  /** The counter's ⋯: the slot's menu. */
  onMenu(anchor: HTMLElement, view: SlotView): void;
}): SlotView {
  const { tenant, id } = options;
  let alternatives = [...options.alternatives];
  let chosen = options.chosen;
  let shown = shownAlternative(alternatives, chosen, rememberedAlternative(tenant, id));

  const element = el('div', '', 'work-slot');
  element.dataset.slot = id;
  element.setAttribute('role', 'group');

  const icon = (name: string) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `${options.sprite}#icon-${name}`);
    svg.append(use);
    return svg;
  };
  const iconButton = (name: string, label: string, keys?: string) => {
    const button = el('button', '', 'icon-button slot-step');
    button.type = 'button';
    button.setAttribute('aria-label', keys ? `${label} (${keys})` : label);
    button.title = keys ? `${label} (${keys})` : label;
    button.append(icon(name));
    return button;
  };

  const counter = el('div', '', 'slot-counter');
  counter.setAttribute('role', 'group');
  const segments = el('div', '', 'slot-segments');
  const keys = alternativeKeys();
  const previous = iconButton('previous', 'Show the previous alternative', keys.previous);
  const next = iconButton('next', 'Show the next alternative', keys.next);
  previous.setAttribute('aria-keyshortcuts', 'Control+BracketLeft');
  next.setAttribute('aria-keyshortcuts', 'Control+BracketRight');
  const where = el('span', '', 'slot-where');
  where.setAttribute('aria-live', 'polite');
  const more = iconButton('more', 'Alternatives: more');
  more.setAttribute('aria-haspopup', 'menu');
  // Where focus comes back to after the slot is moved: its menu, as a Scene's grip.
  more.dataset.fk = `scene-${id}`;
  segments.append(previous, where, next, more);
  const state = el('div', '', 'slot-state');
  const used = el('span', 'Used', 'slot-used');
  const notUsed = el('span', 'Not used', 'slot-unused');
  const useThis = el('button', 'Use this one', 'btn btn-secondary slot-use');
  useThis.type = 'button';
  state.append(used, notUsed, useThis);
  counter.append(segments, state);
  const place = el('div', '', 'slot-place');
  element.append(counter, place);

  const draw = () => {
    const many = alternatives.length > 1;
    // Nothing is drawn beside a slot of one: it reads as the Scene it holds.
    counter.hidden = !many;
    element.toggleAttribute('data-alternatives', many);
    if (!shown) {
      place.replaceChildren();
      return;
    }
    const scene = options.scene(shown);
    if (place.firstElementChild !== scene) place.replaceChildren(scene);
    const isUsed = shown === chosen;
    const name = options.name(shown);
    where.textContent = counterWords(alternatives, shown);
    used.hidden = !isUsed;
    notUsed.hidden = isUsed;
    useThis.hidden = isUsed;
    useThis.setAttribute('aria-label', `Use this one: readers get “${name}”`);
    element.toggleAttribute('data-unused', !isUsed);
    element.setAttribute(
      'aria-label',
      `Alternatives, ${where.textContent}: “${name}”, ${isUsed ? 'used' : 'not used'}`,
    );
    counter.setAttribute('aria-label', `Alternatives of “${name}”`);
  };

  /** The caret in the first text of `telling`, as the page draws it: the source or formatted. */
  const focusIn = (telling: string) => {
    const texts = options
      .scene(telling)
      .querySelectorAll<HTMLElement>('textarea, [contenteditable="true"]');
    const shown = [...texts].find((text) => text.getClientRects().length > 0);
    shown?.focus();
    return !!shown;
  };

  const view: SlotView = {
    id,
    element,
    shown: () => shown,
    alternatives: () => [...alternatives],
    chosen: () => chosen,
    update: (now, nowChosen) => {
      alternatives = [...now];
      chosen = nowChosen;
      shown = shownAlternative(alternatives, chosen, shown);
      draw();
    },
    show: (telling, focus = false) => {
      if (!alternatives.includes(telling)) return;
      shown = telling;
      rememberAlternative(tenant, id, telling);
      draw();
      // A Scene read for the first time is drawn a moment later: the caret goes in once it is.
      if (focus && !focusIn(telling)) {
        let tries = 0;
        const again = () => {
          if (shown !== telling || focusIn(telling) || ++tries > 40) return;
          setTimeout(again, 50);
        };
        again();
      }
    },
    step: (step) => {
      if (!shown) return;
      const to = stepAlternative(alternatives, shown, step);
      if (!to) return;
      const inside = element.contains(document.activeElement);
      view.show(to, inside && !counter.contains(document.activeElement));
    },
  };

  previous.addEventListener('click', () => view.step(-1));
  next.addEventListener('click', () => view.step(1));
  more.addEventListener('click', () => options.onMenu(more, view));
  useThis.addEventListener('click', () => {
    if (shown) options.onUse(view, shown);
  });
  element.addEventListener('focusin', () => {
    lastSlot = view;
  });
  // Ctrl+[ and Ctrl+] while the caret is in the slot: before the text editor sees them.
  element.addEventListener(
    'keydown',
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key !== '[' && event.key !== ']') return;
      event.preventDefault();
      event.stopPropagation();
      view.step(event.key === ']' ? 1 : -1);
    },
    { capture: true },
  );
  // A swipe across, on touch: right to left shows the next.
  let start: { x: number; y: number } | null = null;
  element.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0];
      start = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
    },
    { passive: true },
  );
  element.addEventListener('touchend', (event) => {
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const step = swipeStep(touch.clientX - start.x, touch.clientY - start.y);
    start = null;
    // A swipe that selected words is a selection, not a switch.
    if (step && !document.getSelection()?.toString()) view.step(step);
  });

  viewOf.set(element, view);
  draw();
  return view;
}
