import { fetchAllPages, type LorenzoClient, MAX_PAGE_SIZE, unwrap } from './index';

/**
 * What a page knows of the person looking, from `GET /me` (asked once per page; a failed request
 * isn't kept, so the next caller tries again): whether they GM in or belong to a library, their
 * seats and their languages. All of it a convenience for showing or hiding things: the real
 * authorization boundary is each write's own server-side check.
 */
export function createViewer(client: LorenzoClient) {
  const fetchMe = async () => unwrap(await client.GET('/me'));
  let me: ReturnType<typeof fetchMe> | undefined;

  function getMe() {
    me ??= fetchMe().catch((e: unknown) => {
      me = undefined;
      throw e;
    });
    return me;
  }

  /** The campaigns of a library, as the viewer may list them. */
  async function listCampaigns(tenantId: string) {
    return fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/campaigns', {
          params: { path: { tenant_id: tenantId }, query: { page, size: MAX_PAGE_SIZE } },
        }),
      ),
    );
  }

  // GM-gating convention established in apps/loot-bot (isCampaignGm): campaign_gm_grants carries no
  // tenant_id, so a grant counts only if its campaign is one of this library's: a GM elsewhere is a
  // player here.
  async function gmCampaignsIn(tenantId: string) {
    const grants = new Set((await getMe()).campaign_gm_grants.map((campaign) => campaign.id));
    if (grants.size === 0) return [];
    return (await listCampaigns(tenantId)).filter((campaign) => grants.has(campaign.id));
  }

  return {
    getMe,
    listCampaigns,
    gmCampaignsIn,

    async isCampaignGm(tenantId: string): Promise<boolean> {
      return (await gmCampaignsIn(tenantId)).length > 0;
    },

    /** Whether the viewer holds a membership in the library, of any role (RFC 0040). */
    async isTenantMember(tenantId: string): Promise<boolean> {
      return (await getMe()).memberships.some((membership) => membership.tenant_id === tenantId);
    },

    /** Whether the viewer is an Owner or an Organizer of the library (ADR 0078, 0173). */
    async isTenantAdmin(tenantId: string): Promise<boolean> {
      return (await getMe()).memberships.some(
        (membership) =>
          membership.tenant_id === tenantId &&
          (membership.role === 'owner' || membership.role === 'orga'),
      );
    },

    /** The viewer's own user id. */
    async viewerId(): Promise<string> {
      return (await getMe()).id;
    },

    /** The languages on the viewer's profile, else the browser's (ADR 0108). */
    async viewerLocales(): Promise<string[]> {
      const locales = await getMe().then(
        (m) => m.locales,
        () => [],
      );
      return locales.length > 0 ? locales : [...navigator.languages];
    },

    /** The viewer's own seats in a library, one per campaign they play in. */
    async seatsIn(tenantId: string) {
      return (await getMe()).players.filter((seat) => seat.tenant_id === tenantId);
    },
  };
}
