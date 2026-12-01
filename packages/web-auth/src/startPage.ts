import {
  accountPreferences,
  getAppLinks,
  type LorenzoClient,
  showBell,
  showLibraries,
} from '@lorenzo/api-client';
import { bindShell, type Shell } from '@lorenzo/app-shell';

/** What a page needs of the person once signed in. */
type Me = { id: string; email?: string | null };

export type StartPageOptions<M extends Me> = {
  /** The app's short name: `maps` gives the theme key and the return address. */
  app: string;
  client: LorenzoClient;
  apiBaseUrl: string;
  /** The app's cache of reads: the registry goes through it, and it is scoped to the person. */
  reads: {
    fetch: typeof fetch;
    clear(): void;
    configure(scope: string): void;
  };
  scopeOf(me: M): string;
  auth: {
    isAuthConfigured(): boolean;
    isAuthenticated(): Promise<boolean>;
    login(): Promise<void>;
    logout(): Promise<void>;
  };
  loadMe(): Promise<M>;
  message(error: unknown): string;
  /** What the page says to someone who is not signed in. */
  signedOutText: string;
  /** Where another library opens, as an address. */
  libraryAddress(id: string): string;
  /** Called as soon as the shell is bound, for a page that reaches it before the person is known. */
  onBound?(shell: Shell): void;
  /** What else the page starts for a signed-in person, before it is shown. */
  onSignedIn?(me: M): void;
  /** The element that marks a page that starts the session (default `[data-session]`). */
  pageSelector?: string;
};

/**
 * The start of a page of a Lorenzo web app: the shell is bound, the account menu, the registry of
 * the other apps, then the session - the bell, the status bar and the library switcher when the
 * person is signed in, a line asking them to log in when not. Returns the person, or null.
 */
export async function startPage<M extends Me>(
  options: StartPageOptions<M>,
): Promise<{ me: M; shell: Shell } | null> {
  const { client, reads, auth, message } = options;
  const shell = bindShell({
    themeKey: `lorenzo:${options.app}:theme`,
    preferences: accountPreferences(client),
    onLogin() {
      sessionStorage.setItem(`lorenzo:${options.app}:return`, location.pathname + location.search);
      void auth.login().catch((error) => shell?.status(message(error), 'error'));
    },
    onLogout() {
      void auth.logout();
    },
  });
  if (!shell || !document.querySelector(options.pageSelector ?? '[data-session]')) return null;
  options.onBound?.(shell);
  shell.account({ state: 'checking' });
  shell.palette();
  // The links that belong to a library name the one the address names.
  const tenant = new URLSearchParams(location.search).get('tenant');
  shell.library(tenant);
  // The registry does not hold the page up.
  void getAppLinks(options.apiBaseUrl, reads.fetch)
    .then((registry) => {
      if (registry.apps.account_hub) shell.accountLink(registry.apps.account_hub.url);
      shell.apps(registry);
    })
    .catch(() => {});
  try {
    if (!auth.isAuthConfigured() || !(await auth.isAuthenticated())) {
      reads.clear();
      shell.account({ state: 'signed-out' });
      shell.status(options.signedOutText);
      return null;
    }
    const me = await options.loadMe();
    reads.configure(options.scopeOf(me));
    options.onSignedIn?.(me);
    shell.account(me.email ? { state: 'signed-in', label: me.email } : { state: 'signed-in' });
    shell.status('');
    shell.reveal();
    shell.statusBar({ sync: 'synced', syncedAt: new Date() });
    void getAppLinks(options.apiBaseUrl, reads.fetch)
      .then((registry) => showBell(client, shell, registry.apps.account_hub?.url))
      .catch(() => {});
    void showLibraries(client, shell, tenant, (id) => location.assign(options.libraryAddress(id)));
    return { me, shell };
  } catch (error) {
    shell.account({ state: 'signed-out' });
    shell.status(message(error), 'error');
    return null;
  }
}
