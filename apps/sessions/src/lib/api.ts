import { createPageApi } from '@lorenzo/web-auth';
import { getAccessToken } from './auth';
import { API_BASE_URL } from './config';
import { sessionReads } from './read-cache';

export type { Schema } from '@lorenzo/api-client';
export { fetchAllPages, LorenzoApiError, unwrap } from '@lorenzo/api-client';

// The client reads through this app's cache, and what a page holds is tied to the page (@lorenzo/web-auth).
export const { client, loadFile } = createPageApi({
  apiBaseUrl: API_BASE_URL,
  getAccessToken,
  reads: sessionReads,
});
