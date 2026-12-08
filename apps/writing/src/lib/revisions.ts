// A part's saved versions (ADR 0328): the list by date, and one read back as the blocks a draft is
// made of. The database keeps a version before each change, so every saved state is here.

import type { DraftPayload } from '@lorenzo/information-editor';
import { client, fetchAllPages, unwrap } from './api';

export type Revision = { id: string; created_at: string };

export async function listRevisions(tenant: string, information: string): Promise<Revision[]> {
  return fetchAllPages(async (page) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/information/{information_id}/revisions', {
        params: {
          path: { tenant_id: tenant, information_id: information },
          query: { page, size: 100 },
        },
      }),
    ),
  );
}

type Snapshot = {
  payloads: {
    id: string;
    order: number;
    description?: { content: string; locale: string };
    picture?: { data: string; file_type: string };
  }[];
};

/** A saved version as the blocks of a draft: its texts with their ids, its pictures as files. */
export async function readRevision(
  tenant: string,
  information: string,
  revision: string,
): Promise<DraftPayload[]> {
  const saved = await unwrap(
    await client.GET('/tenants/{tenant_id}/information/{information_id}/revisions/{revision_id}', {
      params: { path: { tenant_id: tenant, information_id: information, revision_id: revision } },
    }),
  );
  const snapshot = saved.snapshot as Snapshot;
  return snapshot.payloads.flatMap<DraftPayload>((p) =>
    p.description
      ? [
          {
            id: p.id,
            order: p.order,
            kind: 'description' as const,
            updated_at: '',
            content: p.description.content,
            locale: p.description.locale,
          },
        ]
      : p.picture
        ? [
            {
              id: crypto.randomUUID(),
              order: p.order,
              kind: 'picture' as const,
              updated_at: '',
              url: '',
              file_type: p.picture.file_type,
              file: new File(
                [Uint8Array.from(atob(p.picture.data), (c) => c.charCodeAt(0))],
                'recovered-picture',
                { type: p.picture.file_type },
              ),
            },
          ]
        : [],
  );
}
