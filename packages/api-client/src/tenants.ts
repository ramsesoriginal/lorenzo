import { type LorenzoClient, unwrap } from './index';

/** Reads of the libraries a person can open: the list, and one with its details. */
export function createTenantReads(client: LorenzoClient) {
  return {
    async listTenants() {
      return unwrap(await client.GET('/tenants'));
    },

    async getTenant(tenantId: string) {
      return unwrap(
        await client.GET('/tenants/{tenant_id}', {
          params: { path: { tenant_id: tenantId } },
        }),
      );
    },
  };
}
