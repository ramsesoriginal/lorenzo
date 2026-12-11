import { describe, expect, it } from 'vitest';
import { myCharacters } from './knowers';

describe('the characters the viewer plays', () => {
  it('takes this library’s seats only, each character once', () => {
    const seats = [
      { tenant_id: 't', characters: [{ entity_id: 'a', name: 'Ash' }] },
      { tenant_id: 'other', characters: [{ entity_id: 'x', name: 'Elsewhere' }] },
      {
        tenant_id: 't',
        characters: [
          { entity_id: 'a', name: 'Ash' },
          { entity_id: 'b', name: 'Bree' },
        ],
      },
    ];
    expect(myCharacters(seats, 't')).toEqual([
      { entityId: 'a', name: 'Ash' },
      { entityId: 'b', name: 'Bree' },
    ]);
  });

  it('is empty for a viewer with no seat here, such as a GM who plays nobody', () => {
    expect(myCharacters([], 't')).toEqual([]);
  });
});
