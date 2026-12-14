import { client, fetchAllPages, type Schema, unwrap } from './api';

export type Relationship = Schema<'RelationshipEntryOut'>;
export type RelationshipCreate = Schema<'RelationshipCreate'>;

export type EntryKind = Schema<'EntityDetailOut'>['kinds'][number];

export interface EntryChoice {
  id: string;
  name: string;
  kinds: string[];
}

/** Entries the person may see, found by name. */
export async function findEntries(
  tenant: string,
  query: string,
  kind?: EntryKind,
): Promise<EntryChoice[]> {
  const page = await unwrap(
    await client.GET('/tenants/{tenant_id}/entities', {
      params: {
        path: { tenant_id: tenant },
        query: { q: query, size: 12, ...(kind ? { kind: [kind] } : {}) },
      },
      cache: 'no-cache',
    }),
  );
  return page.items.map((entry) => ({ id: entry.id, name: entry.name, kinds: [...entry.kinds] }));
}

/** One page of the relationships the person may see. */
export async function listRelationships(
  tenant: string,
  options: { page: number; q?: string; end?: string; type?: string },
) {
  return unwrap(
    await client.GET('/tenants/{tenant_id}/relationships', {
      params: {
        path: { tenant_id: tenant },
        query: {
          page: options.page,
          size: 25,
          ...(options.q ? { q: options.q } : {}),
          ...(options.end ? { end: options.end } : {}),
          ...(options.type ? { type: options.type } : {}),
        },
      },
      cache: 'no-cache',
    }),
  );
}

export async function readRelationship(tenant: string, id: string) {
  const result = await client.GET('/tenants/{tenant_id}/relationships/{relationship_id}', {
    params: { path: { tenant_id: tenant, relationship_id: id } },
    cache: 'no-cache',
  });
  const relationship = await unwrap(result);
  return { relationship, version: result.response.headers.get('etag') ?? '' };
}

export async function createRelationship(tenant: string, body: RelationshipCreate) {
  return unwrap(
    await client.POST('/tenants/{tenant_id}/relationships', {
      params: { path: { tenant_id: tenant } },
      body,
    }),
  );
}

/** Replaces the ends and the direction under the version the page was read at. */
export async function replaceRelationship(
  tenant: string,
  id: string,
  version: string,
  body: {
    end_a: string;
    end_b: string;
    one_way: boolean;
    // The API replaces these with the rest: leaving them out would clear them.
    starts_at: string | null;
    ends_at: string | null;
  },
) {
  return unwrap(
    await client.PUT('/tenants/{tenant_id}/relationships/{relationship_id}', {
      params: { path: { tenant_id: tenant, relationship_id: id } },
      headers: { 'If-Match': version },
      body,
    }),
  );
}

/** What the entry is of (its types) and what it holds (its standings), as the page may read it. */
export async function readEntry(tenant: string, id: string) {
  return unwrap(
    await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
      params: { path: { tenant_id: tenant, entity_id: id } },
      cache: 'no-cache',
    }),
  );
}

/** Opens or restricts who reads it, under the audience's own version. */
export async function setPublic(tenant: string, id: string, isPublic: boolean) {
  const current = await client.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
    params: { path: { tenant_id: tenant, entity_id: id } },
    cache: 'no-cache',
  });
  const audience = await unwrap(current);
  return unwrap(
    await client.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: { tenant_id: tenant, entity_id: id } },
      headers: { 'If-Match': current.response.headers.get('etag') ?? '' },
      body: { ...audience, is_public: isPublic },
    }),
  );
}

export async function deleteRelationship(tenant: string, id: string, version: string) {
  const result = await client.DELETE('/tenants/{tenant_id}/relationships/{relationship_id}', {
    params: { path: { tenant_id: tenant, relationship_id: id } },
    headers: { 'If-Match': version },
  });
  if (!result.response.ok) await unwrap(result as never);
}

const FOUND = 12;
const byName = (a: EntryChoice, b: EntryChoice) => a.name.localeCompare(b.name);

/**
 * What a relationship may tie in Lorenzo Social, found by name: the beings the person may see,
 * and the groups (an entry with members). The API ties any two entries; the app offers these.
 */
export async function findEnds(tenant: string, query: string): Promise<EntryChoice[]> {
  const needle = query.toLowerCase();
  const [beings, groups] = await Promise.all([
    findEntries(tenant, query, 'being'),
    fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/groups', {
          params: { path: { tenant_id: tenant }, query: { page, size: 100 } },
          cache: 'no-cache',
        }),
      ),
    ),
  ]);
  // An end of a relationship is never one (ADR 0399); any other entry may be, whatever else it is.
  const found = new Map<string, EntryChoice>(
    beings.filter((b) => !b.kinds.includes('relationship')).map((b) => [b.id, b]),
  );
  for (const group of groups) {
    if (group.name.toLowerCase().includes(needle) && !found.has(group.id)) {
      found.set(group.id, { id: group.id, name: group.name, kinds: [] });
    }
  }
  return [...found.values()].sort(byName).slice(0, FOUND);
}

/** The types of relationship the library has, found by name: an entry is a type only when
 * relationships are of it or it holds the library's type stats (ADR 0400). */
export async function findTypes(tenant: string, query: string): Promise<EntryChoice[]> {
  const needle = query.toLowerCase();
  const read = await unwrap(
    await client.GET('/tenants/{tenant_id}/relationship-types', {
      params: { path: { tenant_id: tenant } },
      cache: 'no-cache',
    }),
  );
  return read.items
    .filter((type) => type.name.toLowerCase().includes(needle))
    .map((type) => ({ id: type.id, name: type.name, kinds: [...type.kinds] }))
    .sort(byName)
    .slice(0, FOUND);
}

/** The chain a relationship is stated to hold through, in order, with the version to change it under. */
export async function readThrough(tenant: string, id: string) {
  const result = await client.GET('/tenants/{tenant_id}/relationships/{relationship_id}/through', {
    params: { path: { tenant_id: tenant, relationship_id: id } },
    cache: 'no-cache',
  });
  const through = await unwrap(result);
  return { via: through.via, version: result.response.headers.get('etag') ?? '' };
}

/** Replaces the whole chain; an empty list removes it. */
export async function writeThrough(tenant: string, id: string, version: string, via: string[]) {
  return unwrap(
    await client.PUT('/tenants/{tenant_id}/relationships/{relationship_id}/through', {
      params: { path: { tenant_id: tenant, relationship_id: id } },
      headers: { 'If-Match': version },
      body: { via },
    }),
  );
}
