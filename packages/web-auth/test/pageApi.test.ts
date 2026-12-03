import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageApi } from '../src/pageApi';

const listeners = new Map<string, (e?: unknown) => void>();
const docListeners = new Map<string, () => void>();
const replaceChildren = vi.fn();
const reload = vi.fn();
const revoked: string[] = [];

const reads = { fetch: fetch, clear: vi.fn(), suspend: vi.fn(), dropScoped: vi.fn() };
const make = () =>
  createPageApi({ apiBaseUrl: 'https://api.test', getAccessToken: async () => 'tok', reads });

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  docListeners.clear();
  revoked.length = 0;
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: () => void) => listeners.set(type, fn),
  });
  vi.stubGlobal('document', {
    addEventListener: (type: string, fn: () => void) => docListeners.set(type, fn),
    querySelector: () => ({ replaceChildren }),
  });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:1',
    revokeObjectURL: (u: string) => revoked.push(u),
  });
});

describe('createPageApi', () => {
  it('drops what was read for the person when the page is left', () => {
    make();
    listeners.get('pagehide')?.();
    expect(reads.dropScoped).toHaveBeenCalled();
    expect(replaceChildren).toHaveBeenCalled();
  });

  it('forgets everything on sign-out and suspends reads while a page swaps', () => {
    make();
    listeners.get('lorenzo:sign-out')?.();
    expect(reads.clear).toHaveBeenCalled();
    docListeners.get('astro:before-swap')?.();
    expect(reads.suspend).toHaveBeenCalled();
  });

  it('loads a page restored from the cache again', () => {
    make();
    listeners.get('pageshow')?.({ persisted: true });
    expect(reload).toHaveBeenCalled();
  });

  it('serves a file behind the token and revokes it when the page goes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['x']))),
    );
    const { loadFile } = make();
    expect(await loadFile({ url: 'https://api.test/f' })).toBe('blob:1');
    listeners.get('pagehide')?.();
    expect(revoked).toEqual(['blob:1']);
  });

  it('refuses a file that is not available', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 404 })),
    );
    await expect(make().loadFile({ url: 'https://api.test/f' })).rejects.toThrow(/not available/);
  });
});
