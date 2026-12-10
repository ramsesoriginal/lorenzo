// What stands between a part's own blocks (ADRs 0546, 0552): its restricted passages and its
// Scenes, each before the block that follows it in the outline, or at the end. Chapters are listed
// below the text instead, so they are left out here.

export type OutlineElement = { id: string; kind: string; payloads?: string[] };
export type Inset = { kind: 'passage' | 'scene_telling'; id: string };

/** The passages and Scenes before each block of the part's own text, by the block's id; null for
 * the end. */
export function insetPlaces(elements: readonly OutlineElement[]) {
  const places = new Map<string | null, Inset[]>();
  let waiting: Inset[] = [];
  for (const element of elements) {
    if (element.kind === 'passage' || element.kind === 'scene_telling')
      waiting.push({ kind: element.kind, id: element.id });
    else if (element.kind === 'payload' && waiting.length) {
      places.set(element.id, waiting);
      waiting = [];
    }
  }
  if (waiting.length) places.set(null, waiting);
  return places;
}

/** The outline's order with `id` moved one place up (-1) or down (1), past whatever stands
 * there; null when it is already first or last. */
export function stepped(order: readonly string[], id: string, step: -1 | 1): string[] | null {
  const at = order.indexOf(id);
  const other = at + step;
  if (at < 0 || other < 0 || other >= order.length) return null;
  const next = [...order];
  next[at] = order[other] as string;
  next[other] = id;
  return next;
}

/** The outline's order with `id` put before or after `target`; null when that changes nothing. */
export function placed(
  order: readonly string[],
  id: string,
  target: string,
  after: boolean,
): string[] | null {
  if (id === target || !order.includes(id) || !order.includes(target)) return null;
  const next = order.filter((x) => x !== id);
  next.splice(next.indexOf(target) + (after ? 1 : 0), 0, id);
  return next.every((x, i) => x === order[i]) ? null : next;
}

/** A name for a Scene from the first words of its text: up to `count` words, without markup, with
 * "…" when they are cut short, or "Untitled Scene" when there are none. */
export function nameFromWords(texts: readonly string[], count = 6): string {
  const words = texts
    .join('\n')
    .split('\n')
    // Headings, quotes, lists and fences are markup, not words.
    .map((line) => line.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+|```.*$|~~~.*$)/, ''))
    .join(' ')
    // Footnote marks and definitions, links' targets, and the rest of the inline markup.
    .replace(/\[\^[^\]]*\](:)?/g, ' ')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`=^{}[\]|<>]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return 'Untitled Scene';
  const shown = words.slice(0, count).join(' ');
  return words.length > count ? `${shown}…` : shown;
}
