// The text as blocks (ADR 0509): where each top-level block starts and ends, in characters.
import { blockRanges } from '@lorenzo/lorenzoscript';

export type Segment = {
  /** The first character of the block. */
  from: number;
  /** One past its last character; the blank lines after it are not part of it. */
  to: number;
  /** The block's type, or `definition` for a footnote or abbreviation definition. */
  type: string;
  /**
   * A class block of one class, `{{.name` … `}}` (ADR 0553): its class, and the text between its
   * two lines, with that text's type (`paragraph` or `heading` when it is one, else `div`).
   */
  wrap?: { name: string; from: number; to: number; type: string };
};

const WRAP_OPEN = /^ {0,3}\{\{\.([A-Za-z][\w-]*)[ \t]*$/;
const WRAP_CLOSE = /^ {0,3}\}\}[ \t]*$/;

/** The class and the inside of a class block of one class, or nothing. */
function wrapOf(source: string, from: number, to: number): Segment['wrap'] {
  const text = source.slice(from, to);
  const lines = text.split('\n');
  const first = lines[0] ?? '';
  const last = lines.at(-1) ?? '';
  const name = WRAP_OPEN.exec(first)?.[1];
  if (!name || lines.length < 3 || !WRAP_CLOSE.test(last)) return undefined;
  const inside = { from: from + first.length + 1, to: to - last.length - 1 };
  const ranges = blockRanges(source.slice(inside.from, inside.to));
  const own = ranges.length === 1 ? ranges[0]?.type : undefined;
  const type = own === 'paragraph' || own === 'heading' ? own : 'div';
  return { name, ...inside, type };
}

/** The blocks of a source, with their character spans. */
export function segmentsOf(source: string): Segment[] {
  const starts: number[] = [];
  const lines = source.split('\n');
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  return blockRanges(source).map((range) => {
    const last = lines[range.end - 1] ?? '';
    const from = starts[range.start] ?? 0;
    const to = (starts[range.end - 1] ?? 0) + last.length;
    const wrap = range.type === 'div' ? wrapOf(source, from, to) : undefined;
    return { from, to, type: range.type, ...(wrap && { wrap }) };
  });
}

/** The definitions to render with a block that refers to a footnote. */
export function definitionsFor(source: string, segments: readonly Segment[], own: Segment) {
  if (!source.slice(own.from, own.to).includes('[^')) return '';
  return segments
    .filter((s) => s.type === 'definition' && s !== own)
    .map((s) => source.slice(s.from, s.to))
    .join('\n');
}

/**
 * Where in a block's source a click on its rendered text falls. The text node that was clicked
 * is found in the source by its opening words; with no match, the click's share of the text
 * stands in for it. A caret in the right paragraph, close to the right word, is the aim.
 */
export function caretInSource(source: string, nodeText: string, offset: number, share = 1): number {
  const words = nodeText.trimStart();
  const lead = nodeText.length - words.length;
  const needle = words.slice(0, 24);
  if (needle) {
    const found = source.indexOf(needle);
    if (found >= 0) return Math.min(source.length, Math.max(0, found + offset - lead));
  }
  return Math.round(Math.min(1, Math.max(0, share)) * source.length);
}

const SPACE = /\s/;
/** How far ahead a shown character is looked for: past a link's address, not into the next one. */
const REACH = 400;

/**
 * Where in a block's source a place in its rendered text is, `rendered` being that text up to
 * the place, without what the renderer adds (footnote numbers, the notes). The shown characters
 * are found in the source in order, so markup between them is stepped over; a character the
 * source does not have near, or white space where it has none, leaves the place where it was.
 * Exact for anything without markup, and at the right word with it.
 */
export function placeInSource(source: string, rendered: string): number {
  let at = 0;
  for (const ch of rendered) at = stepInSource(source, at, ch);
  return at;
}

/** One shown character on from `at`, as `placeInSource` steps. */
export function stepInSource(source: string, at: number, ch: string): number {
  if (SPACE.test(ch)) {
    let k = at;
    while (k < source.length && k - at < 8 && !SPACE.test(source[k] as string)) k++;
    return k < source.length && SPACE.test(source[k] as string) ? k + 1 : at;
  }
  const k = source.indexOf(ch, at);
  return k >= 0 && k - at <= REACH ? k + 1 : at;
}
