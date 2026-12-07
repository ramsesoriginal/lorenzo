// The formatted field (ADR 0538): the block being written stays formatted, and a mark's markup
// shows only while the caret or the selection touches it. The model is the block's source string.
// Every source character is in the field, in order, so a place in the field's text is a place in
// the source; markup sits in spans that CSS hides unless their mark is open. Every edit is
// applied to the string, and the field is drawn again from it.
import { type InlineRange, inlineRanges } from '@lorenzo/lorenzoscript';
import type { State } from '@lorenzo/lorenzoscript-editor';

/** An inline range, or a heading's `#`s, which are markup at the start of the line. */
export type Mark = Omit<InlineRange, 'type' | 'children'> & {
  type: InlineRange['type'] | 'heading';
  children: Mark[];
};

const HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)/;

const shift = (r: Mark, by: number): Mark => ({
  ...r,
  from: r.from + by,
  to: r.to + by,
  open: [r.open[0] + by, r.open[1] + by],
  close: [r.close[0] + by, r.close[1] + by],
  children: r.children.map((c) => shift(c, by)),
});

/** The marks of one block's source, a paragraph or a heading. */
export function marksOf(text: string, heading: boolean): Mark[] {
  const prefix = heading ? (HEADING.exec(text)?.[0].length ?? 0) : 0;
  if (!prefix) return inlineRanges(text);
  const rest = inlineRanges(text.slice(prefix)).map((r) => shift(r, prefix));
  return [
    {
      type: 'heading',
      from: 0,
      to: prefix,
      open: [0, prefix],
      close: [prefix, prefix],
      children: [],
    },
    ...rest,
  ];
}

/** Each source character that is markup. */
function markup(text: string, marks: Mark[]): Uint8Array {
  const mask = new Uint8Array(text.length);
  const walk = (list: Mark[]) => {
    for (const r of list) {
      mask.fill(1, r.open[0], r.open[1]);
      mask.fill(1, r.close[0], r.close[1]);
      walk(r.children);
    }
  };
  walk(marks);
  return mask;
}

const TAGS: Partial<Record<Mark['type'], keyof HTMLElementTagNameMap>> = {
  em: 'em',
  strong: 'strong',
  i: 'i',
  b: 'b',
  del: 'del',
  sub: 'sub',
  sup: 'sup',
  codespan: 'code',
  footnote: 'sup',
};

/** A mark is open while the selection touches it, its bounds included. */
const touches = (r: Mark, sel: readonly [number, number] | null) =>
  !!sel && sel[0] <= r.to && sel[1] >= r.from;

type Drawn = { element: HTMLElement; mark: Mark }[];

/** The field's content for `text`: every character, markup in `.ls-mk` spans. */
function project(doc: Document, text: string, marks: Mark[], into: HTMLElement): Drawn {
  const drawn: Drawn = [];
  const notes = new Map<string, number>();
  const textOf = (from: number, to: number, parent: Node) => {
    if (to > from) parent.appendChild(doc.createTextNode(text.slice(from, to)));
  };
  const mk = (from: number, to: number, parent: Node) => {
    if (to <= from) return;
    const span = doc.createElement('span');
    span.className = 'ls-mk';
    span.textContent = text.slice(from, to);
    parent.appendChild(span);
  };
  const walk = (list: Mark[], from: number, to: number, parent: Node) => {
    let at = from;
    for (const r of list) {
      textOf(at, r.from, parent);
      const element = doc.createElement(TAGS[r.type] ?? 'span');
      element.dataset.m = r.type;
      if (r.type === 'footnote') {
        const label = text
          .slice(r.from + 2, r.to - 1)
          .trim()
          .toLowerCase();
        if (!notes.has(label)) notes.set(label, notes.size + 1);
        element.dataset.n = String(notes.get(label));
      }
      mk(r.open[0], r.open[1], element);
      walk(r.children, r.open[1], r.close[0], element);
      mk(r.close[0], r.close[1], element);
      parent.appendChild(element);
      drawn.push({ element, mark: r });
      at = r.to;
    }
    textOf(at, to, parent);
  };
  walk(marks, 0, text.length, into);
  // A last empty line only shows with something after it.
  if (text.endsWith('\n') || !text) into.appendChild(doc.createElement('br'));
  return drawn;
}

/** The selection in `el`, in characters of its text, which are the source's. */
export function selectionIn(el: HTMLElement): [number, number] | null {
  const selection = el.ownerDocument.getSelection();
  if (!selection?.rangeCount || !selection.anchorNode || !selection.focusNode) return null;
  if (!el.contains(selection.anchorNode) || !el.contains(selection.focusNode)) return null;
  const offset = (node: Node, at: number) => {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    range.setEnd(node, at);
    return range.toString().length;
  };
  const a = offset(selection.anchorNode, selection.anchorOffset);
  const f = offset(selection.focusNode, selection.focusOffset);
  return [Math.min(a, f), Math.max(a, f)];
}

const hidden = (node: Node) => !!node.parentElement?.closest('[data-m]:not([data-open]) > .ls-mk');

/** Put the selection at `[a, z]` in characters, in text that shows where there is a choice. */
export function placeSelection(el: HTMLElement, a: number, z = a) {
  const doc = el.ownerDocument;
  const position = (offset: number): [Node, number] => {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let at = 0;
    let fallback: [Node, number] | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const end = at + (node.textContent ?? '').length;
      // Past it: the place was in hidden markup only.
      if (offset < at) break;
      if (offset <= end) {
        if (!hidden(node)) return [node, offset - at];
        fallback ??= [node, offset - at];
      }
      at = end;
    }
    return fallback ?? [el, el.childNodes.length - (el.lastChild?.nodeName === 'BR' ? 1 : 0)];
  };
  const range = doc.createRange();
  const [n1, o1] = position(a);
  const [n2, o2] = position(z);
  range.setStart(n1, o1);
  range.setEnd(n2, o2);
  const selection = doc.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** One grapheme before or after `at`. */
function step(text: string, at: number, forward: boolean): number {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (!Segmenter) return Math.max(0, Math.min(text.length, at + (forward ? 1 : -1)));
  const segments = [...new Segmenter(undefined, { granularity: 'grapheme' }).segment(text)];
  if (forward) return segments.find((s) => s.index >= at + 1)?.index ?? text.length;
  return segments.findLast((s) => s.index < at)?.index ?? 0;
}

export type FieldHooks = {
  /** The text changed, through the field: carry it into the whole text. */
  changed(): void;
  /** The selection moved. */
  selected(): void;
  /** A key the editor handles first: the arrows at an edge, Enter, shortcuts. */
  key(e: KeyboardEvent): void;
  /** The browser's own Bold, Italic, Undo and Redo. */
  command(name: 'bold' | 'italic' | 'undo' | 'redo'): void;
};

export type Field = {
  element: HTMLElement;
  read(): State;
  write(next: State): void;
  focus(): void;
  /** Whether the caret is on the field's first or last line, as it shows. */
  onFirstLine(): boolean;
  onLastLine(): boolean;
  destroy(): void;
};

/** Whether this browser can run the formatted field; one without falls back to a text area. */
export const canFormat = (win: (Window & typeof globalThis) | null) =>
  !!win && typeof win.InputEvent === 'function' && 'getTargetRanges' in win.InputEvent.prototype;

/** The formatted field for one paragraph or heading. */
export function formattedField(
  doc: Document,
  initial: string,
  heading: boolean,
  hooks: FieldHooks,
): Field {
  const el = doc.createElement('div');
  el.className = 'ls-semilive-text';
  for (const [name, value] of Object.entries({
    contenteditable: 'true',
    spellcheck: 'true',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': 'Edit this part',
  }))
    el.setAttribute(name, value);

  let text = initial;
  let marks = marksOf(text, heading);
  let drawn: Drawn = [];
  let sel: [number, number] = [text.length, text.length];
  let composing = false;
  const focused = () => doc.activeElement === el;

  /** Open the marks the selection touches; only attributes change, never the text. */
  const open = (at: readonly [number, number] | null) => {
    for (const { element, mark } of drawn) element.toggleAttribute('data-open', touches(mark, at));
  };

  /** Draw the text again, keeping the DOM where it already says the same, so spelling marks stay. */
  function draw() {
    const fresh = doc.createElement('div');
    const next = project(doc, text, marks, fresh);
    const current = el.cloneNode(true) as HTMLElement;
    for (const node of current.querySelectorAll('[data-open]')) node.removeAttribute('data-open');
    if (fresh.innerHTML === current.innerHTML) {
      // The same shape: find each mark's element in the field itself.
      const live = el.querySelectorAll<HTMLElement>('[data-m]');
      const order = [...fresh.querySelectorAll<HTMLElement>('[data-m]')];
      drawn = next.map(({ mark, element }) => ({
        mark,
        element: live[order.indexOf(element)] as HTMLElement,
      }));
    } else {
      el.replaceChildren(...fresh.childNodes);
      drawn = next;
    }
    open(focused() ? sel : null);
  }

  /** Change the text node an edit falls in, so a draw that finds the same shape keeps the DOM. */
  function patch(a: number, z: number, insert: string) {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let at = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const data = node.textContent ?? '';
      if (a >= at && z <= at + data.length && !node.parentElement?.closest('.ls-mk')) {
        node.textContent = data.slice(0, a - at) + insert + data.slice(z - at);
        return;
      }
      at += data.length;
    }
  }

  /** Apply one edit to the source and draw it, with the caret after what was put in. */
  function edit(a: number, z: number, insert: string) {
    if (a === z && !insert) return;
    patch(a, z, insert);
    text = text.slice(0, a) + insert + text.slice(z);
    marks = marksOf(text, heading);
    sel = [a + insert.length, a + insert.length];
    draw();
    if (focused()) placeSelection(el, sel[0]);
    hooks.changed();
  }

  /** The source range a `beforeinput` acts on, where the browser says, else the selection. */
  const target = (e: InputEvent): [number, number] => {
    const range = e.getTargetRanges?.()[0];
    if (!range) return selectionIn(el) ?? sel;
    const offset = (node: Node, at: number) => {
      const r = doc.createRange();
      r.selectNodeContents(el);
      r.setEnd(node, at);
      return r.toString().length;
    };
    const a = offset(range.startContainer, range.startOffset);
    const z = offset(range.endContainer, range.endOffset);
    return [Math.min(a, z), Math.max(a, z)];
  };

  const onBeforeInput = (e: InputEvent) => {
    if (e.isComposing || e.inputType === 'insertCompositionText') return;
    const [s0, s1] = selectionIn(el) ?? sel;
    let [a, z] = [s0, s1];
    const data = () => e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    e.preventDefault();
    switch (e.inputType) {
      case 'insertText':
        return edit(a, z, data());
      case 'insertReplacementText':
        [a, z] = target(e);
        return edit(a, z, data());
      case 'insertFromPaste':
      case 'insertFromPasteAsQuotation':
      case 'insertFromDrop':
      case 'insertFromYank':
        if (e.inputType === 'insertFromDrop') [a, z] = target(e);
        return edit(a, z, (e.dataTransfer?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'));
      case 'insertLineBreak':
        return edit(a, z, '\n');
      case 'deleteContentBackward':
        return edit(a === z ? step(text, a, false) : a, z, '');
      case 'deleteContentForward':
        return edit(a, a === z ? step(text, z, true) : z, '');
      case 'deleteWordBackward':
      case 'deleteWordForward':
      case 'deleteSoftLineBackward':
      case 'deleteSoftLineForward':
      case 'deleteHardLineBackward':
      case 'deleteHardLineForward':
      case 'deleteContent':
      case 'deleteByCut':
      case 'deleteByDrag': {
        if (e.getTargetRanges?.()[0]) [a, z] = target(e);
        else if (a === z && e.inputType.includes('Backward'))
          a -= /\S*\s*$/.exec(text.slice(0, a))?.[0].length || 1;
        else if (a === z) z += /^\s*\S*/.exec(text.slice(z))?.[0].length || 1;
        return edit(Math.max(0, a), Math.min(text.length, z), '');
      }
      case 'formatBold':
        return hooks.command('bold');
      case 'formatItalic':
        return hooks.command('italic');
      case 'historyUndo':
        return hooks.command('undo');
      case 'historyRedo':
        return hooks.command('redo');
      default:
        // Anything else would change the field without the source: underline, a new paragraph.
        return;
    }
  };

  /** After a composition, or an edit the browser would not let go, the field's text is the source. */
  const reconcile = () => {
    const now = el.textContent ?? '';
    sel = selectionIn(el) ?? [now.length, now.length];
    if (now === text) return;
    text = now;
    marks = marksOf(text, heading);
    draw();
    if (focused()) placeSelection(el, sel[0], sel[1]);
    hooks.changed();
  };

  /** Where the caret is not markup, for Home and End, which the browser cannot take past hidden markup. */
  const edgeOfLine = (at: number, forward: boolean) => {
    const mask = markup(text, marks);
    let k = at;
    if (forward) while (k < text.length && text[k] !== '\n' && mask[k]) k++;
    else while (k > 0 && text[k - 1] !== '\n' && mask[k - 1]) k--;
    return (forward ? text[k] === '\n' || k === text.length : k === 0 || text[k - 1] === '\n')
      ? k
      : at;
  };

  const onKey = (e: KeyboardEvent) => {
    if (composing || e.isComposing) return;
    hooks.key(e);
    if (e.defaultPrevented) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    const [a, z] = selectionIn(el) ?? sel;
    if (plain && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // One character of the source at a time: entering a mark opens it, and its markup shows.
      e.preventDefault();
      const forward = e.key === 'ArrowRight';
      const at = a !== z ? (forward ? z : a) : step(text, a, forward);
      sel = [at, at];
      open(sel);
      placeSelection(el, at);
      hooks.selected();
    } else if (plain && (e.key === 'Home' || e.key === 'End')) {
      setTimeout(() => {
        const now = selectionIn(el);
        if (!now || now[0] !== now[1]) return;
        const at = edgeOfLine(now[0], e.key === 'End');
        sel = [at, at];
        open(sel);
        if (at !== now[0]) placeSelection(el, at);
        hooks.selected();
      }, 0);
    }
  };

  const onSelection = () => {
    if (composing || !focused()) return;
    const now = selectionIn(el);
    if (!now) return;
    sel = now;
    open(sel);
    hooks.selected();
  };

  const onClipboard = (e: ClipboardEvent) => {
    const [a, z] = selectionIn(el) ?? sel;
    if (a === z) return;
    // The source, markup and all, so nothing is lost on the way.
    e.preventDefault();
    e.clipboardData?.setData('text/plain', text.slice(a, z));
    if (e.type === 'cut') edit(a, z, '');
  };

  el.addEventListener('beforeinput', onBeforeInput);
  el.addEventListener('input', () => {
    if (!composing) reconcile();
  });
  el.addEventListener('compositionstart', () => {
    composing = true;
  });
  el.addEventListener('compositionend', () => {
    composing = false;
    reconcile();
  });
  el.addEventListener('keydown', onKey);
  el.addEventListener('copy', onClipboard);
  el.addEventListener('cut', onClipboard);
  el.addEventListener('focus', onSelection);
  el.addEventListener('blur', () => open(null));
  doc.addEventListener('selectionchange', onSelection);
  draw();

  /** The caret's box, or none where nothing is laid out. */
  const caretBox = () => {
    const selection = doc.getSelection();
    if (!selection?.rangeCount) return null;
    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(true);
    if (typeof range.getClientRects !== 'function') return null;
    const box = range.getClientRects()[0] ?? range.getBoundingClientRect();
    return box.height ? box : null;
  };
  const line = () =>
    Number.parseFloat(doc.defaultView?.getComputedStyle(el).lineHeight ?? '') || 16;
  const edgeLine = (first: boolean) => {
    const [a, z] = selectionIn(el) ?? sel;
    if (a !== z) return false;
    const box = caretBox();
    const field = el.getBoundingClientRect();
    if (!box || !field.height)
      return first ? !text.slice(0, a).includes('\n') : !text.slice(a).includes('\n');
    return first ? box.top - field.top < line() * 0.75 : field.bottom - box.bottom < line() * 0.75;
  };

  return {
    element: el,
    read: () => {
      const now = focused() ? selectionIn(el) : null;
      if (now) sel = now;
      return { text, start: sel[0], end: sel[1] };
    },
    write(next) {
      text = next.text;
      marks = marksOf(text, heading);
      sel = [next.start, next.end];
      draw();
      if (focused()) placeSelection(el, next.start, next.end);
    },
    focus() {
      // Focusing puts the browser's caret at the start, and says so: keep the one asked for.
      const [a, z] = sel;
      el.focus();
      sel = [a, z];
      placeSelection(el, a, z);
      open(sel);
      hooks.selected();
    },
    onFirstLine: () => edgeLine(true),
    onLastLine: () => edgeLine(false),
    destroy() {
      doc.removeEventListener('selectionchange', onSelection);
    },
  };
}
