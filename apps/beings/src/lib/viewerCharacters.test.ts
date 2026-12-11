import { describe, expect, it } from 'vitest';
import { charactersOf, showsReadSection } from './viewerCharacters';

describe('charactersOf', () => {
  it('lists each character of the seats once', () => {
    expect(
      charactersOf([
        { characters: [{ entity_id: 'a', name: 'Ashfang' }] },
        {
          characters: [
            { entity_id: 'b', name: 'Brisk' },
            { entity_id: 'a', name: 'Ashfang' },
          ],
        },
      ]),
    ).toEqual([
      { entityId: 'a', name: 'Ashfang' },
      { entityId: 'b', name: 'Brisk' },
    ]);
  });

  it('is empty for a viewer with no seats', () => {
    expect(charactersOf([])).toEqual([]);
  });
});

describe('showsReadSection', () => {
  it('shows for a note with a kind, or a viewer who plays someone', () => {
    expect(showsReadSection('rumour', [])).toBe(true);
    expect(showsReadSection(null, [{ entityId: 'a', name: 'Ashfang' }])).toBe(true);
  });

  it('shows nothing on a plain note to someone who plays no one', () => {
    expect(showsReadSection(null, [])).toBe(false);
    expect(showsReadSection(undefined, [])).toBe(false);
    expect(showsReadSection('', [])).toBe(false);
  });
});
