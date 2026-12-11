import { expect, test, vi } from 'vitest';

vi.mock('../../src/lib/api', () => ({ client: { GET: vi.fn() } }));

const { knowersOf, showsEpistemic } = await import('../../src/lib/my-characters');

test('the characters of a person’s seats become the knowers a note offers, each once', () => {
  const pia = { entity_id: 'c1', name: 'Pia' };
  const seats = [{ characters: [pia] }, { characters: [pia, { entity_id: 'c2', name: 'Ash' }] }];
  expect(knowersOf(seats)).toEqual([
    { entityId: 'c1', name: 'Pia' },
    { entityId: 'c2', name: 'Ash' },
  ]);
  expect(knowersOf([])).toEqual([]);
});

test('a read note shows its kind section when it has a kind or the reader plays someone', () => {
  const pia = [{ entityId: 'c1', name: 'Pia' }];
  expect(showsEpistemic(null, [])).toBe(false);
  expect(showsEpistemic(undefined, [])).toBe(false);
  expect(showsEpistemic('rumour', [])).toBe(true);
  expect(showsEpistemic(null, pia)).toBe(true);
});
