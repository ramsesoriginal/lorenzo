// Where a part sits in its work: the way up to the top of the outline (ADR 0494, W4). The rail
// that shows the outline is outline-rail.ts (ADR 0536).

import { outlineOf } from './composition';

type Entry = Awaited<ReturnType<typeof outlineOf>>;

/** The entry at the top of the work `id` is part of, and the way down to `id`: the entry says
 * its way up, and the entries on it are read together (ADR 0556). */
export async function pathToTop(tenant: string, id: string): Promise<Entry[]> {
  const entry = await outlineOf(tenant, id);
  const above = await Promise.all(entry.path.map((step) => outlineOf(tenant, step.id)));
  return [...above, entry];
}

export const hasOutline = (entry: Entry) =>
  ['edition', 'chapter'].includes(entry.kind) && !entry.joined && !entry.uses_scene_manuscript;
