// A paragraph dragged by its grip to another place, in its own text or another (the prototype's
// drag and drop of blocks): the texts it leaves and lands in, and where it now starts.

/** A block of a text by its characters, as the formatted editor numbers them. */
export type Span = { from: number; to: number };

/** The text after taking out block `index`, and the characters taken out. */
function without(source: string, spans: readonly Span[], index: number) {
  const own = spans[index] as Span;
  const next = spans[index + 1];
  const previous = spans[index - 1];
  // With the blank lines after it, or the ones before it for the last block.
  const [start, end] = next
    ? [own.from, next.from]
    : previous
      ? [previous.to, own.to]
      : [0, source.length];
  return { start, end };
}

/**
 * Block `from` of `source` put before or after block `to` of `target`; `target` is null for the
 * same text. Null when the drop leaves it where it was.
 */
export function dropParagraph(
  source: string,
  spans: readonly Span[],
  from: number,
  target: { source: string; spans: readonly Span[] } | null,
  to: number,
  after: boolean,
): { source: string; target: string | null; caret: number } | null {
  const own = spans[from];
  if (!own) return null;
  const words = source.slice(own.from, own.to);
  const removed = without(source, spans, from);
  if (!target) {
    if (to === from || (to === from + 1 && !after) || (to === from - 1 && after)) return null;
    const at = spans[to];
    if (!at) return null;
    const pos = after ? at.to : at.from;
    const put = after ? `\n\n${words}` : `${words}\n\n`;
    const lead = after ? 2 : 0;
    if (pos >= removed.end)
      return {
        source:
          source.slice(0, removed.start) + source.slice(removed.end, pos) + put + source.slice(pos),
        target: null,
        caret: pos - (removed.end - removed.start) + lead,
      };
    return {
      source:
        source.slice(0, pos) + put + source.slice(pos, removed.start) + source.slice(removed.end),
      target: null,
      caret: pos + lead,
    };
  }
  const left = source.slice(0, removed.start) + source.slice(removed.end);
  const at = target.spans[to];
  if (!at) {
    const glue = target.source.trim() ? '\n\n' : '';
    return {
      source: left,
      target: target.source + glue + words,
      caret: target.source.length + glue.length,
    };
  }
  const pos = after ? at.to : at.from;
  const put = after ? `\n\n${words}` : `${words}\n\n`;
  return {
    source: left,
    target: target.source.slice(0, pos) + put + target.source.slice(pos),
    caret: pos + (after ? 2 : 0),
  };
}
