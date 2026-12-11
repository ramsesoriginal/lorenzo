import { expect, test } from 'vitest';
import { linked, trimmed } from './link-words';

test('a selected name is taken without the spaces around it', () => {
  expect(trimmed('Then  Mira came.', 4, 11)).toEqual([6, 10]);
  expect(trimmed('Then Mira came.', 9, 5)).toEqual([5, 9]);
  expect(trimmed('   ', 0, 3)).toEqual([3, 3]);
});

test('the words become a link to the entry, the caret after it', () => {
  expect(linked('Then Mira came.', 5, 9, 'mira', 'Mira')).toEqual({
    text: 'Then [[mira|Mira]] came.',
    caret: 18,
  });
  // Nothing selected: the entry's name, linked, at the caret.
  expect(linked('Then came.', 5, 5, 'mira', 'Mira')).toEqual({
    text: 'Then [[mira|Mira]]came.',
    caret: 18,
  });
  // Words inside a word, or across markup, can't hold one.
  expect(linked('Then Miranda came.', 5, 9, 'mira', 'Mira')).toBeNull();
});
