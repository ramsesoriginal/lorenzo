import { expect, it } from 'vitest';
import { caretInSource, segmentsOf } from '../src/segments';

it('gives each top-level block its characters, blank lines left out', () => {
  const source = 'One\nline.\n\n- a\n- b\n\n[^1]: Note.';
  const segs = segmentsOf(source);
  expect(segs.map((s) => [s.type, source.slice(s.from, s.to)])).toEqual([
    ['paragraph', 'One\nline.'],
    ['list', '- a\n- b'],
    ['definition', '[^1]: Note.'],
  ]);
});

it('has no blocks for no text', () => {
  expect(segmentsOf('')).toEqual([]);
});

it('puts a click in the source near the word that was clicked', () => {
  expect(caretInSource('Hello **brave** world', 'brave', 2)).toBe(10);
  expect(caretInSource('Hello world', 'zzz', 0, 0.5)).toBe(6);
});

it('finds the inside of a class block of one class', () => {
  const source =
    'Before.\n\n{{.epigraph\nAll things *pass*.\n}}\n\n{{.notice\nOne.\n\nTwo.\n}}\n\n{{.a .b\nBoth.\n}}';
  const segs = segmentsOf(source);
  const [, one, two, both] = segs;
  expect(one?.wrap?.name).toBe('epigraph');
  expect(one?.wrap?.type).toBe('paragraph');
  expect(source.slice(one?.wrap?.from, one?.wrap?.to)).toBe('All things *pass*.');
  expect(two?.wrap?.type).toBe('div');
  expect(source.slice(two?.wrap?.from, two?.wrap?.to)).toBe('One.\n\nTwo.');
  // Two classes are not a style.
  expect(both?.wrap).toBeUndefined();
  expect(segs[0]?.wrap).toBeUndefined();
});
