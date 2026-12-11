import { expect, test } from 'vitest';
import { withKind } from '../../src/lib/note-kind';

test('an untouched kind adds nothing to the draft', () => {
  const draft = withKind({ title: 'A note' }, undefined);
  expect(draft).toEqual({ title: 'A note' });
  expect('epistemicKind' in draft).toBe(false);
});

test('a new kind, or a cleared one, is passed on', () => {
  expect(withKind({ title: 'A note' }, 'rumour')).toEqual({
    title: 'A note',
    epistemicKind: 'rumour',
  });
  expect(withKind({ title: 'A note' }, null)).toEqual({ title: 'A note', epistemicKind: null });
});
