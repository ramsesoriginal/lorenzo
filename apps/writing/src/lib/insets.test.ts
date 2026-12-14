import { describe, expect, it } from 'vitest';
import { dropTo, insetPlaces, nameFromWords, putBefore, standsBefore, stepTo } from './insets';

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

  it('puts a slot of alternatives where a Scene would stand, with its alternatives and the one used', () => {
    const places = insetPlaces([
      { id: 's', kind: 'alternatives', alternatives: ['t1', 't2'], chosen_id: 't2' },
      { id: 'a', kind: 'payload' },
    ]);
    expect(places.get('a')).toEqual([
      { kind: 'alternatives', id: 's', alternatives: ['t1', 't2'], chosen: 't2' },
    ]);
  });
});

describe('putBefore', () => {
  const order = ['a', 's', 'b', 'c'].map((id) => ({ id }));
  const ids = (list: { id: string }[] | null) => list?.map((x) => x.id) ?? null;
  it('puts it before another, or last', () => {
    expect(ids(putBefore(order, 's', 'c'))).toEqual(['a', 'b', 's', 'c']);
    expect(ids(putBefore(order, 's', 'a'))).toEqual(['s', 'a', 'b', 'c']);
    expect(ids(putBefore(order, 's', null))).toEqual(['a', 'b', 'c', 's']);
  });
  it('says when nothing changes or a place is missing', () => {
    expect(putBefore(order, 's', 'b')).toBeNull();
    expect(putBefore(order, 's', 's')).toBeNull();
    expect(putBefore(order, 's', 'x')).toBeNull();
    expect(putBefore(order, 'x', 'a')).toBeNull();
  });
});

describe('where a move goes', () => {
  const order = ['a', 's', 'b', 'c'].map((id) => ({ id }));
  it('steps past one element either way, and not past either end', () => {
    expect(stepTo(order, 's', -1)).toBe('a');
    expect(stepTo(order, 's', 1)).toBe('c');
    expect(stepTo(order, 'b', 1)).toBeNull();
    expect(stepTo(order, 'a', -1)).toBeUndefined();
    expect(stepTo(order, 'c', 1)).toBeUndefined();
  });
  it('drops before or after a target', () => {
    expect(dropTo(order, 's', 'c', false)).toBe('c');
    expect(dropTo(order, 's', 'b', true)).toBe('c');
    expect(dropTo(order, 's', 'c', true)).toBeNull();
    expect(dropTo(order, 's', 'a', true)).toBe('b');
    expect(dropTo(order, 's', 's', true)).toBeUndefined();
  });
  it('says what it stands before, past what is left out', () => {
    expect(standsBefore(order, 's')).toBe('b');
    expect(standsBefore(order, 's', new Set(['b']))).toBe('c');
    expect(standsBefore(order, 'c')).toBeNull();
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
