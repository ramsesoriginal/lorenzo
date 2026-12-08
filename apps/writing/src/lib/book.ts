// A work's own name, and taking a Book away (RFC 0058's prototype, ADR 0341). A Book and its first
// Edition carry the same name until one of them is renamed on its own: renaming the book renames
// both, so Home, Read and the title page say the same.
import { client, unwrap } from './api';
import { outlineOf } from './composition';

type Entry = Awaited<ReturnType<typeof outlineOf>>;

/** The entry's version, as the write that follows must name it. */
async function versionOf(tenant: string, id: string) {
  const read = await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
    params: { path: { tenant_id: tenant, entity_id: id } },
  });
  await unwrap(read);
  return read.response.headers.get('etag') ?? '';
}

/** Rename the entry `id`; answers the name saved. */
export async function renameEntry(tenant: string, id: string, name: string) {
  const saved = await unwrap(
    await client.PATCH('/tenants/{tenant_id}/entities/{entity_id}', {
      params: {
        path: { tenant_id: tenant, entity_id: id },
        header: { 'if-match': await versionOf(tenant, id) },
      },
      body: { name: name.trim() || 'Untitled' },
    }),
  );
  return saved.name;
}

/**
 * Whether renaming the Edition `work` renames its Book too: while the Book has this Edition only,
 * or the two still carry the same name.
 */
export const namedTogether = (work: Entry, book: { id: string; name: string } | undefined) =>
  Boolean(
    book &&
      work.kind === 'edition' &&
      work.book_id === book.id &&
      (work.editions.length <= 1 || work.name === book.name),
  );

/** The ids below `id` in the outline: its Chapters and Scenes, deepest first. */
async function partsBelow(tenant: string, id: string): Promise<string[]> {
  const outline = await outlineOf(tenant, id);
  const below: string[] = [];
  for (const element of outline.elements)
    if (element.kind !== 'payload' && element.kind !== 'coverage')
      below.push(...(await partsBelow(tenant, element.id)), element.id);
  return below;
}

/** Empty the outline of `id`, keeping its own text, so that it can be deleted (ADR 0341). */
async function emptyOutline(tenant: string, id: string) {
  const outline = await outlineOf(tenant, id);
  const own = outline.elements.filter((e) => e.kind === 'payload').map((e) => e.id);
  if (own.length === outline.elements.length) return;
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id }, header: { 'if-match': outline.version } },
      body: { elements: own },
    }),
  );
}

async function deleteEntry(tenant: string, id: string) {
  await unwrap(
    await client.DELETE('/tenants/{tenant_id}/entities/{entity_id}', {
      params: {
        path: { tenant_id: tenant, entity_id: id },
        header: { 'if-match': await versionOf(tenant, id) },
      },
    }),
  );
}

/** What deleting the work whose top is `top` takes, and what it keeps. */
export async function whatDeleteTakes(tenant: string, top: Entry) {
  const tops = top.kind === 'book' ? top.editions.map((e) => e.id) : [top.id];
  const parts = (await Promise.all(tops.map((id) => partsBelow(tenant, id)))).flat();
  return { editions: top.kind === 'book' ? tops.length : 0, parts: new Set(parts).size };
}

/**
 * Delete the work whose top is `top`: a Book with its Editions, or a Chapter. What was placed in
 * it is kept, each part a work on its own on Home again, unless `withParts`: then every Chapter and
 * Scene below it goes too, deepest first.
 */
export async function deleteWork(tenant: string, top: Entry, withParts: boolean) {
  const tops = top.kind === 'book' ? top.editions.map((e) => e.id) : [top.id];
  for (const id of tops) {
    if (withParts)
      for (const part of await partsBelow(tenant, id)) {
        await emptyOutline(tenant, part);
        await deleteEntry(tenant, part);
      }
    await emptyOutline(tenant, id);
    await deleteEntry(tenant, id);
  }
  if (top.kind === 'book') await deleteEntry(tenant, top.id);
}
