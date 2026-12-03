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

const POLL_MS = 60_000;
const BACKOFF_CAP_MS = 5 * 60_000;

/**
 * Milliseconds to wait before asking for the unread count again, or null to not ask at all: never
 * while the tab is hidden (it asks once when it comes back), every minute normally, and doubling
 * after each failure in a row up to five minutes.
 */
export function pollDelay(visible: boolean, failures: number): number | null {
  if (!visible) return null;

  return Math.min(POLL_MS * 2 ** Math.max(0, failures), BACKOFF_CAP_MS);
}

/** Whether the tab is showing; without a page (a test, a worker) nothing polls. */
type Tab = { visibilityState: string; addEventListener(type: string, listener: () => void): void };
const tab = (): Tab | undefined => (globalThis as { document?: Tab }).document;
const visible = () => tab()?.visibilityState === 'visible';

/**
 * The bell of the global bar (D18): the account's unread count, with the hub's page of them to go
 * to. It asks on load, on coming back to the tab and every minute while the tab is visible; failing,
 * it keeps what it showed and backs off. Without the hub's address it is not shown: nothing a page
 * needs is lost. Resolves once the first answer is in.
 */
export async function showBell(
  client: LorenzoClient,
  shell: BellShell,
  hub: string | undefined,
): Promise<void> {
  if (!hub) return;

  const href = new URL('/notifications/', hub).href;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function ask(): Promise<void> {
    clearTimeout(timer);

    try {
      const { total } = await unwrap(
        await client.GET('/me/notifications', {
          params: { query: { unread_only: true, page: 1, size: 1 } },
        }),
      );

      shell.notifications({ count: total, href });
      failures = 0;
    } catch {
      failures++;
    }

    const delay = pollDelay(visible(), failures);

    if (delay !== null) timer = setTimeout(() => void ask(), delay);
  }

  tab()?.addEventListener('visibilitychange', () => {
    if (visible()) void ask();
  });
  await ask();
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
