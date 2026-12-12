import { describe, expect, it } from 'vitest';
import { bylineWords, namesWords } from './byline-words';

describe('bylines (ADR 0564)', () => {
  it('reads one, two or several names as a sentence does', () => {
    expect(namesWords([])).toBe('');
    expect(namesWords(['Orlea Vint'])).toBe('Orlea Vint');
    expect(namesWords(['Orlea Vint', 'Tam Reed'])).toBe('Orlea Vint and Tam Reed');
    expect(namesWords(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('says "by" before them, and nothing when there are none', () => {
    expect(bylineWords([])).toBe('');
    expect(bylineWords([{ entity_id: 'x', name: 'Orlea Vint' }, { name: 'The Editor' }])).toBe(
      'by Orlea Vint and The Editor',
    );
  });
});
