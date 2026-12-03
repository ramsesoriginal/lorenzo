// What an address names (ADR 0135): each of its ids can be a slug instead, a tenant's or an
// entity's, and this finds the id it stands for. Beings and Inventory both read addresses this way.
import {
  errorMessage,
  fetchAllPages,
  type LorenzoClient,
  MAX_PAGE_SIZE,
  unwrap,
} from '@lorenzo/api-client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `value` is an id rather than a slug: every id is a UUID. */
export function isId(value: string): boolean {
  return UUID.test(value);
}

/** The one of `tenants` that `value` names, by id or by slug. */
export function tenantNamed<T extends { id: string; slug: string }>(
  tenants: readonly T[],
  value: string,
): T | undefined {
  return tenants.find((tenant) => (isId(value) ? tenant.id : tenant.slug) === value);
}

/** What a page's `?tenant=` names: its id, or null and why (nothing, if there's no `?tenant=`). */
export type AddressedTenant = { id: string; problem: null } | { id: null; problem: string | null };

export type ResolveSlugs = (
  tenantId: string,
  slugs: string[],
) => Promise<readonly { entity_id: string; name: string }[]>;

/** The readers of an address, for one app's client and its way to resolve slugs. */
export function createAddresses(client: LorenzoClient, resolveSlugs: ResolveSlugs) {
  const tenantIds = new Map<string, Promise<string | null>>();

  /**
   * The id of the tenant `value` names: an id as it is, a slug looked up among the viewer's own
   * libraries, once per page. Null if none of theirs has that slug.
   */
  function tenantIdFor(value: string): Promise<string | null> {
    if (isId(value)) return Promise.resolve(value);
    const known = tenantIds.get(value);
    if (known) return known;
    const finding = fetchAllPages(async (page) =>
      unwrap(await client.GET('/tenants', { params: { query: { page, size: MAX_PAGE_SIZE } } })),
    ).then((tenants) => tenantNamed(tenants, value)?.id ?? null);
    finding.catch(() => tenantIds.delete(value));
    tenantIds.set(value, finding);
    return finding;
  }

  return {
    tenantIdFor,

    /**
     * What to call `tenant` in an address: its slug if one of the viewer's own libraries has it
     * (a slug is only looked up among those), else its id.
     */
    async tenantAddress(tenant: { id: string; slug: string }): Promise<string> {
      const found = await tenantIdFor(tenant.slug).catch(() => null);
      return found === tenant.id ? tenant.slug : tenant.id;
    },

    async addressedTenant(value: string | null): Promise<AddressedTenant> {
      if (!value) return { id: null, problem: null };
      try {
        const id = await tenantIdFor(value);
        if (id) return { id, problem: null };
        return { id: null, problem: `There's no library “${value}” you can see.` };
      } catch (e) {
        return { id: null, problem: errorMessage(e) };
      }
    },

    /**
     * The being or group `value` names in the tenant: an id as it is, named by itself, else what
     * the slug names. Null if nothing holds that slug.
     */
    async beingNamed(
      tenantId: string,
      value: string,
    ): Promise<{ entity_id: string; name: string } | null> {
      if (isId(value)) return { entity_id: value, name: value };
      const [found] = await resolveSlugs(tenantId, [value]);
      return found ? { entity_id: found.entity_id, name: found.name } : null;
    },
  };
}
