// What this page knows of the person looking (GET /me, GM and seat checks): packages/api-client's
// `createViewer`, bound to this app's client; the beings the viewer plays are this app's own.
import { createViewer } from '@lorenzo/api-client';
import { client } from './api';
import { charactersOf, type ViewerCharacter } from './viewerCharacters';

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

/** The characters the viewer plays in this library (their seats'), from the `GET /me` already read. */
export async function myCharacters(tenantId: string): Promise<ViewerCharacter[]> {
  return charactersOf(await seatsIn(tenantId));
}
