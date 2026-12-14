import { createLorenzoClient } from '@lorenzo/api-client';
import { getAccessToken } from './auth';
import { API_BASE_URL } from './config';
import { forgetReads, wrote } from './shared-read';

export { fetchAllPages, LorenzoApiError, unwrap } from '@lorenzo/api-client';
export const client = createLorenzoClient({
  baseUrl: API_BASE_URL,
  getAccessToken,
  // A write makes the reads kept for the page stale, and forgets what it names, before it is sent
  // and once it is answered (ADR 0556).
  fetch: async (input) => {
    const write = input instanceof Request && input.method !== 'GET' && input.method !== 'HEAD';
    if (write) wrote(input.url);
    try {
      const response = await fetch(input, { cache: 'no-store' });
      // Refused: what is kept may hold what this viewer may no longer read.
      if ([401, 403].includes(response.status) || (write && response.status === 404)) forgetReads();
      return response;
    } finally {
      if (write) wrote(input.url);
    }
  },
});
const files = new Set<string>();
export async function loadFile(payload: { url: string }) {
  const url = new URL(payload.url, API_BASE_URL);
  if (url.origin !== new URL(API_BASE_URL).origin)
    throw new Error('This picture is not available.');
  const response = await fetch(url, {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${await getAccessToken()}` },
  });
  if (!response.ok) throw new Error('This picture is not available.');
  const local = URL.createObjectURL(await response.blob());
  files.add(local);
  return local;
}
function clear() {
  forgetReads();
  for (const url of files) URL.revokeObjectURL(url);
  files.clear();
  document.querySelector('[data-page]')?.replaceChildren();
}
window.addEventListener('lorenzo:sign-out', clear);
window.addEventListener('pagehide', clear);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
