// Slots of alternatives on the server (ADR 0566): making one from a Scene where it is told, adding
// the next alternative, choosing the one readers get, and keeping only one.

import { confirmDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { entryReadersInWords } from './share';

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

/** The slot's alternatives in the order `ids`: the outline of the slot, with its version. */
async function composeSlot(tenant: string, slot: string, ids: (now: string[]) => string[]) {
  const now = await readNow(tenant, slot);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id: slot }, header: { 'if-match': now.version } },
      body: { elements: ids(now.elements.map((e) => e.id)) },
    }),
  );
}

/**
 * Asks before `telling`, an alternative of a slot, is removed: its Scene stays, read by its own
 * readers, whom the question names (ADR 0566). Answers whether to go on.
 */
export async function confirmRemoveAlternative(tenant: string, telling: string, name: string) {
  const entry = await readNow(tenant, telling);
  const readers = entry.scene_id
    ? await entryReadersInWords(tenant, entry.scene_id).catch(() => null)
    : null;
  return confirmDialog({
    title: `Remove “${name}”?`,
    body: [
      'It leaves this place and its alternatives. Its Scene stays, with its text and notes.',
      readers ? `Who reads the Scene: ${readers}.` : 'The Scene keeps the readers it has.',
    ],
    confirm: 'Remove this alternative',
    danger: true,
  });
}

/** `telling` leaves the slot's alternatives; its Scene stays. Answers what it stood before, for
 * Undo (null for the last). The used one isn't removed: the server refuses it. */
export async function removeAlternative(tenant: string, slot: string, telling: string) {
  let before: string | null = null;
  await composeSlot(tenant, slot, (ids) => {
    before = ids[ids.indexOf(telling) + 1] ?? null;
    return ids.filter((id) => id !== telling);
  });
  return before;
}

/** `telling` among the slot's alternatives again, before `before` (at the end for null). */
export async function restoreAlternative(
  tenant: string,
  slot: string,
  telling: string,
  before: string | null,
) {
  await composeSlot(tenant, slot, (ids) => {
    if (ids.includes(telling)) return ids;
    const next = [...ids];
    const at = before === null ? -1 : next.indexOf(before);
    next.splice(at < 0 ? next.length : at, 0, telling);
    return next;
  });
}

/** Keep only this one: `telling` is used, then the slot goes with it in its place. Answers the
 * operation and the one used before, for Undo. */
export async function keepThisOne(tenant: string, slot: string, telling: string) {
  const was = (await readNow(tenant, slot)).chosen_id ?? null;
  await chooseAlternative(tenant, slot, telling);
  const { operation } = await keepOnly(tenant, slot);
  return { operation, was };
}

/** The slot again, as it was before Keep only this one, with the one used before used again. */
export async function undoKeepThisOne(
  tenant: string,
  slot: string,
  kept: { operation: string; was: string | null },
) {
  await undoKeepOnly(tenant, slot, kept.operation);
  if (kept.was) await chooseAlternative(tenant, slot, kept.was);
}
