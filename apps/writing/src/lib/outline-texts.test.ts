// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { railRows } from './outline-texts';

const item = (entry_id: string, parent_id: string | null, ...texts: string[]) => ({
  entry_id,
  parent_id,
  version: `W/"${entry_id}"`,
  texts: texts.map((content, n) => ({
    payload_id: `${entry_id}-${n}`,
    content,
    passage_id: null as string | null,
  })),
});
const count = (sources: readonly string[]) =>
  sources.reduce((sum, source) => sum + (source.match(/\S+/g)?.length ?? 0), 0);

it('builds the rail in outline order, with levels and the words of each part and below it', () => {
  const rows = railRows(
    [
      item('edition', 'book', 'Between the chapters.'),
      item('ferry', 'edition', 'Taren had his hands.'),
      item('crossing', 'ferry', 'The crossing took an hour.', 'Then salt.'),
      item('salt', 'edition'),
    ],
    count,
  );
  expect(rows.map((row) => [row.id, row.parent, row.level])).toEqual([
    ['edition', null, 1],
    ['ferry', 'edition', 2],
    ['crossing', 'ferry', 3],
    ['salt', 'edition', 2],
  ]);
  expect(rows.map((row) => [row.own, row.words])).toEqual([
    [3, 3 + 4 + 7],
    [4, 4 + 7],
    [7, 7],
    [0, 0],
  ]);
  expect(rows[0]?.children).toEqual(['ferry', 'salt']);
  expect(rows[1]?.version).toBe('W/"ferry"');
});

it('starts at the part it is read from', () => {
  const rows = railRows([item('ferry', 'edition', 'One two.'), item('crossing', 'ferry')], count);
  expect(rows[0]).toMatchObject({ id: 'ferry', parent: null, level: 1, words: 2 });
});

it('counts the passages with readers of their own that a part holds', () => {
  const ferry = item('ferry', null, 'Open.', 'Kept.', 'Also kept.');
  ferry.texts = ferry.texts.map((text, n) => ({ ...text, passage_id: n ? 'p1' : null }));
  const rows = railRows([ferry, item('salt', 'ferry', 'Plain.')], count);
  expect(rows.map((row) => row.passages)).toEqual([1, undefined]);
});

it('counts only the alternative a slot uses in the parts above it', () => {
  const rows = railRows(
    [
      item('edition', null, 'Before.'),
      item('slot', 'edition'),
      item('pleading', 'slot', 'Spare them, please.'),
      { ...item('gloating', 'slot', 'You were always going to lose.'), unused: true },
    ],
    count,
  );
  expect(rows.map((row) => [row.id, row.own, row.words, row.unused])).toEqual([
    ['edition', 1, 1 + 3, undefined],
    ['slot', 0, 3, undefined],
    ['pleading', 3, 3, undefined],
    ['gloating', 6, 6, true],
  ]);
});
