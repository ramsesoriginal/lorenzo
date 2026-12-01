import { createLorenzoClient } from '@lorenzo/api-client';

/** What a page's API needs of the app's cache of reads (@lorenzo/read-cache). */
type Reads = {
  fetch: typeof fetch;
  clear(): void;
  suspend(): void;
  dropScoped(): void;
};

/**
 * The API of one app's pages: the typed client, reading through the app's cache, and `loadFile` for
 * a picture or a file behind the token. It also ties what a page holds to the page: leaving it
 * (a swap, a sign-out, the page cache) drops what was read for the person and the files made for it,
 * and a page restored from the back-forward cache is loaded again.
 */
export function createPageApi(options: {
  apiBaseUrl: string;
  getAccessToken: () => Promise<string | undefined>;
  reads: Reads;
}) {
  const { apiBaseUrl, getAccessToken, reads } = options;
  const client = createLorenzoClient({ baseUrl: apiBaseUrl, getAccessToken, fetch: reads.fetch });
  const files = new Set<string>();

  async function loadFile(payload: { url: string }) {
    const token = await getAccessToken();
    const response = await fetch(payload.url, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('This file is not available.');
    const url = URL.createObjectURL(await response.blob());
    files.add(url);
    return url;
  }

  if (typeof window !== 'undefined') {
    const clear = () => {
      for (const url of files) URL.revokeObjectURL(url);
      files.clear();
      document.querySelector('[data-page]')?.replaceChildren();
    };
    window.addEventListener('pagehide', () => {
      reads.dropScoped();
      clear();
    });
    window.addEventListener('lorenzo:sign-out', () => {
      reads.clear();
      clear();
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload();
    });
    document.addEventListener('astro:before-swap', () => {
      reads.suspend();
      clear();
    });
  }

  return { client, loadFile };
}
