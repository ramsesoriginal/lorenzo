import { describe, expect, it } from 'vitest';
import { chapterCount, type FolderPart, folderTree } from './folders';
import { fromMarkdown } from './markdown';

const file = (path: string, text = `${path} words.`) => ({
  path,
  doc: fromMarkdown(path.split('/').at(-1) ?? path, text),
});

/** The tree as names, with a `*` on a part that has its own text. */
const shape = (part: FolderPart): unknown =>
  part.parts.length
    ? { [`${part.name}${part.doc ? '*' : ''}`]: part.parts.map(shape) }
    : `${part.name}${part.doc ? '*' : ''}`;

describe('a folder of folders as nested Chapters (ADR 0565)', () => {
  it('makes a Chapter of each folder, in name order with numbers as numbers', () => {
    const tree = folderTree('The Ferry', [
      file('Part 10/a.md'),
      file('Part 2/b.md'),
      file('Part 2/Part 2b/c.md'),
      file('Prologue.md'),
    ]);
    expect(shape(tree)).toEqual({
      'The Ferry': [
        { 'Part 2': ['b*', { 'Part 2b': ['c*'] }] },
        { 'Part 10': ['a*'] },
        'Prologue*',
      ],
    });
    expect(chapterCount(tree)).toBe(7);
  });

  it('gives a folder its own text from a file named like it, or index', () => {
    const tree = folderTree('Book', [
      file('Act One/Act One.md', 'Where it starts.'),
      file('Act One/Dawn.md'),
      file('Act Two/index.md', '---\ntitle: The second act\n---\nThe middle.'),
      file('Act Two/Dusk.md'),
      file('index.md', 'The book’s own words.'),
    ]);
    expect(shape(tree)).toEqual({
      'Book*': [{ 'Act One*': ['Dawn*'] }, { 'The second act*': ['Dusk*'] }],
    });
    expect(tree.doc?.content).toBe('The book’s own words.');
    expect(tree.parts[0]?.doc?.content).toBe('Where it starts.');
    // The Book keeps the folder's name: the import names it.
    expect(tree.name).toBe('Book');
  });

  it('keeps a second folder note as a Chapter of its own', () => {
    const tree = folderTree('Book', [file('Act/Act.md'), file('Act/index.md')]);
    expect(shape(tree)).toEqual({ Book: [{ 'Act*': ['index*'] }] });
  });

  it('lays out files chosen one by one, without folders, as before', () => {
    expect(shape(folderTree('Imported writing', [file('dawn.md'), file('dusk.md')]))).toEqual({
      'Imported writing': ['dawn*', 'dusk*'],
    });
  });
});
