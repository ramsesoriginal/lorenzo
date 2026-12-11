import { expect, test, vi } from 'vitest';

vi.mock('../../src/lib/api', () => ({ client: {}, unwrap: vi.fn() }));

const { knowersOf, showsEpistemic } = await import('../../src/lib/my-characters');

test('the characters a person plays become the knowers a note offers', () => {
  expect(knowersOf([{ entity_id: 'c1', name: 'Pia' }])).toEqual([{ entityId: 'c1', name: 'Pia' }]);
  expect(knowersOf([])).toEqual([]);
});

test('a read note shows its kind section when it has a kind or the reader plays someone', () => {
  const pia = [{ entityId: 'c1', name: 'Pia' }];
  expect(showsEpistemic(null, [])).toBe(false);
  expect(showsEpistemic(undefined, [])).toBe(false);
  expect(showsEpistemic('rumour', [])).toBe(true);
  expect(showsEpistemic(null, pia)).toBe(true);
});
