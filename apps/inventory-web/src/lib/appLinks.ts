import { type AppLinks, calendarEntryHref, getAppLinks, type Schema } from '@lorenzo/api-client';
import { API_BASE_URL } from './config';

let registry: AppLinks | undefined;
export async function loadAppLinks(): Promise<void> {
  registry = await getAppLinks(API_BASE_URL).catch(() => undefined);
}

export function calendarUrl(
  tenant: string,
  entry: Pick<Schema<'ResolvedSlugOut'>, 'entity_id' | 'kinds'> & { slug?: string | null },
  hint = '',
): string | null {
  return calendarEntryHref(registry, tenant, entry, hint);
}
