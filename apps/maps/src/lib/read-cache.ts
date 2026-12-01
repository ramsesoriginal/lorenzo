import {
  createAppReads,
  HELD,
  identityPolicy,
  type Policy,
  viewerScope,
} from '@lorenzo/read-cache';

/**
 * What Maps keeps of its reads (ADR 0325): bounded session memory in front of fetch, never an
 * offline grant and never authorization. A library's reads are held in memory for a few seconds
 * under the viewer's scope; who the person is and where they may go (`/me`, `/tenants`,
 * `/app-links`) is also kept in the tab's `sessionStorage`. A Location's own reads stay in
 * memory only.
 */
export function mapPolicy(url: URL): Policy | null {
  const path = url.pathname;

  const identity = identityPolicy(url);
  if (identity) return identity;

  if (path === '/me/managed') return HELD;

  if (!path.startsWith('/tenants/')) return null;

  // A Map is read afresh on every open (ADR 0338): no window decides what a person may read.
  if (/^\/tenants\/[^/]+\/maps(\/|$)/.test(path)) return null;

  // Who may read something is asked fresh whenever it is shown, and a lookup is not worth keeping.
  if (path.endsWith('/access') || path.endsWith('/audience') || path.endsWith('/entities/resolve'))
    return null;

  return HELD;
}

export const mapReads = createAppReads({ app: 'maps', policy: mapPolicy });

export const readScope = viewerScope;
