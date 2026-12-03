import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const shell = {
  account: vi.fn((s: { state: string }) => calls.push(`account:${s.state}`)),
  palette: vi.fn(),
  library: vi.fn(),
  accountLink: vi.fn(),
  apps: vi.fn(),
  status: vi.fn((t: string) => calls.push(`status:${t}`)),
  reveal: vi.fn(() => calls.push('reveal')),
  statusBar: vi.fn(),
  notifications: vi.fn(),
  libraries: vi.fn(),
};
vi.mock('@lorenzo/app-shell', () => ({ bindShell: vi.fn(() => shell) }));
vi.mock('@lorenzo/api-client', () => ({
  accountPreferences: vi.fn(),
  getAppLinks: vi.fn(async () => ({ apps: {} })),
  showBell: vi.fn(async () => {}),
  showLibraries: vi.fn(async () => {}),
}));

import { startPage } from '../src/startPage';

const reads = { fetch: fetch, clear: vi.fn(), configure: vi.fn() };
const base = {
  app: 'maps',
  client: {} as never,
  apiBaseUrl: 'https://api.test',
  reads,
  scopeOf: (me: { id: string }) => me.id,
  loadMe: async () => ({ id: 'u1', email: 'a@b.test' }),
  message: (e: unknown) => String(e),
  signedOutText: 'Log in please.',
  libraryAddress: (id: string) => `/?tenant=${id}`,
};

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  vi.stubGlobal('document', { querySelector: () => ({}) });
  vi.stubGlobal('location', { search: '?tenant=t1', pathname: '/x', assign: vi.fn() });
  vi.stubGlobal('sessionStorage', { setItem: vi.fn() });
});

describe('startPage', () => {
  it('says to log in when nobody is signed in, and clears what was read', async () => {
    const result = await startPage({
      ...base,
      auth: {
        isAuthConfigured: () => true,
        isAuthenticated: async () => false,
        login: async () => {},
        logout: async () => {},
      },
    });
    expect(result).toBeNull();
    expect(reads.clear).toHaveBeenCalled();
    expect(calls).toContain('status:Log in please.');
    expect(calls).toContain('account:signed-out');
  });

  it('scopes the reads to the person, starts the page, and shows the page', async () => {
    const onSignedIn = vi.fn();
    const result = await startPage({
      ...base,
      onSignedIn,
      auth: {
        isAuthConfigured: () => true,
        isAuthenticated: async () => true,
        login: async () => {},
        logout: async () => {},
      },
    });
    expect(result?.me.id).toBe('u1');
    expect(reads.configure).toHaveBeenCalledWith('u1');
    expect(onSignedIn).toHaveBeenCalledWith({ id: 'u1', email: 'a@b.test' });
    expect(calls).toContain('reveal');
    expect(shell.library).toHaveBeenCalledWith('t1');
  });

  it('shows a failure in words and stays signed out', async () => {
    const result = await startPage({
      ...base,
      loadMe: async () => {
        throw new Error('boom');
      },
      auth: {
        isAuthConfigured: () => true,
        isAuthenticated: async () => true,
        login: async () => {},
        logout: async () => {},
      },
    });
    expect(result).toBeNull();
    expect(shell.status).toHaveBeenCalledWith('Error: boom', 'error');
  });
});
