// What this page knows of the person looking (GET /me, GM and seat checks): packages/api-client's
// `createViewer`, bound to this app's client; the beings the viewer plays are this app's own.
import { createViewer } from '@lorenzo/api-client';
import { client } from './api';

export const {
  getMe,
  listCampaigns,
  gmCampaignsIn,
  isCampaignGm,
  isTenantMember,
  viewerId,
  viewerLocales,
  seatsIn,
} = createViewer(client);

/** The beings the viewer plays in this library (their seats' characters), by entity id. */
export async function myBeingIds(tenantId: string): Promise<Set<string>> {
  const seats = await seatsIn(tenantId);
  return new Set(seats.flatMap((seat) => seat.characters.map((character) => character.entity_id)));
}
