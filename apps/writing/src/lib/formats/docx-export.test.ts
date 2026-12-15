import { writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Look } from '../look-sheet';
import { imageSize, toDocx } from './docx-export';
import type { Part } from './export-parts';

// A 2 x 1 pixel PNG.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

const text = (content: string): Part => ({ kind: 'text', content });
const SAMPLE: Part[] = [
  { kind: 'heading', depth: 1, text: 'I The crossing' },
  text(
    'The **river**[^a] *remembers* a [bank](https://example.com/a?x=1&y=2) and [[Ash]].\n\n' +
      '> A quoted line.\n\n- one\n- two\n\n1. first\n2. second\n\n```\ncode line\n  indented\n```\n\n' +
      '| A | B |\n|---|---|\n| 1 | 2 |\n\n---\n\n[^a]: A footnote & its <note>.',
  ),
  { kind: 'heading', depth: 2, text: 'Arrival' },
  text('## Inside heading\n\nSecond text.'),
  { kind: 'picture', mediaType: 'image/png', data: PNG },
];

function read(parts: Part[], look?: Look) {
  const files = unzipSync(toDocx(parts, look ? { look } : {}));
  const get = (name: string) => strFromU8(files[name] ?? new Uint8Array());
  return { files, get, document: get('word/document.xml') };
}

describe('Word out', () => {
  it('writes the parts a Word file needs', () => {
    const { files } = read(SAMPLE);
    for (const name of [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/styles.xml',
      'word/footnotes.xml',
      'word/numbering.xml',
      'word/_rels/document.xml.rels',
      'word/media/image1.png',
    ])
      expect(files[name], name).toBeDefined();
  });

  it('turns the outline and the text into Word styles and runs', () => {
    const { document } = read(SAMPLE);
    expect(document).toContain('<w:pStyle w:val="Heading1"/>');
    expect(document).toContain('<w:pStyle w:val="Heading2"/>');
    // A heading inside a text sits below the heading of its Chapter.
    expect(document).toMatch(/Inside heading/);
    expect(document).toContain('<w:b/>');
    expect(document).toContain('<w:i/>');
    expect(document).toContain('<w:tbl>');
    expect(document).toContain('<w:numPr>');
    expect(document).toContain('<w:pStyle w:val="Quote"/>');
    expect(document).toContain('<w:pStyle w:val="Code"/>');
  });

  it('makes links, footnotes and pictures real', () => {
    const { document, get } = read(SAMPLE);
    expect(document).toContain('<w:hyperlink r:id="rIdLink1">');
    expect(get('word/_rels/document.xml.rels')).toContain(
      'Target="https://example.com/a?x=1&amp;y=2"',
    );
    expect(document).toContain('<w:footnoteReference w:id="2"/>');
    expect(get('word/footnotes.xml')).toContain('A footnote &amp; its &lt;note&gt;.');
    expect(document).toContain('r:embed="rIdImage1"');
  });

  it('keeps the library links as words, with no address', () => {
    const { get } = read(SAMPLE);
    expect(get('word/_rels/document.xml.rels')).not.toContain('Ash');
  });

  it('writes a cross-reference as its number, linked to the heading of its part (ADR 0568)', () => {
    const three = '33333333-3333-4333-8333-333333333333';
    const gone = '99999999-9999-4999-8999-999999999999';
    const files = unzipSync(
      toDocx(
        [
          { kind: 'heading', depth: 2, text: '3 The ford', id: three },
          text(`See Chapter [[#${three}]], [[#${three}|the ford]] and [[#${gone}]].`),
        ],
        { parts: new Map([[three, '3']]) },
      ),
    );
    const document = strFromU8(files['word/document.xml'] ?? new Uint8Array());
    const mark = '_p33333333333343338333333333333333';
    expect(document).toContain(`<w:bookmarkStart w:id="0" w:name="${mark}"/>`);
    expect(document).toContain(`<w:hyperlink w:anchor="${mark}">`);
    expect(document).toMatch(
      /w:anchor="[^"]+"><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">3<\/w:t>/,
    );
    expect(document).toContain('>the ford</w:t>');
    // A part the document doesn't hold is `??`, with no link.
    expect(document).toContain('<w:r><w:t xml:space="preserve">??</w:t></w:r>');
    expect(document.match(/w:anchor=/g)).toHaveLength(2);
  });

  it('escapes what XML cannot hold', () => {
    const { document } = read([text('a < b & c \u0001 d')]);
    expect(document).toContain('a &lt; b &amp; c  d');
  });

  it('reads the size of a picture', () => {
    expect(imageSize(Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)))).toEqual({
      width: 2,
      height: 1,
    });
  });

  it('writes a file for other tools to check when asked', () => {
    if (process.env.DOCX_OUT) writeFileSync(process.env.DOCX_OUT, toDocx(SAMPLE));
    expect(true).toBe(true);
  });
});

describe('Word out, named styles and looks (ADR 0553)', () => {
  const paragraphs = (document: string) => document.match(/<w:p>.*?<\/w:p>|<w:p\/>/g) ?? [];
  const withText = (document: string, words: string) =>
    paragraphs(document).find((p) => p.includes(`>${words}<`)) ?? '';

  it('writes a byline in its own paragraph style, from Normal, as the look sets it (ADR 0564)', () => {
    const parts: Part[] = [
      { kind: 'heading', depth: 1, text: 'Whispers' },
      { kind: 'byline', text: 'by Orlea Vint' },
      text('Gossip.'),
    ];
    const plain = read(parts);
    expect(withText(plain.document, 'by Orlea Vint')).toContain('<w:pStyle w:val="Byline"/>');
    const style = (styles: string) =>
      /<w:style [^>]*w:styleId="Byline">.*?<\/w:style>/.exec(styles)?.[0] ?? '';
    const ofPlain = style(plain.get('word/styles.xml'));
    expect(ofPlain).toContain('<w:name w:val="Byline"/><w:basedOn w:val="Normal"/>');
    expect(ofPlain).toContain('<w:i/>');
    const ofTome = style(read(parts, 'tome').get('word/styles.xml'));
    expect(ofTome).toContain('<w:jc w:val="center"/>');
    expect(ofTome).toContain('<w:smallCaps/>');
  });

  it('writes an issue’s dateline in its own paragraph style under the title (ADR 0545)', () => {
    const parts: Part[] = [
      { kind: 'heading', depth: 1, text: 'The Crier' },
      { kind: 'dateline', text: 'No. 14 · 14 Reaping 1347' },
      text('News.'),
    ];
    const plain = read(parts);
    const lines = paragraphs(plain.document);
    const at = lines.findIndex((p) => p.includes('>No. 14 · 14 Reaping 1347<'));
    expect(lines[at]).toContain('<w:pStyle w:val="Dateline"/>');
    expect(lines[at - 1]).toContain('>The Crier<');
    const style = (styles: string) =>
      /<w:style [^>]*w:styleId="Dateline">.*?<\/w:style>/.exec(styles)?.[0] ?? '';
    const ofPlain = style(plain.get('word/styles.xml'));
    expect(ofPlain).toContain('<w:name w:val="Dateline"/><w:basedOn w:val="Normal"/>');
    expect(ofPlain).toContain('<w:smallCaps/>');
    expect(ofPlain).not.toContain('<w:pBdr>');
    expect(style(read(parts, 'book').get('word/styles.xml'))).toContain('<w:jc w:val="center"/>');
    const ofPaper = style(read(parts, 'newspaper').get('word/styles.xml'));
    expect(ofPaper).toContain('<w:top ');
    expect(ofPaper).toContain('<w:bottom ');
  });

  it('defines a paragraph style of each name, from Normal', () => {
    const styles = read([text('Words.')]).get('word/styles.xml');
    for (const [id, name] of [
      ['Epigraph', 'Epigraph'],
      ['PullQuote', 'Pull-quote'],
      ['NoticeBox', 'Notice box'],
      ['TwoColumns', 'Two columns'],
      ['FrontPage', 'Front page'],
      ['InWorldDocument', 'In-world document'],
    ])
      expect(styles).toMatch(
        new RegExp(`w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>`),
      );
  });

  it('gives each paragraph inside a styled block its style, the innermost one winning', () => {
    const { document } = read([
      text('{{.notice\nTake care.\n\n- a listed point\n\n{{.epigraph\nInside.\n}}\n}}\n\nAfter.'),
    ]);
    expect(withText(document, 'Take care.')).toContain('<w:pStyle w:val="NoticeBox"/>');
    expect(withText(document, 'a listed point')).toMatch(/<w:pStyle w:val="NoticeBox"\/><w:numPr>/);
    expect(withText(document, 'Inside.')).toContain('<w:pStyle w:val="Epigraph"/>');
    expect(withText(document, 'After.')).not.toContain('pStyle');
  });

  it('keeps a heading inside a styled block a heading, by its outline level', () => {
    const { document } = read([text('{{.front-page\n## The Ferry\n}}')]);
    const heading = withText(document, 'The Ferry');
    expect(heading).toContain('<w:pStyle w:val="FrontPage"/>');
    expect(heading).toContain('<w:outlineLvl w:val="1"/>');
    expect(heading).toContain('<w:b/><w:sz w:val="32"/>');
  });

  it('drops a class of no named style, as before', () => {
    const { document } = read([text('{{.mine\nJust words.\n}}')]);
    expect(withText(document, 'Just words.')).toBe(
      '<w:p><w:r><w:t xml:space="preserve">Just words.</w:t></w:r></w:p>',
    );
  });

  it('makes Two columns a section of two columns, running on from the text around it', () => {
    const { document } = read([text('Before.\n\n{{.two-columns\nLeft.\n\nRight.\n}}\n\nAfter.')]);
    const sections = document.match(/<w:sectPr>.*?<\/w:sectPr>/g) ?? [];
    expect(sections).toHaveLength(3);
    expect(sections[0]).not.toContain('w:cols');
    expect(sections[1]).toContain('<w:type w:val="continuous"/>');
    expect(sections[1]).toContain('<w:cols w:num="2" w:space="720"/>');
    expect(sections[2]).toContain('<w:type w:val="continuous"/>');
    expect(sections[2]).not.toContain('w:cols');
    expect(document.indexOf('Before.')).toBeLessThan(document.indexOf(sections[0] ?? '-'));
    expect(document.indexOf(sections[1] ?? '-')).toBeGreaterThan(document.indexOf('Right.'));
    expect(document.indexOf(sections[1] ?? '-')).toBeLessThan(document.indexOf('After.'));
  });

  it('keeps Two columns inside a list or quote a style only', () => {
    const { document } = read([text('> {{.two-columns\n> Quoted.\n> }}')]);
    expect(document.match(/<w:sectPr>/g)).toHaveLength(1);
  });

  it('gives a Front page a page of its own', () => {
    const { document } = read([
      { kind: 'heading', depth: 1, text: 'The crossing' },
      text('{{.front-page\nA tale.\n\nBy the Ferryman.\n}}\n\nIt began.'),
    ]);
    expect(withText(document, 'A tale.')).toContain('<w:pageBreakBefore/>');
    expect(withText(document, 'By the Ferryman.')).not.toContain('pageBreakBefore');
    expect(withText(document, 'It began.')).toContain('<w:pageBreakBefore/>');
  });

  it('starts no empty page for a Front page at the very start', () => {
    const { document } = read([text('{{.front-page\nA tale.\n}}')]);
    expect(document).not.toContain('pageBreakBefore');
    expect(document).not.toContain('w:br w:type="page"');
  });

  it('breaks the page before a table that follows a Front page', () => {
    const { document } = read([
      text('Title.\n\n{{.front-page\nA tale.\n}}\n\n| A |\n|---|\n| 1 |'),
    ]);
    expect(document).toMatch(/<w:br w:type="page"\/><\/w:r><\/w:p><w:tbl>/);
  });

  it("gives Normal and the headings the look's typefaces", () => {
    const heading1 = (look?: Look) =>
      /<w:style [^>]*w:styleId="Heading1">.*?<\/w:style>/.exec(
        read([text('Words.')], look).get('word/styles.xml'),
      )?.[0] ?? '';
    const normal = /<w:style [^>]*w:styleId="Normal">.*?<\/w:style>/;
    expect(heading1()).toContain('w:ascii="Arial"');
    expect(heading1('book')).toContain('w:ascii="Georgia"');
    expect(heading1('book')).toContain('<w:jc w:val="center"/>');
    expect(heading1('tome')).toContain('<w:smallCaps/>');
    for (const look of ['plain', 'book', 'tome', 'scroll'] as const)
      expect(normal.exec(read([text('Words.')], look).get('word/styles.xml'))?.[0]).toContain(
        'w:ascii="Georgia"',
      );
    const inWorld = (look: Look) =>
      /w:styleId="InWorldDocument">.*?<\/w:style>/.exec(
        read([text('Words.')], look).get('word/styles.xml'),
      )?.[0] ?? '';
    expect(inWorld('plain')).toContain('w:ascii="Arial"');
    expect(inWorld('book')).toContain('w:ascii="Georgia"');
    expect(inWorld('scroll')).toContain('w:ascii="Courier New"');
  });

  it('writes a styled file for other tools to check when asked', () => {
    if (process.env.DOCX_STYLED_OUT)
      writeFileSync(
        process.env.DOCX_STYLED_OUT,
        toDocx(
          [
            { kind: 'heading', depth: 1, text: 'The crossing' },
            text(
              '{{.front-page\n## The Crossing\n\nA tale of the river.\n}}\n\n{{.epigraph\nAll rivers run to the sea.\n\nThe Ferryman\n}}\n\nIt began at dawn.\n\n{{.pull-quote\nThe river remembers.\n}}\n\n{{.two-columns\nLeft words, many of them, enough to run on. Left words, many of them, enough to run on.\n\nRight words, many of them, enough to run on. Right words, many of them, enough to run on.\n}}\n\n{{.notice\nMind the current.\n}}\n\n{{.in-world\n### A letter\n\nDear Ash, come at once.\n}}\n\nThe end.',
            ),
          ],
          { look: 'tome' },
        ),
      );
    expect(true).toBe(true);
  });
});

describe('Word out, the Newspaper look (ADR 0544)', () => {
  const ISSUE: Part[] = [
    { kind: 'heading', depth: 1, text: 'The Crier' },
    text('Issue 14.'),
    { kind: 'piece', slot: 'lead' },
    { kind: 'heading', depth: 2, text: 'Fire at the Mill' },
    { kind: 'byline', text: 'by Orlea Vint' },
    text('The mill burned.'),
    { kind: 'piece', slot: 'column' },
    { kind: 'heading', depth: 2, text: 'Weather' },
    text('Rain.'),
    { kind: 'piece', slot: 'box' },
    { kind: 'heading', depth: 2, text: 'Notices' },
    text('Lost: a goat.'),
    { kind: 'piece', slot: 'full' },
    { kind: 'heading', depth: 2, text: 'Letters' },
    text('Dear editor.'),
  ];
  /** Each section's columns, in order, and the text that ends it. */
  const sections = (document: string) =>
    [...document.matchAll(/<w:sectPr>(.*?)<\/w:sectPr>/g)].map((m) =>
      Number(/<w:cols w:num="(\d)"/.exec(m[1] ?? '')?.[1] ?? 1),
    );
  const paragraphOf = (document: string, words: string) =>
    (document.match(/<w:p>.*?<\/w:p>/g) ?? []).find((p) => p.includes(`>${words}<`)) ?? '';

  it('sets the masthead across the page, a Lead in two columns, the pieces after it in three', () => {
    const { document } = read(ISSUE, 'newspaper');
    // The masthead, the Lead, the Column and the Box together, then the Full width piece.
    expect(sections(document)).toEqual([1, 2, 3, 1]);
    // Every section runs on from the one before, on the same page.
    expect(document.match(/<w:type w:val="continuous"\/>/g)).toHaveLength(4);
    // A section ends after its last piece and before the next one's heading.
    const end = document.indexOf('<w:cols w:num="2"');
    expect(document.indexOf('The mill burned.')).toBeLessThan(end);
    expect(document.indexOf('Weather')).toBeGreaterThan(end);
  });

  it('rules a Box round, and nothing else', () => {
    const { document } = read(ISSUE, 'newspaper');
    for (const words of ['Notices', 'Lost: a goat.'])
      expect(paragraphOf(document, words)).toContain('<w:pBdr>');
    for (const words of ['Weather', 'Rain.', 'Dear editor.', 'The mill burned.'])
      expect(paragraphOf(document, words)).not.toContain('<w:pBdr>');
  });

  it('ends the body in the columns of the last piece', () => {
    const { document } = read(ISSUE.slice(0, 10), 'newspaper');
    expect(sections(document)).toEqual([1, 2, 3]);
  });

  it('leaves slots to the Newspaper look: another look sets the pieces one after another', () => {
    const { document } = read(ISSUE, 'book');
    expect(sections(document)).toEqual([1]);
    expect(document).not.toContain('<w:pBdr>');
  });

  it('sets a byline in small capitals, to the left', () => {
    const styles = read(ISSUE, 'newspaper').get('word/styles.xml');
    const style = /<w:style [^>]*w:styleId="Byline">.*?<\/w:style>/.exec(styles)?.[0] ?? '';
    expect(style).toContain('<w:smallCaps/>');
    expect(style).not.toContain('<w:jc w:val="center"/>');
  });
});
