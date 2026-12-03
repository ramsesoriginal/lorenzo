import { describe, expect, it, vi } from 'vitest';
import { createViewer, type LorenzoClient } from '../src';

const ok = (data: unknown) => ({ data, response: { ok: true, status: 200 } });
const me = {
  id: 'u1',
  locales: [],
  campaign_gm_grants: [{ id: 'c1' }, { id: 'elsewhere' }],
  memberships: [{ tenant_id: 't1', role: 'author' }],
  players: [{ tenant_id: 't1', campaign_id: 'c1', characters: [] }],
};

function viewer() {
  const GET = vi.fn(async (path: string) => {
    if (path === '/me') return ok(me);
    return ok({ items: [{ id: 'c1' }], page: 1, size: 100, total: 1, pages: 1 });
  });
  return { GET, ...createViewer({ GET } as unknown as LorenzoClient) };
}

describe('the viewer', () => {
  it('asks GET /me once however many questions follow', async () => {
    const { GET, viewerId, isTenantMember } = viewer();
    expect(await viewerId()).toBe('u1');
    expect(await isTenantMember('t1')).toBe(true);
    expect(GET.mock.calls.filter(([path]) => path === '/me')).toHaveLength(1);
  });

  it('is a GM only where a campaign of this library is one they GM', async () => {
    const { isCampaignGm } = viewer();
    expect(await isCampaignGm('t1')).toBe(true);
  });

  it('counts a membership as admin only for an owner or an organizer', async () => {
    const { isTenantAdmin } = viewer();
    expect(await isTenantAdmin('t1')).toBe(false);
  });

  it("takes the browser's languages when the profile names none", async () => {
    const { viewerLocales } = viewer();
    expect(await viewerLocales()).toEqual([...navigator.languages]);
  });

  it('lists only the seats of this library', async () => {
    const { seatsIn } = viewer();
    expect(await seatsIn('t1')).toHaveLength(1);
    expect(await seatsIn('t2')).toHaveLength(0);
  });
});
