// What bylines say (ADR 0564), apart from the page, so that it can be tested on its own.

/** A byline as the reader sees it: an entry, with its name now, or a typed name (no entry). */
export type Byline = { entity_id?: string | null; name: string };

/** "A", "A and B", or "A, B and C". */
export function namesWords(names: readonly string[]) {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** "by Orlea Vint and Tam Reed", or nothing when there is no byline. */
export const bylineWords = (bylines: readonly Byline[]) =>
  bylines.length ? `by ${namesWords(bylines.map((b) => b.name))}` : '';
