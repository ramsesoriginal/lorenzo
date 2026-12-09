import { describe, expect, it } from 'vitest';
import { example, formatNumber, rowsOf, settingsOf } from './numbering-rows';

const level = (style: 'decimal' | 'roman' | 'alphabetic_lower', include_parents = true) => ({
  style,
  start: 1,
  restart_per_parent: true,
  include_parents,
});

describe('numbering rows', () => {
  it('shows at least three levels, and one more than there are', () => {
    expect(rowsOf({ enabled: true, levels: [level('roman')] }).map((r) => r.style)).toEqual([
      'roman',
      'none',
      'none',
    ]);
    expect(rowsOf({ enabled: true, levels: [1, 2, 3].map(() => level('decimal')) })).toHaveLength(
      4,
    );
  });

  it('says No number at the first level when numbering is off, and keeps the rest', () => {
    const rows = rowsOf({ enabled: false, levels: [level('roman'), level('alphabetic_lower')] });
    expect(rows.map((r) => r.style)).toEqual(['none', 'alphabetic_lower', 'none']);
  });

  it('numbers the levels up to the first No number', () => {
    const before = { enabled: true, levels: [level('decimal')] };
    const rows = rowsOf(before);
    rows[1] = { ...rows[1], style: 'alphabetic_lower' } as (typeof rows)[number];
    expect(settingsOf(rows, before).levels?.map((l) => l.style)).toEqual([
      'decimal',
      'alphabetic_lower',
    ]);
    rows[0] = { ...rows[0], style: 'none' } as (typeof rows)[number];
    expect(settingsOf(rows, before)).toEqual({ ...before, enabled: false });
  });

  it('turning numbering on again restores the levels it had', () => {
    const before = { enabled: false, levels: [level('roman'), level('alphabetic_lower')] };
    const rows = rowsOf(before);
    rows[0] = { ...rows[0], style: 'roman' } as (typeof rows)[number];
    const after = settingsOf(rows, before);
    expect(after.enabled).toBe(true);
    expect(after.levels?.map((l) => l.style)).toEqual(['roman', 'alphabetic_lower']);
  });

  it('formats numbers in each style', () => {
    expect([4, 9, 14, 1994].map((n) => formatNumber(n, 'roman'))).toEqual([
      'IV',
      'IX',
      'XIV',
      'MCMXCIV',
    ]);
    expect([1, 26, 27].map((n) => formatNumber(n, 'alphabetic_lower'))).toEqual(['a', 'z', 'aa']);
  });

  it('shows an example of the second part and the first part inside it', () => {
    expect(example({ enabled: true, levels: [level('decimal'), level('decimal')] })).toBe(
      'Example: 2, 2.1',
    );
    expect(
      example({ enabled: true, levels: [level('roman'), level('alphabetic_lower', false)] }),
    ).toBe('Example: II, a');
    expect(example({ enabled: false, levels: [level('decimal')] })).toBe('Nothing is numbered.');
  });
});
