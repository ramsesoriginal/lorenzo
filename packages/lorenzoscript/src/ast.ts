// LorenzoScript's syntax tree: plain data, produced by `parse` and read by
// `render`. Later stages add node types and optional fields; they never remove
// or repurpose existing ones.

export type Document = {
  children: Block[];
  /** Collected wherever defined; the first definition of a label or term wins. */
  footnotes: Footnote[];
  abbreviations: Abbreviation[];
};

/** `label` is normalized: lowercase, whitespace collapsed. */
export type Footnote = { label: string; children: Block[] };
export type Abbreviation = { term: string; title: string };

/** From `{#id .class}`. An empty `id` means none. */
export type Attrs = { id: string; classes: string[] };

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  /** `attrs.id` is always set: the explicit id, else a slug of the heading's text. */
  | { type: 'heading'; level: number; attrs: Attrs; children: Inline[] }
  | { type: 'blockquote'; children: Block[] }
  | { type: 'list'; ordered: boolean; start: number; tight: boolean; items: Item[] }
  | { type: 'code'; lang: string; text: string; attrs?: Attrs }
  | { type: 'rule' }
  | { type: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { type: 'div'; attrs: Attrs; children: Block[] }
  | { type: 'math'; display: true; tex: string }
  | { type: 'toc' };

/** `checked` is `null` for an ordinary item, a boolean for a task item. */
export type Item = { type: 'item'; checked: boolean | null; children: Block[] };

/** Inline elements whose tag name is their type. */
export type Span = 'em' | 'strong' | 'i' | 'b' | 'del' | 'sub' | 'sup' | 'span';

/** An entity named by slug. `hint` (`''` if none) says how to show it, e.g. `being`. */
export type EntityRef = { hint: string; slug: string };

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'codespan'; text: string; attrs?: Attrs }
  | { type: Span; attrs?: Attrs; children: Inline[] }
  /**
   * With a `ref`, the target is an entity, resolved when rendering; `url` is the raw target. With a
   * `part`, a link is a cross-reference (`[[#id]]`, ADR 0568) to the part with that id, and its
   * children are the writer's own words, or none when the resolver says what it shows.
   */
  | {
      type: 'link' | 'image';
      url: string;
      title: string;
      ref?: EntityRef;
      part?: string;
      attrs?: Attrs;
      children: Inline[];
    }
  | { type: 'math'; display: boolean; tex: string; attrs?: Attrs }
  /** A `[^label]` reference, resolved against `Document.footnotes` when rendering. */
  | { type: 'footnote'; label: string }
  /** `{{date …}}`: `date` is a valid ISO `YYYY-MM-DD`. */
  | { type: 'date'; date: string; attrs?: Attrs }
  /** `{{cal …}}`: an in-game date, not yet interpreted. */
  | { type: 'calendar'; expression: string; attrs?: Attrs }
  /** `{weight}`: a stat of the entry the text belongs to, resolved when rendering. */
  | { type: 'stat'; name: string; attrs?: Attrs }
  | { type: 'break' };

/** Everything `references()` finds that a renderer needs resolved, or stage 7 stores. */
export type Reference =
  | ({ kind: 'entity' | 'image' } & EntityRef)
  | { kind: 'part'; id: string }
  | { kind: 'date'; date: string }
  | { kind: 'calendar'; expression: string };
