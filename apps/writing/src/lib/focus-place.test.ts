// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describeFocus, find, keepFocus, restore } from './focus-place';

const page = () => {
  document.body.innerHTML = `
    <main>
      <h1 data-page-title tabindex="-1">Salt Road</h1>
      <div data-payload="a"><textarea>First text.</textarea></div>
      <div data-payload="b"><textarea>Second text.</textarea></div>
      <div data-payload="c"><textarea>Third text.</textarea></div>
      <nav><div data-row="r1" tabindex="0">One</div><div data-row="r2" tabindex="-1">Two</div></nav>
      <button data-fk="more">More</button>
      <button>Unkeyed</button>
    </main>`;
  return document.querySelector('main') as HTMLElement;
};
const text = (id: string) =>
  document.querySelector(`[data-payload="${id}"] textarea`) as HTMLTextAreaElement;

beforeEach(() => {
  page();
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('a focus place', () => {
  it('describes a text block with its selection, a row, a keyed control and the title', () => {
    text('b').setSelectionRange(2, 5);
    expect(describeFocus(text('b'))).toMatchObject({
      kind: 'text',
      payload: 'b',
      start: 2,
      end: 5,
    });
    expect(describeFocus(text('b'))?.near?.slice(0, 2)).toEqual(['c', 'a']);
    expect(describeFocus(document.querySelector('[data-row="r2"]'))).toMatchObject({
      kind: 'row',
      entry: 'r2',
    });
    expect(describeFocus(document.querySelector('[data-fk="more"]'))).toEqual({
      kind: 'key',
      key: 'more',
    });
    expect(describeFocus(document.querySelector('h1'))).toEqual({ kind: 'title' });
    expect(describeFocus(document.querySelector('button:not([data-fk])'))).toBeNull();
  });

  it('is found again in a redrawn page, with the selection it had', () => {
    text('b').setSelectionRange(3, 3);
    const place = describeFocus(text('b'));
    if (!place) throw new Error('no place');
    const root = page();
    expect(find(root, place)).toBe(text('b'));
    expect(restore(root, place)).toBe(true);
    expect(document.activeElement).toBe(text('b'));
    expect([text('b').selectionStart, text('b').selectionEnd]).toEqual([3, 3]);
  });

  it('goes to the nearest neighbour when its place is gone, then to the title', () => {
    const place = describeFocus(text('b'));
    if (!place) throw new Error('no place');
    document.querySelector('[data-payload="b"]')?.remove();
    const root = document.querySelector('main') as HTMLElement;
    expect(restore(root, place)).toBe(true);
    expect(document.activeElement).toBe(text('c'));
    for (const id of ['a', 'c']) document.querySelector(`[data-payload="${id}"]`)?.remove();
    restore(root, place);
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('clamps a selection to the text it finds', () => {
    const root = document.querySelector('main') as HTMLElement;
    restore(root, { kind: 'text', payload: 'a', start: 500, end: 900 });
    expect(text('a').selectionStart).toBe('First text.'.length);
  });
});

describe('the safety net', () => {
  it('puts focus back when a redraw drops it to the body', async () => {
    const root = document.querySelector('main') as HTMLElement;
    const keeper = keepFocus(root);
    text('c').focus();
    text('c').setSelectionRange(1, 1);
    document.dispatchEvent(new Event('selectionchange'));
    // A redraw replaces the block that had focus.
    const block = document.querySelector('[data-payload="c"]') as HTMLElement;
    block.replaceWith(block.cloneNode(true));
    (document.activeElement as HTMLElement | null)?.blur();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(text('c'));
    keeper.stop();
  });

  it('lets an action put focus in its result, and never moves focus while it runs', async () => {
    const root = document.querySelector('main') as HTMLElement;
    const keeper = keepFocus(root);
    text('a').focus();
    let during: Element | null = null;
    await keeper.around(
      async () => {
        (document.activeElement as HTMLElement | null)?.blur();
        await new Promise((resolve) => setTimeout(resolve, 0));
        during = document.activeElement;
      },
      { kind: 'row', entry: 'r2' },
    );
    expect(during).toBe(document.body);
    expect(document.activeElement).toBe(document.querySelector('[data-row="r2"]'));
    expect(keeper.current()).toMatchObject({ kind: 'row', entry: 'r2' });
    keeper.stop();
  });
});
