import { accountPreferences } from '@lorenzo/api-client';
import { bindShell } from '@lorenzo/app-shell';
import { rememberTenantAddress, tenantAddress } from './addresses';
import { client, fetchAllPages, unwrap } from './api';
import { isAuthConfigured, isAuthenticated, login, logout } from './auth';
import { message } from './dom';
import { currentTenant, rememberTenant } from './lastTenant';
import { type PlayedCharacter, playedCharacters } from './played-characters';
import { calendarReads, readScope } from './read-cache';
import { appRegistry } from './registry';

// Whether the library has a clock to read: the tab of them is offered only then.
async function libraryHasClocks(tenantId: string): Promise<boolean> {
  const clocks = await unwrap(
    await client.GET('/tenants/{tenant_id}/clocks', { params: { path: { tenant_id: tenantId } } }),
  );

  return clocks.length > 0;
}

async function showUnread(shell: Shell): Promise<void> {
  try {
    const hub = (await appRegistry())?.apps.account_hub?.url;

    if (!hub) return;

    const { total } = await unwrap(
      await client.GET('/me/notifications', {
        params: { query: { unread_only: true, page: 1, size: 1 } },
      }),
    );

    shell.notifications({ count: total, href: new URL('/notifications/', hub).href });
  } catch {
    // No bell: nothing is lost that a page needs.
  }
}

export type Session = {
  tenantId: string;
  tenantName: string;
  canWrite: boolean;
  canCreateEntries: boolean;
  canOrderEvents: boolean;
  canReadEventOrder: boolean;
  /** The characters the viewer plays here, from the `/me` already read (ADR 0548). */
  characters: PlayedCharacter[];
};
type Shell = NonNullable<ReturnType<typeof bindShell>>;

let started: Shell | null = null;

/** The shell this page started, for a page that says something in the status bar; null before it starts. */
export function currentShell(): Shell | null {
  return started;
}

export async function start(): Promise<Session | null> {
  calendarReads.suspend();
  const shell = bindShell({
    themeKey: 'lorenzo:calendars:theme',
    preferences: accountPreferences(client),
    onLogin() {
      sessionStorage.setItem('lorenzo:calendars:return', location.pathname + location.search);
      void login().catch((e) => shell?.status(message(e), 'error'));
    },
    onLogout() {
      void logout();
    },
  });
  const marker = document.querySelector('[data-session]');
  if (!shell || !marker) return null;
  started = shell;
  shell.account({ state: 'checking' });
  shell.palette();
  // The registry, the viewer and the libraries do not wait for one another, and none of them blocks
  // the page: calendar reading does not depend on the registry.
  void appRegistry().then((registry) => {
    if (!registry) return;
    const hub = registry.apps.account_hub?.url;
    if (hub) shell.accountLink(hub);
    shell.apps(registry);
  });
  if (!isAuthConfigured()) {
    shell.account({ state: 'error', message: 'Sign-in is not set up' });
    shell.status('Sign-in for this calendar app is not set up yet.');
    return null;
  }
  try {
    if (!(await isAuthenticated())) {
      calendarReads.clear();
      shell.account({ state: 'signed-out' });
      shell.status('Log in to open the calendars in your libraries.');
      return null;
    }
    const [viewer, tenants] = await Promise.all([
      client.GET('/me').then(unwrap),
      fetchAllPages(async (page) =>
        unwrap(await client.GET('/tenants', { params: { query: { page, size: 100 } } })),
      ),
    ]);
    shell.account({ state: 'signed-in', label: viewer.email ?? undefined });
    // The bell (D18) is the account's unread count, with the hub's page of them to go to; without the
    // hub's address, or the count, it is not shown.
    void showUnread(shell);
    if (!marker.isConnected) return null;
    if (!tenants.length) {
      calendarReads.clear();
      shell.status('There are no libraries available to this account yet.');
      return null;
    }
    const explicit = new URLSearchParams(location.search).get('tenant');
    const requested = currentTenant();
    const tenant =
      (requested ? tenants.find((t) => t.id === requested || t.slug === requested) : undefined) ??
      (explicit ? undefined : tenants[0]);
    if (!tenant) {
      calendarReads.clear();
      shell.status(
        'This library is not available to this account. Open Calendars to choose a library.',
      );
      return null;
    }
    rememberTenant(tenant.id);
    for (const t of tenants) rememberTenantAddress(t.id, t.slug);
    const address = new URL(location.href);
    address.searchParams.set('tenant', tenantAddress(tenant.id));
    history.replaceState(history.state, '', address);
    shell.library(tenantAddress(tenant.id));
    shell.libraries(
      tenants.map((t) => ({ id: t.id, name: t.name })),
      tenant.id,
      (id) => {
        rememberTenant(id);
        location.assign(`/?tenant=${encodeURIComponent(tenantAddress(id))}`);
      },
    );

    // Entering a protected view revalidates access before anything held is drawn (ADR 0313).
    const access = await unwrap(
      await client.GET('/tenants/{tenant_id}/events/access', {
        params: { path: { tenant_id: tenant.id } },
      }),
    );
    const canOrderEvents = access.can_order;
    const canReadEventOrder = access.can_read_order;
    if (!marker.isConnected) return null;
    calendarReads.configure(
      readScope(viewer.id, tenant.id, tenant.role, {
        canOrder: access.can_order,
        canReadOrder: access.can_read_order,
        canRetainPrivate: access.can_retain_private,
      }),
    );
    shell.status('');
    shell.reveal();
    shell.statusBar({ sync: 'synced', syncedAt: new Date() });
    // Clocks are a tab for a library that has some (CS5), and for whoever can write, since that is
    // where the first one is made.
    if (['owner', 'orga', 'author'].includes(tenant.role)) shell.allow('clocks');
    else
      void libraryHasClocks(tenant.id).then(
        (has) => {
          if (has) shell.allow('clocks');
        },
        () => {},
      );
    return {
      tenantId: tenant.id,
      tenantName: tenant.name,
      canWrite: ['owner', 'orga', 'author'].includes(tenant.role),
      canCreateEntries: true,
      canOrderEvents,
      canReadEventOrder,
      characters: playedCharacters(viewer.players, tenant.id),
    };
  } catch (e) {
    calendarReads.clear();
    shell.account({ state: 'signed-out' });
    shell.status(message(e), 'error');
    return null;
  }
}
