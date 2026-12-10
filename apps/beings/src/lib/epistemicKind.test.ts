import type { LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { kindBody, saveKind } from './epistemicKind';

const row = { id: 'i1', epistemic_kind: null, updated_at: '2026-01-01T00:00:00Z' };

function fakeClient(current: Record<string, unknown> = row) {
  const GET = vi.fn(async () => ({ data: current, response: new Response() }));
  const PATCH = vi.fn(async () => ({ data: current, response: new Response() }));
  return { client: { GET, PATCH } as unknown as LorenzoClient, GET, PATCH };
}

describe('kindBody', () => {
  it('is empty when the kind is unchanged', () => {
    expect(kindBody(undefined)).toEqual({});
  });
  it('carries a new kind, or null to clear it', () => {
    expect(kindBody('rumour')).toEqual({ epistemic_kind: 'rumour' });
    expect(kindBody(null)).toEqual({ epistemic_kind: null });
  });
});

describe('saveKind', () => {
  it('sends nothing when the section was untouched', async () => {
    const { client, GET, PATCH } = fakeClient();
    await saveKind(client, 't', 'i1', undefined);
    expect(GET).not.toHaveBeenCalled();
    expect(PATCH).not.toHaveBeenCalled();
  });

  it('patches the kind with If-Match on the row as it is now', async () => {
    const { client, PATCH } = fakeClient();
    await saveKind(client, 't', 'i1', 'rumour');
    expect(PATCH).toHaveBeenCalledWith('/tenants/{tenant_id}/information/{information_id}', {
      params: {
        path: { tenant_id: 't', information_id: 'i1' },
        header: { 'if-match': 'W/"2026-01-01T00:00:00Z"' },
      },
      body: { epistemic_kind: 'rumour' },
    });
  });

  it('skips the write when the row already has that kind', async () => {
    const { client, PATCH } = fakeClient({ ...row, epistemic_kind: 'rumour' });
    await saveKind(client, 't', 'i1', 'rumour');
    expect(PATCH).not.toHaveBeenCalled();
  });
});
