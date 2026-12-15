// The formatting bar (ADR 0537): one for the page, not one for each text. On a desktop it appears
// over selected words, on whichever side covers fewer lines of text, and never under the page
// head. On a phone it is docked above the keyboard while a text is being written, and its first
// button opens the block menu. Alt+F10 moves into it from the text; the arrows move between its
// buttons; Escape goes back to the text, the selection kept. Every button has its own key too.
import { openMenu } from '@lorenzo/app-shell';
import {
  ACTIONS,
  type Action,
  type BlockKind,
  blockKind,
  type Editor,
  footnote,
} from '@lorenzo/lorenzoscript-editor';

/** One text the bar works on: where it is written, the text area that says its selection. */
export type BarText = {
  /** The editor's own element: focus inside it means this text is being written. */
  root: HTMLElement;
  /** The original text area, which both layouts keep in step with the selection. */
  text: HTMLTextAreaElement;
  control: Editor;
  /** "This is…": link the selected words to an entry. */
  thisIs(): void;
  /** "Link to a part…": the selected words, a cross-reference to a part of the work (ADR 0568). */
  linkPart?(): void;
  /** "Who can see this…": a passage of the paragraphs the selection touches (ADR 0546). */
  whoCanSee?(): void;
  /** "Comment": a thread on the block, quoting the selected words (ADR 0567). */
  comment?(): void;
};

export type BarOptions = {
  sprite: string;
  /** Whether the bar shows on a selection; Alt+F10 and the keys work either way. */
  enabled(): boolean;
  /** The entry the words name exactly, if one does. */
  lookup(words: string): Promise<string | null>;
  /** Whether the window is a phone's. */
  phone?(): boolean;
};

const KINDS: [BlockKind, string, string][] = [
  ['paragraph', 'Paragraph', 'Ctrl+Alt+0'],
  [1, 'Heading 1', 'Ctrl+Alt+1'],
  [2, 'Heading 2', 'Ctrl+Alt+2'],
  [3, 'Heading 3', 'Ctrl+Alt+3'],
  ['quote', 'Quote', ''],
];

/** What the line at the caret is now. */
function kindAt(text: string, at: number): BlockKind {
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1);
  const hashes = /^ {0,3}(#{1,6})(?: |$)/.exec(line)?.[1]?.length;
  if (hashes) return hashes as BlockKind;
  return /^ {0,3}>/.test(line) ? 'quote' : 'paragraph';
}

type Box = { top: number; bottom: number; left: number; right: number };

/** The boxes of the first and last lines of the selection in a text area, from a copy laid out alike. */
function textareaLines(area: HTMLTextAreaElement): [Box, Box] | null {
  const doc = area.ownerDocument;
  const style = doc.defaultView?.getComputedStyle(area);
  if (!style) return null;
  const copy = doc.createElement('div');
  for (const name of [
    'boxSizing',
    'width',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'borderStyle',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'lineHeight',
    'tabSize',
    'textIndent',
    'wordSpacing',
  ] as const)
    copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: 'absolute',
    visibility: 'hidden',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    top: '0',
    left: '-9999px',
  });
  const { value, selectionStart: a, selectionEnd: z } = area;
  const start = doc.createElement('span');
  const end = doc.createElement('span');
  start.textContent = end.textContent = '​';
  copy.append(value.slice(0, a), start, value.slice(a, z), end, value.slice(z) || ' ');
  doc.body.append(copy);
  const outer = copy.getBoundingClientRect();
  const box = area.getBoundingClientRect();
  const at = (span: HTMLElement): Box => {
    const r = span.getBoundingClientRect();
    const top = box.top + (r.top - outer.top) - area.scrollTop;
    return { top, bottom: top + r.height, left: box.left + (r.left - outer.left), right: 0 };
  };
  const first = at(start);
  const last = at(end);
  copy.remove();
  first.right = first.top === last.top ? last.left : box.right;
  return [first, last];
}

/** The same, for a selection in the page, as in the formatted field. */
function rangeLines(): [Box, Box] | null {
  const selection = document.getSelection();
  if (!selection?.rangeCount) return null;
  const rects = [...selection.getRangeAt(0).getClientRects()].filter((r) => r.width || r.height);
  const first = rects[0];
  const last = rects.at(-1);
  return first && last ? [first, last] : null;
}

/**
 * Which side of a selection the bar goes on: the one where it covers fewer lines of the text,
 * above when they tie, never under the page head, and never off the bottom of the window.
 */
export function barSide(at: {
  first: Box;
  last: Box;
  field: { top: number; bottom: number };
  height: number;
  head: number;
  view: number;
  gap?: number;
}): { side: 'above' | 'below'; top: number } {
  const { first, last, field, height, head, view, gap = 8 } = at;
  const line = Math.max(1, first.bottom - first.top);
  const covered = (top: number) =>
    Math.max(0, Math.min(top + height, field.bottom) - Math.max(top, field.top)) / line;
  const above = first.top - gap - height;
  const below = last.bottom + gap;
  const fitsAbove = above >= Math.max(head, 0);
  const fitsBelow = below + height <= view;
  const up = fitsAbove && (!fitsBelow || covered(above) <= covered(below));
  return up ? { side: 'above', top: above } : { side: 'below', top: below };
}

export function selectionBar(options: BarOptions) {
  const phone = options.phone ?? (() => matchMedia('(max-width: 720px)').matches);
  const texts = new Set<BarText>();
  let current: BarText | null = null;
  /** Opened with Alt+F10: shown even with nothing selected, until Escape or leaving it. */
  let pinned = false;
  let lookupTimer: ReturnType<typeof setTimeout> | undefined;
  let lookedUp = '';

  const bar = document.createElement('div');
  bar.className = 'selection-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Formatting');
  bar.hidden = true;

  const make = (words: string, key: string, run: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-text';
    button.textContent = words;
    if (key) {
      button.setAttribute('aria-label', `${words}, ${key}`);
      button.title = `${words} (${key})`;
    }
    button.tabIndex = -1;
    button.addEventListener('click', run);
    return button;
  };

  const block = make('Text', '', () => textMenu());
  block.setAttribute('aria-haspopup', 'menu');
  const bold = make('Bold', 'Ctrl+B', () => run(ACTIONS.bold.run));
  const italic = make('Italic', 'Ctrl+I', () => run(ACTIONS.italic.run));
  const note = make('Footnote', 'Ctrl+Alt+F', () => run(footnote));
  const thisIs = make('This is…', 'Ctrl+K', () => current?.thisIs());
  const toPart = make('Link to a part…', '', () => current?.linkPart?.());
  const who = make('Who can see this…', 'Ctrl+Alt+V', () => current?.whoCanSee?.());
  const comment = make('Comment', 'Ctrl+Alt+M', () => current?.comment?.());
  const all = [block, bold, italic, note, thisIs, toPart, who, comment];
  bar.append(...all);
  (block as HTMLButtonElement).tabIndex = 0;
  // A press keeps the focus, and the selection, in the text.
  bar.addEventListener('mousedown', (event) => {
    if ((event.target as Element).closest('button')) event.preventDefault();
  });

  const inText = () => !!current && current.root.contains(document.activeElement);
  const inBar = () => bar.contains(document.activeElement);

  /** Back to the text, its selection as it was. */
  function back() {
    pinned = false;
    current?.control.focus();
    update();
  }

  function run(action: Action) {
    if (!current) return;
    const fromBar = inBar();
    current.control.apply(action);
    if (!fromBar) current.control.focus();
    update();
  }

  function textMenu() {
    if (!current) return;
    // On a phone the first button is the block menu: there is no grip there.
    if (phone()) {
      current.root.closest('[data-payload]')?.querySelector<HTMLElement>('[data-grip]')?.click();
      return;
    }
    const { text } = current;
    const now = kindAt(text.value, text.selectionStart);
    openMenu(
      block,
      KINDS.map(([kind, label, keys]) => ({
        label,
        ...(keys && { keys }),
        checked: now === kind,
        run: () => {
          current?.control.apply(blockKind(kind));
          current?.control.focus();
        },
      })),
      { label: 'Text', sprite: options.sprite },
    );
  }

  /** The words selected, if they could name an entry: one line, not too long. */
  const words = () => {
    if (!current) return '';
    const { value, selectionStart, selectionEnd } = current.text;
    const chosen = value.slice(selectionStart, selectionEnd).trim();
    return chosen.length <= 60 && !chosen.includes('\n') ? chosen : '';
  };

  function name(found: string | null) {
    const label = found ? `This is ${found}` : 'This is…';
    if (thisIs.textContent === label) return;
    thisIs.textContent = label;
    thisIs.setAttribute('aria-label', `${label}, Ctrl+K`);
    thisIs.title = `${label} (Ctrl+K)`;
  }

  function lookup() {
    const chosen = words();
    if (chosen === lookedUp) return;
    lookedUp = chosen;
    clearTimeout(lookupTimer);
    if (!chosen) return name(null);
    lookupTimer = setTimeout(() => {
      void options.lookup(chosen).then(
        (found) => {
          if (lookedUp === chosen) name(found);
        },
        () => name(null),
      );
    }, 300);
  }

  /** Where the bar goes over a selection: the side that covers fewer lines of text. */
  function place() {
    const area = document.activeElement;
    const lines =
      area instanceof HTMLTextAreaElement
        ? textareaLines(area)
        : (rangeLines() ?? (current ? textareaLines(current.text) : null));
    const field = (inText() ? (area as HTMLElement) : current?.root)?.getBoundingClientRect();
    if (!lines || !field) return;
    const [first, last] = lines;
    const height = bar.offsetHeight;
    const width = bar.offsetWidth;
    const head = document.querySelector('.work-head')?.getBoundingClientRect().bottom ?? 0;
    const { side, top } = barSide({ first, last, field, height, head, view: innerHeight });
    const left = Math.min(
      Math.max(8, (first.left + Math.max(first.left, first.right)) / 2 - width / 2),
      innerWidth - width - 8,
    );
    bar.style.top = `${Math.round(top)}px`;
    bar.style.left = `${Math.round(Math.max(8, left))}px`;
    bar.dataset.side = side;
  }

  /** Docked above the keyboard: the visual viewport says where its top is. */
  function dock() {
    const view = window.visualViewport;
    const keyboard = view ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0;
    bar.style.top = '';
    bar.style.left = '';
    bar.style.bottom = `${keyboard}px`;
    document.documentElement.style.setProperty('--docked-bar', `${bar.offsetHeight + keyboard}px`);
  }

  function update() {
    const writing = inText();
    const collapsed = !current || current.text.selectionStart === current.text.selectionEnd;
    const docked = phone();
    const show =
      !!current &&
      (inBar() ||
        (pinned && writing) ||
        (writing && (docked || (options.enabled() && !collapsed))));
    bar.hidden = !show;
    bar.toggleAttribute('data-docked', show && docked);
    block.textContent = docked ? 'Paragraph' : 'Text';
    who.hidden = !current?.whoCanSee;
    comment.hidden = !current?.comment;
    toPart.hidden = !current?.linkPart;
    if (!show || !docked) document.documentElement.style.removeProperty('--docked-bar');
    if (!show) return;
    bar.style.bottom = '';
    if (docked) dock();
    else place();
    lookup();
  }
  const soon = () => setTimeout(update, 0);

  /** Into the bar, at its first button. */
  function enter() {
    pinned = true;
    update();
    const first = all.find((b) => b.tabIndex === 0 && !b.hidden) ?? block;
    first.focus();
  }

  bar.addEventListener('keydown', (event) => {
    // The buttons this text offers: "Who can see this…" only where a passage can be made.
    const buttons = all.filter((b) => !b.hidden);
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      event.key === 'ArrowRight'
        ? (at + 1) % buttons.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + buttons.length) % buttons.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? buttons.length - 1
              : -1;
    if (to >= 0) {
      event.preventDefault();
      for (const b of buttons) b.tabIndex = -1;
      const next = buttons[to] as HTMLButtonElement;
      next.tabIndex = 0;
      next.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      back();
    }
  });
  bar.addEventListener('focusout', soon);

  /** The bar's keys, from the text: they come before the editor's own, so Ctrl+K is "This is…". */
  function onKey(event: KeyboardEvent) {
    const text = [...texts].find((t) => t.root.contains(event.target as Node));
    if (!text) return;
    current = text;
    const ctrl = event.ctrlKey || event.metaKey;
    // AltGr is Ctrl+Alt on some keyboards, and types braces and brackets: never take it.
    const altGr = event.getModifierState?.('AltGraph');
    const take = (act: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      act();
    };
    if (event.altKey && !ctrl && event.key === 'F10') take(enter);
    else if (ctrl && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k')
      take(() => text.thisIs());
    else if (ctrl && event.altKey && !altGr && event.code === 'KeyF') take(() => run(footnote));
    else if (ctrl && event.altKey && !altGr && event.code === 'KeyV' && text.whoCanSee)
      take(() => text.whoCanSee?.());
    else if (ctrl && event.altKey && !altGr && event.code === 'KeyM' && text.comment)
      take(() => text.comment?.());
    else if (ctrl && event.altKey && !altGr && /^Digit[0-3]$/.test(event.code)) {
      const n = Number(event.code.slice(5));
      take(() => run(blockKind(n ? (n as BlockKind) : 'paragraph')));
    }
  }

  const onFocus = (event: FocusEvent) => {
    const text = [...texts].find((t) => t.root.contains(event.target as Node));
    if (text && text !== current) {
      current = text;
      lookedUp = '';
      name(null);
    }
    soon();
  };
  const onAway = () => {
    setTimeout(() => {
      if (!inText() && !inBar()) pinned = false;
      update();
    }, 0);
  };
  document.addEventListener('selectionchange', soon);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('focusin', onFocus);
  document.addEventListener('focusout', onAway);
  document.addEventListener('mouseup', soon);
  document.addEventListener('select', soon, true);
  window.addEventListener('resize', soon);
  window.addEventListener('scroll', soon, true);
  window.visualViewport?.addEventListener('resize', soon);

  return {
    element: bar,
    /** Work on this text too; the function returned forgets it. */
    add(text: BarText) {
      texts.add(text);
      return () => {
        texts.delete(text);
        if (current === text) current = null;
        update();
      };
    },
    destroy() {
      clearTimeout(lookupTimer);
      document.removeEventListener('selectionchange', soon);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onAway);
      document.removeEventListener('mouseup', soon);
      document.removeEventListener('select', soon, true);
      window.removeEventListener('resize', soon);
      window.removeEventListener('scroll', soon, true);
      window.visualViewport?.removeEventListener('resize', soon);
      document.documentElement.style.removeProperty('--docked-bar');
      bar.remove();
    },
  };
}
