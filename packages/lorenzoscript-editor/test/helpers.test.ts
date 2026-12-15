// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { createEditor } from '../src';

const paste = (textarea: HTMLTextAreaElement, html: string, text = '') => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => (type === 'text/html' ? html : text) },
  });
  textarea.dispatchEvent(event);
  return event;
};

test('pasting HTML becomes LorenzoScript only when asked for', () => {
  document.body.innerHTML = '<textarea id="a"></textarea><textarea id="b"></textarea>';
  const a = document.querySelector('#a') as HTMLTextAreaElement;
  const b = document.querySelector('#b') as HTMLTextAreaElement;
  createEditor({ textarea: a, pasteFromWord: true });
  createEditor({ textarea: b });
  expect(paste(a, '<p>Some <b>bold</b> words</p>').defaultPrevented).toBe(true);
  expect(a.value).toBe('Some **bold** words');
  expect(paste(b, '<p>Some <b>bold</b> words</p>').defaultPrevented).toBe(false);
  expect(b.value).toBe('');
});

test('find and replace opens with Ctrl+H and replaces all', () => {
  document.body.innerHTML = '<textarea id="t">ash and ash</textarea>';
  const t = document.querySelector('#t') as HTMLTextAreaElement;
  createEditor({ textarea: t, findReplace: true });
  const bar = document.querySelector<HTMLElement>('.ls-find') as HTMLElement;
  expect(bar.hidden).toBe(true);
  t.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true, cancelable: true }),
  );
  expect(bar.hidden).toBe(false);
  const [find, replace] = bar.querySelectorAll('input');
  (find as HTMLInputElement).value = 'ash';
  find?.dispatchEvent(new Event('input'));
  expect(bar.querySelector('[role=status]')?.textContent).toBe('2 matches');
  (replace as HTMLInputElement).value = 'ember';
  [...bar.querySelectorAll('button')].find((b) => b.textContent === 'Replace all')?.click();
  expect(t.value).toBe('ember and ember');
});

test('[[ offers names, and Enter writes the chosen one', async () => {
  document.body.innerHTML = '<textarea id="t"></textarea>';
  const t = document.querySelector('#t') as HTMLTextAreaElement;
  createEditor({
    textarea: t,
    completeNames: async (q) =>
      ['Ashfang', 'Ashes'].filter((n) => n.toLowerCase().startsWith(q.toLowerCase())),
  });
  t.value = 'See [[As';
  t.setSelectionRange(8, 8);
  t.dispatchEvent(new Event('input'));
  await new Promise((r) => setTimeout(r, 250));
  const list = document.querySelector('.ls-complete') as HTMLElement;
  expect(list.hidden).toBe(false);
  expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
    'Ashfang',
    'Ashes',
  ]);
  t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(t.value).toBe('See [[Ashfang]]');
  expect(list.hidden).toBe(true);
});

test('a completion with a label shows the label and writes what it inserts', async () => {
  document.body.innerHTML = '<textarea id="t"></textarea>';
  const t = document.querySelector('#t') as HTMLTextAreaElement;
  createEditor({
    textarea: t,
    completeNames: async (q) =>
      q.startsWith('#')
        ? [{ label: '14 · The archive', insert: '#0b5e2f3a-6c1d-4e8f-9a7b-2c4d6e8f0a1b' }]
        : [],
  });
  t.value = 'See Chapter [[#';
  t.setSelectionRange(15, 15);
  t.dispatchEvent(new Event('input'));
  await new Promise((r) => setTimeout(r, 250));
  const list = document.querySelector('.ls-complete') as HTMLElement;
  expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
    '14 · The archive',
  ]);
  t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(t.value).toBe('See Chapter [[#0b5e2f3a-6c1d-4e8f-9a7b-2c4d6e8f0a1b]]');
});

test('apply runs an action on the text and its selection', async () => {
  const { blockKind } = await import('../src');
  document.body.innerHTML = '<textarea id="t">A title\n\nText.</textarea>';
  const t = document.querySelector('#t') as HTMLTextAreaElement;
  const editor = createEditor({ textarea: t });
  t.setSelectionRange(2, 2);
  editor.apply(blockKind(2));
  expect(t.value).toBe('## A title\n\nText.');
  expect([t.selectionStart, t.selectionEnd]).toEqual([5, 5]);
});

test('select puts the focus in the text with those characters selected', () => {
  document.body.innerHTML = '<textarea id="t">One two three</textarea>';
  const t = document.querySelector('#t') as HTMLTextAreaElement;
  const editor = createEditor({ textarea: t });
  editor.select(4, 7);
  expect(document.activeElement).toBe(t);
  expect([t.selectionStart, t.selectionEnd]).toEqual([4, 7]);
  editor.select(3);
  expect([t.selectionStart, t.selectionEnd]).toEqual([3, 3]);
});
