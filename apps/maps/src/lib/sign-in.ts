import type { bindShell } from '@lorenzo/app-shell';
import { startPage } from '@lorenzo/web-auth';
import { client, unwrap } from './api';
import { isAuthConfigured, isAuthenticated, login, logout } from './auth';
import { API_BASE_URL } from './config';
import { message } from './dom';
import { mapReads, readScope } from './read-cache';

type Shell = NonNullable<ReturnType<typeof bindShell>>;
let started: Shell | null = null;

/** The shell this page started, for a page that says something in the status bar; null before it starts. */
export function currentShell(): Shell | null {
  return started;
}

export async function start() {
  const page = await startPage({
    app: 'maps',
    client,
    apiBaseUrl: API_BASE_URL,
    reads: mapReads,
    scopeOf: (me) => readScope(me.id),
    auth: { isAuthConfigured, isAuthenticated, login, logout },
    loadMe: async () => unwrap(await client.GET('/me')),
    message,
    signedOutText: 'Log in to see the Locations of your libraries.',
    // Another library has other Maps and Locations: it opens at its own.
    libraryAddress: (id) => `/?${new URLSearchParams({ tenant: id })}`,
    onBound: (shell) => {
      started = shell;
    },
  });
  return page?.me ?? null;
}
