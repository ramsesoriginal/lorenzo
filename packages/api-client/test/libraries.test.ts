import { describe, expect, it, vi } from 'vitest';
import { createLibraryDirectory } from '../src/libraries';

const LIBRARIES = [
  { id: 'a', name: 'Alpha', role: 'owner' },
  { id: 'b', name: 'Beta', role: 'member' },
  { id: 'c', name: 'Gamma', role: 'orga' },
  { id: 'd', name: 'Delta', role: 'author' },
];

function fakeClient(managed = [{ tenant_id: 'b', campaigns: [{ is_gm: true }] }]) {
  const get = vi.fn(async (path: string) => {
    if (path === '/tenants')
      return { response: { ok: true }, data: { items: LIBRARIES, total: 4, page: 1, size: 100 } };
    if (path === '/me/managed') return { response: { ok: true }, data: { tenants: managed } };
    if (path === '/tenants/{tenant_id}') return { response: { ok: true }, data: { name: 'Alpha' } };
    return { response: { ok: false } };
  });
  return { client: { GET: get } as never, get };
}

describe('the directory of a person’s libraries', () => {
  it('names a library once, and forgets it on sign-out', async () => {
    const { client, get } = fakeClient();
    const dir = createLibraryDirectory(client);
    expect(await dir.libraryName('a')).toBe('Alpha');
    await dir.libraryName('a');
    expect(get.mock.calls.filter(([p]) => p === '/tenants/{tenant_id}')).toHaveLength(1);
    dir.forget();
    await dir.libraryName('a');
    expect(get.mock.calls.filter(([p]) => p === '/tenants/{tenant_id}')).toHaveLength(2);
  });

  it('lets an Owner, Organizer, Author or a campaign’s GM manage', async () => {
    const dir = createLibraryDirectory(fakeClient().client);
    expect(await dir.canManage('a')).toBe(true);
    expect(await dir.canManage('b')).toBe(true);
    expect(await dir.canManage('c')).toBe(true);
    expect(await dir.canManage('d')).toBe(true);
    expect(await dir.canManage('zzz')).toBe(false);
  });

  it('keeps writing in a library to its Owner, Organizer or Author', async () => {
    const dir = createLibraryDirectory(fakeClient().client);
    expect(await dir.canWriteIn('a')).toBe(true);
    expect(await dir.canWriteIn('b')).toBe(false);
  });

  it('leaves administering to an Owner or an Organizer', async () => {
    const dir = createLibraryDirectory(fakeClient().client);
    expect(await dir.canAdminister('a')).toBe(true);
    expect(await dir.canAdminister('c')).toBe(true);
    expect(await dir.canAdminister('d')).toBe(false);
  });

  it('lists the names of every library by id', async () => {
    const names = await createLibraryDirectory(fakeClient().client).libraryNames();
    expect(names.get('c')).toBe('Gamma');
  });
});
