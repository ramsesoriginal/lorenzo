// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createEditor } from '../src';
import { placeSelection, selectionIn } from '../src/field';

// jsdom has `beforeinput` but not `getTargetRanges`, which the formatted field needs; a browser
// without it gets the text area, as the tests in editor.test.ts do.
beforeAll(() => {
  Object.defineProperty(InputEvent.prototype, 'getTargetRanges', {
    configurable: true,
    value: () => [],
  });
});

let textarea: HTMLTextAreaElement;
beforeEach(() => {
  document.body.innerHTML = '<textarea id="t"></textarea>';
  textarea = document.querySelector('#t') as HTMLTextAreaElement;
});
afterEach(() => {
  document.body.innerHTML = '';
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const blocks = () => [...document.querySelectorAll<HTMLElement>('.ls-block')];
const formatted = () => document.querySelector<HTMLElement>('.ls-semilive-text');
const source = () => document.querySelector<HTMLTextAreaElement>('textarea.ls-semilive-field');
const key = (target: Element, k: string, more: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }),
  );
const select = (el: HTMLElement, a: number, z = a) => {
  placeSelection(el, a, z);
  document.dispatchEvent(new Event('selectionchange'));
};
const input = (el: HTMLElement, inputType: string, data: string | null = null, paste?: string) => {
  const event = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true });
  if (paste !== undefined)
    Object.defineProperty(event, 'dataTransfer', { value: { getData: () => paste } });
  el.dispatchEvent(event);
};
/** The text that shows: the field's text, less the markup CSS hides. */
const shown = (el: HTMLElement) => {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const mk of copy.querySelectorAll('[data-m]:not([data-open]) > .ls-mk')) mk.remove();
  return copy.textContent;
};

async function openFirst(text: string, at?: number) {
  textarea.value = text;
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const el = formatted() as HTMLElement;
  if (at !== undefined) select(el, at);
  return el;
}

describe('the formatted field', () => {
  it('opens a paragraph formatted, every source character in it, the markup hidden', async () => {
    const el = await openFirst('Some **bold** and a [[Name|link]].');
    expect(el.getAttribute('role')).toBe('textbox');
    expect(el.getAttribute('aria-multiline')).toBe('true');
    expect(el.textContent).toBe('Some **bold** and a [[Name|link]].');
    expect(el.querySelector('strong')?.textContent).toBe('**bold**');
    expect(shown(el)).toBe('Some bold and a link.');
    select(el, 33);
    expect(shown(el)).toBe('Some bold and a [[Name|link]].');
  });

  it('shows a mark’s markup while the caret touches it, bounds included', async () => {
    const el = await openFirst('A *word* here.', 0);
    expect(shown(el)).toBe('A word here.');
    select(el, 2);
    expect(shown(el)).toBe('A *word* here.');
    select(el, 8);
    expect(shown(el)).toBe('A *word* here.');
    select(el, 9);
    expect(shown(el)).toBe('A word here.');
  });

  it('applies typing to the source, and the text turns bold as the markup closes', async () => {
    const el = await openFirst('Hello', 5);
    for (const ch of ' **world**') input(el, 'insertText', ch);
    expect(textarea.value).toBe('Hello **world**');
    expect(el.querySelector('strong')?.textContent).toBe('**world**');
    expect(selectionIn(el)).toEqual([15, 15]);
  });

  it('opens a heading formatted, its # markup only at the start', async () => {
    const el = await openFirst('## A *title*\n\nText.', 4);
    expect(el.closest('h2')).not.toBeNull();
    expect(shown(el)).toBe('A title');
    select(el, 3);
    expect(shown(el)).toBe('## A title');
  });

  it('numbers footnote references and hides their markup', async () => {
    const el = await openFirst('One[^a] and two[^b].\n\n[^a]: A.\n\n[^b]: B.', 0);
    expect(
      [...el.querySelectorAll('sup[data-m="footnote"]')].map((n) => n.getAttribute('data-n')),
    ).toEqual(['1', '2']);
    expect(shown(el)).toBe('One and two.');
  });

  it('steps through markup one character at a time with the arrows', async () => {
    const el = await openFirst('a **b** c', 1);
    key(el, 'ArrowRight');
    expect(selectionIn(el)).toEqual([2, 2]);
    expect(shown(el)).toBe('a **b** c');
    key(el, 'ArrowRight');
    key(el, 'ArrowRight');
    expect(selectionIn(el)).toEqual([4, 4]);
  });

  it('splits at Enter and joins again at Backspace', async () => {
    const el = await openFirst('One two.', 4);
    key(el, 'Enter');
    expect(textarea.value).toBe('One \n\ntwo.');
    const second = formatted() as HTMLElement;
    expect(second.textContent).toBe('two.');
    expect(selectionIn(second)).toEqual([0, 0]);
    key(second, 'Backspace');
    expect(textarea.value).toBe('One two.');
    expect(selectionIn(formatted() as HTMLElement)).toEqual([4, 4]);
  });

  it('copies the source, markup and all', async () => {
    const el = await openFirst('A **bold** word', 0);
    select(el, 2, 10);
    const data = new Map<string, string>();
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copy, 'clipboardData', {
      value: { setData: (k: string, v: string) => data.set(k, v) },
    });
    el.dispatchEvent(copy);
    expect(data.get('text/plain')).toBe('**bold**');
  });

  it('opens as a text area with markup shown in the paragraph being written', async () => {
    textarea.value = 'Some *words*.';
    createEditor({ textarea, markup: 'paragraph' });
    await flush();
    key(blocks()[0] as HTMLElement, 'Enter');
    expect(formatted()).toBeNull();
    expect(source()?.value).toBe('Some *words*.');
  });

  it('opens lists, tables and code as their source', async () => {
    textarea.value = '- a\n- b';
    createEditor({ textarea });
    await flush();
    key(blocks()[0] as HTMLElement, 'Enter');
    expect(formatted()).toBeNull();
    expect(source()?.value).toBe('- a\n- b');
  });
});

/**
 * Byte preservation (ADR 0538): the same edits, in the formatted field and in the source text
 * area, leave the stored text the same, byte for byte, and as a plain string edit says.
 */
type Op =
  | { type: string }
  | { at: number; to?: number }
  | { back: number }
  | { forward: number }
  | { paste: string }
  | { wordBack: true }
  | { compose: string }
  | { newline: true };

const CORPUS: { text: string; ops: Op[] }[] = [
  { text: 'Plain words.', ops: [{ at: 5 }, { type: 'more ' }, { back: 2 }, { forward: 1 }] },
  {
    text: 'Some **bold** and *slant*.',
    ops: [{ at: 7 }, { type: 'very ' }, { at: 26 }, { type: ' **new** end' }, { back: 6 }],
  },
  {
    text: 'A [[place/Harbor|harbor]] at dusk.',
    ops: [{ at: 18 }, { type: 'old ' }, { at: 0, to: 2 }, { type: 'The ' }],
  },
  { text: 'Escaped \\*stars\\* stay.', ops: [{ at: 9 }, { type: '*' }, { at: 23 }, { back: 3 }] },
  {
    text: 'Code `a **b**` and $x^2$ math.',
    ops: [{ at: 8 }, { type: 'c' }, { at: 21 }, { type: '+1' }, { wordBack: true }],
  },
  {
    text: 'Notes[^1] here.\n\n[^1]: The note.',
    ops: [{ at: 9 }, { type: ' and' }, { at: 0 }, { paste: 'Pasted\r\nlines ' }],
  },
  { text: 'Emoji 🐉 and more', ops: [{ at: 8 }, { back: 1 }, { type: '🦊' }, { back: 1 }] },
  { text: 'Two lines\nhere.', ops: [{ at: 9 }, { newline: true }, { type: 'x' }, { at: 0 }] },
  {
    text: '# A *heading*\n\nAfter.',
    ops: [{ at: 2 }, { type: 'New ' }, { at: 0, to: 2 }, { type: '## ' }],
  },
  { text: 'Typed with an IME.', ops: [{ at: 6 }, { compose: '日本' }, { type: ' ' }] },
  {
    text: 'Marks *half open',
    ops: [
      { at: 16 },
      { type: '*' },
      { back: 1 },
      { type: '* done' },
      { at: 0, to: 16 },
      { back: 1 },
    ],
  },
];

/** What a plain text area does with each edit, in characters. */
function model(text: string, ops: Op[]): string {
  let s = text;
  let a = s.length;
  let z = a;
  const graphemes = (t: string) => [
    ...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t),
  ];
  const put = (ins: string) => {
    s = s.slice(0, a) + ins + s.slice(z);
    a = z = a + ins.length;
  };
  for (const op of ops) {
    if ('at' in op) [a, z] = [op.at, op.to ?? op.at];
    else if ('type' in op) for (const ch of op.type) put(ch);
    else if ('compose' in op) put(op.compose);
    else if ('paste' in op) put(op.paste.replace(/\r\n?/g, '\n'));
    else if ('newline' in op) put('\n');
    else if ('back' in op)
      for (let k = 0; k < op.back; k++) {
        if (a === z) a = graphemes(s).findLast((g) => g.index < a)?.index ?? 0;
        put('');
      }
    else if ('forward' in op)
      for (let k = 0; k < op.forward; k++) {
        if (a === z) z = graphemes(s).find((g) => g.index > a)?.index ?? s.length;
        put('');
      }
    else if ('wordBack' in op) {
      a -= /\S*\s*$/.exec(s.slice(0, a))?.[0].length || 1;
      put('');
    }
  }
  return s;
}

/** The first block of `text`, the rest after it. */
const firstBlock = (text: string) => text.split('\n\n')[0] as string;

describe('byte preservation', () => {
  it.each(CORPUS)('keeps every byte through the formatted field: $text', async ({ text, ops }) => {
    const block = firstBlock(text);
    const rest = text.slice(block.length);
    const el = await openFirst(text, block.length);
    for (const op of ops) {
      if ('at' in op) select(el, op.at, op.to ?? op.at);
      else if ('type' in op) for (const ch of op.type) input(el, 'insertText', ch);
      else if ('paste' in op) input(el, 'insertFromPaste', null, op.paste);
      else if ('newline' in op) input(el, 'insertLineBreak');
      else if ('back' in op) for (let k = 0; k < op.back; k++) input(el, 'deleteContentBackward');
      else if ('forward' in op)
        for (let k = 0; k < op.forward; k++) input(el, 'deleteContentForward');
      else if ('wordBack' in op) input(el, 'deleteWordBackward');
      else if ('compose' in op) {
        // The browser composes in the DOM; the field takes its text at the end.
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        const [at] = selectionIn(el) ?? [0];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let seen = 0;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const length = (n.textContent ?? '').length;
          if (at <= seen + length) {
            n.textContent =
              (n.textContent ?? '').slice(0, at - seen) +
              op.compose +
              (n.textContent ?? '').slice(at - seen);
            const range = document.createRange();
            range.setStart(n, at - seen + op.compose.length);
            document.getSelection()?.removeAllRanges();
            document.getSelection()?.addRange(range);
            break;
          }
          seen += length;
        }
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      }
    }
    const expected = model(block, ops) + rest;
    expect(textarea.value).toBe(expected);
    expect(formatted()?.textContent).toBe(model(block, ops));
  });

  it.each(CORPUS)('and the source text area agrees: $text', async ({ text, ops }) => {
    const block = firstBlock(text);
    const rest = text.slice(block.length);
    textarea.value = text;
    createEditor({ textarea, markup: 'paragraph' });
    await flush();
    key(blocks()[0] as HTMLElement, 'Enter');
    const field = source() as HTMLTextAreaElement;
    // A text area edits its value itself; the editor carries it into the whole text.
    let done: Op[] = [];
    for (const op of ops) {
      done = [...done, op];
      field.value = model(block, done);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(textarea.value).toBe(model(block, ops) + rest);
  });
});
