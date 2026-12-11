// "This is…"'s words, apart from its reads so that they can be tested alone (RFC 0058).
import { reviewedLink } from './reviewed-link';

/** `start`–`end` without the spaces at its ends, as the prototype takes a selected name. */
export function trimmed(source: string, start: number, end: number): [number, number] {
  let a = Math.min(start, end);
  let z = Math.max(start, end);
  while (a < z && /\s/.test(source[a] ?? '')) a++;
  while (z > a && /\s/.test(source[z - 1] ?? '')) z--;
  return [a, z];
}

/** The text with a link to `slug` in place of `start`–`end`, or one named `name` at `start` when
 * nothing is selected; null when the words can't hold a link. */
export function linked(source: string, start: number, end: number, slug: string, name: string) {
  const markup = start === end ? `[[${slug}|${name}]]` : reviewedLink(source, start, end, slug);
  if (!markup) return null;
  return {
    text: source.slice(0, start) + markup + source.slice(end),
    caret: start + markup.length,
  };
}
