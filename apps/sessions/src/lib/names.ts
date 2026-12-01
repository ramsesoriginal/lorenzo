import { createLibraryDirectory } from '@lorenzo/api-client';
import { client } from './api';

// What this app knows of the person's libraries (@lorenzo/api-client). The campaign's name is its own.
const libraries = createLibraryDirectory(client);
const campaigns = new Map<string, Promise<string | null>>();

export const { libraryName, libraryNames } = libraries;

/** Whether the person may write to calendars in a library: the rule Calendars itself uses. */
export const canEditCalendars = libraries.canWriteIn;

export function campaignName(tenant: string, campaign: string) {
  const key = `${tenant}/${campaign}`;
  let name = campaigns.get(key);
  if (!name) {
    name = client
      .GET('/tenants/{tenant_id}/campaigns/{campaign_id}', {
        params: { path: { tenant_id: tenant, campaign_id: campaign } },
      })
      .then((result) => (result.response.ok && result.data ? result.data.name : null))
      .catch(() => null);
    campaigns.set(key, name);
  }
  return name;
}

// A name is read for one person; the next one to sign in reads their own.
if (typeof window !== 'undefined')
  window.addEventListener('lorenzo:sign-out', () => campaigns.clear());
