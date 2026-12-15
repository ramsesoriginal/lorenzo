// Inline pass (ADR 0100, 0102): one left-to-right scan, stacks for links and
// `{{.class …}}` spans, and CommonMark's delimiter-run algorithm for emphasis.
import type { Attrs, Inline, Span } from './ast';

/** `at` is where the run starts in the source, for `inlineRanges`. */
type Delim = {
  type: 'delim';
  ch: string;
  n: number;
  orig: number;
  open: boolean;
  close: boolean;
  at: number;
};
/** A `{#id .class}` waiting to attach to the element before it (see `literal`). */
type Pending = { type: 'attrs'; attrs: Attrs; raw: string };
type Node = Inline | Delim | Pending;
type Parent = Extract<Inline, { children: Inline[] }>;
/** `at` indexes the node list; `pos` is the opener's place in the source. */
type Opener = { at: number; pos: number; image: boolean; active: boolean };
type SpanOpener = { at: number; pos: number; length: number; attrs: Attrs };

/** What a matched run of each delimiter character becomes, by how many characters it uses. */
const DELIMS: Record<string, { tags: Span[]; strict?: boolean; exact?: boolean }> = {
  '*': { tags: ['em', 'strong'] },
  // `_` never opens or closes inside a word, so `snake_case` stays literal.
  _: { tags: ['i', 'b'], strict: true },
  // These pair only with a run of the same length: ~sub~, ~~del~~, ^sup^.
  '~': { tags: ['sub', 'del'], exact: true },
  '^': { tags: ['sup'], exact: true },
};

const PUNCT = /[!-/:-@[-`{-~]/;
const SPACE = /\s/;
const PUNCT_ANY = /[\p{P}\p{S}]/u;
const AUTOLINK = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/;
const EMAIL =
  /^<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/;
const FOOTNOTE_REF = /^\[\^([^\]\s][^\]]*)\]/;
/** `[[hint/Name|text]]`: no brackets, bars, or line breaks inside. */
const WIKILINK = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/;
/** A link target naming an entity (RFC 0027 §3): `slug` or `hint/slug`, no scheme or path. */
const ENTITY_TARGET = /^(?:([a-z_]+)\/)?([A-Za-z0-9][A-Za-z0-9_-]*)$/;
const HINTED = /^([a-z_]+)\/(.+)$/;
/** `[[#id]]`: a cross-reference, when the id is in its canonical form (ADR 0568). */
const PART_ID = /^#([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const DIRECTIVE_NAME = /^\{\{([A-Za-z]+)[ \t]/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `#id` and `.class` tokens, the one attribute syntax every `{…}` and `{{…}}` shares. */
export const ATTR_LIST = String.raw`[.#][A-Za-z][\w-]*(?:[ \t]+[.#][A-Za-z][\w-]*)*`;
/** `{weight}`: a stat name, which starts with a letter so `{#id}`, `{.class}` and `a{3}` are never one. */
const STAT = /^\{([A-Za-z][A-Za-z0-9_-]*)\}/;
const ATTRS = new RegExp(String.raw`^\{[ \t]*(${ATTR_LIST})[ \t]*\}`);
const SPAN_OPEN = new RegExp(String.raw`^\{\{(${ATTR_LIST})(?:[ \t]+|(?=\}\}))`);

export function attributes(list: string): Attrs {
  const attrs: Attrs = { id: '', classes: [] };
  for (const token of list.split(/[ \t]+/).filter(Boolean)) {
    if (token.startsWith('#')) attrs.id = token.slice(1);
    else attrs.classes.push(token.slice(1));
  }
  return attrs;
}

const unescapePunct = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** Footnote labels match like CommonMark link labels. */
export const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase();

/** Heading ids, and stage 3's `[[wikilink]]` slugs: ASCII, lowercase, hyphenated. */
export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Plain text of inline content, e.g. for an image's alt or a heading's slug. */
export const plainText = (nodes: Inline[]): string => nodes.map(plainOf).join('');

function plainOf(n: Inline): string {
  if ('children' in n) return plainText(n.children);
  switch (n.type) {
    case 'text':
    case 'codespan':
      return n.text;
    case 'math':
      return n.tex;
    case 'date':
      return n.date;
    case 'calendar':
      return n.expression;
    case 'stat':
      return n.name;
    case 'break':
      return ' ';
    default:
      return '';
  }
}

/** Whether `iso` (`YYYY-MM-DD`) names a day that exists, so 2026-02-30 doesn't. */
function isDate(iso: string): boolean {
  const day = new Date(`${iso}T00:00:00Z`);
  return ISO_DATE.test(iso) && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(iso);
}

/**
 * Blocks and inline elements each nest at most this deep; anything deeper stays text.
 * Everything that walks the tree recurses, so this bounds the stack, and parse time with it.
 */
export const MAX_NESTING = 32;

const DEPTH = new WeakMap<Inline, number>();
const depthOf = (nodes: Inline[]) => nodes.reduce((d, n) => Math.max(d, DEPTH.get(n) ?? 0), 0);
const nest = (node: Parent) => {
  DEPTH.set(node, depthOf(node.children) + 1);
  return node;
};
const textNode = (s: string): Inline => ({ type: 'text', text: s });

/** Where an inline element came from: all of it, and its opening and closing markup. */
type Placed = { from: number; to: number; open: [number, number]; close: [number, number] };

/**
 * While `inlineRanges` runs, the source span of every element the scan builds, and where each
 * backslash escape was. `null` otherwise, so `parse` records nothing.
 */
let marks: WeakMap<object, Placed> | null = null;
let escapes: number[] | null = null;
const mark = (node: object, from: number, open: number, close: number, to: number) => {
  marks?.set(node, { from, to, open: [from, from + open], close: [to - close, to] });
};

export function parseInline(src: string): Inline[] {
  const nodes: Node[] = [];
  const brackets: Opener[] = [];
  const spans: SpanOpener[] = [];
  let text = '';
  const flush = () => {
    if (text) nodes.push(textNode(text));
    text = '';
  };
  const push = (node: Node) => {
    flush();
    nodes.push(node);
  };
  /** Replaces the opener's placeholder at `at` with `make(everything after it)`, unless too deep. */
  const close = (
    at: number,
    make: (children: Inline[]) => Parent,
    closing: string,
  ): Parent | null => {
    flush();
    const children = literal(resolveEmphasis(nodes.splice(at + 1)));
    // Openers of either kind left open inside can no longer close.
    while ((brackets.at(-1)?.at ?? -1) > at) brackets.pop();
    while ((spans.at(-1)?.at ?? -1) > at) spans.pop();
    if (depthOf(children) >= MAX_NESTING) {
      nodes.push(...children, textNode(closing));
      return null;
    }
    const node = nest(make(children));
    nodes[at] = node;
    return node;
  };
  const closingRun = backtickCloser(src);
  /** Per closing quote, where a title scan already ran off the end: any later one would too. */
  const unclosedTitles = new Map<string, number>();

  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    const next = src[i + 1] ?? '';

    if (c === '\\' && (next === '\n' || PUNCT.test(next))) {
      escapes?.push(i);
      if (next === '\n') push({ type: 'break' });
      else text += next;
      i += 2;
    } else if (c === '\n') {
      // Counted, not matched: / {2,}$/ backtracks quadratically on a long run of spaces.
      let end = text.length;
      while (text[end - 1] === ' ') end--;
      const hard = text.length - end >= 2;
      text = text.slice(0, end);
      push(hard ? { type: 'break' } : textNode('\n'));
      i++;
    } else if (c === '`') {
      const run = /^`+/.exec(src.slice(i))?.[0] as string;
      const end = closingRun(i + run.length, run.length);
      if (end < 0) text += run;
      else {
        const node: Inline = { type: 'codespan', text: codeText(src.slice(i + run.length, end)) };
        mark(node, i, run.length, run.length, end + run.length);
        push(node);
      }
      i = end < 0 ? i + run.length : end + run.length;
    } else if (c in DELIMS) {
      const start = i;
      while (src[i] === c) i++;
      push(delim(c, i - start, src[start - 1] ?? '\n', src[i] ?? '\n', start));
    } else if (c === '[' || (c === '!' && next === '[')) {
      const token = c === '[' ? (footnoteRef(src.slice(i)) ?? wikilink(src.slice(i))) : null;
      if (token) {
        mark(token.node, i, token.open, token.close, i + token.length);
        push(token.node);
        // A wikilink is a link, so no earlier `[` can become one around it.
        if (token.node.type === 'link') for (const b of brackets) if (!b.image) b.active = false;
        i += token.length;
        continue;
      }
      const image = c === '!';
      flush();
      brackets.push({ at: nodes.length, pos: i, image, active: true });
      nodes.push(textNode(image ? '![' : '['));
      i += image ? 2 : 1;
    } else if (c === ']') {
      const bracket = brackets.pop();
      const dest = bracket?.active ? destination(src, i + 1, unclosedTitles) : null;
      if (!bracket || !dest) {
        text += ']';
        i++;
        continue;
      }
      const type = bracket.image ? 'image' : 'link';
      const { url, title } = dest;
      const ref = entityRef(url);
      const linked = close(
        bracket.at,
        (children) => ({ type, url, title, ...(ref && { ref }), children }),
        src.slice(i, dest.end),
      );
      if (linked) mark(linked, bracket.pos, bracket.image ? 2 : 1, dest.end - i, dest.end);
      // No links inside links: every earlier `[` can no longer become one.
      if (linked && !bracket.image) for (const b of brackets) if (!b.image) b.active = false;
      i = dest.end;
    } else if (c === '{' && next === '{') {
      const m = SPAN_OPEN.exec(src.slice(i));
      const token = m ? null : directive(src.slice(i));
      if (m) {
        flush();
        spans.push({
          at: nodes.length,
          pos: i,
          length: m[0].length,
          attrs: attributes(m[1] as string),
        });
        nodes.push(textNode(m[0]));
      } else if (token) {
        mark(token.node, i, token.open, token.close, i + token.length);
        push(token.node);
      } else text += '{{';
      i += m ? m[0].length : token ? token.length : 2;
    } else if (c === '}' && next === '}' && spans.length) {
      const { at, pos, length, attrs } = spans.pop() as SpanOpener;
      const span = close(at, (children) => ({ type: 'span', attrs, children }), '}}');
      if (span) mark(span, pos, length, 2, i + 2);
      i += 2;
    } else {
      const token =
        c === '<'
          ? autolink(src.slice(i))
          : c === '$'
            ? math(src, i)
            : c === '{'
              ? (stat(src.slice(i)) ?? pending(src.slice(i)))
              : null;
      if (token) {
        mark(token.node, i, token.open, token.close, i + token.length);
        push(token.node);
      } else text += c;
      i += token ? token.length : 1;
    }
  }
  flush();
  return literal(resolveEmphasis(nodes));
}

/** `open` and `close` are how much of the token, at either end, is markup. */
type Token = { node: Node; length: number; open: number; close: number } | null;

function footnoteRef(s: string): Token {
  const m = FOOTNOTE_REF.exec(s);
  // All markup: a footnote reference shows as its number.
  const length = m?.[0].length ?? 0;
  return m && { node: { type: 'footnote', label: m[1] as string }, length, open: length, close: 0 };
}

/** `[[Name]]` links to the name's slug, so `[[Old Sword]]` finds `old-sword`. No slug, no link. */
function wikilink(s: string): Token {
  const m = WIKILINK.exec(s);
  const target = m?.[1]?.trim() ?? '';
  const part = PART_ID.exec(target)?.[1];
  if (m && part) {
    // `[[#id]]` shows what the resolver says; `[[#id|words]]` shows the words.
    const words = m[2]?.trim();
    const raw = m[1] as string;
    return {
      node: nest({
        type: 'link',
        url: target,
        title: '',
        part,
        children: words ? [textNode(words)] : [],
      }),
      length: m[0].length,
      open: 2 + (words ? raw.length + 1 : raw.length),
      close: 2,
    };
  }
  const hinted = HINTED.exec(target);
  const name = hinted?.[2] ?? target;
  const slug = slugify(name);
  if (!m || !slug) return null;
  const ref = { hint: hinted?.[1] ?? '', slug };
  const children = [textNode((m[2] ?? name).trim())];
  // What shows is the text after `|`, else the name without its hint.
  const raw = m[1] as string;
  const shown = m[2] !== undefined ? raw.length + 1 : hinted ? raw.indexOf('/') + 1 : 0;
  return {
    node: nest({ type: 'link', url: target, title: '', ref, children }),
    length: m[0].length,
    open: 2 + shown,
    close: 2,
  };
}

const entityRef = (url: string) => {
  const m = ENTITY_TARGET.exec(url);
  return m ? { hint: m[1] ?? '', slug: m[2] as string } : undefined;
};

const blank = (c: string | undefined) => c === ' ' || c === '\t';

/**
 * `{{date YYYY-MM-DD}}` or `{{cal …}}`; any other name, or no arguments, stays text.
 * Scanned rather than matched, since a lazy pattern here backtracks cubically on blanks.
 */
function directive(s: string): Token {
  const m = DIRECTIVE_NAME.exec(s);
  if (!m) return null;
  let end = m[0].length;
  while (end < s.length && s[end] !== '{' && s[end] !== '}' && s[end] !== '\n') end++;
  if (!s.startsWith('}}', end)) return null;
  let from = m[0].length;
  let to = end;
  while (from < to && blank(s[from])) from++;
  while (to > from && blank(s[to - 1])) to--;
  const name = (m[1] as string).toLowerCase();
  const args = s.slice(from, to);
  const node: Inline | null =
    name === 'date' && isDate(args)
      ? { type: 'date', date: args }
      : name === 'cal' && args
        ? { type: 'calendar', expression: args }
        : null;
  return node && { node, length: end + 2, open: from, close: end + 2 - to };
}

/** `<https://…>` or `<name@host>` at the start of `s`. */
function autolink(s: string): Token {
  const url = AUTOLINK.exec(s);
  const m = url ?? EMAIL.exec(s);
  if (!m) return null;
  const label = m[1] as string;
  const node: Inline = {
    type: 'link',
    url: url ? label : `mailto:${label}`,
    title: '',
    children: [textNode(label)],
  };
  return { node, length: m[0].length, open: 1, close: 1 };
}

/**
 * `$…$` or `$$…$$` at `src[i]`. As in Pandoc, inline math can't start or end with a
 * space or be followed by a digit, so `$5 and $10` stays text.
 */
function math(src: string, i: number): Token {
  const display = src[i + 1] === '$';
  const fence = display ? '$$' : '$';
  const start = i + fence.length;
  let k = start;
  while (k < src.length && !src.startsWith(fence, k)) k += src[k] === '\\' ? 2 : 1;
  const tex = src.slice(start, k);
  if (k >= src.length || !tex.trim()) return null;
  if (!display && (/^\s|\s$/.test(tex) || /\d/.test(src[k + 1] ?? ''))) return null;
  const node: Inline = { type: 'math', display, tex: tex.trim() };
  return { node, length: k + fence.length - i, open: fence.length, close: fence.length };
}

function stat(s: string): Token {
  const m = STAT.exec(s);
  return (
    m && { node: { type: 'stat', name: m[1] as string }, length: m[0].length, open: 1, close: 1 }
  );
}

function pending(s: string): Token {
  const m = ATTRS.exec(s);
  const length = m?.[0].length ?? 0;
  return (
    m && {
      node: { type: 'attrs', attrs: attributes(m[1] as string), raw: m[0] },
      length,
      open: length,
      close: 0,
    }
  );
}

/**
 * For `src`: the index of the next backtick run of exactly `length` at or after `from`, or
 * -1. Every run is found once, up front; `from` only grows, so each length's list is walked
 * once, rather than scanning the rest of the text for every unmatched run.
 */
function backtickCloser(src: string): (from: number, length: number) => number {
  const runs = new Map<number, number[]>();
  for (const m of src.matchAll(/`+/g)) {
    const starts = runs.get(m[0].length) ?? [];
    starts.push(m.index);
    runs.set(m[0].length, starts);
  }
  const next = new Map<number, number>();
  return (from, length) => {
    const starts = runs.get(length) ?? [];
    let k = next.get(length) ?? 0;
    while (k < starts.length && (starts[k] as number) < from) k++;
    next.set(length, k);
    return starts[k] ?? -1;
  };
}

/** Code span text: line endings become spaces, and one space goes from each end if both have one. */
function codeText(raw: string): string {
  const s = raw.replace(/\n/g, ' ');
  return s.startsWith(' ') && s.endsWith(' ') && /[^ ]/.test(s) ? s.slice(1, -1) : s;
}

function delim(ch: string, n: number, before: string, after: string, at: number): Delim {
  const ws = (s: string) => SPACE.test(s);
  const pn = (s: string) => PUNCT_ANY.test(s);
  const left = !ws(after) && (!pn(after) || ws(before) || pn(before));
  const right = !ws(before) && (!pn(before) || ws(after) || pn(after));
  const strict = DELIMS[ch]?.strict;
  const open = strict ? left && (!right || pn(before)) : left;
  const close = strict ? right && (!left || pn(after)) : right;
  return { type: 'delim', ch, n, orig: n, open, close, at };
}

type Destination = { url: string; title: string; end: number };

/**
 * `(url "title")` starting at `src[j]`, or null if it isn't one. Every scan here stops early
 * enough that `[a](` repeated stays linear: `<…>` at the next `<`, a bare URL at MAX_NESTING
 * open parentheses (CommonMark allows a limit), and a title where an earlier one ran off.
 */
function destination(
  src: string,
  j: number,
  unclosedTitles: Map<string, number>,
): Destination | null {
  if (src[j] !== '(') return null;
  let k = skipSpace(src, j + 1);
  let url: string;
  if (src[k] === '<') {
    let end = k + 1;
    while (end < src.length && src[end] !== '>' && src[end] !== '<' && src[end] !== '\n') end++;
    if (src[end] !== '>') return null;
    url = src.slice(k + 1, end);
    k = end + 1;
  } else {
    const start = k;
    for (let depth = 0; k < src.length; k++) {
      const ch = src[k] as string;
      if (ch === '\\' && PUNCT.test(src[k + 1] ?? '')) k++;
      else if (SPACE.test(ch) || (ch === ')' && depth === 0)) break;
      else if (ch === '(' && ++depth > MAX_NESTING) return null;
      else if (ch === ')') depth--;
    }
    url = src.slice(start, k);
  }
  const afterUrl = k;
  k = skipSpace(src, k);
  let title = '';
  const quote = src[k];
  if (k > afterUrl && (quote === '"' || quote === "'" || quote === '(')) {
    const close = quote === '(' ? ')' : quote;
    if (k + 1 >= (unclosedTitles.get(close) ?? Infinity)) return null;
    let end = k + 1;
    while (end < src.length && src[end] !== close) end += src[end] === '\\' ? 2 : 1;
    if (end >= src.length) {
      unclosedTitles.set(close, k + 1);
      return null;
    }
    title = src.slice(k + 1, end);
    k = skipSpace(src, end + 1);
  }
  if (src[k] !== ')') return null;
  return { url: unescapePunct(url), title: unescapePunct(title), end: k + 1 };
}

const skipSpace = (src: string, k: number) => {
  while (k < src.length && SPACE.test(src[k] as string)) k++;
  return k;
};

/** CommonMark's "rule of 3": runs that can both open and close don't pair up unevenly. */
function oddMatch(opener: Delim, closer: Delim): boolean {
  return (
    (opener.close || closer.open) &&
    (opener.orig + closer.orig) % 3 === 0 &&
    !(opener.orig % 3 === 0 && closer.orig % 3 === 0)
  );
}

const SPACELESS = new Set<Span>(['sub', 'sup']);
const hasSpace = (n: Node) =>
  n.type === 'break' || (n.type !== 'delim' && n.type !== 'attrs' && SPACE.test(plainText([n])));

function opens(node: Node | undefined, closer: Delim): node is Delim {
  if (node?.type !== 'delim' || node.ch !== closer.ch || !node.open) return false;
  const rule = DELIMS[closer.ch];
  return rule?.exact
    ? node.n === closer.n && closer.n <= rule.tags.length
    : !oddMatch(node, closer);
}

/**
 * Pairs delimiter runs into spans. Output is built as a stack, so matching only ever
 * cuts its tail, and `bottom` (CommonMark's "openers bottom") keeps a closer from
 * rescanning openers already known not to fit: linear time, not quadratic.
 */
function resolveEmphasis(nodes: Node[]): Node[] {
  const out: Node[] = [];
  const bottom = new Map<string, number>();
  for (const closer of nodes) {
    if (closer.type !== 'delim' || !closer.close) {
      out.push(closer);
      continue;
    }
    const key = `${closer.ch}${closer.open}${closer.orig % 3}`;
    while (closer.n > 0) {
      const floor = Math.min(bottom.get(key) ?? 0, out.length);
      let o = out.length - 1;
      while (o >= floor && !opens(out[o], closer)) o--;
      const opener = out[o];
      const tags = DELIMS[closer.ch]?.tags ?? [];
      const use = opener?.type === 'delim' ? Math.min(opener.n, closer.n, tags.length) : 0;
      // As in Pandoc, sub- and superscripts hold no spaces, so `x^2 + y^2` stays text.
      // Any opener further back would span the same space, so none can match either.
      const spaced = SPACELESS.has(tags[use - 1] as Span) && out.slice(o + 1).some(hasSpace);
      if (o < floor || opener?.type !== 'delim' || spaced) {
        bottom.set(key, out.length);
        break;
      }
      // The characters used are the ones nearest the text: the end of the opener's run, the start
      // of the closer's.
      const from = opener.at + opener.n - use;
      const to = closer.at + closer.orig - closer.n + use;
      opener.n -= use;
      closer.n -= use;
      const children = literal(out.splice(o + 1));
      if (!opener.n) out.pop();
      if (depthOf(children) < MAX_NESTING) {
        const node = nest({ type: tags[use - 1] as Span, children });
        mark(node, from, use, use, to);
        out.push(node);
      } else
        out.push(textNode(closer.ch.repeat(use)), ...children, textNode(closer.ch.repeat(use)));
    }
    if (closer.n > 0) out.push(closer);
  }
  return out;
}

/**
 * Unmatched delimiters become text, a pending `{…}` attaches to the element right
 * before it (or becomes its text), and neighbouring text merges.
 */
function literal(nodes: Node[]): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (
      n.type === 'attrs' &&
      last &&
      last.type !== 'text' &&
      last.type !== 'break' &&
      last.type !== 'footnote' &&
      !last.attrs
    ) {
      last.attrs = n.attrs;
      // The attributes are more of the element's closing markup.
      const own = marks?.get(last);
      const attrs = marks?.get(n);
      if (own && attrs && attrs.from === own.to) {
        own.to = attrs.to;
        own.close[1] = attrs.to;
      }
      continue;
    }
    const node: Inline =
      n.type === 'delim' ? textNode(n.ch.repeat(n.n)) : n.type === 'attrs' ? textNode(n.raw) : n;
    if (node.type === 'text' && last?.type === 'text') last.text += node.text;
    else out.push(node.type === 'text' ? { ...node } : node);
  }
  return out;
}

/** An inline element of a block's source, where it sits: what `inlineRanges` returns. */
export type InlineRange = {
  /** The element's type, or `escape` for a backslash and the character it escapes. */
  type: Exclude<Inline['type'], 'text' | 'break'> | 'escape';
  /** The whole element, markup included. */
  from: number;
  to: number;
  /** Its opening and closing markup; what lies between them is its text. Either may be empty. */
  open: [number, number];
  close: [number, number];
  /** The elements inside its text. */
  children: InlineRange[];
};

/**
 * The inline elements of one block's source (ADR 0538), in source positions, from the same scan
 * `parse` runs. Everything outside every element's markup is text, so drawing the source with
 * the markup hidden shows the text as it is formatted. Additive: `parse` is unchanged.
 */
export function inlineRanges(source: string): InlineRange[] {
  marks = new WeakMap();
  escapes = [];
  try {
    const out = rangesOf(parseInline(source), marks);
    for (const at of escapes) place(out, at);
    return out;
  } finally {
    marks = null;
    escapes = null;
  }
}

function rangesOf(nodes: Inline[], placed: WeakMap<object, Placed>): InlineRange[] {
  const out: InlineRange[] = [];
  for (const node of nodes) {
    const children = 'children' in node ? rangesOf(node.children, placed) : [];
    const where = placed.get(node);
    if (where && node.type !== 'text' && node.type !== 'break')
      out.push({ type: node.type, ...where, children });
    else out.push(...children);
  }
  return out;
}

/** A backslash escape goes into the element whose text holds it; in markup, it is part of it. */
function place(list: InlineRange[], at: number) {
  let k = 0;
  for (; k < list.length; k++) {
    const r = list[k] as InlineRange;
    if (at < r.from) break;
    if (at >= r.to) continue;
    if (at >= r.open[1] && at < r.close[0]) return place(r.children, at);
    return;
  }
  list.splice(k, 0, {
    type: 'escape',
    from: at,
    to: at + 2,
    open: [at, at + 1],
    close: [at + 2, at + 2],
    children: [],
  });
}
