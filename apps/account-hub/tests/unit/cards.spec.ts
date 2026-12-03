import { describe, expect, it } from 'vitest';
import { cardCounts, updatesChip } from '../../src/lib/cards';

const tenant = (fields: Record<string, number | undefined>) => ({ ...fields }) as never;

describe('cardCounts', () => {
  it('says people, campaigns and repositories for an admin', () => {
    expect(cardCounts(tenant({ people_count: 4, campaigns_count: 2, repositories_count: 3 }))).toBe(
      '4 people · 2 campaigns · 3 repositories',
    );
  });

  it('says one of each in the singular', () => {
    expect(cardCounts(tenant({ people_count: 1, campaigns_count: 1, repositories_count: 1 }))).toBe(
      '1 person · 1 campaign · 1 repository',
    );
  });

  it('leaves out what the standing does not allow, and never says zero for it', () => {
    expect(cardCounts(tenant({ campaigns_count: 1 }))).toBe('1 campaign');
    expect(cardCounts(tenant({}))).toBe('0 campaigns');
  });
});

describe('updatesChip', () => {
  it('shows only where a copied repository has news', () => {
    expect(updatesChip(tenant({ updates_waiting: 2 }))).toBe('Updates waiting');
    expect(updatesChip(tenant({ updates_waiting: 0 }))).toBeNull();
    expect(updatesChip(tenant({}))).toBeNull();
  });
});
