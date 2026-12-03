// What this page knows of the person looking (GET /me, GM and seat checks): packages/api-client's
// `createViewer`, bound to this app's client.
import { createViewer } from '@lorenzo/api-client';
import { client } from './api';

export const { isCampaignGm, isTenantMember, isTenantAdmin, viewerId, viewerLocales, seatsIn } =
  createViewer(client);
