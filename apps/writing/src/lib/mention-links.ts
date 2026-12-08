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
