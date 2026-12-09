import { describe, expect, it } from 'vitest';
import { choiceOf, passagesLine, readersInWords } from './share-words';

const names = new Map([
  ['m', 'Mira'],
  ['j', 'Joss'],
  ['c', 'The Crew'],
  ['a', 'Aldric'],
]);

describe('Share in words', () => {
  it('names nobody beyond GMs and Authors, everyone, or the chosen readers', () => {
    expect(readersInWords({ is_public: false, entity_ids: [], player_ids: [] }, names)).toBe(
      'GMs and Authors only',
    );
    expect(readersInWords({ is_public: true, entity_ids: ['m'], player_ids: [] }, names)).toBe(
      'Everyone in this library',
    );
    expect(readersInWords({ is_public: false, entity_ids: ['m'], player_ids: ['j'] }, names)).toBe(
      'Joss, Mira and the GMs',
    );
  });

  it('shortens a long list and keeps a reader it cannot name', () => {
    expect(
      readersInWords({ is_public: false, entity_ids: ['m', 'c', 'a'], player_ids: ['j'] }, names),
    ).toBe('Aldric, Joss, 2 more and the GMs');
    expect(readersInWords({ is_public: false, entity_ids: ['x'], player_ids: [] }, names)).toBe(
      'someone and the GMs',
    );
  });

  it('chooses the option the readers are, and counts passages only when there are some', () => {
    expect(choiceOf({ is_public: false, entity_ids: [], player_ids: [] })).toBe('staff');
    expect(choiceOf({ is_public: true, entity_ids: [], player_ids: [] })).toBe('everyone');
    expect(choiceOf({ is_public: false, entity_ids: [], player_ids: ['j'] })).toBe('some');
    expect(passagesLine(0)).toBe('');
    expect(passagesLine(1)).toMatch(/^One passage has readers of their own\./);
    expect(passagesLine(2)).toMatch(/^2 passages have readers of their own\./);
  });
});
