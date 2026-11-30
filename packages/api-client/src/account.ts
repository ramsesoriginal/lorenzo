import { fetchAllPages, type LorenzoClient, unwrap } from './index';

/** What the web shell's bell asks of an app. */
type BellShell = { notifications(state: { count: number; href: string }): void };
/** What the web shell's library switcher asks of an app. */
type SwitcherShell = {
  libraries(
    choices: { id: string; name: string }[],
    current: string,
    onChange: (id: string) => void,
  ): void;
};

/**
 * The bell of the global bar (D18): the account's unread count, with the hub's page of them to go
 * to. Without the hub's address, or the count, it is not shown: nothing a page needs is lost.
 */
export async function showBell(
  client: LorenzoClient,
  shell: BellShell,
  hub: string | undefined,
): Promise<void> {
  if (!hub) return;

  try {
    const { total } = await unwrap(
      await client.GET('/me/notifications', {
        params: { query: { unread_only: true, page: 1, size: 1 } },
      }),
    );

    shell.notifications({ count: total, href: new URL('/notifications/', hub).href });
  } catch {
    // No bell.
  }
}

/**
 * The libraries the person can use, for the switcher of the global bar: shown for someone with two
 * or more. `onChange` takes the page to the chosen one.
 */
export async function showLibraries(
  client: LorenzoClient,
  shell: SwitcherShell,
  current: string | null,
  onChange: (id: string) => void,
): Promise<void> {
  try {
    const libraries = await fetchAllPages(async (page) =>
      unwrap(await client.GET('/tenants', { params: { query: { page, size: 100 } } })),
    );

    shell.libraries(
      libraries.map((library) => ({ id: library.id, name: library.name })),
      current ?? '',
      onChange,
    );
  } catch {
    // The switcher is a convenience.
  }
}
