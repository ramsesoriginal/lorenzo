// @vitest-environment jsdom
import { LorenzoApiError, type LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { type Information, saveInformationBundle } from './bundles';
import {
  confidenceWords,
  normalizeKind,
  parseConfidence,
  renderEpistemicSection,
} from './epistemic';

type Call = { method: string; path: string; body?: unknown };

const ok = (data: unknown, etag = 'W/"v1"') => ({
  data,
  response: new Response(null, { status: 200, headers: { etag } }),
});

const info = (over: Partial<Information> = {}): Information =>
  ({
    id: 'info',
    title: 'Note',
    type: 'note',
    is_public: false,
    updated_at: 'v1',
    payloads: [
      {
        id: 'text',
        kind: 'description',
        content: 'Hello',
        locale: 'en-US',
        order: 0,
        updated_at: 'p1',
      },
    ],
    epistemic_kind: null,
    ...over,
  }) as Information;

function fakeClient(responses: Record<string, unknown>): { client: LorenzoClient; calls: Call[] } {
  const calls: Call[] = [];
  const handle =
    (method: string) =>
    async (
      path: string,
      init: { body?: unknown; params?: { path?: Record<string, string> } } = {},
    ) => {
      calls.push({ method, path, body: init.body });
      const key = `${method} ${path}`;
      if (!(key in responses)) throw new Error(`unexpected ${key}`);
      const answer = responses[key];
      return ok(typeof answer === 'function' ? answer(init.params?.path ?? {}) : answer);
    };
  const client = {
    GET: vi.fn(handle('GET')),
    POST: vi.fn(handle('POST')),
    PUT: vi.fn(handle('PUT')),
    PATCH: vi.fn(handle('PATCH')),
    DELETE: vi.fn(handle('DELETE')),
  } as unknown as LorenzoClient;
  return { client, calls };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const open = async (details: HTMLDetailsElement) => {
  details.open = true;
  details.dispatchEvent(new Event('toggle'));
  await settle();
  await settle();
};

describe('values', () => {
  it('trims a kind and reads blank as none', () => {
    expect(normalizeKind('  Tavern Talk ')).toBe('Tavern Talk');
    expect(normalizeKind('   ')).toBeNull();
    expect(() => normalizeKind('x'.repeat(65))).toThrow();
  });
  it('reads a confidence as a whole number from 0 to 100, blank as unstated', () => {
    expect(parseConfidence('')).toBeNull();
    expect(parseConfidence(' 40 ')).toBe(40);
    for (const bad of ['-1', '101', '4.5', 'sure']) expect(() => parseConfidence(bad)).toThrow();
  });
  it('words a confidence without replacing the number', () => {
    expect(confidenceWords(null)).toBe('Not stated');
    expect(confidenceWords(10)).toBe('Doubts it (10)');
    expect(confidenceWords(50)).toBe('Suspects it (50)');
    expect(confidenceWords(90)).toBe('Sure of it (90)');
  });
});

describe('the section (RFC 0029 BL13)', () => {
  it('is collapsed, chooses nothing and reads nothing until opened', () => {
    const { client, calls } = fakeClient({});
    const section = renderEpistemicSection({ client, tenantId: 't' });
    expect(section.element.open).toBe(false);
    expect(section.element.querySelector('input')?.value).toBe('');
    expect(section.kind()).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('suggests the library’s kinds once opened and reports only a changed kind', async () => {
    const { client, calls } = fakeClient({
      'GET /tenants/{tenant_id}/information/epistemic-kinds': [
        { kind: 'rumor', count: 3 },
        { kind: 'Prophecy', count: 1 },
      ],
    });
    const section = renderEpistemicSection({ client, tenantId: 't', kind: 'rumor' });
    document.body.append(section.element);
    await open(section.element);
    const options = [...section.element.querySelectorAll('option')].map((o) => o.value);
    expect(options).toEqual(['rumor', 'Prophecy']);
    const input = section.element.querySelector('input') as HTMLInputElement;
    expect(input.labels?.[0]?.textContent).toBe('Kind');
    expect(section.kind()).toBeUndefined();
    input.value = ' Prophecy ';
    expect(section.kind()).toBe('Prophecy');
    input.value = '';
    expect(section.kind()).toBeNull();
    await open(section.element);
    expect(calls).toHaveLength(1);
  });

  const knowerPath = '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}';
  // Mira and Ash know the note; Bo does not (404).
  const rows: Record<string, number | null> = { mira: 20, ash: null };
  const knowerGet = (path: Record<string, string>) => {
    const id = path.knower_entity_id ?? '';
    if (!(id in rows)) throw new LorenzoApiError('Not found', 404);
    return { knower_entity_id: id, information_id: 'info', confidence: rows[id] };
  };
  const player = (knowers: { entityId: string; name: string }[], readOnly = false) => ({
    ...fakeClient({
      'GET /tenants/{tenant_id}/information/epistemic-kinds': [],
      [`GET ${knowerPath}`]: knowerGet,
      [`PUT ${knowerPath}`]: { knower_entity_id: 'mira' },
    }),
    knowers,
    readOnly,
  });

  it('uses the one character that knows the note without asking, and saves blank as null', async () => {
    const { client, calls, knowers } = player([
      { entityId: 'mira', name: 'Mira' },
      { entityId: 'bo', name: 'Bo' },
    ]);
    const section = renderEpistemicSection({
      client,
      tenantId: 't',
      knowers,
      informationId: 'info',
    });
    await open(section.element);
    expect(section.element.querySelector('select')).toBeNull();
    const input = section.element.querySelector('input[type=number]') as HTMLInputElement;
    expect(input.labels?.[0]?.textContent).toBe('How sure Mira is (0 to 100)');
    expect(input.value).toBe('20');
    expect(section.element.textContent).toContain('Doubts it (20)');
    input.value = '';
    (section.element.querySelector('button') as HTMLButtonElement).click();
    await settle();
    expect(calls.at(-1)).toEqual({ method: 'PUT', path: knowerPath, body: { confidence: null } });
  });

  it('asks which character first when several know the note', async () => {
    const { client, knowers } = player([
      { entityId: 'mira', name: 'Mira' },
      { entityId: 'ash', name: 'Ash' },
    ]);
    const section = renderEpistemicSection({
      client,
      tenantId: 't',
      knowers,
      informationId: 'info',
    });
    await open(section.element);
    const pick = section.element.querySelector('select') as HTMLSelectElement;
    expect(pick.labels?.[0]?.textContent).toBe('As which character');
    expect([...pick.options].map((o) => o.textContent)).toEqual(['Mira', 'Ash']);
    pick.value = 'ash';
    pick.dispatchEvent(new Event('change'));
    const input = section.element.querySelector('input[type=number]') as HTMLInputElement;
    expect(input.labels?.[0]?.textContent).toBe('How sure Ash is (0 to 100)');
    expect(input.value).toBe('');
  });

  it('offers no confidence when none of the reader’s characters knows the note', async () => {
    const { client, knowers } = player([{ entityId: 'bo', name: 'Bo' }]);
    const section = renderEpistemicSection({
      client,
      tenantId: 't',
      knowers,
      informationId: 'info',
    });
    await open(section.element);
    expect(section.element.querySelector('input[type=number]')).toBeNull();
    expect(section.element.querySelector('select')).toBeNull();
  });

  it('shows the kind as text where a note is read, and changes no kind', async () => {
    const { client, calls, knowers } = player([{ entityId: 'mira', name: 'Mira' }], true);
    const section = renderEpistemicSection({
      client,
      tenantId: 't',
      kind: 'rumour',
      readOnly: true,
      knowers,
      informationId: 'info',
    });
    await open(section.element);
    expect(section.element.textContent).toContain('Kind: rumour');
    expect(section.element.querySelector('input:not([type=number])')).toBeNull();
    expect(section.kind()).toBeUndefined();
    expect(calls.some((c) => c.path.endsWith('epistemic-kinds'))).toBe(false);
    expect(section.element.querySelector('input[type=number]')).not.toBeNull();
  });
});

describe('saving a kind with the bundle', () => {
  const path = '/tenants/{tenant_id}/information/{information_id}';
  const editor = `GET ${path}/editor`;
  const draft = (epistemicKind?: string | null) => ({
    title: 'Note',
    type: 'note',
    isPublic: false,
    payloads: info().payloads,
    receipt: { id: 'info' },
    epistemicKind,
  });

  it('sends nothing new for a plain note (Z2)', async () => {
    const created = info();
    const { client, calls } = fakeClient({
      'POST /tenants/{tenant_id}/entities/{entity_id}/information': created,
      [editor]: created,
    });
    await saveInformationBundle({ client, tenantId: 't', entityId: 'e', draft: draft() });
    expect(calls[0]?.body).not.toHaveProperty('epistemic_kind');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('sends a kind on create', async () => {
    const created = info({ epistemic_kind: 'rumor' });
    const { client, calls } = fakeClient({
      'POST /tenants/{tenant_id}/entities/{entity_id}/information': created,
      [editor]: created,
    });
    await saveInformationBundle({ client, tenantId: 't', entityId: 'e', draft: draft('rumor') });
    expect(calls[0]?.body).toMatchObject({ epistemic_kind: 'rumor' });
  });

  it('patches only a changed kind, and null clears it', async () => {
    const original = info({ epistemic_kind: 'rumor' });
    const cleared = info();
    const { client, calls } = fakeClient({ [`PATCH ${path}`]: cleared, [editor]: cleared });
    await saveInformationBundle({ client, tenantId: 't', original, draft: draft(null) });
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ epistemic_kind: null });
  });
});
