import { describe, expect, it } from 'vitest';
import {
  canDuplicate,
  decimalText,
  EDITABLE_KINDS,
  KIND_ORDER,
  kindRefused,
  parseDecimal,
} from './transport';

describe('kinds an author gives here (RFC 0059)', () => {
  it('lets any entry take any free kind beside its others, a fact too', () => {
    for (const kind of EDITABLE_KINDS) expect(kindRefused(['fact', 'being'], kind)).toBeNull();
    expect(canDuplicate(['item', 'fact', 'scene'])).toBe(true);
    expect(EDITABLE_KINDS).toEqual(expect.arrayContaining(['location', 'feature']));
    expect(kindRefused(['item'], 'location')).toBeNull();
    expect(canDuplicate(['location', 'feature'])).toBe(true);
  });

  it('keeps an inventory item out of the catalog', () => {
    expect(kindRefused(['item_instance'], 'item')).toMatch(/inventory item/);
    expect(kindRefused(['item_instance'], 'fact')).toBeNull();
  });

  it('lists the kinds in the order the API sends them', () => {
    expect(
      [...EDITABLE_KINDS].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)),
    ).toEqual(EDITABLE_KINDS);
  });
});

describe('decimals', () => {
  it('writes a number as the API reads a float', () => {
    expect(decimalText(3)).toBe('3.0');
    expect(decimalText(1.5)).toBe('1.5');
    expect(decimalText(-2)).toBe('-2.0');
  });

  it('reads what is typed, with a point or a comma', () => {
    expect(parseDecimal('1.5')).toBe(1.5);
    expect(parseDecimal(' 2,25 ')).toBe(2.25);
    expect(parseDecimal('-3')).toBe(-3);
  });

  it('refuses what is not a plain decimal', () => {
    for (const t of ['', 'abc', '1e3', '1.', '.5', '1.2.3', '--1'])
      expect(parseDecimal(t)).toBeNull();
  });
});
