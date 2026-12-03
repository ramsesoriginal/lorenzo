import { describe, expect, it } from 'vitest';
import { relativeTime } from '../src/relativeTime';

const now = new Date('2026-12-03T12:00:00Z');

describe('relativeTime', () => {
  it('says just now for the last minute', () => {
    expect(relativeTime('2026-12-03T11:59:30Z', now)).toBe('just now');
  });

  it('counts hours and days back, and yesterday in words', () => {
    expect(relativeTime('2026-12-03T10:00:00Z', now)).toBe('2 hours ago');
    expect(relativeTime('2026-12-02T12:00:00Z', now)).toBe('yesterday');
    expect(relativeTime('2026-11-26T12:00:00Z', now)).toBe('last week');
  });
});
