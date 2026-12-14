// @vitest-environment jsdom
import { parse, render } from '@lorenzo/lorenzoscript';
import { expect, test } from 'vitest';
import { prose, words } from './manuscript-count';
import { gatherNotes, marginNotes, notesInPlace } from './read-notes';

/** An article as Read assembles it: a section per text, a heading per part below the work. */
function article(parts: (string | { heading: string })[]) {
  const box = document.createElement('article');
  box.className = 'ls-content';
  for (const [k, part] of parts.entries()) {
    if (typeof part === 'string') {
      const section = document.createElement('section');
      section.id = `element-${k}`;
      section.innerHTML = render(parse(part), { externalImages: false });
      box.append(section);
    } else {
      const heading = document.createElement('h2');
      heading.textContent = part.heading;
      box.append(heading);
    }
  }
  document.body.replaceChildren(box);
  return box;
}

const notesOf = (box: HTMLElement) =>
  [...box.querySelectorAll('.read-notes')].map((notes) => ({
    heading: notes.querySelector('h2, h3')?.textContent,
    items: [...notes.querySelectorAll('li')].map((li) => li.textContent?.replace('↩', '').trim()),
  }));

test('each chapter ends with its notes, numbered through the chapter', () => {
  const box = article([
    'Before the first chapter.[^w]\n\n[^w]: A note of the work.',
    { heading: 'One' },
    'First text.[^a]\n\n[^a]: One a.',
    'Second text.[^b] And again.[^x]\n\n[^b]: One b.\n\n[^x]: One c.',
    { heading: 'Two' },
    'Third text.[^a]\n\n[^a]: Two a.',
  ]);
  const taken = gatherNotes(box);
  expect(notesOf(box)).toEqual([
    { heading: 'Notes', items: ['A note of the work.'] },
    { heading: 'Notes', items: ['One a.', 'One b.', 'One c.'] },
    { heading: 'Notes', items: ['Two a.'] },
  ]);
  expect(box.querySelectorAll('.ls-footnotes')).toHaveLength(0);
  // The references are numbered through the chapter, and each leads to its note and back.
  const refs = [...box.querySelectorAll<HTMLAnchorElement>('sup.ls-fnref a')];
  expect(refs.map((a) => a.textContent)).toEqual(['1', '1', '2', '3', '1']);
  for (const ref of refs) {
    const note = box.querySelector(ref.hash);
    expect(note?.tagName).toBe('LI');
    const back = note?.querySelector<HTMLAnchorElement>('.ls-backref');
    expect(back?.hash).toBe(`#${ref.id}`);
  }
  const ids = [...box.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  // What was taken out of each text, so that its words are still counted with it.
  expect([...taken.values()].map((notes) => notes.length)).toEqual([1, 1, 2, 1]);
  // A chapter's notes come before the next chapter's heading.
  const two = [...box.children].findIndex((node) => node.textContent === 'Two');
  expect(box.children[two - 1]?.className).toBe('read-notes');
});

test('a chapter without notes ends with nothing', () => {
  const box = article([{ heading: 'Plain' }, 'No notes here.']);
  gatherNotes(box);
  expect(box.querySelector('.read-notes')).toBeNull();
});

test('a note number opens the note in place, and closes it again', () => {
  const box = article(['The ford.[^f] The bridge.\n\n[^f]: *Shallow* at dawn.']);
  gatherNotes(box);
  notesInPlace(box);
  const ref = box.querySelector<HTMLAnchorElement>('sup.ls-fnref a') as HTMLAnchorElement;
  ref.click();
  const open = box.querySelector('.read-note-open');
  expect(open?.getAttribute('role')).toBe('note');
  expect(open?.textContent).toBe('Shallow at dawn.');
  expect(open?.querySelector('em')?.textContent).toBe('Shallow');
  expect(open?.querySelector('.ls-backref')).toBeNull();
  expect(ref.getAttribute('aria-expanded')).toBe('true');
  expect(ref.getAttribute('aria-controls')).toBe(open?.id);
  // The note at the end stays where it is.
  expect(box.querySelectorAll('.read-notes li')).toHaveLength(1);
  ref.click();
  expect(box.querySelector('.read-note-open')).toBeNull();
  expect(ref.getAttribute('aria-expanded')).toBe('false');
});

test('a margin copy of each note stands before the block that first cites it', () => {
  const box = article([
    { heading: 'One' },
    'First text.[^a]\n\nAgain the same.[^a] And another.[^b]\n\n[^a]: One a.\n\n[^b]: One b.',
  ]);
  gatherNotes(box);
  marginNotes(box);
  const margins = [...box.querySelectorAll('.read-margin-note')];
  expect(margins.map((m) => m.textContent)).toEqual(['1 One a.', '2 One b.']);
  // Each stands just before the paragraph its reference is in, inside the text's section.
  expect(margins[0]?.nextElementSibling?.textContent).toContain('First text.');
  expect(margins[1]?.nextElementSibling?.textContent).toContain('Again the same.');
  expect(margins[0]?.parentElement?.tagName).toBe('SECTION');
});

test('an in-world document keeps its notes at its foot, numbered as in the chapter', () => {
  const box = article([
    { heading: 'One' },
    'Before.[^a]\n\n{{.in-world\nDear sir.[^b]\n}}\n\nAfter.[^c]\n\n[^a]: One a.\n\n[^b]: The letter’s note.\n\n[^c]: One c.',
  ]);
  gatherNotes(box);
  marginNotes(box);
  expect(notesOf(box)).toEqual([{ heading: 'Notes', items: ['One a.', 'One c.'] }]);
  const held = box.querySelector('.in-world ol.in-world-notes');
  expect(held?.textContent?.replace('↩', '').trim()).toBe('The letter’s note.');
  expect(held?.querySelector<HTMLLIElement>('li')?.value).toBe(2);
  expect(box.querySelector('.in-world a[aria-label="Note 2"]')).not.toBeNull();
  // No margin copy of a note the document holds.
  expect([...box.querySelectorAll('.read-margin-note')].map((m) => m.textContent)).toEqual([
    '1 One a.',
    '3 One c.',
  ]);
});

test('the margin copies of notes are not counted again with the text', () => {
  const box = article([{ heading: 'One' }, 'Road words here.[^a]\n\n[^a]: Two words.']);
  const taken = gatherNotes(box);
  const part = box.querySelector('section') as HTMLElement;
  const before = words(prose(part));
  marginNotes(box);
  expect(words(prose(part))).toBe(before);
  expect(taken.get(part)?.map((note) => words(prose(note)))).toEqual([2]);
});

test('an in-world document’s notes are counted once, with its text', () => {
  const box = article([{ heading: 'One' }, '{{.in-world\nDear sir.[^b]\n}}\n\n[^b]: Two words.']);
  const taken = gatherNotes(box);
  const part = box.querySelector('section') as HTMLElement;
  expect(taken.get(part)).toEqual([]);
  expect(words(prose(part))).toBe(4);
});

test("on the Newspaper's page, each piece ends with its own notes, with ids of its own", () => {
  // The grid holds the pieces; each is gathered on its own, under the key it is given.
  const box = article(['Above the grid.']);
  const grid = document.createElement('div');
  grid.className = 'np';
  box.append(grid);
  for (const [k, words] of ['Fire.[^a]\n\n[^a]: Mill.', 'Rain.[^a]\n\n[^a]: Ford.'].entries()) {
    const piece = document.createElement('section');
    piece.className = 'piece';
    const heading = document.createElement('h2');
    heading.textContent = `Piece ${k}`;
    const text = document.createElement('section');
    text.innerHTML = render(parse(words), { externalImages: false });
    piece.append(heading, text);
    grid.append(piece);
  }
  gatherNotes(box);
  for (const [n, piece] of [...grid.children].entries())
    gatherNotes(piece as HTMLElement, `p${n}-`);
  expect(notesOf(box)).toEqual([
    { heading: 'Notes', items: ['Mill.'] },
    { heading: 'Notes', items: ['Ford.'] },
  ]);
  // Each piece's notes are at its own end, under a smaller heading.
  for (const piece of grid.children) {
    expect(piece.lastElementChild?.className).toBe('read-notes');
    expect(piece.lastElementChild?.querySelector('h3')).not.toBeNull();
  }
  const ids = [...box.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const ref of box.querySelectorAll<HTMLAnchorElement>('sup.ls-fnref a'))
    expect(box.querySelector(ref.hash)?.tagName).toBe('LI');
});
