import type { LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createAddresses, isId, tenantNamed } from '../src/addresses';

const ID = '0a1b2c3d-0000-4000-8000-000000000001';
const tenants = [{ id: ID, slug: 'home' }];

function addresses() {
  const GET = vi.fn(async () => ({
    data: { items: tenants, page: 1, size: 100, total: 1, pages: 1 },
    response: { ok: true, status: 200 },
  }));
  const resolveSlugs = vi.fn(async () => [{ entity_id: 'e1', name: 'Ada' }]);
  return {
    GET,
    resolveSlugs,
    ...createAddresses({ GET } as unknown as LorenzoClient, resolveSlugs),
  };
}

describe('addresses', () => {
  it('tells an id from a slug, and names a tenant by either', () => {
    expect(isId(ID)).toBe(true);
    expect(isId('home')).toBe(false);
    expect(tenantNamed(tenants, 'home')?.id).toBe(ID);
    expect(tenantNamed(tenants, ID)?.slug).toBe('home');
  });

  it("looks a tenant's slug up once, among the viewer's libraries", async () => {
    const { GET, tenantIdFor } = addresses();
    expect(await tenantIdFor('home')).toBe(ID);
    expect(await tenantIdFor('home')).toBe(ID);
    expect(await tenantIdFor('nope')).toBeNull();
    expect(GET).toHaveBeenCalledTimes(2);
  });

  it('says why a ?tenant= names nothing', async () => {
    const { addressedTenant } = addresses();
    expect(await addressedTenant(null)).toEqual({ id: null, problem: null });
    expect(await addressedTenant('nope')).toEqual({
      id: null,
      problem: "There's no library “nope” you can see.",
    });
    expect(await addressedTenant('home')).toEqual({ id: ID, problem: null });
  });

  it('calls a tenant by its slug when it is one of theirs', async () => {
    const { tenantAddress } = addresses();
    expect(await tenantAddress({ id: ID, slug: 'home' })).toBe('home');
    expect(await tenantAddress({ id: 'other', slug: 'taken' })).toBe('other');
  });

  it('names a being by id as it is, or by what its slug resolves to', async () => {
    const { beingNamed, resolveSlugs } = addresses();
    expect(await beingNamed('t', ID)).toEqual({ entity_id: ID, name: ID });
    expect(await beingNamed('t', 'ada')).toEqual({ entity_id: 'e1', name: 'Ada' });
    expect(resolveSlugs).toHaveBeenCalledWith('t', ['ada']);
  });
});
