// Word by word comparison of two versions of a source, and restoring paragraphs of the older one
// (RFC 0058 M13, ADR 0536). Computed in the browser, on the source as written: markup and
// footnotes included. Paragraphs are aligned first, then words inside the paragraphs that differ,
// so a long text stays quick to compare.

export type Piece = { kind: 'same' | 'del' | 'ins'; text: string };

/** Words, the spaces between them, and each mark of punctuation, as the comparison sees them. */
export function tokens(text: string): string[] {
  return text.match(/\s+|[\p{L}\p{N}_'’-]+|[^\s\p{L}\p{N}_]/gu) ?? [];
}

/** Above this many pairs to compare, a changed run is shown as removed and added whole. */
const MOST = 4_000_000;

/** The longest common subsequence of `a` and `b`, as steps: kept, removed from a, added from b. */
function align<T>(a: T[], b: T[]): ('same' | 'del' | 'ins')[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const A = a.slice(start, a.length - end);
  const B = b.slice(start, b.length - end);
  const steps: ('same' | 'del' | 'ins')[] = Array(start).fill('same');
  if (A.length * B.length > MOST) {
    steps.push(...Array(A.length).fill('del'), ...Array(B.length).fill('ins'));
  } else {
    const m = A.length;
    const n = B.length;
    // L[i][j]: the length of the common subsequence of A[i:] and B[j:], one row per i.
    const L = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      const row = L[i] as Uint32Array;
      const below = L[i + 1] as Uint32Array;
      for (let j = n - 1; j >= 0; j--)
        row[j] =
          A[i] === B[j] ? (below[j + 1] as number) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (A[i] === B[j]) {
        steps.push('same');
        i++;
        j++;
      } else if ((L[i + 1]?.[j] ?? 0) >= (L[i]?.[j + 1] ?? 0)) {
        steps.push('del');
        i++;
      } else {
        steps.push('ins');
        j++;
      }
    }
    while (i++ < m) steps.push('del');
    while (j++ < n) steps.push('ins');
  }
  steps.push(...Array(end).fill('same'));
  return steps;
}

/** `b` against `a`, word by word, with the runs of one kind joined. */
export function diffWords(a: string, b: string): Piece[] {
  const A = tokens(a);
  const B = tokens(b);
  const out: Piece[] = [];
  let i = 0;
  let j = 0;
  for (const step of align(A, B)) {
    const text = step === 'ins' ? (B[j++] as string) : (A[i++] as string);
    if (step === 'same') j++;
    const last = out.at(-1);
    if (last?.kind === step) last.text += text;
    else out.push({ kind: step, text });
  }
  return out;
}

/** A paragraph of a source: its text, and where it is, `to` taking in the blank lines after it. */
export type Paragraph = { text: string; from: number; to: number };

const BLANK = /\n[ \t]*\n\s*/g;

export function paragraphs(source: string): Paragraph[] {
  const out: Paragraph[] = [];
  let from = source.match(/^\s*/)?.[0].length ?? 0;
  if (from === source.length) return out;
  for (const gap of source.matchAll(BLANK)) {
    if (gap.index < from) continue;
    out.push({ text: source.slice(from, gap.index), from, to: gap.index + gap[0].length });
    from = gap.index + gap[0].length;
  }
  if (from < source.length) out.push({ text: source.slice(from), from, to: source.length });
  return out;
}

/** A run of paragraphs, the same in both versions or changed: `old` and `now` are [from, to). */
export type Hunk = { same: boolean; old: [number, number]; now: [number, number] };

/** The paragraphs of two versions, aligned. */
export function hunks(old: string[], now: string[]): Hunk[] {
  const out: Hunk[] = [];
  let i = 0;
  let j = 0;
  for (const step of align(old, now)) {
    const same = step === 'same';
    const last = out.at(-1);
    if (!last || last.same !== same) out.push({ same, old: [i, i], now: [j, j] });
    const hunk = out.at(-1) as Hunk;
    if (step !== 'ins') hunk.old[1] = ++i;
    if (step !== 'del') hunk.now[1] = ++j;
  }
  return out;
}

/** A paragraph of one side of a comparison: `index` is its place in that version. */
export type Shown = { index: number; pieces: Piece[] };

/** Split pieces into paragraphs where a blank line falls, numbering them from `first`. */
function split(pieces: Piece[], first: number): Shown[] {
  const out: Shown[] = [{ index: first, pieces: [] }];
  for (const piece of pieces) {
    const parts = piece.text.split('\n\n');
    parts.forEach((text, k) => {
      if (k > 0) out.push({ index: first + out.length, pieces: [] });
      if (text) (out.at(-1) as Shown).pieces.push({ kind: piece.kind, text });
    });
  }
  return out;
}

/**
 * Two versions side by side: the older with what was removed, the newer with what was added, and
 * both in one, as the narrow screen shows them.
 */
export function compare(older: string, newer: string) {
  const op = paragraphs(older);
  const np = paragraphs(newer);
  const old: Shown[] = [];
  const now: Shown[] = [];
  const one: Shown[] = [];
  for (const hunk of hunks(
    op.map((p) => p.text),
    np.map((p) => p.text),
  )) {
    const before = op.slice(...hunk.old).map((p) => p.text);
    const after = np.slice(...hunk.now).map((p) => p.text);
    if (hunk.same) {
      before.forEach((text, k) => {
        old.push({ index: hunk.old[0] + k, pieces: [{ kind: 'same', text }] });
        now.push({ index: hunk.now[0] + k, pieces: [{ kind: 'same', text }] });
        one.push({ index: one.length, pieces: [{ kind: 'same', text }] });
      });
      continue;
    }
    const pieces = diffWords(before.join('\n\n'), after.join('\n\n'));
    if (before.length)
      old.push(
        ...split(
          pieces.filter((p) => p.kind !== 'ins'),
          hunk.old[0],
        ),
      );
    if (after.length)
      now.push(
        ...split(
          pieces.filter((p) => p.kind !== 'del'),
          hunk.now[0],
        ),
      );
    for (const shown of split(pieces, 0)) one.push({ index: one.length, pieces: shown.pieces });
  }
  return { old, now, one, changed: old.some((p) => p.pieces.some((x) => x.kind !== 'same')) };
}

const TRAILING = /\n[ \t]*\n\s*$/;

/**
 * The current text with the older version's paragraphs `chosen` put back. Where a changed run has
 * as many paragraphs on each side, each chosen one replaces its own; otherwise the run that holds
 * one is restored whole. `restored` counts the older paragraphs put back; everything else stays
 * byte for byte.
 */
export function restoreParagraphs(older: string, current: string, chosen: ReadonlySet<number>) {
  const op = paragraphs(older);
  const np = paragraphs(current);
  const regions: string[] = [];
  let restored = 0;
  for (const hunk of hunks(
    op.map((p) => p.text),
    np.map((p) => p.text),
  )) {
    const [a, b] = hunk.old;
    const [c, d] = hunk.now;
    let take = false;
    for (let k = a; k < b; k++) if (chosen.has(k)) take = true;
    if (hunk.same || !take) {
      if (c < d) regions.push(current.slice(np[c]?.from, np[d - 1]?.to));
    } else if (b - a === d - c) {
      // As many paragraphs on each side: each is its own, and only the chosen ones come back.
      for (let k = 0; k < b - a; k++) {
        const was = op[a + k] as (typeof op)[number];
        const is = np[c + k] as (typeof np)[number];
        if (chosen.has(a + k)) restored++;
        regions.push(
          chosen.has(a + k) ? older.slice(was.from, was.to) : current.slice(is.from, is.to),
        );
      }
    } else {
      restored += b - a;
      regions.push(older.slice(op[a]?.from, op[b - 1]?.to));
    }
  }
  if (!restored) return { text: current, restored };
  const lead = current.slice(0, np[0]?.from ?? current.length);
  const tail = current.match(TRAILING)?.[0] ?? '';
  const body = regions
    .filter((r) => r.length)
    .map((r, k, all) => (k < all.length - 1 && !TRAILING.test(r) ? `${r}\n\n` : r))
    .join('')
    .replace(TRAILING, '');
  return { text: lead + body + tail, restored };
}
