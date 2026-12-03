import { describe, expect, it } from 'vitest';
import { createAppReads, HELD, IDENTITY, identityPolicy, viewerScope } from '../src/index';

const url = (path: string) => new URL(path, 'https://api.test');

describe('the reads every app shares', () => {
  it('keeps who the person is, and where they may go, in the tab too', () => {
    for (const path of ['/me', '/tenants', '/app-links']) {
      expect(identityPolicy(url(path))).toBe(IDENTITY);
    }
    expect(identityPolicy(url('/tenants/t1/entities'))).toBeNull();
    expect(IDENTITY.persist).toBe(true);
    expect(HELD.persist).toBeUndefined();
  });

  it('scopes reads by the viewer alone', () => {
    expect(viewerScope('u1')).toBe('["u1"]');
  });

  it('builds a cache that reads through the app policy', async () => {
    let calls = 0;
    const cache = createAppReads({
      app: 'test',
      policy: () => HELD,
      fetch: (async () => {
        calls += 1;
        return new Response('{}');
      }) as typeof fetch,
    });
    cache.configure(viewerScope('u1'));
    await cache.fetch('https://api.test/tenants/t/x');
    await cache.fetch('https://api.test/tenants/t/x');
    expect(calls).toBe(1);
  });
});
