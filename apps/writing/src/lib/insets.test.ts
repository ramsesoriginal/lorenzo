import { describe, expect, it } from 'vitest';
import { insetPlaces, nameFromWords, placed, stepped } from './insets';

describe('insetPlaces', () => {
  it('puts passages and Scenes before the block that follows them, in order, and leaves Chapters out', () => {
    const places = insetPlaces([
      { id: 't1', kind: 'scene_telling' },
      { id: 'a', kind: 'payload' },
      { id: 'p', kind: 'passage', payloads: ['x'] },
      { id: 't2', kind: 'scene_telling' },
      { id: 'b', kind: 'payload' },
      { id: 'c', kind: 'chapter' },
      { id: 't3', kind: 'scene_telling' },
    ]);
    expect(places.get('a')).toEqual([{ kind: 'scene_telling', id: 't1' }]);
    expect(places.get('b')).toEqual([
      { kind: 'passage', id: 'p' },
      { kind: 'scene_telling', id: 't2' },
    ]);
    expect(places.get(null)).toEqual([{ kind: 'scene_telling', id: 't3' }]);
  });
});

describe('stepped', () => {
  it('moves past one element, whatever it is', () => {
    expect(stepped(['a', 't', 'b'], 't', -1)).toEqual(['t', 'a', 'b']);
    expect(stepped(['a', 't', 'b'], 't', 1)).toEqual(['a', 'b', 't']);
  });
  it('refuses past either end', () => {
    expect(stepped(['t', 'a'], 't', -1)).toBeNull();
    expect(stepped(['a', 't'], 't', 1)).toBeNull();
    expect(stepped(['a'], 't', 1)).toBeNull();
  });
});

describe('placed', () => {
  it('puts it before or after the target', () => {
    expect(placed(['t', 'a', 'b', 'c'], 't', 'c', false)).toEqual(['a', 'b', 't', 'c']);
    expect(placed(['t', 'a', 'b', 'c'], 't', 'c', true)).toEqual(['a', 'b', 'c', 't']);
    expect(placed(['a', 'b', 't'], 't', 'a', false)).toEqual(['t', 'a', 'b']);
  });
  it('says when nothing changes', () => {
    expect(placed(['a', 't', 'b'], 't', 'b', false)).toBeNull();
    expect(placed(['a', 't', 'b'], 't', 'a', true)).toBeNull();
    expect(placed(['a', 't'], 't', 't', true)).toBeNull();
  });
});

describe('nameFromWords', () => {
  it('takes the first six words, without markup', () => {
    expect(nameFromWords(['# The gate\n\nThe **gate** creaked open at last, slowly.'])).toBe(
      'The gate The gate creaked open…',
    );
    expect(nameFromWords(['> Across the [[Ferryman|river]], quickly.[^1]'])).toBe(
      'Across the river, quickly.',
    );
    expect(nameFromWords(['See [the map](#map) now'])).toBe('See the map now');
  });
  it('says Untitled Scene when there are no words', () => {
    expect(nameFromWords([''])).toBe('Untitled Scene');
    expect(nameFromWords([])).toBe('Untitled Scene');
  });
});
