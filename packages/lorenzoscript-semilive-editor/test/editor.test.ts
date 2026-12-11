// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createEditor } from '../src';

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
const field = () => document.querySelector<HTMLTextAreaElement>('textarea.ls-semilive-field');
const key = (target: Element, k: string, more: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }),
  );

it('shows every block formatted and none as a text area until one is opened', async () => {
  textarea.value = '# Title\n\nSome *words*.\n\n- a\n- b';
  const editor = createEditor({ textarea });
  await flush();
  expect(blocks()).toHaveLength(3);
  expect(field()).toBeNull();
  expect(blocks()[0]?.querySelector('h1')?.textContent).toBe('Title');
  expect(blocks()[1]?.querySelector('em')?.textContent).toBe('words');
  expect(textarea.hidden).toBe(true);
  editor.destroy();
  expect(textarea.hidden).toBe(false);
  expect(document.querySelector('.ls-semilive')).toBeNull();
});

it('opens a block with Enter, edits its source, and keeps the whole text in the original', async () => {
  textarea.value = 'One.\n\nTwo.';
  createEditor({ textarea });
  await flush();
  key(blocks()[1] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  expect(open.value).toBe('Two.');
  open.value = 'Two, longer.';
  open.dispatchEvent(new Event('input', { bubbles: true }));
  expect(textarea.value).toBe('One.\n\nTwo, longer.');
});

it('moves between blocks with the arrows, at the edge of the text', async () => {
  textarea.value = 'One.\n\nTwo.';
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const first = field() as HTMLTextAreaElement;
  first.setSelectionRange(first.value.length, first.value.length);
  key(first, 'ArrowDown');
  expect(field()?.value).toBe('Two.');
  const second = field() as HTMLTextAreaElement;
  second.setSelectionRange(0, 0);
  key(second, 'ArrowUp');
  expect(field()?.value).toBe('One.');
});

it('starts a new paragraph with Enter at the end, and a new line with Shift+Enter', async () => {
  textarea.value = 'One.';
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const first = field() as HTMLTextAreaElement;
  first.setSelectionRange(4, 4);
  key(first, 'Enter', { shiftKey: true });
  expect(textarea.value).toBe('One.\n');
  (field() as HTMLTextAreaElement).setSelectionRange(5, 5);
  key(field() as HTMLTextAreaElement, 'Enter');
  expect(textarea.value).toBe('One.\n\n\n');
  const fresh = field() as HTMLTextAreaElement;
  expect(fresh.value).toBe('');
  fresh.value = 'Next.';
  fresh.dispatchEvent(new Event('input', { bubbles: true }));
  expect(textarea.value).toBe('One.\n\n\nNext.');
});

it('continues a list with Enter, the editor keys being the source editor’s', async () => {
  textarea.value = '- a';
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  open.setSelectionRange(3, 3);
  key(open, 'Enter');
  expect(textarea.value).toBe('- a\n- ');
});

it('undoes across paragraphs', async () => {
  textarea.value = 'One.\n\nTwo.';
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  open.value = 'One, changed.';
  open.dispatchEvent(new Event('input', { bubbles: true }));
  key(open, 'ArrowDown');
  key(open, 'z', { ctrlKey: true });
  expect(textarea.value).toBe('One.\n\nTwo.');
});

it('opens an empty text as one block to type into', async () => {
  createEditor({ textarea });
  await flush();
  expect(field()).not.toBeNull();
});

it('applies an action to the open block, opening one when none is', async () => {
  const { blockKind } = await import('@lorenzo/lorenzoscript-editor');
  textarea.value = 'One.\n\nTwo.';
  const editor = createEditor({ textarea });
  await flush();
  key(blocks()[1] as HTMLElement, 'Enter');
  editor.apply(blockKind('quote'));
  expect(textarea.value).toBe('One.\n\n> Two.');
});

it('puts the focus back in the open block, its caret where it was', async () => {
  textarea.value = 'One.\n\nTwo.';
  const editor = createEditor({ textarea });
  await flush();
  key(blocks()[1] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  open.setSelectionRange(1, 2);
  (document.activeElement as HTMLElement).blur();
  editor.focus();
  expect(document.activeElement).toBe(open);
  expect([open.selectionStart, open.selectionEnd]).toEqual([1, 2]);
});

it('puts the caret at a source offset, in the block that holds it, after the text was set', async () => {
  textarea.value = 'One.\n\nTwo.';
  const editor = createEditor({ textarea });
  await flush();
  textarea.value = 'One.\n\nTwo, again.';
  editor.select(11);
  const open = field() as HTMLTextAreaElement;
  expect(document.activeElement).toBe(open);
  expect(open.value).toBe('Two, again.');
  expect(open.selectionStart).toBe(5);
  // Between the blocks: the end of the one before.
  editor.select(5);
  expect((field() as HTMLTextAreaElement).value).toBe('One.');
});

it('selects from a source offset to another in the same block, and reports it to the text area', async () => {
  textarea.value = 'One.\n\nThen Mira came.';
  const editor = createEditor({ textarea });
  await flush();
  editor.select(11, 15);
  const open = field() as HTMLTextAreaElement;
  expect([open.selectionStart, open.selectionEnd]).toEqual([5, 9]);
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([11, 15]);
  // An end past the block is left out: the caret only.
  editor.select(0, 12);
  const first = field() as HTMLTextAreaElement;
  expect([first.selectionStart, first.selectionEnd]).toEqual([0, 0]);
});

it('moves a block past its neighbour, footnote definitions aside, and says when it cannot', async () => {
  textarea.value = 'One.[^1]\n\n[^1]: A note.\n\nTwo.\n\nThree.';
  const editor = createEditor({ textarea });
  await flush();
  expect(editor.moveBlock(0, -1)).toBe(false);
  expect(editor.moveBlock(0, 1)).toBe(true);
  expect(textarea.value).toBe('Two.\n\n[^1]: A note.\n\nOne.[^1]\n\nThree.');
  await flush();
  expect(document.activeElement?.textContent).toContain('One.');
  const last = blocks().at(-1) as HTMLElement;
  key(last, 'ArrowUp', { altKey: true });
  expect(textarea.value).toBe('Two.\n\n[^1]: A note.\n\nThree.\n\nOne.[^1]');
  editor.destroy();
});

it('lets Alt and an arrow go on at the first block, for whatever holds the editor', async () => {
  textarea.value = 'One.\n\nTwo.';
  createEditor({ textarea });
  await flush();
  let outer = 0;
  document.body.addEventListener('keydown', () => outer++);
  key(blocks()[0] as HTMLElement, 'ArrowUp', { altKey: true });
  expect(outer).toBe(1);
  expect(textarea.value).toBe('One.\n\nTwo.');
});

it('opens a styled block on its inside, keeps its two lines, and labels it', async () => {
  textarea.value = 'One.\n\n{{.epigraph\nAll things pass.\n}}\n\nThree.';
  createEditor({ textarea, styles: { epigraph: 'Epigraph' } });
  await flush();
  expect(blocks().map((b) => b.dataset.style)).toEqual([undefined, 'Epigraph', undefined]);
  key(blocks()[1] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  expect(open.value).toBe('All things pass.');
  expect(blocks()[1]?.dataset.style).toBe('Epigraph');
  open.value = 'All things pass, in time.';
  open.dispatchEvent(new Event('input', { bubbles: true }));
  expect(textarea.value).toBe('One.\n\n{{.epigraph\nAll things pass, in time.\n}}\n\nThree.');
  // The caret the page reads is in the whole text.
  open.setSelectionRange(3, 3);
  open.dispatchEvent(new Event('keyup'));
  expect(textarea.selectionStart).toBe('One.\n\n{{.epigraph\n'.length + 3);
  // Enter at its end starts a plain paragraph after it, as at the end of a heading.
  open.setSelectionRange(open.value.length, open.value.length);
  key(open, 'Enter');
  const next = field() as HTMLTextAreaElement;
  next.value = 'Two.';
  next.dispatchEvent(new Event('input', { bubbles: true }));
  expect(textarea.value).toBe(
    'One.\n\n{{.epigraph\nAll things pass, in time.\n}}\n\nTwo.\n\nThree.',
  );
});

it('opens a class block that is no style as its source, lines and all', async () => {
  textarea.value = '{{.margin\nAside.\n}}';
  const editor = createEditor({ textarea, styles: { epigraph: 'Epigraph' } });
  await flush();
  expect(blocks()[0]?.dataset.style).toBeUndefined();
  editor.select(0);
  expect(field()?.value).toBe('{{.margin\nAside.\n}}');
});

it('puts a caret on a style’s line at the nearer end of its inside', async () => {
  textarea.value = '{{.notice\nMind the gap.\n}}';
  const editor = createEditor({ textarea, styles: { notice: 'Notice box' } });
  await flush();
  editor.select(2);
  const open = field() as HTMLTextAreaElement;
  expect(open.value).toBe('Mind the gap.');
  expect(open.selectionStart).toBe(0);
});

/** Select from `[a, offset a]` to `[z, offset z]` of the rendered text nodes, as a drag would. */
const selectText = (a: Node, ao: number, z: Node, zo: number) => {
  document.getSelection()?.setBaseAndExtent(a, ao, z, zo);
  document.dispatchEvent(new Event('selectionchange'));
};
const textOf = (el: Element, words: string) => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode())
    if (t.textContent?.includes(words)) return t as Text;
  throw new Error(`no text "${words}"`);
};

it('types over a selection across paragraphs, as one edit of the text (ADR 0554)', async () => {
  textarea.value = 'First paragraph.\n\nSecond one.\n\nThird.';
  const editor = createEditor({ textarea });
  await flush();
  const [one, two] = blocks() as [HTMLElement, HTMLElement];
  selectText(textOf(one, 'First'), 6, textOf(two, 'Second'), 3);
  // The app reads the selection from the original text area.
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([6, 21]);
  key(one, 'X');
  expect(textarea.value).toBe('First Xond one.\n\nThird.');
  // Writing goes on where the typing was.
  expect(field()?.value).toBe('First Xond one.');
  expect(field()?.selectionStart).toBe(7);
  // One undo takes it back.
  key(field() as HTMLTextAreaElement, 'z', { ctrlKey: true });
  expect(textarea.value).toBe('First paragraph.\n\nSecond one.\n\nThird.');
  editor.destroy();
});

it('deletes whole paragraphs selected, leaving one blank line between what is left', async () => {
  textarea.value = 'One.\n\nTwo.\n\nThree.\n\nFour.';
  createEditor({ textarea });
  await flush();
  const [, two, three] = blocks() as HTMLElement[];
  selectText(textOf(two as HTMLElement, 'Two'), 0, textOf(three as HTMLElement, 'Three'), 6);
  key(two as HTMLElement, 'Backspace');
  expect(textarea.value).toBe('One.\n\nFour.');
  expect(field()?.value).toBe('Four.');
});

it('splits with Enter and takes a replacement over a selection across paragraphs', async () => {
  textarea.value = 'Alpha beta.\n\nGamma delta.';
  const editor = createEditor({ textarea });
  await flush();
  const [one, two] = blocks() as [HTMLElement, HTMLElement];
  selectText(textOf(one, 'Alpha'), 6, textOf(two, 'Gamma'), 6);
  key(two, 'Enter');
  expect(textarea.value).toBe('Alpha \n\ndelta.');
  editor.refresh();
  await flush();
  const [a, b] = blocks() as [HTMLElement, HTMLElement];
  selectText(textOf(a, 'Alpha'), 0, textOf(b, 'delta'), 5);
  editor.replaceSelection('Omega');
  expect(textarea.value).toBe('Omega.');
});

it('maps a selection in formatted text to its source, markup and all', async () => {
  textarea.value = 'A **bold** word.\n\nNext.';
  createEditor({ textarea });
  await flush();
  const [one] = blocks() as [HTMLElement];
  selectText(textOf(one, 'A '), 2, textOf(one, ' word'), 2);
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([2, 12]);
  key(one, 'X');
  expect(textarea.value).toBe('A Xord.\n\nNext.');
});

it('leaves a selection in the open block to the open block', async () => {
  textarea.value = 'One.\n\nTwo.';
  createEditor({ textarea });
  await flush();
  key(blocks()[0] as HTMLElement, 'Enter');
  const open = field() as HTMLTextAreaElement;
  open.focus();
  open.setSelectionRange(0, 2);
  document.dispatchEvent(new Event('selectionchange'));
  // Nothing here takes the key: the open block's text area types it.
  expect(key(open, 'X')).toBe(true);
  expect(textarea.value).toBe('One.\n\nTwo.');
});
