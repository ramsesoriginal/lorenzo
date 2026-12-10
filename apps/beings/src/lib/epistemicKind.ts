// A note's kind (RFC 0029, ADR 0547): written only when the "Kind and certainty" section changed it,
// so an untouched section sends nothing (BL13). The shared create/update calls don't carry the kind,
// so it is its own PATCH, with If-Match on the row as it stands after them.
import { type LorenzoClient, unwrap } from '@lorenzo/api-client';

/** The body field for a kind: nothing when unchanged (`undefined`), else `epistemic_kind`. */
export function kindBody(kind: string | null | undefined): { epistemic_kind?: string | null } {
  return kind === undefined ? {} : { epistemic_kind: kind };
}

/** Saves the kind on a row when it changed; does nothing (and sends nothing) otherwise. */
export async function saveKind(
  client: LorenzoClient,
  tenantId: string,
  informationId: string,
  kind: string | null | undefined,
): Promise<void> {
  if (kind === undefined) return;
  const path = { tenant_id: tenantId, information_id: informationId };
  const row = await unwrap(
    await client.GET('/tenants/{tenant_id}/information/{information_id}', { params: { path } }),
  );
  if ((row.epistemic_kind ?? null) === kind) return;
  await unwrap(
    await client.PATCH('/tenants/{tenant_id}/information/{information_id}', {
      params: { path, header: { 'if-match': `W/"${row.updated_at}"` } },
      body: kindBody(kind),
    }),
  );
}
