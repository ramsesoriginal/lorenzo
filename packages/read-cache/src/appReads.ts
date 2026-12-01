import { createFetchCache, type FetchCache, type Policy } from './fetchCache';

/**
 * Who the person is and where they may go (`/me`, `/tenants`, `/app-links`): kept in the tab's
 * `sessionStorage` too, so a navigation that reloads the page does not ask for it again.
 */
export const IDENTITY: Policy = { freshMs: 15_000, staleMs: 600_000, persist: true };

/** A library's reads: held in memory for a few seconds under the viewer's scope. */
export const HELD: Policy = { freshMs: 10_000 };

/** The policy of the paths every app reads the same way, or null for any other path. */
export function identityPolicy(url: URL): Policy | null {
  const path = url.pathname;
  return path === '/me' || path === '/tenants' || path === '/app-links' ? IDENTITY : null;
}

/** The tab's `sessionStorage`, or null where there is none or it may not be touched. */
export function tabStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** The scope reads are kept under when the viewer alone decides what they may read. */
export function viewerScope(viewer: string): string {
  return JSON.stringify([viewer]);
}

/** One app's cache (ADR 0325): its own policy, the tab's storage, keys prefixed by the app. */
export function createAppReads(options: {
  app: string;
  policy: (url: URL) => Policy | null;
  isPureWrite?: (url: URL) => boolean;
  /** Another `fetch` than the browser's (tests). */
  fetch?: typeof fetch;
}): FetchCache {
  return createFetchCache({
    policy: options.policy,
    ...(options.isPureWrite ? { isPureWrite: options.isPureWrite } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    storage: tabStorage(),
    storagePrefix: `lorenzo.${options.app}.reads.`,
  });
}
