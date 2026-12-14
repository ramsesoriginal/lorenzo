// The texts of a whole outline in one paged read (ADR 0542), and the rail's rows built from it:
// the outline's shape, each part once, and the words of each part with everything below it.

import { client, LorenzoApiError, unwrap } from './api';
import { countSources } from './manuscript-count';

export type OutlineTexts = {
  entry_id: string;
  parent_id: string | null;
  version: string;
  /** A text inside a restricted passage carries its passage's id (ADR 0546). */
  texts: { payload_id: string; content: string; passage_id?: string | null }[];
  /** Who wrote the part, in the world, as far as the reader can see (ADR 0564). */
  bylines?: { entity_id?: string | null; name: string }[];
  /** An alternative its slot doesn't use (ADR 0566): Read doesn't show it. */
  unused?: boolean;
};

export type RailRow = {
  id: string;
  /** The row above it in the rail, or null for the top. */
  parent: string | null;
  level: number;
  /** The words of this part's own text. */
  own: number;
  /** The words of this part and of everything below it. */
  words: number;
  children: string[];
  version: string;
  /** How many passages with readers of their own this part's text holds (ADR 0546). */
  passages?: number;
  /** An alternative its slot doesn't use: its words aren't its slot's, as Read doesn't show it. */
  unused?: boolean;
};

/** Every page of the read; a read the outline changed under starts again, a few times at most. */
export async function readOutlineTexts(tenant: string, root: string): Promise<OutlineTexts[]> {
  for (let attempt = 0; ; attempt++) {
    const items: OutlineTexts[] = [];
    let cursor: string | undefined;
    try {
      do {
        const page = await unwrap(
          await client.GET('/tenants/{tenant_id}/writing/entries/{id}/texts', {
            params: {
              path: { tenant_id: tenant, id: root },
              query: { limit: 500, ...(cursor ? { cursor } : {}) },
            },
          }),
        );
        items.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      return items;
    } catch (error) {
      if (attempt < 2 && error instanceof LorenzoApiError && error.status === 409) continue;
      throw error;
    }
  }
}

/** The rail's rows, in outline order, with their levels and counts. An unused alternative counts
 * its own words but adds none to the parts above it (ADR 0566). */
export function railRows(
  items: readonly OutlineTexts[],
  count: (sources: readonly string[]) => number = countSources,
): RailRow[] {
  const byId = new Map<string, RailRow>();
  const rows: RailRow[] = [];
  for (const item of items) {
    const parent = item.parent_id && byId.has(item.parent_id) ? item.parent_id : null;
    const own = count(item.texts.map((text) => text.content));
    const row: RailRow = {
      id: item.entry_id,
      parent,
      level: parent ? (byId.get(parent)?.level ?? 0) + 1 : 1,
      own,
      words: own,
      children: [],
      version: item.version,
    };
    const passages = new Set(item.texts.map((text) => text.passage_id).filter(Boolean)).size;
    if (passages) row.passages = passages;
    if (item.unused) row.unused = true;
    byId.set(row.id, row);
    rows.push(row);
    if (parent) byId.get(parent)?.children.push(row.id);
  }
  // In outline order every part comes after its parent, so from the end the totals add up.
  for (const row of [...rows].reverse())
    if (row.parent && !row.unused) {
      const parent = byId.get(row.parent);
      if (parent) parent.words += row.words;
    }
  return rows;
}
