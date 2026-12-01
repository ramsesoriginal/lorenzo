import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  configure: vi.fn(async () => {}),
  startAuthentication: vi.fn(async () => {}),
  finishAuthentication: vi.fn(async () => {}),
  logout: vi.fn(async () => {}),
  refreshAccessTokenIfNeeded: vi.fn(async () => {}),
  accessToken: 'token-1',
  sessionState: 'AUTHENTICATED',
}));
vi.mock('@authgear/web', () => ({
  default: sdk,
  SessionState: { Authenticated: 'AUTHENTICATED' },
}));

import { createAuth } from '../src/index';

const hidden: string[] = [];
const events: string[] = [];
const assign = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  hidden.length = 0;
  events.length = 0;
  vi.stubGlobal('window', {
    location: { origin: 'https://app.test', assign },
    dispatchEvent: (e: Event) => events.push(e.type),
  });
  vi.stubGlobal('document', {
    querySelector: () => ({ setAttribute: (n: string) => hidden.push(n) }),
  });
});

describe('createAuth', () => {
  it('says whether it is configured, and refuses to run when it is not', async () => {
    const none = createAuth({ endpoint: undefined, clientId: undefined });
    expect(none.isAuthConfigured()).toBe(false);
    await expect(none.login()).rejects.toThrow(/not configured/);
    expect(createAuth({ endpoint: 'https://a', clientId: 'c' }).isAuthConfigured()).toBe(true);
  });

  it('configures once and sends the person back to the slash-suffixed redirect page', async () => {
    const auth = createAuth({ endpoint: 'https://a', clientId: 'c' });
    await auth.login();
    await auth.getAccessToken();
    expect(sdk.configure).toHaveBeenCalledTimes(1);
    expect(sdk.startAuthentication).toHaveBeenCalledWith({
      redirectURI: 'https://app.test/auth/redirect/',
    });
  });

  it('forgets the earlier person before a sign-in finishes, and this one on the way out', async () => {
    const seen: string[] = [];
    const auth = createAuth({
      endpoint: 'https://a',
      clientId: 'c',
      onSignedIn: () => seen.push('in'),
      onSignedOut: () => seen.push('out'),
    });
    await auth.completeLogin();
    await auth.logout();
    expect(seen).toEqual(['in', 'out']);
    expect(events).toEqual(['lorenzo:sign-out']);
    expect(hidden).toEqual(['hidden']);
    expect(sdk.logout).toHaveBeenCalledWith({ redirectURI: 'https://app.test', force: true });
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('reads the session state and the token', async () => {
    const auth = createAuth({ endpoint: 'https://a', clientId: 'c' });
    expect(await auth.isAuthenticated()).toBe(true);
    expect(await auth.getAccessToken()).toBe('token-1');
    expect(sdk.refreshAccessTokenIfNeeded).toHaveBeenCalled();
  });
});
