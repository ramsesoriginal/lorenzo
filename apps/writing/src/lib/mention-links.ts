// Where a [[mention]] in Writing leads, and which entry a name being written stands for (ADR 0536,
// RFC 0058 M11). Pure, so it is tested without a browser; mentions.ts does the fetching.
import { slugify } from '@lorenzo/lorenzoscript';

/** The app-links template (ADR 0273) that opens an entry of these kinds, in the order tried. */
const PAGES: readonly (readonly [readonly string[], string])[] = [
  [['character', 'being'], 'being'],
  [['location'], 'location'],
  [['map'], 'map'],
  [['item', 'item_instance'], 'item'],
  [['session'], 'session'],
  [['calendar'], 'calendar'],
  [['calendar_period', 'event', 'observance'], 'calendar_entry'],
  [['book', 'edition', 'chapter', 'scene_telling', 'scene', 'carrier'], 'manuscript'],
];

/**
 * The template that opens an entry, the hint's when the entry is one, else its first kind's; null
 * when no app has a page for it. Such an entry's mention still opens its card.
 */
export function pageFor(kinds: readonly string[], hint = ''): string | null {
  const found = PAGES.filter(([of]) => of.some((kind) => kinds.includes(kind)));
  return (found.find(([of]) => of.includes(hint)) ?? found[0])?.[1] ?? null;
}

/**
 * The slug a name being written stands for: the text of a link in a paragraph open for writing,
 * with or without its `[[ ]]`, a hint before `/` and shown words after `|`. Null for a link to an
 * address, which names no entry.
 */
export function slugOf(text: string): string | null {
  const inner = /^\[\[([^\]]*)\]\]$/.exec(text.trim())?.[1] ?? null;
  if (inner === null) return null;
  const target = inner.split('|')[0] ?? '';
  const name = target.includes('/') ? target.slice(target.indexOf('/') + 1) : target;
  return slugify(name.trim()) || null;
}

/** The app that opens an entry's page, by its template, as the card's button names it. */
const APPS: Record<string, string> = {
  being: 'Beings',
  location: 'Maps',
  map: 'Maps',
  item: 'Inventory',
  session: 'Sessions',
  calendar: 'Calendars',
  calendar_entry: 'Calendars',
  manuscript: 'Writing',
};
export const appFor = (template: string | null) => (template ? (APPS[template] ?? null) : null);

/** The icon of an entry's kind, on its card. */
export function kindIcon(kinds: readonly string[]): string {
  const icons: readonly (readonly [string, string])[] = [
    ['being', 'kind-being'],
    ['character', 'kind-being'],
    ['location', 'kind-location'],
    ['map', 'kind-map'],
    ['item', 'kind-item'],
    ['item_instance', 'kind-item'],
    ['session', 'kind-session'],
    ['calendar', 'kind-calendar'],
    ['book', 'kind-book'],
  ];
  return icons.find(([kind]) => kinds.includes(kind))?.[1] ?? 'kind-entity';
}

/** How many `[[mentions]]` in `texts` name the entry whose slug is `slug`. */
export function countMentions(texts: readonly string[], slug: string): number {
  let count = 0;
  for (const text of texts)
    for (const [link] of text.matchAll(/\[\[[^\]]*\]\]/g)) if (slugOf(link) === slug) count++;
  return count;
}

/** The card's line for `n` mentions in the work. */
export const namedTimes = (n: number) =>
  n === 1 ? 'Named once in this work' : `Named ${n.toLocaleString()} times in this work`;
