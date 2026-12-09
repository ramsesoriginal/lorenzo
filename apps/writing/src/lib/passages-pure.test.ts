import { describe, expect, it } from 'vitest';
import { entryAudience, passagePlaces, passageRun } from './passages-pure';

const outline = [
  { id: 'a', kind: 'payload' },
  { id: 'p', kind: 'passage', payloads: ['x', 'y'] },
  { id: 'b', kind: 'payload' },
  { id: 'c', kind: 'chapter' },
  { id: 'd', kind: 'payload' },
  { id: 'q', kind: 'passage', payloads: ['z'] },
];

describe('passages in a part', () => {
  it('stand before the block that follows them, or at the end', () => {
    const places = passagePlaces(outline);
    expect(places.get('b')).toEqual([{ id: 'p', payloads: ['x', 'y'] }]);
    expect(places.get(null)).toEqual([{ id: 'q', payloads: ['z'] }]);
    expect(places.has('a')).toBe(false);
  });

  it('are made of blocks that follow one another with nothing between them', () => {
    expect(passageRun(outline, ['b', 'a'])).toBeNull();
    expect(passageRun(outline, ['a'])).toEqual(['a']);
    expect(passageRun(outline, ['b', 'd'])).toBeNull();
    expect(passageRun(outline, ['b'])).toEqual(['b']);
    expect(passageRun(outline, ['x'])).toBeNull();
  });
});

describe('entryAudience', () => {
  const none = { is_public: false, entity_ids: [], player_ids: [] };
  it('gives the entry to its passages’ readers, keeping who it reached', () => {
    expect(
      entryAudience({ ...none, entity_ids: ['wren'] }, none, [{ ...none, player_ids: ['mira'] }]),
    ).toEqual({ is_public: false, entity_ids: ['wren'], player_ids: ['mira'] });
  });
  it('takes it back from a dropped reader only where nothing else gives it', () => {
    const current = { ...none, player_ids: ['mira', 'joss', 'aldric'] };
    const work = { ...none, player_ids: ['joss'] };
    const other = { ...none, player_ids: ['aldric'] };
    expect(
      entryAudience(current, work, [other], { ...none, player_ids: ['mira', 'joss', 'aldric'] }),
    ).toEqual({ is_public: false, entity_ids: [], player_ids: ['aldric', 'joss'] });
  });
});
