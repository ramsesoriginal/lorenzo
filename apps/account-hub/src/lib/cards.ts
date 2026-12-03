// What a library's card on the hub says about it (ADR 0535): "3 people · 2 campaigns · 4
// repositories", and whether any repository it copied has news. Plain functions over what
// `GET /tenants` returns, so they run under Node in the unit tests.

import type { TenantSummaryOut } from './types';

function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// The parts a person may see: a number their standing does not allow is absent, never zero.
export function cardCounts(tenant: TenantSummaryOut): string {
  const parts: string[] = [];

  if (typeof tenant.people_count === 'number') {
    parts.push(counted(tenant.people_count, 'person', 'people'));
  }

  parts.push(counted(tenant.campaigns_count ?? 0, 'campaign', 'campaigns'));

  if (typeof tenant.repositories_count === 'number') {
    parts.push(counted(tenant.repositories_count, 'repository', 'repositories'));
  }

  return parts.join(' · ');
}

// The chip for a library whose copied repositories have news; nothing when none has.
export function updatesChip(tenant: TenantSummaryOut): string | null {
  const waiting = tenant.updates_waiting ?? 0;

  return waiting > 0 ? 'Updates waiting' : null;
}
