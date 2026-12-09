import { describe, expect, it } from 'vitest';
import { appFor, countMentions, kindIcon, namedTimes, pageFor, slugOf } from './mention-links';

describe('pageFor', () => {
  it('opens a character in Beings and a place in Maps', () => {
    expect(pageFor(['character'])).toBe('being');
    expect(pageFor(['location'])).toBe('location');
  });

  it('takes the hint when the entry is one, else its first kind with a page', () => {
    expect(pageFor(['being', 'location'], 'location')).toBe('location');
    expect(pageFor(['being', 'location'], 'map')).toBe('being');
  });

  it('opens a chapter or a scene in Writing', () => {
    expect(pageFor(['chapter'])).toBe('manuscript');
    expect(pageFor(['scene'])).toBe('manuscript');
  });

  it('has no page for an entry of no kind', () => {
    expect(pageFor([])).toBeNull();
  });
});

describe('slugOf', () => {
  it('reads a name with its brackets, a hint and shown words', () => {
    expect(slugOf('[[Taren Holt]]')).toBe('taren-holt');
    expect(slugOf('[[being/Wren]]')).toBe('wren');
    expect(slugOf('[[the Salt Guild|the guild]]')).toBe('the-salt-guild');
  });

  it('is null for a link to an address, or a name without brackets', () => {
    expect(slugOf('[the map](https://example.org)')).toBeNull();
    expect(slugOf('Wren')).toBeNull();
  });
});

describe('the card', () => {
  it('names the app that opens the entry, and none for an entry no app has', () => {
    expect(appFor('being')).toBe('Beings');
    expect(appFor('location')).toBe('Maps');
    expect(appFor(null)).toBeNull();
  });

  it('draws the icon of the kind, or the entry one', () => {
    expect(kindIcon(['being'])).toBe('kind-being');
    expect(kindIcon(['faction'])).toBe('kind-entity');
  });

  it('counts the mentions of one entry across the texts, however they are written', () => {
    const texts = [
      '[[Wren]] waited. [[being/Wren|she]] did not need [[Taren Holt]].',
      'Later, [[wren]] left.',
      'Wren, unlinked, does not count.',
    ];
    expect(countMentions(texts, 'wren')).toBe(3);
    expect(countMentions(texts, 'taren-holt')).toBe(1);
    expect(countMentions(texts, 'nobody')).toBe(0);
  });

  it('says once, or how many times', () => {
    expect(namedTimes(1)).toBe('Named once in this work');
    expect(namedTimes(3)).toBe('Named 3 times in this work');
  });
});
