// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  actions,
  claim,
  createDom,
  el,
  field,
  say,
  select,
  statusLine,
  submit,
} from '../src';

const dom = createDom('/branding');

describe('the builders', () => {
  it('makes an element with its text and class', () => {
    const node = el('p', 'Hello', 'status-text');
    expect([node.tagName, node.textContent, node.className]).toEqual(['P', 'Hello', 'status-text']);
  });

  it('wraps a text input in its label, and puts a checkbox before its words', () => {
    const text = field('Name', 'Ada');
    expect(text.label.firstElementChild?.textContent).toBe('Name');
    expect(text.input.value).toBe('Ada');
    const check = field('Shared', '', 'checkbox');
    expect(check.label.className).toBe('check');
    expect(check.label.firstElementChild).toBe(check.input);
  });

  it('falls back to the first option when the value is not one', () => {
    const picked = select(
      'Kind',
      [
        ['a', 'A'],
        ['b', 'B'],
      ],
      'zzz',
    );
    expect(picked.input.value).toBe('a');
    expect(
      select(
        'Kind',
        [
          ['a', 'A'],
          ['b', 'B'],
        ],
        'b',
      ).input.value,
    ).toBe('b');
  });

  it('says a status as an alert when it failed, and clears it', () => {
    const line = statusLine();
    say(line, 'Saved');
    expect([line.getAttribute('role'), line.classList.contains('error-text')]).toEqual([
      'status',
      false,
    ]);
    say(line, 'No', true);
    expect([line.getAttribute('role'), line.classList.contains('error-text')]).toEqual([
      'alert',
      true,
    ]);
  });

  it('makes a submit button and a row of actions', () => {
    const save = submit('Save');
    expect([save.type, save.className]).toEqual(['submit', 'btn btn-primary']);
    expect(actions(save).className).toBe('row');
  });

  it('lets the first caller claim a host and nobody else', () => {
    const host = document.createElement('div');
    expect([claim(host), claim(host)]).toEqual([true, false]);
  });
});

describe('the builders that draw an icon', () => {
  it("points an icon at the app's branding folder", () => {
    const use = dom.icon('next').querySelector('use');
    expect(use?.getAttribute('href')).toBe('/branding/icons.svg#icon-next');
  });

  it('runs a button once at a time and writes a failure under it', async () => {
    const failing = vi.fn(async () => {
      throw new Error('Nope');
    });
    const host = document.createElement('div');
    const node = dom.button('Go', failing);
    host.append(node);
    node.click();
    expect(node.disabled).toBe(true);
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe('Nope'));
    expect(node.disabled).toBe(false);
    node.click();
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(0);
    await vi.waitFor(() => expect(failing).toHaveBeenCalledTimes(2));
  });

  it('builds a panel and a card with a body to fill', () => {
    const panel = dom.panel('Details', 'three');
    expect(panel.root.querySelector('.panel-title')?.textContent).toBe('Details');
    expect(panel.root.contains(panel.body)).toBe(true);
  });

  it('draws a failed page as an alert', () => {
    expect(dom.errorPage(new Error('Offline')).getAttribute('role')).toBe('alert');
  });

  it('shows a skeleton while loading, announced and named, never a spinner', () => {
    const host = dom.loading('Opening maps');
    expect(host.getAttribute('role')).toBe('status');
    expect(host.getAttribute('aria-label')).toBe('Opening maps');
    expect(host.querySelectorAll('.skeleton').length).toBeGreaterThan(0);
    expect(host.querySelector('.spinner')).toBeNull();
  });

  it('says a failed read in its own words, with Try again as the one next step', () => {
    const retry = vi.fn();
    const state = dom.errorNotice(new Error('Offline'), { noun: 'the maps', retry });
    expect(state.getAttribute('role')).toBe('alert');
    expect(state.textContent).toContain('Couldn’t load the maps');
    expect(state.textContent).toContain('Offline');
    state.querySelector('button')?.click();
    expect(retry).toHaveBeenCalledOnce();
    expect(dom.errorNotice(new Error('x')).querySelector('button')).toBeNull();
  });

  it('draws an empty region with its words and no mascot, small when asked', () => {
    const run = vi.fn();
    const state = dom.emptyRegion({
      title: 'No scenes yet',
      text: 'None are recorded.',
      compact: true,
      action: { label: 'Add one', run },
    });
    expect(state.className).toContain('state-block-compact');
    expect(state.textContent).toContain('No scenes yet');
    expect(state.querySelector('img')).toBeNull();
    state.querySelector('button')?.click();
    expect(run).toHaveBeenCalledOnce();
  });

  it('gives a failed page Try again when the page can read again', () => {
    const retry = vi.fn();
    dom.errorPage(new Error('Down'), retry).querySelector('button')?.click();
    expect(retry).toHaveBeenCalledOnce();
    expect(dom.errorPage(new Error('Down')).querySelector('button')).toBeNull();
  });
});
