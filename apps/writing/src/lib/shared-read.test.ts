import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  forgetReads,
  freshly,
  instantly,
  keep,
  onRefreshed,
  sharedRead,
  wrote,
} from './shared-read';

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

  it('reads again after a write, and a read under way at the write is not given after it', async () => {
    let asked = 0;
    const read = async () => ++asked;
    await sharedRead('h', read);
    wrote('/tenants/00000000-0000-4000-8000-000000000001/notes');
    expect(await sharedRead('h', read)).toBe(2);
    const under = sharedRead('i', read);
    wrote();
    await under;
    expect(await sharedRead('i', read)).toBe(4);
  });
});

describe('what is kept (ADR 0556)', () => {
  const library = '00000000-0000-4000-8000-000000000001';
  const chapter = '00000000-0000-4000-8000-0000000000c1';
  const text = '00000000-0000-4000-8000-0000000000f1';
  const other = '00000000-0000-4000-8000-0000000000c2';

  it('draws a part opened again from what is kept, reads it behind, and says what changed', async () => {
    let words = 'old';
    const read = async () => ({ words });
    const changed: string[] = [];
    const off = onRefreshed((key) => changed.push(key));
    await sharedRead(`outline:${library}:${other}`, read);
    wrote(`/tenants/${library}/writing/entries/${chapter}/composition`);
    words = 'new';
    instantly();
    expect(await sharedRead(`outline:${library}:${other}`, read)).toEqual({ words: 'old' });
    await vi.waitFor(() => expect(changed).toEqual([`outline:${library}:${other}`]));
    freshly();
    expect(await sharedRead(`outline:${library}:${other}`, read)).toEqual({ words: 'new' });
    off();
  });

  it('draws from the answer before while a read is under way, and says when it changed', async () => {
    let release = (_: unknown) => {};
    const changed: string[] = [];
    const off = onRefreshed((key) => changed.push(key));
    await sharedRead('outline:l:hover', async () => ({ words: 'before' }));
    wrote();
    // Read again on its own, as a pointer resting on the row does, and not answered yet.
    const under = sharedRead(
      'outline:l:hover',
      () => new Promise((resolve) => (release = resolve)),
    );
    instantly();
    expect(await sharedRead('outline:l:hover', async () => ({ words: 'unused' }))).toEqual({
      words: 'before',
    });
    release({ words: 'after' });
    expect(await under).toEqual({ words: 'after' });
    await vi.waitFor(() => expect(changed).toEqual(['outline:l:hover']));
    off();
  });

  it('says nothing when the answer read behind is the same', async () => {
    const read = async () => ({ words: 'same' });
    const changed: string[] = [];
    const off = onRefreshed((key) => changed.push(key));
    await sharedRead('outline:l:same', read);
    wrote();
    instantly();
    await sharedRead('outline:l:same', read);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(changed).toEqual([]);
    off();
  });

  it('forgets what a write names, and the entries whose answers mention it, but not the library', async () => {
    let asked = 0;
    const counted = (value: object) => async () => ({ ...value, asked: ++asked });
    await sharedRead(`editor:${library}:${text}`, counted({ id: text }));
    await sharedRead(`entity:${library}:${chapter}`, counted({ information: [{ id: text }] }));
    await sharedRead(`outline:${library}:${chapter}`, counted({ elements: [] }));
    await sharedRead(`outline:${library}:${other}`, counted({ elements: [] }));
    wrote(`/tenants/${library}/information/${text}/bundle`);
    instantly();
    // The other part is drawn from what is kept; the one written in is read again.
    expect((await sharedRead(`outline:${library}:${other}`, counted({}))).asked).toBe(4);
    expect((await sharedRead(`outline:${library}:${chapter}`, counted({}))).asked).toBeGreaterThan(
      4,
    );
    expect((await sharedRead(`entity:${library}:${chapter}`, counted({}))).asked).toBeGreaterThan(
      4,
    );
    expect((await sharedRead(`editor:${library}:${text}`, counted({}))).asked).toBeGreaterThan(4);
  });

  it('keeps what a write answered, as fresh', async () => {
    let asked = 0;
    keep('outline:l:kept', { version: 'v2' });
    expect(await sharedRead('outline:l:kept', async () => ({ version: `v${++asked}` }))).toEqual({
      version: 'v2',
    });
    expect(asked).toBe(0);
  });

  it('forgets what is refused when it is read behind, and says so', async () => {
    let refuse = false;
    const read = async () => {
      if (refuse) throw Object.assign(new Error('gone'), { status: 404 });
      return { words: 'here' };
    };
    const changed: string[] = [];
    const off = onRefreshed((key) => changed.push(key));
    await sharedRead('entity:l:gone', read);
    wrote();
    refuse = true;
    instantly();
    await sharedRead('entity:l:gone', read);
    await vi.waitFor(() => expect(changed).toEqual(['entity:l:gone']));
    await expect(sharedRead('entity:l:gone', read)).rejects.toThrow('gone');
    off();
  });

  it('keeps nothing across forgetting everything, not even a read under way', async () => {
    let asked = 0;
    const read = async () => ++asked;
    const under = sharedRead('j', read);
    forgetReads();
    await under;
    instantly();
    expect(await sharedRead('j', read)).toBe(2);
  });
});
