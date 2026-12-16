// Who is signed in and which repository is open. Everything that needs a network or the Authgear
// SDK is loaded only when sign-in is configured, so the bare page still works without it.

import { authoredRepositories, repositoryToOpen, type TenantSummary } from '../lib/repositories';
import { type Reading, readingOf } from './liveBanner';

export type Session =
  | { kind: 'unconfigured' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string }
  | {
      kind: 'signed-in';
      userId: string;
      name: string;
      repositories: TenantSummary[];
      current: TenantSummary | null;
      /** How libraries read the open repository, for the banner about what its edits do. */
      reading: Reading;
    };

const REPO_KEY = 'bench:repo:';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function loadSession(): Promise<Session> {
  const auth = await import('../lib/auth');
  if (!auth.isAuthConfigured()) return { kind: 'unconfigured' };
  try {
    if (!(await auth.isAuthenticated())) return { kind: 'signed-out' };
    const { client, fetchAllPages, unwrap, MAX_PAGE_SIZE } = await import('../lib/api');
    const me = await unwrap(await client.GET('/me'));
    const tenants = await fetchAllPages(
      async (page) =>
        await unwrap(
          await client.GET('/tenants', {
            params: { query: { kind: 'repository', page, size: MAX_PAGE_SIZE } },
          }),
        ),
    );
    const repositories = authoredRepositories(tenants);
    const current = repositoryToOpen(repositories, read(REPO_KEY + me.id));
    return {
      kind: 'signed-in',
      userId: me.id,
      name: me.display_name ?? me.nickname ?? me.email ?? 'You',
      repositories,
      current,
      reading: current ? await readingOfRepository(current.id) : 'none',
    };
  } catch (e) {
    return { kind: 'error', message: e instanceof Error ? e.message : 'Could not sign in.' };
  }
}

/**
 * How libraries read a repository: nothing for a draft, live for a published private one, through
 * its release for a protected or public one. A failed read says nothing: the banner is a notice, a
 * wrong one is worse than none, and a missing one must not stop the editor from opening.
 */
async function readingOfRepository(tenantId: string): Promise<Reading> {
  try {
    const { client, unwrap } = await import('../lib/api');
    const path = { tenant_id: tenantId };
    const tenant = await unwrap(await client.GET('/tenants/{tenant_id}', { params: { path } }));
    if (tenant.published_at === null) return 'none';
    // Any member reads the profile, which is where the visibility is.
    const profile = await unwrap(
      await client.GET('/tenants/{tenant_id}/profile', { params: { path } }),
    );
    return readingOf(true, profile.visibility);
  } catch {
    return 'none';
  }
}

export function chooseRepository(userId: string, id: string) {
  try {
    localStorage.setItem(REPO_KEY + userId, id);
  } catch {
    /* not remembered */
  }
}

/** What the device keeps about the person who is leaving: the next sign-in starts empty. */
export function forgetPerson() {
  try {
    for (const k of Object.keys(localStorage))
      if (k.startsWith(REPO_KEY)) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

export async function signIn() {
  await (await import('../lib/auth')).login();
}

export async function signOut() {
  forgetPerson();
  await (await import('../lib/auth')).logout();
}
