// The card a [[mention]] opens in Writing (RFC 0058 M11, the prototype's): a small dialog beside the
// line, never over it, with the entry's kind, name and lines, how often the work names it, and
// "Open in" its app. A click or Alt+Enter opens it; pointing at a name does nothing, so nothing
// moves while the writer reads. Opened from the keyboard it takes focus, and Escape or Close gives
// it back with the caret where it was. Only Writing draws it; the other apps keep the shared
// hover card of packages/entry-preview.
import { type EntryCard, kindLabel, statText } from '@lorenzo/entry-preview';
import { BRANDING_CSS_URL } from './config';
import { kindIcon, namedTimes } from './mention-links';

const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;

export type EntryDialogContent = {
  card: EntryCard;
  /** The entry's page, and the app it is in; none when no app has a page for it. */
  page: { href: string; app: string } | null;
  /** How many times the work names it, when that can be counted. */
  count: Promise<number | null>;
  /** The parts whose bylines name it, with the work each is in (ADR 0564), when they can be read. */
  wrote?: Promise<WrotePart[] | null>;
};

/** A part an entry wrote, in the world: its name, where it opens, and the work it is in. */
export type WrotePart = { name: string; href: string; work: string | null };

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

export const svg = (name: string) => {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `${SPRITE}#icon-${name}`);
  icon.append(use);
  return icon;
};

let open: { box: HTMLElement; anchor: Element; close: (restore: boolean) => void } | null = null;

/** Whether a card is open, and it is the one of `anchor`. */
export const cardOpenFor = (anchor: Element) => open?.anchor === anchor;

/** Whether `box` is the card open now. */
export const isOpenCard = (box: HTMLElement) => open?.box === box;

/** Close the card, if one is open, giving focus back if it took it. */
export function closeEntryDialog() {
  open?.close(true);
}

/** Below the line of `anchor`, or above it when there is no room, and inside the window. */
export function placeCard(box: HTMLElement, anchor: Element) {
  // A card that may be a sheet is one on a phone: it sits at the bottom, wherever its anchor is.
  const sheet =
    box.dataset.sheet !== undefined && (matchMedia?.('(max-width: 720px)').matches ?? false);
  box.dataset.sheet = sheet ? 'true' : 'false';
  if (sheet) {
    box.style.left = '';
    box.style.top = '';
    return;
  }
  const at = anchor.getBoundingClientRect();
  const width = box.offsetWidth;
  const height = box.offsetHeight;
  const left = Math.max(8, Math.min(at.left, innerWidth - width - 8));
  const below = at.bottom + height + 12 < innerHeight || at.top - height - 12 < 0;
  box.style.left = `${left}px`;
  // Where there is room on neither side, it stays in the window, over the anchor if it must.
  const top = below ? at.bottom + 6 : at.top - height - 6;
  box.style.top = `${Math.max(8, Math.min(top, innerHeight - height - 8))}px`;
}

/**
 * Show `box` as the one card open, beside `anchor`, until Escape, Close (any `[data-close]`
 * button in it), a pointer elsewhere, or another card. Opened from a key, it takes focus, and
 * gives it back where the writer was, or to `returnTo`, when it closes. Returns its close.
 */
export function showCard(
  anchor: Element,
  box: HTMLElement,
  options: { takeFocus: boolean; returnTo?: HTMLElement | null },
) {
  open?.close(false);
  const { takeFocus } = options;
  // Where the writer was, to give back: the field, and the caret in it.
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const back = options.returnTo ?? active;
  const selection = document.getSelection();
  const range =
    !options.returnTo && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  const field =
    !options.returnTo && (back instanceof HTMLTextAreaElement || back instanceof HTMLInputElement)
      ? { start: back.selectionStart, end: back.selectionEnd }
      : null;

  document.body.append(box);
  placeCard(box, anchor);

  const follow = () => {
    if (!anchor.isConnected) return finish(false);
    placeCard(box, anchor);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(true);
  };
  const onPointer = (event: PointerEvent) => {
    const target = event.target instanceof Node ? event.target : null;
    if (target && (box.contains(target) || anchor.contains(target))) return;
    // A menu or dialog the card opened is not elsewhere.
    if (target instanceof Element && target.closest('[role="menu"], dialog')) return;
    finish(false);
  };
  function finish(restore: boolean) {
    if (open?.box !== box) return;
    open = null;
    box.remove();
    removeEventListener('scroll', follow, true);
    removeEventListener('resize', follow);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    if (!restore || !(takeFocus || options.returnTo) || !back?.isConnected) return;
    back.focus({ preventScroll: true });
    if (field && (back instanceof HTMLTextAreaElement || back instanceof HTMLInputElement))
      back.setSelectionRange(field.start, field.end);
    else if (range) {
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  addEventListener('scroll', follow, true);
  addEventListener('resize', follow);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  for (const close of box.querySelectorAll('[data-close]'))
    close.addEventListener('click', () => finish(true));
  // A pointer on the card leaves the caret in the text, unless the card took focus.
  box.addEventListener('mousedown', (event) => {
    if (
      !takeFocus &&
      !(event.target instanceof Element && event.target.closest('a, input, label'))
    ) {
      event.preventDefault();
    }
  });
  open = { box, anchor, close: finish };
  if (takeFocus)
    (
      box.querySelector<HTMLElement>('[data-first]') ??
      box.querySelector<HTMLElement>('.entry-dialog-actions a, .entry-dialog-actions button')
    )?.focus();
  return finish;
}

/** The Close button of a card, with its key. */
export function closeButton() {
  const close = el('button', 'Close ', 'btn btn-text');
  close.type = 'button';
  close.dataset.close = '';
  close.append(el('kbd', 'Esc'));
  return close;
}

/** Open the card of the name `anchor`, drawn from `content`; `takeFocus` when opened by a key. */
export function showEntryDialog(
  anchor: Element,
  content: EntryDialogContent,
  takeFocus: boolean,
  returnTo?: HTMLElement | null,
) {
  const { card } = content;
  const box = el('div', '', 'entry-dialog');
  box.setAttribute('role', 'dialog');
  const heading = el('h2', card.name, 'entry-dialog-name');
  heading.id = `entry-dialog-${crypto.randomUUID()}`;
  box.setAttribute('aria-labelledby', heading.id);

  const kind = el('div', '', 'entry-dialog-kind');
  kind.append(svg(kindIcon(card.kinds)), kindLabel(card.kinds));
  const lines = el('ul');
  for (const stat of card.stats) lines.append(el('li', statText(stat)));
  if (card.excerpt) lines.append(el('li', card.excerpt));
  if (!lines.children.length) lines.append(el('li', 'No details you can see'));
  const count = el('p', '', 'entry-dialog-count');
  count.hidden = true;

  // What it wrote, in the world, once it is read: how a writer finds every piece it signed.
  const wrote = el('section', '', 'entry-dialog-wrote');
  wrote.hidden = true;

  const actions = el('div', '', 'entry-dialog-actions');
  if (content.page) {
    const go = el('a', '', 'btn btn-secondary');
    go.href = content.page.href;
    go.append(svg('next'), `Open in ${content.page.app}`);
    actions.append(go);
  }
  actions.append(closeButton());
  box.append(kind, heading, lines, count, wrote, actions);
  showCard(anchor, box, { takeFocus, returnTo });

  void content.count.then((n) => {
    if (open?.box !== box || n === null) return;
    count.textContent = namedTimes(n);
    count.hidden = false;
    placeCard(box, anchor);
  });
  void content.wrote?.then((parts) => {
    if (open?.box !== box || !parts?.length) return;
    const title = el('h3', 'Wrote');
    title.id = `${heading.id}-wrote`;
    const list = el('ul');
    list.setAttribute('aria-labelledby', title.id);
    for (const part of parts) {
      const item = el('li');
      const go = el('a', part.name);
      go.href = part.href;
      item.append(go);
      if (part.work && part.work !== part.name)
        item.append(el('span', ` in ${part.work}`, 'caption'));
      list.append(item);
    }
    wrote.replaceChildren(title, list);
    wrote.hidden = false;
    placeCard(box, anchor);
  });
}
