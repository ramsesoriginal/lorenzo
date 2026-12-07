import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetReads, sharedRead } from './shared-read';

afterEach(() => {
  vi.useRealTimers();
  forgetReads();
});

describe('sharedRead', () => {
  it('asks once for reads at the same moment, and gives each its own copy', async () => {
    let asked = 0;
    const read = () => {
      asked++;
      return Promise.resolve({ name: 'Dawn' });
    };
    const [first, second] = await Promise.all([sharedRead('a', read), sharedRead('a', read)]);
    expect(asked).toBe(1);
    first.name = 'Changed';
    expect(second.name).toBe('Dawn');
  });

  it('keeps an answer for a moment, then asks again, and shares nothing across keys', async () => {
    vi.useFakeTimers();
    let asked = 0;
    const read = async () => ++asked;
    await sharedRead('b', read);
    expect(await sharedRead('b', read)).toBe(1);
    vi.advanceTimersByTime(2500);
    expect(await sharedRead('b', read)).toBe(2);
    await Promise.all([sharedRead('c', read), sharedRead('d', read)]);
    expect(asked).toBe(4);
  });

  it('forgets what it kept, and what was under way, once something is written', async () => {
    let asked = 0;
    const read = async () => ++asked;
    await sharedRead('e', read);
    forgetReads();
    expect(await sharedRead('e', read)).toBe(2);
    const under = sharedRead('f', read);
    forgetReads();
    await under;
    expect(await sharedRead('f', read)).toBe(4);
  });

  it('passes a failure to every reader and does not keep it', async () => {
    const failing = () => Promise.reject(new Error('down'));
    await expect(Promise.all([sharedRead('g', failing), sharedRead('g', failing)])).rejects.toThrow(
      'down',
    );
    await expect(sharedRead('g', async () => 'up')).resolves.toBe('up');
  });
});
