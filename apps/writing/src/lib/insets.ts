// What stands between a part's own blocks (ADRs 0546, 0552, 0566): its restricted passages, its
// Scenes and its slots of alternatives, each before the block that follows it in the outline, or
// at the end. Chapters are listed below the text instead, so they are left out here.

export type OutlineElement = {
  id: string;
  kind: string;
  payloads?: string[];
  alternatives?: string[];
  chosen_id?: string | null;
};
/** A slot of alternatives (ADR 0566) stands where a Scene would, with its alternatives in order
 * and the one used. */
export type Inset =
  | { kind: 'passage' | 'scene_telling'; id: string }
  | { kind: 'alternatives'; id: string; alternatives: string[]; chosen: string | null };

/** The passages and Scenes before each block of the part's own text, by the block's id; null for
 * the end. */
export function insetPlaces(elements: readonly OutlineElement[]) {
  const places = new Map<string | null, Inset[]>();
  let waiting: Inset[] = [];
  for (const element of elements) {
    if (element.kind === 'passage' || element.kind === 'scene_telling')
      waiting.push({ kind: element.kind, id: element.id });
    else if (element.kind === 'alternatives')
      waiting.push({
        kind: 'alternatives',
        id: element.id,
        alternatives: element.alternatives ?? [],
        chosen: element.chosen_id ?? null,
      });
    else if (element.kind === 'payload' && waiting.length) {
      places.set(element.id, waiting);
      waiting = [];
    }
  }
  if (waiting.length) places.set(null, waiting);
  return places;
}

/** The outline's element an inset stands for, as `insetPlaces` reads it. */
export const elementOf = (inset: Inset): OutlineElement =>
  inset.kind === 'alternatives'
    ? { id: inset.id, kind: inset.kind, alternatives: inset.alternatives, chosen_id: inset.chosen }
    : inset;

/** The order with `id` put just before `before`, or last when that is null; null when that changes
 * nothing or either is not in it. The page moves its own Scenes so, and the same move is then made
 * in the outline the server keeps (ADR 0556). */
export function putBefore<T extends { id: string }>(
  order: readonly T[],
  id: string,
  before: string | null,
): T[] | null {
  const moving = order.find((x) => x.id === id);
  if (!moving || id === before) return null;
  const next = order.filter((x) => x.id !== id);
  const at = before === null ? next.length : next.findIndex((x) => x.id === before);
  if (at < 0) return null;
  next.splice(at, 0, moving);
  return next.every((x, i) => x === order[i]) ? null : next;
}

/** What `id` stands before in `order`, past what is `left` out: null when it is last. */
export function standsBefore<T extends { id: string }>(
  order: readonly T[],
  id: string,
  left: ReadonlySet<string> = new Set(),
): string | null {
  const at = order.findIndex((x) => x.id === id);
  return order.slice(at + 1).find((x) => !left.has(x.id))?.id ?? null;
}

/** Where `id` goes, as what it then stands before, for one step up (-1) or down (1) past
 * whatever stands there in `order`; undefined when it is already first or last. */
export function stepTo<T extends { id: string }>(
  order: readonly T[],
  id: string,
  step: -1 | 1,
): string | null | undefined {
  const at = order.findIndex((x) => x.id === id);
  if (at < 0 || at + step < 0 || at + step >= order.length) return undefined;
  return step < 0 ? (order[at - 1] as T).id : (order[at + 2]?.id ?? null);
}

/** Where `id` goes when dropped before or `after` the element `target`, as what it then stands
 * before; undefined when it is dropped on itself. */
export function dropTo<T extends { id: string }>(
  order: readonly T[],
  id: string,
  target: string,
  after: boolean,
): string | null | undefined {
  if (id === target) return undefined;
  return after ? standsBefore(order, target, new Set([id])) : target;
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
