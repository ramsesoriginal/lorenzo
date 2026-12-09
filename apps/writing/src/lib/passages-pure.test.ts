import { describe, expect, it } from 'vitest';
import { passagePlaces, passageRun } from './passages-pure';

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
