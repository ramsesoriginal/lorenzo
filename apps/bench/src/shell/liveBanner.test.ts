import { describe, expect, it } from 'vitest';
import { LIVE_TEXT, RELEASE_TEXT, readingOf } from './liveBanner';

describe('which notice a repository gets', () => {
  it('has none for a draft, whatever its visibility says', () => {
    expect(readingOf(false, 'private')).toBe('none');
    expect(readingOf(false, 'public')).toBe('none');
  });

  it('is live for a published private repository', () => {
    expect(readingOf(true, 'private')).toBe('live');
  });

  it('is by release for a protected or a public one: they are read through their release', () => {
    expect(readingOf(true, 'protected')).toBe('release');
    expect(readingOf(true, 'public')).toBe('release');
  });

  it('says nothing where the visibility could not be read', () => {
    expect(readingOf(true, null)).toBe('none');
  });
});

describe('what the notices say', () => {
  it('uses the library words, and does not promise a release repository is seen live', () => {
    expect(`${LIVE_TEXT} ${RELEASE_TEXT}`).not.toMatch(/tenant/i);
    expect(LIVE_TEXT).toMatch(/see your edits when they next check for updates/);
    expect(RELEASE_TEXT).not.toMatch(/see your edits/);
    expect(RELEASE_TEXT).toMatch(/not seen by any library until you publish a new release/);
  });
});
