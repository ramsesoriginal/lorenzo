// Markdown out and in (ADR 0521). LorenzoScript is a Markdown dialect, so the source goes out as it
// is, with the headings of the outline in front of each part, and a Markdown file comes in as the
// text of a Chapter. A class block, which is how a named style is kept (ADR 0553), goes out as the
// fenced div Pandoc writes, `::: epigraph` … `:::`, and a fenced div comes back in as one.
import type { Part } from './export-parts';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const CLASS_OPEN = /^ {0,3}\{\{([.#][A-Za-z][\w-]*(?:[ \t]+[.#][A-Za-z][\w-]*)*)[ \t]*$/;
const CLASS_CLOSE = /^ {0,3}\}\}[ \t]*$/;
const DIV_OPEN = /^ {0,3}:{3,}[ \t]*(?:\{([^}]*)\}|([A-Za-z][\w-]*))[ \t]*:*[ \t]*$/;
const DIV_CLOSE = /^ {0,3}:{3,}[ \t]*$/;

/** The lines of a text, each with whether it is inside fenced code, where syntax means nothing. */
function* linesOutsideCode(text: string): Generator<[string, boolean]> {
  let fence = '';
  for (const line of text.split('\n')) {
    const m = FENCE.exec(line);
    if (fence) {
      if (m && m[1]?.[0] === fence[0] && (m[1]?.length ?? 0) >= fence.length) fence = '';
      yield [line, true];
    } else {
      if (m) fence = m[1] ?? '';
      yield [line, Boolean(m)];
    }
  }
}

/** Each class block as a fenced div: `{{.epigraph` … `}}` becomes `::: epigraph` … `:::`. */
export function classBlocksToDivs(content: string): string {
  const out: string[] = [];
  let open = 0;
  for (const [line, code] of linesOutsideCode(content)) {
    const opened = code ? null : CLASS_OPEN.exec(line);
    if (opened) {
      const tokens = (opened[1] ?? '').split(/[ \t]+/).filter(Boolean);
      const only = tokens.length === 1 && tokens[0]?.startsWith('.') ? tokens[0].slice(1) : null;
      out.push(only ? `::: ${only}` : `::: {${tokens.join(' ')}}`);
      open += 1;
    } else if (!code && open > 0 && CLASS_CLOSE.test(line)) {
      out.push(':::');
      open -= 1;
    } else out.push(line);
  }
  return out.join('\n');
}

/** Each fenced div as a class block, the way back; a fence it can't read stays as it was. */
export function divsToClassBlocks(content: string): string {
  const out: string[] = [];
  // Whether each fenced div still open became a class block: only those close with `}}`.
  const opened: boolean[] = [];
  for (const [line, code] of linesOutsideCode(content)) {
    const div = code ? null : DIV_OPEN.exec(line);
    if (div) {
      const tokens = div[2]
        ? [`.${div[2]}`]
        : (div[1] ?? '').split(/[ \t]+/).filter((t) => /^[.#][A-Za-z][\w-]*$/.test(t));
      opened.push(tokens.length > 0);
      out.push(tokens.length > 0 ? `{{${tokens.join(' ')}` : line);
    } else if (!code && opened.length > 0 && DIV_CLOSE.test(line))
      out.push(opened.pop() ? '}}' : line);
    else out.push(line);
  }
  return out.join('\n');
}

/** A footnote label is local to its text; in one file it must not meet another text's. */
function scopeFootnotes(content: string, scope: number): string {
  return content.replace(/\[\^([^\]\s]+)\]/g, (_, label: string) => `[^t${scope}-${label}]`);
}

/** Words as Markdown text, every character that could mean something escaped. */
const literal = (text: string) => text.replace(/[\\`*_{}[\]()<>#+!|~]/g, '\\$&');

/** The parts as one Markdown file: headings as #, texts as their source, pictures as data images,
 * and a byline as an italic line under its heading, `*by Orlea Vint*` (ADR 0564). */
export function toMarkdown(parts: Part[]): string {
  const texts = parts.filter((part) => part.kind === 'text').length;
  let scope = 0;
  const blocks = parts.map((part) => {
    if (part.kind === 'heading') return `${'#'.repeat(part.depth)} ${part.text}`;
    if (part.kind === 'byline') return `*${literal(part.text)}*`;
    if (part.kind === 'dateline') return `*${literal(part.text)}*`;
    // A piece's slot is the Newspaper look's, which Markdown has none of (ADR 0544).
    if (part.kind === 'piece') return '';
    if (part.kind === 'picture')
      return `![Manuscript illustration](data:${part.mediaType};base64,${part.data})`;
    scope += 1;
    const content = classBlocksToDivs(part.content.replace(/\r\n?/g, '\n').trim());
    return texts > 1 ? scopeFootnotes(content, scope) : content;
  });
  return `${blocks.filter((block) => block.length > 0).join('\n\n')}\n`;
}

/** A name safe to use as a file name: words and dashes, never empty. */
export function fileStem(name: string): string {
  const stem = name
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return stem || 'manuscript';
}

export type Imported = { title: string; content: string };

/** What a Markdown file says it is called, and the text without that heading and front matter. */
export function fromMarkdown(fileName: string, text: string): Imported {
  let body = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  let title = '';
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(body);
  if (front) {
    body = body.slice(front[0].length);
    for (const line of (front[1] ?? '').split('\n')) {
      const match = /^title:\s*(.+)$/.exec(line);
      if (match) title = (match[1] ?? '').trim().replace(/^["']|["']$/g, '');
    }
  }
  const lines = body.split('\n');
  const first = lines.findIndex((line) => line.trim().length > 0);
  const heading = first >= 0 ? /^#\s+(.+?)\s*#*\s*$/.exec(lines[first] ?? '') : null;
  if (heading) {
    title = title || (heading[1] ?? '').trim();
    lines.splice(first, 1);
  }
  const fallback = fileName
    .replace(/\.[^./\\]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return {
    title: (title || fallback || 'Untitled').slice(0, 300),
    content: divsToClassBlocks(lines.join('\n').trim()),
  };
}

/** How many [[links]] a text holds, which the author reviews after an import. */
export function countLinks(content: string): number {
  return (content.match(/\[\[[^\]\n]+\]\]/g) ?? []).length;
}
