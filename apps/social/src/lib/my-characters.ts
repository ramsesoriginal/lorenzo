import { client, unwrap } from './api';

export type Knower = { entityId: string; name: string };

/** The characters a list of `/characters?mine=true` rows names, as the knowers a note's section offers. */
export function knowersOf(rows: { entity_id: string; name: string }[]): Knower[] {
  return rows.map((row) => ({ entityId: row.entity_id, name: row.name }));
}

const asked = new Map<string, Promise<Knower[]>>();

/**
 * The characters the signed-in person plays in a library (owned ones, `mine=true`, ADR 0049), read
 * once per page and only when a note is shown. Without them a note still reads as it did: a
 * failure is no characters, never an error on the page.
 */
export function myCharacters(tenant: string): Promise<Knower[]> {
  let found = asked.get(tenant);
  if (!found) {
    found = (async () =>
      knowersOf(
        (
          await unwrap(
            await client.GET('/tenants/{tenant_id}/characters', {
              params: { path: { tenant_id: tenant }, query: { mine: true, size: 100 } },
            }),
          )
        ).items,
      ))().catch(() => []);
    asked.set(tenant, found);
  }
  return found;
}

/** Whether a note read here shows its "Kind and certainty": when it has a kind, or the reader plays someone. */
export function showsEpistemic(kind: string | null | undefined, knowers: Knower[]): boolean {
  return Boolean(kind) || knowers.length > 0;
}
