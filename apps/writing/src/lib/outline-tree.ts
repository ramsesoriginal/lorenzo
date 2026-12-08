// Where a part sits in its work: the way up to the top of the outline (ADR 0494, W4). The rail
// that shows the outline is outline-rail.ts (ADR 0536).

import { outlineOf } from './composition';

type Entry = Awaited<ReturnType<typeof outlineOf>>;

/** The entry at the top of the work `id` is part of, and the way down to `id`. */
export async function pathToTop(tenant: string, id: string): Promise<Entry[]> {
  const chain: Entry[] = [];
  let next: string | null | undefined = id;
  for (let depth = 0; next && depth < 24; depth++) {
    const entry: Entry = await outlineOf(tenant, next);
    chain.unshift(entry);
    next = entry.parent_id;
  }
  return chain;
}

export const hasOutline = (entry: Entry) =>
  ['edition', 'chapter'].includes(entry.kind) && !entry.joined && !entry.uses_scene_manuscript;
