import type { LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createInformation, type Information, updateInformation } from '../src/information';

// The kind rides on the same create or update as the rest (ADR 0547): no extra request, and
// nothing is sent when the "Kind and certainty" section was left alone (RFC 0029 BL13).
const info = {
  id: 'i1',
  title: 'Note',
  type: 'note',
  is_public: false,
  epistemic_kind: null,
  updated_at: '2026-01-01T00:00:00Z',
  payloads: [],
} as unknown as Information;

function fakeClient() {
  const ok = async () => ({ data: info, response: new Response() });
  const POST = vi.fn(ok);
  const PATCH = vi.fn(ok);
  return { client: { POST, PATCH } as unknown as LorenzoClient, POST, PATCH };
}

const draft = { title: 'Note', type: 'note', isPublic: false, content: '' };
const locales = async () => ['en-US'];
const bodyOf = (call: unknown[] | undefined) => (call ? (call[1] as { body: object }).body : {});

describe('createInformation', () => {
  it('sends a kind in the one POST', async () => {
    const { client, POST } = fakeClient();
    await createInformation(client, locales, 't', 'e', { ...draft, epistemicKind: 'rumour' });
    expect(POST).toHaveBeenCalledTimes(1);
    expect(bodyOf(POST.mock.calls[0])).toMatchObject({ epistemic_kind: 'rumour' });
  });

  it('sends no kind when none was chosen', async () => {
    const { client, POST } = fakeClient();
    await createInformation(client, locales, 't', 'e', { ...draft, epistemicKind: undefined });
    expect(bodyOf(POST.mock.calls[0])).not.toHaveProperty('epistemic_kind');
  });
});

describe('updateInformation', () => {
  it('sends a changed kind in the one PATCH', async () => {
    const { client, PATCH } = fakeClient();
    await updateInformation(client, 't', info, { ...draft, epistemicKind: 'rumour' });
    expect(PATCH).toHaveBeenCalledTimes(1);
    expect(bodyOf(PATCH.mock.calls[0])).toEqual({ epistemic_kind: 'rumour' });
  });

  it('sends nothing when the kind is untouched or the same', async () => {
    const { client, PATCH } = fakeClient();
    await updateInformation(client, 't', info, { ...draft, epistemicKind: undefined });
    await updateInformation(client, 't', info, { ...draft, epistemicKind: null });
    expect(PATCH).not.toHaveBeenCalled();
  });
});
