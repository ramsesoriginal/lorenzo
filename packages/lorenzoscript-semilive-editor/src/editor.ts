// The semilive editor (ADR 0511): the same options and the same editor object as
// `@lorenzo/lorenzoscript-editor`, with a different surface. Every paragraph, heading, list,
// table and code block is shown formatted. The one clicked or moved into opens: a paragraph or
// heading as the formatted field, with markup only at the caret (ADR 0538), anything else, or
// everything with `markup: 'paragraph'`, as a text area holding its source. The original
// <textarea> stays the one place the text lives.
import { parse, render as renderScript } from '@lorenzo/lorenzoscript';
import {
  ACTIONS,
  type ActionName,
  DEFAULT_TOOLBAR,
  type Editor,
  type EditorOptions,
  keyAction,
  type State,
} from '@lorenzo/lorenzoscript-editor';
import { canFormat, type Field, formattedField } from './field';
import { History } from './history';
import { caretInSource, definitionsFor, type Segment, segmentsOf } from './segments';

export type LiveOptions = EditorOptions & {
  /**
   * Where markup shows in the block being written: only at the caret, in the formatted field
   * (the default), or all of it, in a text area holding the block's source.
   */
  markup?: 'caret' | 'paragraph';
  /**
   * Named styles (ADR 0553), by class: a class block of one of these, `{{.name` … `}}`, opens on
   * the text inside it, its two lines kept out of sight, and carries the style's label.
   */
  styles?: Readonly<Record<string, string>>;
};
type Options = LiveOptions;

/** The formatted editor: an Editor whose blocks can also be moved past each other. */
export type LiveEditor = Editor & {
  /**
   * Move the block shown at `index` past the next block in a direction, footnote definitions
   * aside. False, and nothing changes, when there is none that way: the caller may move more.
   */
  moveBlock(index: number, by: -1 | 1): boolean;
};

const PROSE = new Set(['paragraph', 'heading']);
const HEADING_LEVEL = /^ {0,3}(#{1,6})(?:[ \t]|$)/;

const HISTORY_TITLES = { undo: 'Undo', redo: 'Redo' } as const;

export function createEditor(options: Options): LiveEditor {
  const { textarea, toolbar = DEFAULT_TOOLBAR, markup = 'caret', styles = {} } = options;
  const toHtml = options.render ?? ((source: string) => renderScript(parse(source)));
  const doc = textarea.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    attrs: Record<string, string> = {},
  ) => {
    const node = doc.createElement(tag);
    node.className = className;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };

  const root = make('div', 'card ls-editor ls-semilive', { 'data-layout': 'live' });
  const bar = make('div', 'editor-toolbar', { role: 'toolbar', 'aria-label': 'Formatting' });
  const surface = make('div', 'ls-semilive-blocks ls-content', {
    role: 'group',
    'aria-label': textarea.getAttribute('aria-label') ?? 'Text',
  });
  if (!toolbar.length) {
    bar.removeAttribute('role');
    bar.removeAttribute('aria-label');
  }
  root.append(bar, surface);
  textarea.before(root);
  textarea.hidden = true;
  textarea.classList.add('editor-content');

  const history = new History();
  let source = textarea.value;
  let segments: Segment[] = segmentsOf(source);
  /** The open block, as an index into `segments`, and the field it is written in. */
  let active: { index: number; field: Field } | null = null;
  /** The style a block has, when it is a class block of a named style. */
  const styleOf = (seg: Segment) =>
    seg.wrap && Object.hasOwn(styles, seg.wrap.name) ? seg.wrap : undefined;
  /** What of a block is written when it is open: the inside of a styled block, else all of it. */
  const span = (seg: Segment): { from: number; to: number; type: string } => styleOf(seg) ?? seg;
  /** Whether a block opens as the formatted field: prose, where the browser can run it. */
  const formats = (seg: Segment) =>
    markup === 'caret' && PROSE.has(span(seg).type) && canFormat(doc.defaultView);
  let afterEscape = false;
  let groupTimer: ReturnType<typeof setTimeout> | undefined;
  let grouping = false;
  let snapped: { first: number; last: number } | null = null;

  /** Everything that writes the text goes through here: the original text area, and its events. */
  function write(next: string, event = true) {
    source = next;
    textarea.value = next;
    if (event) {
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  /** Remember the text as it was before a run of typing; a pause ends the run. */
  function remember() {
    if (!grouping) history.push(source);
    grouping = true;
    clearTimeout(groupTimer);
    groupTimer = setTimeout(() => {
      grouping = false;
    }, 600);
  }

  // The buttons.
  const buttons = new Map<string, HTMLButtonElement>();
  for (const tool of toolbar) {
    if (tool === '|') {
      bar.append(make('span', 'divider', { role: 'separator' }));
      continue;
    }
    const spec = tool === 'undo' || tool === 'redo' ? null : ACTIONS[tool as ActionName];
    const title = tool === 'undo' || tool === 'redo' ? HISTORY_TITLES[tool] : (spec?.title ?? '');
    const button = make('button', '', {
      type: 'button',
      title,
      'aria-label': title,
    });
    button.dataset.tool = tool;
    button.innerHTML = tool === 'undo' ? '↶' : tool === 'redo' ? '↷' : (spec?.label ?? '');
    button.addEventListener('click', () => {
      if (tool === 'undo') return step(true);
      if (tool === 'redo') return step(false);
      if (tool === 'entity' && options.reviewEntitySelection && active?.field) {
        const { start, end } = active.field.read();
        if (start !== end) return options.reviewEntitySelection();
      }
      if (!active) addBlockAtEnd();
      if (active) apply(ACTIONS[tool as ActionName].run(active.field.read()));
    });
    buttons.set(tool, button);
    bar.append(button);
  }
  // Keep the focus and the selection in the text area when a button is pressed.
  bar.addEventListener('mousedown', (e) => {
    if ((e.target as Element).closest('button[data-tool]')) e.preventDefault();
  });

  /** Apply a pure action to the open block. */
  function apply(next: State) {
    if (!active) return;
    active.field.write(next);
    changed();
  }

  /** The open block's text changed: carry it into the whole text. */
  function changed() {
    if (!active) return;
    const seg = segments[active.index];
    if (!seg) return;
    const { text } = active.field.read();
    const own = span(seg);
    if (text === source.slice(own.from, own.to)) return syncCaret();
    remember();
    write(source.slice(0, own.from) + text + source.slice(own.to));
    const delta = text.length - (own.to - own.from);
    own.to += delta;
    if (own !== seg) seg.to += delta;
    for (const later of segments.slice(active.index + 1)) shift(later, delta);
    syncCaret();
  }

  /** Move a block, and the inside of a styled one, by `delta` characters. */
  function shift(seg: Segment, delta: number) {
    seg.from += delta;
    seg.to += delta;
    if (seg.wrap) {
      seg.wrap.from += delta;
      seg.wrap.to += delta;
    }
  }

  /** Let the original text area say where the caret is, as the app reading it expects. */
  function syncCaret() {
    if (!active) return;
    const seg = segments[active.index];
    if (!seg) return;
    const { start, end } = active.field.read();
    const { from } = span(seg);
    textarea.setSelectionRange(from + start, from + end);
  }

  const sizeToText = (field: HTMLTextAreaElement) => {
    field.rows = Math.max(1, field.value.split('\n').length);
  };

  /** The open block as a text area holding its source. */
  function sourceField(text: string): Field {
    const field = make('textarea', 'text-input ls-semilive-field', {
      'aria-label': 'Edit this part',
      spellcheck: 'true',
    });
    field.value = text;
    sizeToText(field);
    field.addEventListener('input', () => {
      sizeToText(field);
      changed();
    });
    field.addEventListener('keyup', syncCaret);
    field.addEventListener('click', syncCaret);
    field.addEventListener('keydown', onFieldKey);
    return {
      element: field,
      read: () => ({ text: field.value, start: field.selectionStart, end: field.selectionEnd }),
      write(next) {
        field.value = next.text;
        field.setSelectionRange(next.start, next.end);
        sizeToText(field);
      },
      focus: () => field.focus(),
      onFirstLine: () => !field.value.slice(0, field.selectionStart).includes('\n'),
      onLastLine: () => !field.value.slice(field.selectionEnd).includes('\n'),
      destroy() {},
    };
  }

  /** The open block as the formatted field (ADR 0538). */
  function proseField(text: string, heading: boolean): Field {
    return formattedField(doc, text, heading, {
      changed,
      selected: syncCaret,
      key: onFieldKey,
      command(name) {
        if (name === 'undo' || name === 'redo') return step(name === 'undo');
        if (active) apply(ACTIONS[name].run(active.field.read()));
      },
    });
  }

  // Painting.
  async function paintBlock(host: HTMLElement, seg: Segment) {
    const own = source.slice(seg.from, seg.to);
    const defs = definitionsFor(source, segments, seg);
    const html = await toHtml(defs ? `${own}\n\n${defs}` : own);
    host.innerHTML = html;
  }

  let shown: Field | null = null;
  function paint(focusAt?: number) {
    const nodes: HTMLElement[] = [];
    shown?.destroy();
    shown = null;
    segments.forEach((seg, index) => {
      if (seg.type === 'definition' && index !== active?.index) {
        return; // Definitions show where they are used.
      }
      const style = styleOf(seg);
      const label: Record<string, string> = style
        ? { 'data-style': styles[style.name] ?? style.name }
        : {};
      if (active && active.index === index) {
        const own = span(seg);
        const text = source.slice(own.from, own.to);
        const level = own.type === 'heading' ? HEADING_LEVEL.exec(text)?.[1]?.length : undefined;
        const field = formats(seg) ? proseField(text, !!level) : sourceField(text);
        active.field = field;
        shown = field;
        const holder = make('div', 'ls-block ls-block-open', {
          'data-index': String(index),
          ...label,
        });
        // A heading being written still looks like one.
        if (level && field.element.localName !== 'textarea') {
          const h = make(`h${level}` as 'h1');
          h.append(field.element);
          holder.append(h);
        } else holder.append(field.element);
        nodes.push(holder);
        return;
      }
      const host = make('div', 'ls-block', {
        'data-index': String(index),
        tabindex: '0',
        ...label,
      });
      void paintBlock(host, seg);
      nodes.push(host);
    });
    surface.replaceChildren(...nodes);
    if (active && focusAt !== undefined) {
      const { text } = active.field.read();
      active.field.write({ text, start: focusAt, end: focusAt });
      active.field.focus();
      syncCaret();
    }
    snapped = null;
  }

  function onFieldKey(e: KeyboardEvent) {
    const wasEscaped = afterEscape;
    afterEscape = e.key === 'Escape';
    if (!active) return;
    const { field, index } = active;
    const state = field.read();
    const prose = field.element.localName !== 'textarea';
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const collapsed = state.start === state.end;
    const atStart = collapsed && state.start === 0;
    const atEnd = collapsed && state.end === state.text.length;

    if (e.key === 'Escape') {
      e.preventDefault();
      leave();
      surface.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      step(!e.shiftKey);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      step(false);
      return;
    }
    if (plain && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) {
      if (
        (e.key === 'ArrowUp' && collapsed && field.onFirstLine()) ||
        (e.key === 'ArrowLeft' && atStart)
      ) {
        const previous = nearest(index, -1);
        if (previous !== null) {
          e.preventDefault();
          open(previous, 'end');
        }
      }
      return;
    }
    if (plain && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) {
      if (
        (e.key === 'ArrowDown' && collapsed && field.onLastLine()) ||
        (e.key === 'ArrowRight' && atEnd)
      ) {
        const next = nearest(index, 1);
        if (next !== null) {
          e.preventDefault();
          open(next, 'start');
        }
      }
      return;
    }
    if (e.key === 'Backspace' && plain && !e.shiftKey && state.text === '') {
      const previous = nearest(index, -1);
      e.preventDefault();
      removeOpen();
      if (previous !== null) open(previous > index ? previous - 1 : previous, 'end');
      return;
    }
    // In the formatted field, as in a word processor, Backspace at the start and Delete at the
    // end join the paragraph to its neighbour.
    if (prose && plain && !e.shiftKey && e.key === 'Backspace' && atStart) {
      e.preventDefault();
      join(index, -1);
      return;
    }
    if (prose && plain && !e.shiftKey && e.key === 'Delete' && atEnd) {
      e.preventDefault();
      join(index, 1);
      return;
    }
    if (e.key === 'Enter' && plain && e.shiftKey) {
      // A new line in the same paragraph.
      e.preventDefault();
      apply({
        text: `${state.text.slice(0, state.start)}\n${state.text.slice(state.end)}`,
        start: state.start + 1,
        end: state.start + 1,
      });
      return;
    }
    const result = keyAction(e, state, wasEscaped);
    if (result.handled) {
      e.preventDefault();
      apply(result.state);
      return;
    }
    if (e.key === 'Enter' && plain && !e.shiftKey && !e.isComposing && (atEnd || prose)) {
      // The end of an ordinary paragraph starts a new one; in the formatted field, Enter
      // anywhere splits it there.
      e.preventDefault();
      if (atEnd) newBlockAfter(index);
      else split(index, state.start, state.end);
    }
  }

  /** Split the open block at `[a, z]` of its text, and write on in the second half. */
  function split(index: number, a: number, z: number) {
    const seg = segments[index];
    if (!seg) return;
    remember();
    const { from } = span(seg);
    const at = from + a;
    write(`${source.slice(0, at)}\n\n${source.slice(from + z)}`);
    openAt(at + 2);
  }

  /** Join the open block to the one before (-1) or after (1), when both are prose. */
  function join(index: number, direction: 1 | -1) {
    const other = nearest(index, direction);
    const here = segments[index];
    const there = other === null ? undefined : segments[other];
    if (!here || !there || other === null) return;
    const [first, second] = direction < 0 ? [there, here] : [here, there];
    if (
      !PROSE.has(first.type) ||
      !PROSE.has(second.type) ||
      source.slice(first.to, second.from).trim()
    ) {
      // Into a list, a table or code, or past a definition: just move there.
      if (direction < 0) open(other, 'end');
      return;
    }
    remember();
    const rest = source.slice(second.from, second.to).replace(/^ {0,3}#{1,6}(?:[ \t]+|$)/, '');
    write(source.slice(0, first.to) + rest + source.slice(second.to));
    openAt(first.to);
  }

  /** Read the text again and open the block that holds `at`, with the caret there. */
  function openAt(at: number) {
    active = null;
    segments = segmentsOf(source);
    const index = segments.findIndex((s) => s.type !== 'definition' && s.from <= at && at <= s.to);
    if (index >= 0) open(index, at - span(segments[index] as Segment).from);
    else paint();
  }

  /** The next block that is not a definition, in a direction, or null. */
  function nearest(index: number, step: 1 | -1): number | null {
    for (let i = index + step; i >= 0 && i < segments.length; i += step)
      if (segments[i]?.type !== 'definition') return i;
    return null;
  }

  /** Close the open block: read the whole text again, so the blocks are what the text now says. */
  function leave() {
    active = null;
    segments = segmentsOf(source);
    paint();
  }

  function open(index: number, where: 'start' | 'end' | number) {
    const target = segments[index];
    if (!target) return;
    const from = target.from;
    if (active) {
      // What was typed may have split or joined blocks: read the text again, and find this one.
      active = null;
      segments = segmentsOf(source);
    }
    let found = segments.findIndex(
      (s) => s.from <= from && from <= s.to && s.type !== 'definition',
    );
    if (found < 0) found = Math.min(index, segments.length - 1);
    const seg = segments[found];
    if (!seg) return;
    const own = span(seg);
    const length = own.to - own.from;
    const at =
      where === 'start' ? 0 : where === 'end' ? length : Math.min(length, Math.max(0, where));
    active = { index: found, field: undefined as unknown as Field };
    paint(at);
  }

  function newBlockAfter(index: number) {
    const seg = segments[index];
    if (!seg) return;
    remember();
    write(`${source.slice(0, seg.to)}\n\n${source.slice(seg.to)}`);
    const from = seg.to + 2;
    segments.splice(index + 1, 0, { from, to: from, type: 'paragraph' });
    for (const later of segments.slice(index + 2)) shift(later, 2);
    active = { index: index + 1, field: undefined as unknown as Field };
    paint(0);
  }

  function addBlockAtEnd() {
    if (segments.length) {
      open(segments.length - 1, 'end');
      return;
    }
    segments = [{ from: 0, to: 0, type: 'paragraph' }];
    active = { index: 0, field: undefined as unknown as Field };
    paint(0);
  }

  function removeOpen() {
    if (!active) return;
    const seg = segments[active.index];
    if (!seg) return;
    remember();
    const from = Math.max(0, seg.from - 2);
    write(source.slice(0, from) + source.slice(seg.to));
    active = null;
    segments = segmentsOf(source);
    paint();
  }

  function moveBlock(index: number, by: -1 | 1): boolean {
    if (active) {
      // What was typed may have split or joined blocks: read them again, keeping this one.
      const from = segments[index]?.from;
      segments = segmentsOf(source);
      if (from !== undefined)
        index = segments.findIndex(
          (s) => s.type !== 'definition' && s.from <= from && from <= s.to,
        );
    }
    const own = segments[index];
    const other = nearest(index, by);
    const next = other === null ? undefined : segments[other];
    if (!own || own.type === 'definition' || !next) return false;
    const [first, second] = by < 0 ? [next, own] : [own, next];
    // The caret, from the start of the whole block, which may begin with a style's line.
    const caret =
      active?.index === index ? active.field.read().start + (span(own).from - own.from) : null;
    remember();
    grouping = false;
    const a = source.slice(first.from, first.to);
    const b = source.slice(second.from, second.to);
    write(
      source.slice(0, first.from) +
        b +
        source.slice(first.to, second.from) +
        a +
        source.slice(second.to),
    );
    // Where the moved block now starts: in the first block's place, or after what stood between.
    const start = by < 0 ? first.from : first.from + b.length + (second.from - first.to);
    if (caret !== null) openAt(start + caret);
    else {
      active = null;
      segments = segmentsOf(source);
      paint();
      const moved = segments.findIndex((s) => s.from === start);
      surface.querySelector<HTMLElement>(`[data-index="${moved}"]`)?.focus();
    }
    return true;
  }

  /** Undo or redo across paragraphs. */
  function step(undo: boolean) {
    grouping = false;
    const next = undo ? history.undo(source) : history.redo(source);
    if (next === null) return;
    active = null;
    write(next);
    segments = segmentsOf(source);
    paint();
  }

  // A click on a formatted block opens it, with the caret near where it was clicked.
  const point = (x: number, y: number): { node: Node; offset: number } | null => {
    const d = doc as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number,
      ) => { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const position = d.caretPositionFromPoint?.(x, y);
    if (position) return { node: position.offsetNode, offset: position.offset };
    const range = d.caretRangeFromPoint?.(x, y);
    return range ? { node: range.startContainer, offset: range.startOffset } : null;
  };
  surface.addEventListener('click', (e) => {
    const block = (e.target as Element).closest<HTMLElement>('.ls-block:not(.ls-block-open)');
    if (!block || (e.target as Element).closest('a')) return;
    if (!doc.getSelection()?.isCollapsed) return;
    const index = Number(block.dataset.index);
    const seg = segments[index];
    if (!seg) return;
    const { from, to } = span(seg);
    const own = source.slice(from, to);
    const hit = point(e.clientX, e.clientY);
    const at =
      hit && hit.node.nodeType === 3
        ? caretInSource(own, hit.node.textContent ?? '', hit.offset)
        : own.length;
    open(index, at);
  });
  // Alt and an arrow move the block written in, or the one focused, past its neighbour. At the
  // first or last block the keys go on to whatever holds the editor.
  surface.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const block = (e.target as Element).closest<HTMLElement>('.ls-block');
      if (!block) return;
      if (moveBlock(Number(block.dataset.index), e.key === 'ArrowUp' ? -1 : 1)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  surface.addEventListener('keydown', (e) => {
    const block = (e.target as Element).closest<HTMLElement>('.ls-block:not(.ls-block-open)');
    if (block && e.target === block && (e.key === 'Enter' || e.key === 'F2')) {
      e.preventDefault();
      open(Number(block.dataset.index), 'end');
      return;
    }
    // The open block's field handles its own keys.
    if ((e.target as Element).closest('.ls-block-open')) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      step(!e.shiftKey);
      return;
    }
    // A selection that spans paragraphs snaps to whole paragraphs, and typing over it does nothing.
    if (snapped && (e.key.length === 1 || ['Enter', 'Backspace', 'Delete'].includes(e.key))) {
      if (!(e.ctrlKey || e.metaKey)) e.preventDefault();
    }
  });

  const onSelection = () => {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !selection.anchorNode || !selection.focusNode) {
      if (snapped) clearSnap();
      return;
    }
    const a = (selection.anchorNode as Node).parentElement?.closest<HTMLElement>('.ls-block');
    const b = (selection.focusNode as Node).parentElement?.closest<HTMLElement>('.ls-block');
    if (!a || !b || a === b || !surface.contains(a) || !surface.contains(b)) {
      if (snapped) clearSnap();
      return;
    }
    const first = Math.min(Number(a.dataset.index), Number(b.dataset.index));
    const last = Math.max(Number(a.dataset.index), Number(b.dataset.index));
    snapped = { first, last };
    for (const node of surface.querySelectorAll<HTMLElement>('.ls-block')) {
      const i = Number(node.dataset.index);
      node.toggleAttribute('data-selected', i >= first && i <= last);
    }
  };
  const clearSnap = () => {
    snapped = null;
    for (const node of surface.querySelectorAll('.ls-block[data-selected]'))
      node.removeAttribute('data-selected');
  };
  doc.addEventListener('selectionchange', onSelection);
  surface.addEventListener('copy', (e) => {
    if (!snapped) return;
    const from = segments[snapped.first]?.from;
    const to = segments[snapped.last]?.to;
    if (from === undefined || to === undefined) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', source.slice(from, to));
  });

  // Start: the text as it is. An empty text opens one empty block to type into.
  if (segments.length === 0) {
    segments = [{ from: 0, to: 0, type: 'paragraph' }];
    active = { index: 0, field: undefined as unknown as Field };
    paint();
  } else paint();

  return {
    element: root,
    moveBlock,
    focus() {
      if (active) active.field.focus();
      else addBlockAtEnd();
    },
    select(start, end) {
      // The text may have been set from outside: the caret goes in the block that holds `start`,
      // or at the end of the one before it. An `end` in the same block selects up to it.
      source = textarea.value;
      active = null;
      segments = segmentsOf(source);
      const at = Math.min(start, source.length);
      let index = -1;
      for (const [i, seg] of segments.entries())
        if (seg.type !== 'definition' && seg.from <= at) index = i;
      const whole = segments[index];
      if (!whole) return addBlockAtEnd();
      // In a styled block, a place on one of its two lines is at the nearer end of its inside.
      const seg = span(whole);
      const place = Math.min(Math.max(at, seg.from), seg.to);
      open(index, place - seg.from);
      const opened = active as { field: Field } | null;
      if (end === undefined || end <= place || end > seg.to || !opened) return;
      const { text } = opened.field.read();
      opened.field.write({ text, start: place - seg.from, end: end - seg.from });
      syncCaret();
    },
    apply(action) {
      if (!active) addBlockAtEnd();
      if (active) apply(action(active.field.read()));
    },
    replaceSelection(replacement) {
      if (!active) addBlockAtEnd();
      if (!active) return;
      const { text, start, end } = active.field.read();
      const after = start + replacement.length;
      apply({
        text: text.slice(0, start) + replacement + text.slice(end),
        start: after,
        end: after,
      });
    },
    async refresh() {
      // The text may have been set from outside.
      source = textarea.value;
      active = null;
      segments = segmentsOf(source);
      paint();
    },
    destroy() {
      clearTimeout(groupTimer);
      shown?.destroy();
      doc.removeEventListener('selectionchange', onSelection);
      textarea.classList.remove('editor-content');
      textarea.hidden = false;
      root.before(textarea);
      root.remove();
    },
  };
}
