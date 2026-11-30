import { accountPreferences, getAppLinks, showBell, showLibraries } from '@lorenzo/api-client';
import { bindShell } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { isAuthConfigured, isAuthenticated, login, logout } from './auth';
import { API_BASE_URL } from './config';
import { message } from './dom';
import { bindSessionPrefetch } from './prefetch';
import { readScope, sessionReads } from './read-cache';

type Shell = NonNullable<ReturnType<typeof bindShell>>;
let started: Shell | null = null;

/** The shell this page started, for a page that says something in the status bar; null before it starts. */
export function currentShell(): Shell | null {
  return started;
}

export async function start() {
  const shell = bindShell({
    themeKey: 'lorenzo:sessions:theme',
    preferences: accountPreferences(client),
    onLogin() {
      sessionStorage.setItem('lorenzo:sessions:return', location.pathname + location.search);
      void login().catch((error) => shell?.status(message(error), 'error'));
    },
    onLogout() {
      void logout();
    },
  });
  if (!shell || !document.querySelector('[data-session]')) return null;
  started = shell;
  shell.account({ state: 'checking' });
  shell.palette();
  // The links that belong to a library name the one the address names.
  const tenant = new URLSearchParams(location.search).get('tenant');
  shell.library(tenant);
  // The registry does not hold the page up.
  void getAppLinks(API_BASE_URL, sessionReads.fetch)
    .then((registry) => {
      if (registry.apps.account_hub) shell.accountLink(registry.apps.account_hub.url);
      shell.apps(registry);
    })
    .catch(() => {});
  try {
    if (!isAuthConfigured() || !(await isAuthenticated())) {
      sessionReads.clear();
      shell.account({ state: 'signed-out' });
      shell.status('Log in to prepare Sessions and read your group’s notes.');
      return null;
    }
    const me = await unwrap(await client.GET('/me'));
    sessionReads.configure(readScope(me.id));
    bindSessionPrefetch();
    shell.account({ state: 'signed-in', label: me.email ?? undefined });
    shell.status('');
    shell.reveal();
    shell.statusBar({ sync: 'synced', syncedAt: new Date() });
    void getAppLinks(API_BASE_URL, sessionReads.fetch)
      .then((registry) => showBell(client, shell, registry.apps.account_hub?.url))
      .catch(() => {});
    void showLibraries(client, shell, tenant, (id) => {
      // Another library has other Sessions: it opens at its own.
      location.assign(`/?${new URLSearchParams({ tenant: id })}`);
    });
    return me;
  } catch (error) {
    shell.account({ state: 'signed-out' });
    shell.status(message(error), 'error');
    return null;
  }
}
