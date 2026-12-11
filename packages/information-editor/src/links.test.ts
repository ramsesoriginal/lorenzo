// @vitest-environment jsdom
import { LorenzoApiError, type LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it, vi } from 'vitest';
import { renderEpistemicSection } from './epistemic';
import { renderLinks } from './links';

type Call = { method: string; path: string; body?: unknown; query?: unknown };

function fakeClient(responses: Record<string, unknown>): { client: LorenzoClient; calls: Call[] } {
  const calls: Call[] = [];
  const handle =
    (method: string) =>
    async (
      path: string,
      init: { body?: unknown; params?: { path?: Record<string, string>; query?: unknown } } = {},
    ) => {
      calls.push({ method, path, body: init.body, query: init.params?.query });
      const key = `${method} ${path}`;
      if (!(key in responses)) throw new Error(`unexpected ${key}`);
      const answer = responses[key];
      const data =
        typeof answer === 'function' ? answer(init.params?.path ?? {}, init.params?.query) : answer;
      return { data, response: new Response(null, { status: 200 }) };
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

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const T = '/tenants/{tenant_id}';
const titles: Record<string, string> = {
  info: 'The claim',
  diary: 'Mira’s diary',
  letter: 'A letter',
  song: 'A song',
};
const page = (ids: string[], pageNo = 1, pages = 1) => ({
  items: ids.map((id) => ({ id, title: titles[id] ?? id })),
  total: ids.length,
  page: pageNo,
  size: 50,
  pages,
});
const verdict = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  claim_information_id: 'info',
  evidence_information_id: 'diary',
  verdict: 'refutes',
  supersedes_verdict_id: null,
  created_at: `2026-12-0${id.length}`,
  ...over,
});
const empty = {
  outcome: 'unresolved',
  verdicts_on_claim: [],
  verdicts_as_evidence: [],
  derived_from: [],
  retold_by: [],
};
const full = {
  outcome: 'refuted',
  verdicts_on_claim: [verdict('v1')],
  verdicts_as_evidence: [verdict('v2', { claim_information_id: 'letter', verdict: 'confirms' })],
  derived_from: [{ id: 'd1', from_information_id: 'info', to_information_id: 'song' }],
  retold_by: [],
};

function api(links: unknown, extra: Record<string, unknown> = {}) {
  return fakeClient({
    [`GET ${T}/information/{information_id}/links`]: links,
    [`GET ${T}/information/{information_id}`]: (path: Record<string, string>) => ({
      id: path.information_id,
      title: titles[path.information_id ?? ''] ?? '?',
    }),
    [`GET ${T}/information`]: (_: unknown, query: { epistemic_kind?: string[] }) =>
      query?.epistemic_kind ? page(['letter']) : page(['info', 'letter', 'song']),
    [`GET ${T}/entities/{entity_id}/information`]: page(['info', 'diary']),
    [`GET ${T}/information/epistemic-kinds`]: [],
    ...extra,
  });
}

const button = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
const select = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll('select')].find(
    (s) => s.labels?.[0]?.textContent === label,
  ) as HTMLSelectElement;
const choose = (s: HTMLSelectElement, value: string) => {
  s.value = value;
  s.dispatchEvent(new Event('change'));
};

describe('verdicts and retellings in the section', () => {
  it('reads nothing before the section is opened, then shows the outcome', async () => {
    const { client, calls } = api(empty);
    const section = renderEpistemicSection({
      client,
      tenantId: 't',
      readOnly: true,
      informationId: 'info',
    });
    expect(calls).toHaveLength(0);
    section.element.open = true;
    section.element.dispatchEvent(new Event('toggle'));
    await flush();
    expect(section.element.textContent).toContain('Outcome: Unresolved');
    expect(section.element.querySelector('h4')).toBeNull();
    expect(calls.filter((c) => c.path.endsWith('/links'))).toHaveLength(1);
  });

  it.each([
    ['partial', 'Partly true'],
    ['contested', 'Contested'],
    ['confirmed', 'Confirmed'],
  ])('labels the outcome %s as %s', async (outcome, label) => {
    const { client } = api({ ...empty, outcome });
    const element = await renderLinks({ client, tenantId: 't', informationId: 'info' });
    expect(element.textContent).toContain(`Outcome: ${label}`);
  });

  it('lists the links read-only, with no write controls', async () => {
    const { client } = api(full);
    const element = await renderLinks({
      client,
      tenantId: 't',
      informationId: 'info',
      readOnly: true,
    });
    const text = element.textContent ?? '';
    expect(text).toContain('Outcome: Refuted');
    expect([...element.querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
      'Verdicts on this note',
      'Used as evidence for',
      'Retells',
    ]);
    expect(text).toContain('Refutes — judged by «Mira’s diary» (current)');
    expect(text).toContain('Confirms «A letter» (current)');
    expect(text).toContain('«A song»');
    expect(element.querySelector('button, select, input')).toBeNull();
  });

  it('adds a verdict with the chosen verb and evidence', async () => {
    const { client, calls } = api(empty, {
      [`POST ${T}/information/{information_id}/verdicts`]: {},
    });
    const element = await renderLinks({
      client,
      tenantId: 't',
      informationId: 'info',
      entityId: 'e',
    });
    choose(select(element, 'Verdict'), 'confirms');
    choose(select(element, 'Evidence note'), 'diary');
    button(element, 'Add verdict').click();
    await flush();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      evidence_information_id: 'diary',
      verdict: 'confirms',
    });
    expect(calls.filter((c) => c.path.endsWith('/links'))).toHaveLength(2);
    expect(element.textContent).toContain('Verdict saved.');
  });

  it('replaces the newest visible head', async () => {
    const links = {
      ...empty,
      outcome: 'contested',
      verdicts_on_claim: [
        verdict('v1'),
        verdict('v22', { supersedes_verdict_id: 'v1' }),
        verdict('v333', { verdict: 'confirms' }),
      ],
    };
    const { client, calls } = api(links, {
      [`POST ${T}/information/{information_id}/verdicts`]: {},
    });
    const element = await renderLinks({ client, tenantId: 't', informationId: 'info' });
    choose(select(element, 'Evidence note'), 'letter');
    button(element, 'Replace verdict').click();
    await flush();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      evidence_information_id: 'letter',
      verdict: 'confirms',
      supersedes_verdict_id: 'v333',
    });
  });

  it('removes a link with DELETE', async () => {
    const { client, calls } = api(full, {
      [`DELETE ${T}/information-verdicts/{verdict_id}`]: undefined,
      [`DELETE ${T}/information-derivations/{derivation_id}`]: undefined,
    });
    const element = await renderLinks({ client, tenantId: 't', informationId: 'info' });
    const removes = [...element.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Remove',
    );
    expect(removes).toHaveLength(3);
    removes[2]?.click();
    await flush();
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(
      `${T}/information-derivations/{derivation_id}`,
    );
  });

  it('adds a retelling source', async () => {
    const { client, calls } = api(empty, {
      [`POST ${T}/information/{information_id}/derivations`]: {},
    });
    const element = await renderLinks({ client, tenantId: 't', informationId: 'info' });
    choose(select(element, 'This note retells…'), 'song');
    button(element, 'Add retelling source').click();
    await flush();
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      path: `${T}/information/{information_id}/derivations`,
      body: { to_information_id: 'song' },
    });
  });

  it('offers this entry’s notes first, never the note itself, and narrows by kind', async () => {
    const { client, calls } = api(empty);
    const element = await renderLinks({
      client,
      tenantId: 't',
      informationId: 'info',
      entityId: 'e',
    });
    const picker = select(element, 'Evidence note');
    expect([...picker.querySelectorAll('optgroup')].map((g) => g.label)).toEqual([
      'On this entry',
      'Library, newest first',
    ]);
    const values = () => [...picker.options].map((o) => o.value);
    expect(values()).toEqual(['', 'diary', 'letter', 'song']);
    const kind = picker.parentElement?.querySelector('input') as HTMLInputElement;
    expect(kind.labels?.[0]?.textContent).toBe('Narrow by kind');
    kind.value = 'rumour';
    kind.dispatchEvent(new Event('change'));
    await flush();
    expect(values()).toEqual(['', 'diary', 'letter']);
    expect(
      calls.some((c) => (JSON.stringify(c.query) ?? '').includes('"epistemic_kind":["rumour"]')),
    ).toBe(true);
  });

  it('shows a refusal and changes nothing', async () => {
    const { client, calls } = api(empty, {
      [`POST ${T}/information/{information_id}/verdicts`]: () => {
        throw new LorenzoApiError('A verdict already exists.', 409, 'verdict_exists');
      },
    });
    const element = await renderLinks({ client, tenantId: 't', informationId: 'info' });
    choose(select(element, 'Evidence note'), 'letter');
    button(element, 'Add verdict').click();
    await flush();
    expect(element.querySelector(':scope > [role=status]')?.textContent).toBe(
      'A verdict already exists.',
    );
    expect(calls.filter((c) => c.path.endsWith('/links'))).toHaveLength(1);
  });
});
