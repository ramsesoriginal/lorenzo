import { describe, expect, it } from 'vitest';
import { type Inline, type InlineRange, inlineRanges, parse } from '../src';

/** The ranges as `type[open|text|close]`, read off the source, for readable expectations. */
function show(source: string, ranges = inlineRanges(source)): string[] {
  return ranges.map((r) => {
    const inner = r.children.length ? `(${show(source, r.children).join(' ')})` : '';
    const text = source.slice(r.open[1], r.close[0]);
    const open = source.slice(...r.open);
    const close = source.slice(...r.close);
    return `${r.type}[${open}|${text}|${close}]${inner}`;
  });
}

describe('inlineRanges', () => {
  it('places emphasis and strong emphasis, markup apart from text', () => {
    expect(inlineRanges('a **b** c')).toEqual([
      { type: 'strong', from: 2, to: 7, open: [2, 4], close: [5, 7], children: [] },
    ]);
    expect(show('*a **b** c* and _d_')).toEqual(['em[*|a **b** c|*](strong[**|b|**])', 'i[_|d|_]']);
  });

  it('takes a run’s inner characters first, as the parser does', () => {
    expect(show('***both***')).toEqual(['em[*|**both**|*](strong[**|both|**])']);
    expect(show('**one* two')).toEqual(['em[*|one|*]']);
  });

  it('places links, images, wikilinks and footnote references', () => {
    expect(show('[the map](https://example.com "A title") here')).toEqual([
      'link[[|the map|](https://example.com "A title")]',
    ]);
    expect(show('![alt *text*](m.png)')).toEqual(['image[![|alt *text*|](m.png)](em[*|text|*])']);
    expect(show('[[Old Sword]], [[being/Maren]] and [[Maren|her]]')).toEqual([
      'link[[[|Old Sword|]]]',
      'link[[[being/|Maren|]]]',
      'link[[[Maren||her|]]]',
    ]);
    expect(show('As told.[^1]')).toEqual(['footnote[[^1]||]']);
  });

  it('places code, maths, spans, directives, stats and autolinks', () => {
    expect(show('`a*b*` and $x^2$')).toEqual(['codespan[`|a*b*|`]', 'math[$|x^2|$]']);
    expect(show('{{.aside quiet}} on {{date 2026-12-07}}')).toEqual([
      'span[{{.aside |quiet|}}]',
      'date[{{date |2026-12-07|}}]',
    ]);
    expect(show('{weight} at <https://example.com>')).toEqual([
      'stat[{|weight|}]',
      'link[<|https://example.com|>]',
    ]);
  });

  it('counts attributes as part of the closing markup', () => {
    expect(show('*a*{.x} b')).toEqual(['em[*|a|*{.x}]']);
  });

  it('marks backslash escapes inside the element whose text holds them', () => {
    expect(show('\\*not\\* **a \\* b**')).toEqual([
      'escape[\\|*|]',
      'escape[\\|*|]',
      'strong[**|a \\* b|**](escape[\\|*|])',
    ]);
    expect(show('`\\*`')).toEqual(['codespan[`|\\*|`]']);
  });

  it('leaves unmatched markup as text', () => {
    expect(inlineRanges('2 * 3 and **open')).toEqual([]);
    expect(inlineRanges('x^2 + y^2')).toEqual([]);
  });
});

/** The non-text elements of a parse, in order, as the ranges should list them. */
function kinds(nodes: Inline[]): string[] {
  return nodes.flatMap((n) => {
    const inner = 'children' in n ? kinds(n.children) : [];
    return n.type === 'text' || n.type === 'break' ? inner : [n.type, ...inner];
  });
}
function rangeKinds(ranges: InlineRange[]): string[] {
  return ranges.flatMap((r) =>
    r.type === 'escape' ? rangeKinds(r.children) : [r.type, ...rangeKinds(r.children)],
  );
}

const CORPUS = [
  'Plain words only.',
  'Some *emphasis*, **strong**, ***both*** and _under_ __bold__.',
  'Nested *a **b *c* d** e* and ~~struck~~, H~2~O, x^2^.',
  '[A link](https://example.com) with ![an image](a.png "Title") inside.',
  'A [[Name]], a [[place/Harbor|harbor]], a note[^a] and another[^b].',
  'Code `x **y**` and ``a ` b`` and $$\\frac{1}{2}$$ in a line.',
  'A {{.quiet span *with* emphasis}} and {{date 2026-01-31}}, {{cal 3rd of Frost}}.',
  'Stats {weight} {#not-a-stat} and *tagged*{#id .class} text.',
  'Escapes \\*here\\* and \\[not a link\\](x) and a hard\\\nbreak.',
  '**unclosed and *mixed** up* [broken](link and <https://a.example>',
  'snake_case_words and 2*3*4 and a * b *c',
];

describe('inlineRanges on a corpus', () => {
  it.each(CORPUS)('agrees with parse about every element: %s', (source) => {
    const [block] = parse(source).children;
    const nodes = block?.type === 'paragraph' ? block.children : [];
    expect(rangeKinds(inlineRanges(source))).toEqual(kinds(nodes));
  });

  it.each(CORPUS)('nests every range inside its parent, in order: %s', (source) => {
    const check = (ranges: InlineRange[], from: number, to: number) => {
      let at = from;
      for (const r of ranges) {
        expect(r.from).toBeGreaterThanOrEqual(at);
        expect(r.open[0]).toBe(r.from);
        expect(r.open[1]).toBeLessThanOrEqual(r.close[0]);
        expect(r.close[1]).toBe(r.to);
        expect(r.to).toBeLessThanOrEqual(to);
        check(r.children, r.open[1], r.close[0]);
        at = r.to;
      }
    };
    check(inlineRanges(source), 0, source.length);
  });
});
