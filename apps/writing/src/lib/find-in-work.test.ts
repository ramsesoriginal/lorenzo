import { describe, expect, it } from 'vitest';
import { findHits, patternOf, replaceIn, type WorkText } from './find-in-work';

const texts: WorkText[] = [
  { entry: 'c1', payload: 'p1', content: 'Aldric rode out. aldric, again.' },
  {
    entry: 'c2',
    payload: 'p2',
    content: 'He met Aldrics men.[^1]\n\n[^1]: Aldric’s own, a note.',
  },
  { entry: 'c2', payload: 'p3', content: 'An inline ^[about [[Aldric]] here] note. Aldric.' },
];

const where = (hits: ReturnType<typeof findHits>) =>
  hits.map((h) => `${h.payload}@${h.start}${h.footnote ? ' fn' : ''}`);

describe('findHits', () => {
  it('finds every place in every text, in order, footnotes marked', () => {
    expect(where(findHits(texts, 'aldric'))).toEqual([
      'p1@0',
      'p1@17',
      'p2@7',
      'p2@31 fn',
      'p3@20 fn',
      'p3@41',
    ]);
  });

  it('matches case and whole words when asked', () => {
    expect(where(findHits(texts, 'aldric', { matchCase: true }))).toEqual(['p1@17']);
    expect(where(findHits(texts, 'Aldric', { wholeWords: true, matchCase: true }))).toEqual([
      'p1@0',
      'p2@31 fn',
      'p3@20 fn',
      'p3@41',
    ]);
  });

  it('reads a pattern under More options, and says in words when it cannot', () => {
    expect(where(findHits(texts, 'rode|met', { pattern: true }))).toEqual(['p1@7', 'p2@3']);
    expect(() => patternOf('(', { pattern: true })).toThrow('not one the search can read');
    // Without a pattern, its marks are only marks.
    expect(findHits(texts, '(')).toEqual([]);
    expect(findHits(texts, '')).toEqual([]);
  });

  it('gives the words around each place', () => {
    const [hit] = findHits(
      [{ entry: 'e', payload: 'p', content: `${'x '.repeat(40)}Aldric\nrode` }],
      'aldric',
    );
    expect(hit?.before.startsWith('…')).toBe(true);
    expect(hit?.match).toBe('Aldric');
    expect(hit?.after).toBe(' rode');
  });
});

describe('replaceIn', () => {
  it('replaces every place, literally or with a pattern’s groups', () => {
    expect(replaceIn('Aldric and aldric.', 'aldric', 'Aldric Venn')).toBe(
      'Aldric Venn and Aldric Venn.',
    );
    expect(replaceIn('Cost $5.', 'cost', '$1 price')).toBe('$1 price $5.');
    expect(replaceIn('Venn, Aldric.', '(\\w+), (\\w+)', '$2 $1', { pattern: true })).toBe(
      'Aldric Venn.',
    );
    expect(replaceIn('Aldrics men', 'Aldric', 'X', { wholeWords: true })).toBe('Aldrics men');
  });
});
