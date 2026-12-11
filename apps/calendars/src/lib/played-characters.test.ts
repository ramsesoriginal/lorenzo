import { describe, expect, it } from 'vitest';
import { playedCharacters } from './played-characters';

const character = (entity_id: string, name: string) => ({ entity_id, name, is_pc: true });

describe('the characters the viewer plays', () => {
  it('takes only this library’s seats, each character once', () => {
    expect(
      playedCharacters(
        [
          { tenant_id: 'here', characters: [character('a', 'Ada'), character('b', 'Bo')] },
          { tenant_id: 'here', characters: [character('a', 'Ada')] },
          { tenant_id: 'elsewhere', characters: [character('c', 'Cy')] },
        ],
        'here',
      ),
    ).toEqual([
      { entityId: 'a', name: 'Ada' },
      { entityId: 'b', name: 'Bo' },
    ]);
  });

  it('is empty for a viewer with no seat here', () => {
    expect(playedCharacters([{ tenant_id: 'x', characters: [] }], 'here')).toEqual([]);
  });
});
