import { describe, expect, it, vi } from 'vitest';
import { createTenantReads, errorMessage, type LorenzoClient } from '../src';

const answer = (data: unknown) => ({ data, response: { ok: true, status: 200 } });

describe('the libraries a person can open', () => {
  it('lists them, and reads one by its id', async () => {
    const GET = vi.fn(async (path: string) =>
      answer(path === '/tenants' ? { items: [] } : { id: 't1' }),
    );
    const reads = createTenantReads({ GET } as unknown as LorenzoClient);

    expect(await reads.listTenants()).toEqual({ items: [] });
    expect(await reads.getTenant('t1')).toEqual({ id: 't1' });
    expect(GET).toHaveBeenLastCalledWith('/tenants/{tenant_id}', {
      params: { path: { tenant_id: 't1' } },
    });
  });
});

describe('errorMessage', () => {
  it('says what an error says, and what anything else is', () => {
    expect(errorMessage(new Error('Nope'))).toBe('Nope');
    expect(errorMessage('plain')).toBe('plain');
  });
});
