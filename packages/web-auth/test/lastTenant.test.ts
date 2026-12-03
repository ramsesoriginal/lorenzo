import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  currentTenant,
  forgetTenant,
  getLastTenant,
  LAST_TENANT_EVENT,
  rememberTenant,
} from '../src/lastTenant';

const store = new Map<string, string>();
const events: string[] = [];

beforeEach(() => {
  store.clear();
  events.length = 0;
  vi.stubGlobal(
    'CustomEvent',
    class {
      constructor(public type: string) {}
    },
  );
  vi.stubGlobal('window', {
    location: { search: '' },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    dispatchEvent: (e: { type: string }) => events.push(e.type),
  });
});

describe('the remembered library', () => {
  it('remembers one, tells the header, and forgets it again', () => {
    expect(getLastTenant()).toBeNull();
    rememberTenant('t1');
    expect(getLastTenant()).toBe('t1');
    expect(events).toEqual([LAST_TENANT_EVENT]);
    forgetTenant();
    expect(getLastTenant()).toBeNull();
  });

  it('prefers the URL to the remembered one', () => {
    rememberTenant('t1');
    expect(currentTenant()).toBe('t1');
    (window as unknown as { location: { search: string } }).location.search = '?tenant=t2';
    expect(currentTenant()).toBe('t2');
  });

  it('behaves as if nothing was remembered when storage throws', () => {
    (window as unknown as { localStorage: object }).localStorage = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => {
        throw new Error('no');
      },
    };
    expect(getLastTenant()).toBeNull();
    expect(() => rememberTenant('t')).not.toThrow();
    expect(() => forgetTenant()).not.toThrow();
    expect(events).toEqual([]);
  });
});
