// Slots of alternatives on the server (ADR 0566): making one from a Scene where it is told, adding
// the next alternative, choosing the one readers get, and keeping only one.

import { client, unwrap } from './api';

/** A part as the server reads it now, for its version: a choice or a keep needs the slot's. */
const readNow = async (tenant: string, id: string) =>
  unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
      params: { path: { tenant_id: tenant, id } },
    }),
  );

/**
 * A new, empty alternative after the telling `telling`. In a slot, `slot`, it is added to it; out
 * of one, a slot is made in the telling's place, with the telling used. Answers the slot and the
 * new alternative's telling.
 */
export async function addAlternative(
  tenant: string,
  telling: string,
  slot: string | null,
  name = 'Untitled Scene',
) {
  const ids = {
    id: slot ?? crypto.randomUUID(),
    scene_id: crypto.randomUUID(),
    alternative_id: crypto.randomUUID(),
  };
  const made = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/alternatives', {
      params: { path: { tenant_id: tenant } },
      body: { ...ids, telling_id: telling, name },
    }),
  );
  return { slot: made.id, alternative: ids.alternative_id, made };
}

/** Readers get `telling`, one of the slot's alternatives, from now on. */
export async function chooseAlternative(tenant: string, slot: string, telling: string) {
  const now = await readNow(tenant, slot);
  if (now.chosen_id === telling) return now;
  return unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/alternatives/{id}/chosen', {
      params: { path: { tenant_id: tenant, id: slot }, header: { 'if-match': now.version } },
      body: { telling_id: telling },
    }),
  );
}

/** The slot goes, its used alternative in its place; the others' places go, their Scenes stay.
 * Answers the operation, for Undo. */
export async function keepOnly(tenant: string, slot: string) {
  const now = await readNow(tenant, slot);
  const operation = crypto.randomUUID();
  const kept = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/alternatives/{id}/keeps/{operation_id}', {
      params: {
        path: { tenant_id: tenant, id: slot, operation_id: operation },
        header: { 'if-match': now.version },
      },
    }),
  );
  return { operation, kept };
}

/** The slot as it was before Keep only this one, again. */
export async function undoKeepOnly(tenant: string, slot: string, operation: string) {
  await unwrap(
    await client.DELETE('/tenants/{tenant_id}/writing/alternatives/{id}/keeps/{operation_id}', {
      params: { path: { tenant_id: tenant, id: slot, operation_id: operation } },
    }),
  );
}
