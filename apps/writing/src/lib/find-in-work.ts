// Find in work (RFC 0058 M15, ADR 0536): every text of a work at once, footnotes included, searched
// in its source as written. Pure: the place that shows the hits is find-place.ts.

export type FindOptions = { matchCase?: boolean; wholeWords?: boolean; pattern?: boolean };

/** A text of the work, as the outline's texts read gives it (ADR 0542). */
export type WorkText = { entry: string; payload: string; content: string };

export type Hit = {
  entry: string;
  payload: string;
  start: number;
  end: number;
  /** The words around it, cut at about `CONTEXT` characters each side. */
  before: string;
  match: string;
  after: string;
  /** In a footnote: its definition line, or an inline `^[…]`. */
  footnote: boolean;
};

const CONTEXT = 50;
const WORD = '[\\p{L}\\p{N}_]';

/** What is searched for, as a pattern; throws, in words, when a written pattern is not valid. */
export function patternOf(query: string, options: FindOptions = {}): RegExp | null {
  if (!query) return null;
  let source = options.pattern ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (options.wholeWords) source = `(?<!${WORD})(?:${source})(?!${WORD})`;
  try {
    return new RegExp(source, `g${options.matchCase ? '' : 'i'}u`);
  } catch {
    throw new Error('This pattern is not one the search can read. Check its brackets and marks.');
  }
}

/** Whether `at` in `text` is inside a footnote. */
function inFootnote(text: string, at: number): boolean {
  const line = text.lastIndexOf('\n', at - 1) + 1;
  if (/^\[\^[^\]\s]+\]:/.test(text.slice(line))) return true;
  // An inline footnote: an open `^[` before it on its paragraph, not yet closed.
  const open = text.lastIndexOf('^[', at);
  if (open < 0 || text.slice(open, at).includes('\n\n')) return false;
  let depth = 0;
  for (let k = open + 1; k < at; k++) {
    if (text[k] === '[') depth++;
    else if (text[k] === ']') depth--;
  }
  return depth > 0;
}

/** Every place `query` is, in the work's texts in their order. */
export function findHits(texts: WorkText[], query: string, options: FindOptions = {}): Hit[] {
  const pattern = patternOf(query, options);
  if (!pattern) return [];
  const hits: Hit[] = [];
  for (const { entry, payload, content } of texts)
    for (const found of content.matchAll(pattern)) {
      const match = found[0];
      if (!match) continue;
      const start = found.index;
      const end = start + match.length;
      const from = Math.max(0, start - CONTEXT);
      const to = Math.min(content.length, end + CONTEXT);
      hits.push({
        entry,
        payload,
        start,
        end,
        before: (from > 0 ? '…' : '') + content.slice(from, start).replace(/\s+/g, ' '),
        match,
        after: content.slice(end, to).replace(/\s+/g, ' ') + (to < content.length ? '…' : ''),
        footnote: inFootnote(content, start),
      });
    }
  return hits;
}

/**
 * A text with every hit replaced: literally, or with `$1` and the like when it is a pattern. Empty
 * matches are left alone, as the search does not list them.
 */
export function replaceIn(
  content: string,
  query: string,
  replacement: string,
  options: FindOptions = {},
) {
  const pattern = patternOf(query, options);
  if (!pattern) return content;
  return content.replace(pattern, (match, ...rest) => {
    if (!match) return match;
    if (!options.pattern) return replacement;
    // The groups, as String.replace gives them, before its offset, text and named groups.
    const groups = rest.slice(
      0,
      rest.findIndex((x) => typeof x === 'number'),
    );
    return replacement.replace(/\$(\$|&|\d{1,2})/g, (all, ref: string) =>
      ref === '$' ? '$' : ref === '&' ? match : (groups[Number(ref) - 1] ?? all),
    );
  });
}
