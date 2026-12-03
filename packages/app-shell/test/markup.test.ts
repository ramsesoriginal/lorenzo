// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cloneTemplate, fromTemplate, requiredIn, say } from '../src/markup';

function page() {
  document.body.innerHTML =
    '<div id="root"><p data-hook>Hello</p><template data-t><b class="x">Bold</b></template></div>';
  return document.getElementById('root') as HTMLElement;
}

describe('finding the parts of a component', () => {
  it('names whose markup is missing a hook', () => {
    const root = page();
    expect(requiredIn('Catalog')(root, '[data-hook]').textContent).toBe('Hello');
    expect(() => requiredIn('Catalog')(root, '[data-gone]')).toThrow(
      'Catalog is missing [data-gone].',
    );
  });

  it('copies a template, whole or by selector', () => {
    const root = page();
    expect(fromTemplate(root, '[data-t]').firstElementChild?.className).toBe('x');
    const template = root.querySelector<HTMLTemplateElement>('[data-t]') as HTMLTemplateElement;
    expect(cloneTemplate(template, '.x').textContent).toBe('Bold');
    expect(() => cloneTemplate(template, '.none')).toThrow('A template has no .none.');
  });
});

describe('say', () => {
  it('shows a status line only while it has something to say', () => {
    const line = document.createElement('p');
    say(line, 'Saved');
    expect([line.hidden, line.classList.contains('error-text')]).toEqual([false, false]);
    say(line, 'No', true);
    expect(line.classList.contains('error-text')).toBe(true);
    say(line, '');
    expect(line.hidden).toBe(true);
  });
});
