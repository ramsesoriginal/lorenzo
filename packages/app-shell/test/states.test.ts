import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorPageSpec } from '../src/states';

describe('the mascot of a page that could not be shown', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tells not allowed and not there the same, and keeps the words of the failure', () => {
    for (const status of [401, 403, 404]) {
      expect(errorPageSpec({ status }, 'No such tenant')).toMatchObject({
        art: 'no-access',
        text: 'No such tenant',
      });
    }
  });

  it('says offline for a device with no connection, and a failure of ours for the rest', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(errorPageSpec(new Error('Failed to fetch'), 'Failed to fetch').art).toBe('offline-page');
    vi.stubGlobal('navigator', { onLine: true });
    expect(errorPageSpec({ status: 500 }, 'Boom')).toMatchObject({
      art: 'error-page',
      title: 'Something went wrong',
      text: 'Boom',
    });
  });

  it('is not fooled by a status that is not a number', () => {
    expect(errorPageSpec({ status: '404' }, 'x').art).toBe('error-page');
    expect(errorPageSpec(null, 'x').art).toBe('error-page');
  });
});
