// Named styles (ADR 0553): a style is a class block of one of these names, `{{.name` … `}}`.
// Choosing one is one edit of the text, so undo, History and a conflict treat it as any other.
import type { Segment } from '@lorenzo/lorenzoscript-semilive-editor';

export const STYLES = [
  { name: 'epigraph', label: 'Epigraph' },
  { name: 'pull-quote', label: 'Pull-quote' },
  { name: 'notice', label: 'Notice box' },
  { name: 'two-columns', label: 'Two columns' },
  { name: 'front-page', label: 'Front page' },
  { name: 'in-world', label: 'In-world document' },
] as const;

export type StyleName = (typeof STYLES)[number]['name'];

/** A style's id in a Word file's `styles.xml`: its label's words run together ("NoticeBox"). */
export const wordStyleId = (label: string) =>
  label
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');

/** The style a Word paragraph style stands for, by its name or id in any case, or null. */
export function styleOfWord(nameOrId: string): StyleName | null {
  const key = nameOrId.toLowerCase().replace(/[^a-z0-9]/g, '');
  const found = STYLES.find(
    (s) => wordStyleId(s.label).toLowerCase() === key || s.name.replace(/-/g, '') === key,
  );
  return found?.name ?? null;
}

/** Each style's label by its class, as the editor labels a styled block. */
export const STYLE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  STYLES.map((s) => [s.name, s.label]),
);

export const styleLabel = (name: StyleName | null) =>
  name ? (STYLE_LABELS[name] ?? name) : 'Plain';

export const isStyle = (name: string | undefined): name is StyleName =>
  name !== undefined && Object.hasOwn(STYLE_LABELS, name);

/** The style of a block, or null when it is Plain or a class block of no style. */
export function styleOfBlock(seg: Segment): StyleName | null {
  return isStyle(seg.wrap?.name) ? seg.wrap.name : null;
}

/** What "Style…" reaches in a text: one block, or with none given the whole text, its footnote
 * definitions left where they are. */
export function styleTarget(segments: readonly Segment[], index?: number): Segment | null {
  if (index !== undefined) {
    const seg = segments[index];
    return seg && seg.type !== 'definition' ? seg : null;
  }
  const own = segments.filter((s) => s.type !== 'definition');
  const first = own[0];
  const last = own.at(-1);
  if (!first || !last) return null;
  if (own.length === 1) return first;
  return { from: first.from, to: last.to, type: 'div' };
}

/**
 * The text with `target` given `style`: wrapped in a class block, its name changed, or, for
 * Plain, its two lines taken away. The caret goes to the start of its words.
 */
export function withStyle(
  source: string,
  target: Segment,
  style: StyleName | null,
): { text: string; caret: number } {
  const current = styleOfBlock(target);
  const inside =
    current && target.wrap
      ? source.slice(target.wrap.from, target.wrap.to)
      : source.slice(target.from, target.to);
  const before = source.slice(0, target.from);
  const after = source.slice(target.to);
  if (!style) return { text: before + inside + after, caret: before.length };
  const head = `{{.${style}\n`;
  return { text: `${before}${head}${inside}\n}}${after}`, caret: before.length + head.length };
}
