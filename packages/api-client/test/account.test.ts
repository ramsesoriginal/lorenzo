import { describe, expect, it, vi } from 'vitest';
import { type LorenzoClient, showBell, showLibraries } from '../src';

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
