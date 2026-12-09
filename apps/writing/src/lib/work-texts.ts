// The texts of a whole work, read at once (ADR 0542), and written back text by text, for Find in
// work's Replace all (RFC 0058 M15). Each write checks that the text is still as it was read, so a
// change made elsewhere since is never overwritten.

import { client, unwrap } from './api';
import type { WorkText } from './find-in-work';
import { Refused } from './page-history';
import { forgetReads } from './shared-read';

/** Every text of the work `work`, and of each part below it, in outline order. */
export async function readWorkTexts(tenant: string, work: string): Promise<WorkText[]> {
  const texts: WorkText[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}/texts', {
        params: {
          path: { tenant_id: tenant, id: work },
          query: { limit: 500, ...(cursor ? { cursor } : {}) },
        },
      }),
    );
    for (const item of page.items)
      for (const text of item.texts)
        texts.push({ entry: item.entry_id, payload: text.payload_id, content: text.content });
    cursor = page.next_cursor;
  } while (cursor);
  return texts;
}

/** A text to change from `from` to `to`. */
export type TextChange = { entry: string; payload: string; from: string; to: string };

/**
 * Write `changes`, part by part. A text that no longer reads `from` refuses the whole part, before
 * anything of it is written; the parts written before it stay written, and are answered.
 */
export async function writeTexts(
  tenant: string,
  changes: TextChange[],
  refuse: () => Error = () => new Refused(),
) {
  const written: TextChange[] = [];
  const byEntry = Map.groupBy(changes, (c) => c.entry);
  try {
    for (const [entry, list] of byEntry) {
      const entity = await unwrap(
        await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
          params: { path: { tenant_id: tenant, entity_id: entry } },
        }),
      );
      // The part's own texts, and those of the passages in it the writer reads (ADR 0546).
      const payloads = new Map(
        entity.information
          .filter((i) => i.type === 'manuscript' || i.type === 'manuscript_passage')
          .flatMap((i) => i.payloads)
          .flatMap((p) => (p.kind === 'description' ? [[p.id, p] as const] : [])),
      );
      for (const change of list)
        if (payloads.get(change.payload)?.content !== change.from) throw refuse();
      for (const change of list) {
        const old = payloads.get(change.payload);
        if (old?.kind !== 'description') continue;
        await unwrap(
          await client.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
            params: {
              path: { tenant_id: tenant, payload_id: change.payload },
              header: { 'if-match': `W/"${old.updated_at}"` },
            },
            body: { content: change.to, locale: old.locale },
          }),
        );
        written.push(change);
      }
    }
  } catch (error) {
    forgetReads();
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { written });
  }
  forgetReads();
  return written;
}
