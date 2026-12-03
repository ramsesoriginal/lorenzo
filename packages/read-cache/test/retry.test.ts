import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetchCache } from '../src';

const answer = (status: number) => new Response(status === 200 ? '{}' : 'no', { status });

function cache(fetcher: typeof fetch, onRetry = vi.fn()) {
  return {
    onRetry,
    ...createFetchCache({
      fetch: fetcher,
      policy: () => null,
      retry: { tries: 3, baseMs: 1000, onRetry },
    }),
  };
}

describe('a failed read', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('tries again after a network failure, with a wait that doubles, and says so', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(answer(200));
    const { fetch, onRetry } = cache(fetcher);
    const reading = fetch('https://api.test/things');

    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(2000);

    expect((await reading).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(onRetry.mock.calls.map(([info]) => [info.attempt, info.waitMs])).toEqual([
      [1, 1000],
      [2, 2000],
    ]);
  });

  it('tries again for a 503, and gives the last answer when it never passes', async () => {
    const fetcher = vi.fn(async () => answer(503));
    const { fetch } = cache(fetcher);
    const reading = fetch('https://api.test/things');

    await vi.advanceTimersByTimeAsync(3000);

    expect((await reading).status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not try again for an answer that will not change, or for a write', async () => {
    const missing = vi.fn(async () => answer(404));
    expect((await cache(missing).fetch('https://api.test/x')).status).toBe(404);
    expect(missing).toHaveBeenCalledTimes(1);

    const write = vi.fn(async () => answer(503));
    expect((await cache(write).fetch('https://api.test/x', { method: 'POST' })).status).toBe(503);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
