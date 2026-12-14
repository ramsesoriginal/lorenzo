import { describe, expect, it } from 'vitest';
import { kindLabel, statText } from '../src/words';

describe('kindLabel and statText', () => {
  it('names every kind in the words of the product, a Character standing for its Being', () => {
    expect(kindLabel(['being', 'character'])).toBe('Character');
    expect(kindLabel(['item_instance'])).toBe('Inventory item');
    expect(kindLabel(['item'])).toBe('Item');
    expect(kindLabel([])).toBe('Entry');
  });

  it("lists all of an entry's kinds in the API's order (RFC 0059)", () => {
    expect(kindLabel(['location', 'map'])).toBe('Location · Map');
    expect(kindLabel(['map', 'being'])).toBe('Being · Map');
    expect(kindLabel(['scene', 'fact', 'item'])).toBe('Item · Fact · Scene');
    expect(kindLabel(['scene'])).toBe('Scene');
  });

  it('writes a stat as a name and a value', () => {
    expect(statText({ name: 'hit_points', value: 9 })).toBe('hit points 9');
  });
});
