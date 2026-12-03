import { afterEach, describe, expect, it, vi } from 'vitest';
import { type LorenzoClient, pollDelay, showBell, showLibraries } from '../src';

function clientOf(answers: Record<string, unknown>): LorenzoClient {
  return {
    GET: vi.fn(async (path: string) => {
      const answer = answers[path];

      if (answer instanceof Error) throw answer;

      return { data: answer, response: new Response() };
    }),
  } as unknown as LorenzoClient;
}

describe('the bell', () => {
  it('shows the unread count with the hub’s page of them', async () => {
    const notifications = vi.fn();

    await showBell(
      clientOf({ '/me/notifications': { total: 3 } }),
      { notifications },
      'https://hub.test/',
    );
    expect(notifications).toHaveBeenCalledWith({
      count: 3,
      href: 'https://hub.test/notifications/',
    });
  });

  it('is not shown without the hub, or when the count cannot be read', async () => {
    const notifications = vi.fn();

    await showBell(clientOf({ '/me/notifications': { total: 3 } }), { notifications }, undefined);
    await showBell(
      clientOf({ '/me/notifications': new Error('offline') }),
      { notifications },
      'https://hub.test/',
    );
    expect(notifications).not.toHaveBeenCalled();
  });
});

describe('the bell keeps the count fresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function tab(visibilityState: 'visible' | 'hidden') {
    const listeners: (() => void)[] = [];
    const page = {
      visibilityState,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    };

    vi.stubGlobal('document', page);

    return { page, listeners };
  }

  it('asks again every minute while the tab is showing', async () => {
    vi.useFakeTimers();
    tab('visible');
    const notifications = vi.fn();
    const client = clientOf({ '/me/notifications': { total: 3 } });

    await showBell(client, { notifications }, 'https://hub.test/');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(notifications).toHaveBeenCalledTimes(2);
  });

  it('keeps what it showed and backs off when asking fails', async () => {
    vi.useFakeTimers();
    tab('visible');
    const notifications = vi.fn();
    const get = vi.fn(async () => {
      throw new Error('offline');
    });

    await showBell(
      { GET: get } as unknown as LorenzoClient,
      { notifications },
      'https://hub.test/',
    );
    await vi.advanceTimersByTimeAsync(119_000);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(get).toHaveBeenCalledTimes(2);
    expect(notifications).not.toHaveBeenCalled();
  });

  it('does not ask while the tab is hidden, and asks once when it comes back', async () => {
    vi.useFakeTimers();
    const { page, listeners } = tab('hidden');
    const notifications = vi.fn();
    const client = clientOf({ '/me/notifications': { total: 3 } });

    await showBell(client, { notifications }, 'https://hub.test/');
    await vi.advanceTimersByTimeAsync(300_000);
    expect(notifications).toHaveBeenCalledTimes(1);
    page.visibilityState = 'visible';
    for (const listener of listeners) listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(notifications).toHaveBeenCalledTimes(2);
  });
});

describe('pollDelay', () => {
  it('never polls a hidden tab', () => {
    expect(pollDelay(false, 0)).toBeNull();
  });

  it('asks every minute, backing off after failures to five minutes', () => {
    expect(pollDelay(true, 0)).toBe(60_000);
    expect(pollDelay(true, 1)).toBe(120_000);
    expect(pollDelay(true, 2)).toBe(240_000);
    expect(pollDelay(true, 9)).toBe(300_000);
  });
});

describe('the library switcher', () => {
  it('offers every library with the current one and where choosing goes', async () => {
    const libraries = vi.fn();
    const onChange = vi.fn();

    await showLibraries(
      clientOf({
        '/tenants': {
          items: [
            { id: 'a', name: 'A', role: 'owner' },
            { id: 'b', name: 'B' },
          ],
          pages: 1,
        },
      }),
      { libraries },
      'b',
      onChange,
    );
    expect(libraries).toHaveBeenCalledWith(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
      'b',
      onChange,
    );
  });

  it('stays out of the way when libraries cannot be read', async () => {
    const libraries = vi.fn();

    await showLibraries(clientOf({ '/tenants': new Error('no') }), { libraries }, null, () => {});
    expect(libraries).not.toHaveBeenCalled();
  });
});
