import { describe, expect, it } from 'vitest';
import { pageFor, slugOf } from './mention-links';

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
