import {
  createAppReads,
  HELD,
  identityPolicy,
  type Policy,
  viewerScope,
} from '@lorenzo/read-cache';

/**
 * What Sessions keeps of its reads (ADR 0325): bounded session memory in front of fetch, never an
 * offline grant and never authorization (ADR 0317). A library's reads and the person's own lists
 * are held in memory for a few seconds under the viewer's scope; who the person is and where they
 * may go (`/me`, `/tenants`, `/app-links`) is also kept in the tab's `sessionStorage`. A
 * Session's notes and every other private body stay in memory only.
 */
export function sessionPolicy(url: URL): Policy | null {
  const path = url.pathname;

  const identity = identityPolicy(url);
  if (identity) return identity;

  if (path === '/me/sessions' || path === '/me/managed') return HELD;

  if (!path.startsWith('/tenants/')) return null;

  // Who may read something is asked fresh whenever it is shown, and a lookup is not worth keeping.
  if (path.endsWith('/access') || path.endsWith('/entities/resolve')) return null;

  return HELD;
}

export const sessionReads = createAppReads({ app: 'sessions', policy: sessionPolicy });

export const readScope = viewerScope;
