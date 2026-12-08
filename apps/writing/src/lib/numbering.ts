import { client, unwrap } from './api';
import { sharedRead } from './shared-read';

export const numberingOf = (tenant: string, id: string) =>
  sharedRead(`numbering:${tenant}:${id}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
        params: { path: { tenant_id: tenant, id } },
      }),
    ),
  );
export const numberedTitle = (name: string, number?: string | null) =>
  number ? `${number} ${name}` : name;
