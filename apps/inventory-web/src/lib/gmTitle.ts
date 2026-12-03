// What a campaign calls its game master (ADR 0294). A campaign carries `gm_title` and
// `gm_title_plural`, always set by the API ("GM" and "GMs" until the campaign names its own), so
// nothing here defaults them per campaign. Every text about a campaign's things takes its words
// from `gmWords`; a text about no one campaign, or about several that disagree, says "GM".
import { DEFAULT_GM_WORDS, type GmTitled, type GmWords, gmWords } from '@lorenzo/api-client';
import { client, fetchAllPages, MAX_PAGE_SIZE, unwrap } from './api';
import { seatsIn } from './me';

export { DEFAULT_GM_WORDS, type GmTitled, type GmWords, gmWords } from '@lorenzo/api-client';

// A tenant's campaigns, fetched once per page; a failure isn't kept.
const campaignLists = new Map<string, Promise<readonly (GmTitled & { id: string })[]>>();

function campaignsOf(tenantId: string) {
  let known = campaignLists.get(tenantId);

  if (!known) {
    known = fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants/{tenant_id}/campaigns', {
          params: { path: { tenant_id: tenantId }, query: { page, size: MAX_PAGE_SIZE } },
        }),
      ),
    );
    known.catch(() => campaignLists.delete(tenantId));
    campaignLists.set(tenantId, known);
  }

  return known;
}

// The campaigns a being plays in, as ids: its roster's, else the viewer's own seats that hold it.
async function campaignIdsOf(tenantId: string, entityId: string): Promise<string[]> {
  try {
    const character = await unwrap(
      await client.GET('/tenants/{tenant_id}/characters/{character_id}', {
        params: { path: { tenant_id: tenantId, character_id: entityId } },
      }),
    );

    return character.players.map((player) => player.campaign_id);
  } catch {
    const seats = await seatsIn(tenantId);

    return seats
      .filter((seat) => seat.characters.some((c) => c.entity_id === entityId))
      .map((seat) => seat.campaign_id);
  }
}

const beingWords = new Map<string, Promise<GmWords>>();

/**
 * The words for the game masters of the campaigns a being is in, which is what a text about it
 * or about what it holds says. "GM" when it has no known campaign (a bare being, none given) or
 * when they can't be read: never knowing is not a reason to fail a surface.
 */
export function gmWordsOfBeing(tenantId: string, entityId: string | null): Promise<GmWords> {
  if (!entityId) return Promise.resolve(DEFAULT_GM_WORDS);

  const key = `${tenantId}/${entityId}`;
  let known = beingWords.get(key);

  if (!known) {
    known = (async () => {
      try {
        const [campaigns, ids] = await Promise.all([
          campaignsOf(tenantId),
          campaignIdsOf(tenantId, entityId),
        ]);
        const wanted = new Set(ids);
        const found = campaigns.filter((campaign) => wanted.has(campaign.id));

        // A campaign the viewer can't list is one whose words aren't known: not every campaign
        // involved agrees, as far as anyone can tell.
        return found.length === wanted.size ? gmWords(found) : DEFAULT_GM_WORDS;
      } catch {
        // Not remembered: the next surface asks again.
        beingWords.delete(key);

        return DEFAULT_GM_WORDS;
      }
    })();
    beingWords.set(key, known);
  }

  return known;
}
