import { client, unwrap } from './api';
import { sharedRead } from './shared-read';

/** A part's numbers, as the caller reads its tree, or as one of the work's readers does. */
export const numberingOf = (tenant: string, id: string, reader?: string) =>
  sharedRead(`numbering:${tenant}:${id}${reader ? `:as:${reader}` : ''}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
        params: { path: { tenant_id: tenant, id }, query: reader ? { as: reader } : {} },
      }),
    ),
  );
export const numberedTitle = (name: string, number?: string | null) =>
  number ? `${number} ${name}` : name;

/**
 * Turns numbering on for a work Writing has just started, as the prototype numbers every new
 * book (ADR 0380's Addendum): the API keeps "off" as its default, so works made elsewhere, and
 * those made before, stay as they were.
 */
export async function numberFromTheStart(tenant: string, id: string) {
  const now = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
      params: { path: { tenant_id: tenant, id } },
    }),
  );
  if (now.settings.enabled) return;
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
      params: { path: { tenant_id: tenant, id }, header: { 'if-match': now.version } },
      body: { ...now.settings, enabled: true },
    }),
  );
}
