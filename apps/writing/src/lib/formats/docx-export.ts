// A manuscript as a Word document (ADR 0522), made in the browser from the same parts as the
// Markdown export. The text is read from its LorenzoScript syntax tree, not from rendered HTML, so
// nothing depends on a page: headings, paragraphs, bold, italic, links, lists, quotes, code,
// tables, footnotes and pictures become what Word calls the same things.
//
// A styled block (ADR 0553) gives each paragraph inside it a paragraph style of the style's name,
// defined in `styles.xml` from Normal; Two columns becomes a two-column section where it stands in
// the text itself, and a Front page starts and ends a page. The work's look gives Normal and the
// headings their typefaces.
import { type Block, type Document, type Inline, parse } from '@lorenzo/lorenzoscript';
import { strToU8, zipSync } from 'fflate';
import type { Look } from '../look-sheet';
import { isStyle, STYLES as NAMED, type StyleName, wordStyleId } from '../styles';
import type { Part } from './export-parts';

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters XML 1.0 cannot hold would make the whole file unreadable.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: this is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

type Format = {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  sub?: boolean;
  sup?: boolean;
  code?: boolean;
  link?: boolean;
  /** A size in half points, for a heading that keeps the paragraph style of its block. */
  size?: number;
};

function runProps(format: Format): string {
  let props = '';
  if (format.link) props += '<w:rStyle w:val="Hyperlink"/>';
  if (format.code)
    props += '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';
  if (format.bold) props += '<w:b/>';
  if (format.italic) props += '<w:i/>';
  if (format.strike) props += '<w:strike/>';
  if (format.size) props += `<w:sz w:val="${format.size}"/><w:szCs w:val="${format.size}"/>`;
  if (format.sup) props += '<w:vertAlign w:val="superscript"/>';
  if (format.sub) props += '<w:vertAlign w:val="subscript"/>';
  return props ? `<w:rPr>${props}</w:rPr>` : '';
}

const run = (text: string, format: Format = {}) =>
  text.length === 0
    ? ''
    : `<w:r>${runProps(format)}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;

type Image = { name: string; bytes: Uint8Array; extension: string };

/** The pixel size of a PNG, GIF or JPEG, or null when it cannot be read. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) return null;
      const marker = bytes[at + 1] ?? 0;
      const length = view.getUint16(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      at += 2 + length;
    }
  }
  return null;
}

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

function base64Bytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const STYLE_IDS = Object.fromEntries(NAMED.map((s) => [s.name, wordStyleId(s.label)])) as Record<
  StyleName,
  string
>;

/** The page and margins every section of the document has: A4, 2.5cm all round. */
const PAGE =
  '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/>';

/** A section's properties; `continuous` when it runs on from the one before on the same page. */
const section = (columns: number, continuous: boolean) =>
  `<w:sectPr>${continuous ? '<w:type w:val="continuous"/>' : ''}${PAGE}${
    columns > 1 ? `<w:cols w:num="${columns}" w:space="720"/>` : ''
  }</w:sectPr>`;

/** The name of the bookmark on a part's heading, which a cross-reference links to: Word allows
 * 40 characters, and a leading `_` keeps it out of Word's own list of bookmarks. */
const bookmark = (id: string) => `_p${id.replace(/-/g, '')}`;

class Builder {
  body: string[] = [];
  /** What a cross-reference to each part shows, and the parts with a heading to link to. */
  parts = new Map<string, string>();
  headings = new Set<string>();
  footnotes: string[] = [];
  links: { id: string; url: string }[] = [];
  images: Image[] = [];
  numbers: { ordered: boolean; start: number }[] = [];
  /** Whether the text was cut into sections, so the last one runs on from the one before. */
  sections = false;
  /** The columns of the section being written: the last one's, at the end of the body. */
  columns = 1;
  /** Whether what is written is a Newspaper Box's, ruled round (ADR 0544). */
  boxed = false;
  private listLevel = 0;
  private quoted = 0;
  private footnoteId = 1;
  private drawingId = 0;
  /** The named styles of the class blocks around the block being written, innermost last. */
  private styled: StyleName[] = [];
  /** Whether the next thing written starts a new page: what follows a Front page. */
  private pageBreak = false;

  /** One paragraph of the body, in the style of the styled block around it, if there is one. */
  para(content: string, options: ParagraphOptions = {}) {
    const named = this.styled.at(-1);
    const style = named ? STYLE_IDS[named] : options.style;
    this.body.push(
      paragraph(content, {
        ...options,
        style,
        pageBreak: this.takeBreak(),
        boxed: options.boxed ?? this.boxed,
      }),
    );
  }

  /** Something that is not a paragraph, after a paragraph that breaks the page if it must. */
  push(xml: string) {
    if (this.takeBreak()) this.body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    this.body.push(xml);
  }

  private takeBreak() {
    const pageBreak = this.pageBreak && this.body.length > 0;
    this.pageBreak = false;
    return pageBreak;
  }

  /**
   * A piece of a Newspaper issue starts (ADR 0544). Word can't set pieces side by side, but it can
   * set a run of text in columns: a Full width piece is a section of one column, a Lead one of two,
   * and the Columns and Boxes in a row one section of three, which they flow through.
   */
  piece(slot: 'lead' | 'column' | 'box' | 'full') {
    const columns = slot === 'full' ? 1 : slot === 'lead' ? 2 : 3;
    if (columns !== this.columns && this.body.length > 0) this.endSection(this.columns);
    this.columns = columns;
    this.boxed = slot === 'box';
  }

  /** An empty paragraph that ends a section of the text with these columns. */
  private endSection(columns: number) {
    this.sections = true;
    this.body.push(
      `<w:p><w:pPr><w:spacing w:after="0"/>${section(columns, this.body.length > 0)}</w:pPr></w:p>`,
    );
  }

  /** The inlines of one text, with its own footnote labels resolved against its document. */
  inlines(list: Inline[], doc: Document, labels: Map<string, number>, format: Format = {}): string {
    return list.map((inline) => this.inline(inline, doc, labels, format)).join('');
  }

  private inline(
    inline: Inline,
    doc: Document,
    labels: Map<string, number>,
    format: Format,
  ): string {
    switch (inline.type) {
      case 'text':
        return run(inline.text, format);
      case 'codespan':
        return run(inline.text, { ...format, code: true });
      case 'em':
      case 'i':
        return this.inlines(inline.children, doc, labels, { ...format, italic: true });
      case 'strong':
      case 'b':
        return this.inlines(inline.children, doc, labels, { ...format, bold: true });
      case 'del':
        return this.inlines(inline.children, doc, labels, { ...format, strike: true });
      case 'sub':
        return this.inlines(inline.children, doc, labels, { ...format, sub: true });
      case 'sup':
        return this.inlines(inline.children, doc, labels, { ...format, sup: true });
      case 'span':
        return this.inlines(inline.children, doc, labels, format);
      case 'link': {
        if (inline.part) {
          // A cross-reference is its words, or its part's number or title (ADR 0568), and links
          // to the part's heading when the document has one.
          const linked = this.headings.has(inline.part);
          const words = { ...format, link: linked };
          const inner = inline.children.length
            ? this.inlines(inline.children, doc, labels, words)
            : run(this.parts.get(inline.part) ?? '??', words);
          return linked
            ? `<w:hyperlink w:anchor="${bookmark(inline.part)}">${inner}</w:hyperlink>`
            : inner;
        }
        const inner = this.inlines(inline.children, doc, labels, { ...format, link: !inline.ref });
        // A link to an entry of the library has no address outside it: its words stay.
        if (inline.ref || !/^(https?:|mailto:)/i.test(inline.url)) return inner;
        const id = `rIdLink${this.links.length + 1}`;
        this.links.push({ id, url: inline.url });
        return `<w:hyperlink r:id="${id}">${inner}</w:hyperlink>`;
      }
      case 'image':
        return run(inline.children.map(plain).join('') || inline.title || '[image]', format);
      case 'math':
        return run(inline.tex, { ...format, italic: true });
      case 'footnote': {
        const key = inline.label.toLowerCase().replace(/\s+/g, ' ');
        const existing = labels.get(key);
        if (existing !== undefined) return footnoteReference(existing);
        const note = doc.footnotes.find((footnote) => footnote.label === key);
        if (!note) return run(`[${inline.label}]`, format);
        this.footnoteId += 1;
        const id = this.footnoteId;
        labels.set(key, id);
        const paragraphs = note.children.flatMap((block) =>
          this.plainParagraphs(block, doc, labels),
        );
        this.footnotes.push(
          `<w:footnote w:id="${id}">${paragraphs
            .map((content, index) =>
              paragraph(
                `${index === 0 ? '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' : ''}${content}`,
                'FootnoteText',
              ),
            )
            .join('')}</w:footnote>`,
        );
        return footnoteReference(id);
      }
      case 'date':
        return run(inline.date, format);
      case 'calendar':
        return run(inline.expression, format);
      case 'stat':
        return run(`{${inline.name}}`, format);
      case 'break':
        return '<w:r><w:br/></w:r>';
    }
  }

  /** A footnote's blocks as the runs of paragraphs: only the words matter there. */
  private plainParagraphs(block: Block, doc: Document, labels: Map<string, number>): string[] {
    if (block.type === 'paragraph') return [this.inlines(block.children, doc, labels)];
    if (block.type === 'heading')
      return [this.inlines(block.children, doc, labels, { bold: true })];
    if (block.type === 'code') return [run(block.text, { code: true })];
    if (block.type === 'blockquote' || block.type === 'div')
      return block.children.flatMap((child) => this.plainParagraphs(child, doc, labels));
    if (block.type === 'list')
      return block.items.flatMap((item) =>
        item.children.flatMap((child) => this.plainParagraphs(child, doc, labels)),
      );
    return [];
  }

  blocks(list: Block[], doc: Document, labels: Map<string, number>, base: number, indent = 0) {
    for (const block of list) this.block(block, doc, labels, base, indent);
  }

  private block(
    block: Block,
    doc: Document,
    labels: Map<string, number>,
    base: number,
    indent: number,
  ) {
    switch (block.type) {
      case 'paragraph':
        this.para(this.inlines(block.children, doc, labels), {
          style: this.quoted > 0 ? 'Quote' : undefined,
          left: indent,
        });
        return;
      case 'heading': {
        const level = Math.min(Math.max(block.level + base, 1), 6);
        // Inside a styled block a heading keeps the block's style, and its level as an outline
        // level, so it is still a heading in Word's navigation and comes back as one.
        if (this.styled.length > 0)
          this.para(
            this.inlines(block.children, doc, labels, { bold: true, size: SIZES[level - 1] }),
            {
              outline: level - 1,
            },
          );
        else this.para(this.inlines(block.children, doc, labels), { style: `Heading${level}` });
        return;
      }
      case 'blockquote':
        this.quoted += 1;
        this.blocks(block.children, doc, labels, base, indent + 720);
        this.quoted -= 1;
        return;
      case 'list': {
        const level = Math.min(this.listLevel, 8);
        this.numbers.push({ ordered: block.ordered, start: block.start });
        const id = this.numbers.length;
        for (const item of block.items) {
          const [first, ...rest] = item.children;
          const mark = item.checked === null ? '' : item.checked ? '☒ ' : '☐ ';
          const text = first?.type === 'paragraph' ? this.inlines(first.children, doc, labels) : '';
          this.para(`${run(mark)}${text}`, { numbering: { id, level } });
          this.listLevel += 1;
          if (first && first.type !== 'paragraph') this.block(first, doc, labels, base, indent);
          this.blocks(rest, doc, labels, base, indent + 720 * (level + 1));
          this.listLevel -= 1;
        }
        return;
      }
      case 'code':
        this.para(
          block.text
            .replace(/\n$/, '')
            .split('\n')
            .map((line, i) => `${i > 0 ? '<w:r><w:br/></w:r>' : ''}${run(line, { code: true })}`)
            .join(''),
          { style: 'Code', left: indent },
        );
        return;
      case 'rule':
        this.push(
          '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr></w:pPr></w:p>',
        );
        return;
      case 'table': {
        const cell = (inlines: Inline[], header: boolean) =>
          `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${paragraph(
            this.inlines(inlines, doc, labels, header ? { bold: true } : {}),
            {
              style:
                this.styled.length > 0 ? STYLE_IDS[this.styled.at(-1) as StyleName] : undefined,
            },
          )}</w:tc>`;
        const rows = [block.head, ...block.rows].map(
          (cells, index) =>
            `<w:tr>${cells.map((inlines) => cell(inlines, index === 0)).join('')}</w:tr>`,
        );
        this.push(
          `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${[
            'top',
            'left',
            'bottom',
            'right',
            'insideH',
            'insideV',
          ]
            .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`)
            .join('')}</w:tblBorders></w:tblPr>${rows.join('')}</w:tbl>`,
        );
        this.body.push('<w:p/>');
        return;
      }
      case 'div':
        this.div(block, doc, labels, base, indent);
        return;
      case 'math':
        this.para(run(block.tex, { italic: true }), { left: indent });
        return;
      case 'toc':
        return;
    }
  }

  /**
   * A class block. A named style reaches every paragraph inside it; the innermost one wins. Two
   * columns standing in the text itself becomes a section of two columns, and a Front page has a
   * page of its own.
   */
  private div(
    block: Extract<Block, { type: 'div' }>,
    doc: Document,
    labels: Map<string, number>,
    base: number,
    indent: number,
  ) {
    const name = block.attrs.classes.findLast(isStyle);
    if (!name) {
      this.blocks(block.children, doc, labels, base, indent);
      return;
    }
    const columns =
      name === 'two-columns' &&
      this.listLevel === 0 &&
      this.quoted === 0 &&
      !this.styled.includes('two-columns') &&
      // A Newspaper piece set in columns already keeps them (ADR 0544).
      this.columns === 1;
    if (name === 'front-page') this.pageBreak = true;
    if (columns && this.body.length > 0) this.endSection(1);
    this.styled.push(name);
    this.blocks(block.children, doc, labels, base, indent);
    this.styled.pop();
    if (columns) this.endSection(2);
    if (name === 'front-page') this.pageBreak = true;
  }

  picture(mediaType: string, data: string) {
    const extension = EXTENSIONS[mediaType.toLowerCase()];
    if (!extension) {
      this.para(run('[picture not shown: its format is not one Word reads]'));
      return;
    }
    const bytes = base64Bytes(data);
    const size = imageSize(bytes) ?? { width: 480, height: 320 };
    const maxWidth = 6 * 96;
    const scale = Math.min(1, maxWidth / Math.max(size.width, 1));
    const cx = Math.round(size.width * scale * 9525);
    const cy = Math.round(size.height * scale * 9525);
    const number = this.images.length + 1;
    this.images.push({ name: `image${number}.${extension}`, bytes, extension });
    this.drawingId += 1;
    const id = this.drawingId;
    this.push(
      `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="Manuscript illustration"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="image${number}.${extension}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImage${number}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
    );
  }
}

const plain = (inline: Inline): string =>
  inline.type === 'text' || inline.type === 'codespan'
    ? inline.text
    : 'children' in inline
      ? inline.children.map(plain).join('')
      : '';

const footnoteReference = (id: number) =>
  `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;

type Numbering = { id: number; level: number };

type ParagraphOptions = {
  style?: string | undefined;
  /** Ruled round, with the paragraphs next to it that are too: a Newspaper Box (ADR 0544). */
  boxed?: boolean;
  left?: number;
  numbering?: Numbering;
  /** The outline level (0 for a heading 1) of a heading that keeps another paragraph style. */
  outline?: number;
  pageBreak?: boolean;
};

/** A paragraph, its properties in the order Word's schema asks for them. */
function paragraph(content: string, options: ParagraphOptions | string = {}): string {
  const { style, left, numbering, outline, pageBreak, boxed } =
    typeof options === 'string' ? { style: options } : (options as ParagraphOptions);
  const props =
    (style ? `<w:pStyle w:val="${style}"/>` : '') +
    (outline !== undefined ? '<w:keepNext/>' : '') +
    (pageBreak ? '<w:pageBreakBefore/>' : '') +
    (numbering
      ? `<w:numPr><w:ilvl w:val="${numbering.level}"/><w:numId w:val="${numbering.id}"/></w:numPr>`
      : '') +
    (boxed ? BOX : '') +
    (left ? `<w:ind w:left="${left}"/>` : '') +
    (outline !== undefined ? `<w:outlineLvl w:val="${outline}"/>` : '');
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${content}</w:p>`;
}

const fonts = (name: string) => `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:cs="${name}"/>`;

/** The typefaces a look gives Word: its headings', and an in-world document's. The body is set in
 * Georgia in every look, as Read sets it in the reading type. */
const LOOK_FONTS: Record<Look, { headings: string; document: string }> = {
  plain: { headings: 'Arial', document: 'Arial' },
  book: { headings: 'Georgia', document: 'Georgia' },
  tome: { headings: 'Georgia', document: 'Georgia' },
  scroll: { headings: 'Georgia', document: 'Courier New' },
  newspaper: { headings: 'Georgia', document: 'Georgia' },
};

const BORDER = (sides: string[]) =>
  `<w:pBdr>${sides.map((side) => `<w:${side} w:val="single" w:sz="4" w:space="4" w:color="808080"/>`).join('')}</w:pBdr>`;

/** A Newspaper Box's rule, round the whole of it: Word joins the paragraphs that share it. */
const BOX = BORDER(['top', 'left', 'bottom', 'right']);

/** The named styles of ADR 0553, each a paragraph style from Normal under its own name. */
const namedStyles = (look: Look) => {
  const box = BORDER(['top', 'left', 'bottom', 'right', 'between']);
  const props: Record<StyleName, { p: string; r: string }> = {
    epigraph: { p: '<w:spacing w:before="240" w:after="120"/><w:ind w:left="3600"/>', r: '<w:i/>' },
    'pull-quote': {
      p: `${BORDER(['top', 'bottom'])}<w:spacing w:before="240" w:after="240" w:line="276" w:lineRule="auto"/><w:jc w:val="center"/>`,
      r: '<w:sz w:val="31"/><w:szCs w:val="31"/>',
    },
    notice: {
      p: `${box}<w:spacing w:after="80"/><w:ind w:left="144" w:right="144"/>`,
      r: '<w:sz w:val="21"/><w:szCs w:val="21"/>',
    },
    'two-columns': { p: '', r: '' },
    'front-page': { p: '<w:spacing w:before="480" w:after="240"/><w:jc w:val="center"/>', r: '' },
    'in-world': {
      p: `${box}<w:ind w:left="720" w:right="720"/>`,
      r: fonts(LOOK_FONTS[look].document),
    },
  };
  return NAMED.map(
    ({ name, label }) =>
      `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${wordStyleId(label)}"><w:name w:val="${label}"/><w:basedOn w:val="Normal"/><w:qFormat/>${
        props[name].p ? `<w:pPr>${props[name].p}</w:pPr>` : ''
      }${props[name].r ? `<w:rPr>${props[name].r}</w:rPr>` : ''}</w:style>`,
  ).join('\n');
};

/** The headings a look draws: Plain's in a sans, Book's centred, Tome's in small capitals. */
/** The size of each level of heading, in half points. */
const SIZES = [40, 32, 28, 26, 24, 24];

const headingStyle = (look: Look, level: number) => {
  const sizes = look === 'plain' ? SIZES : [44, 34, 30, 26, 24, 24];
  const centred =
    (look === 'book' || look === 'tome') && level <= 2 ? '<w:jc w:val="center"/>' : '';
  const weight = look === 'plain' || level > 2 ? '<w:b/>' : '';
  const caps = look === 'tome' ? '<w:smallCaps/>' : '';
  return `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${level === 1 ? 480 : 280}" w:after="120"/>${centred}<w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr>${fonts(LOOK_FONTS[look].headings)}${weight}${caps}<w:sz w:val="${sizes[level - 1]}"/></w:rPr></w:style>`;
};

/** A part's byline (ADR 0564), from Normal: in italic, or in small capitals and centred under a
 * Book's or a Tome's centred headings. */
const bylineStyle = (look: Look) => {
  // The Newspaper sets a byline as Book and Tome do, in small capitals, but to the left.
  if (look === 'newspaper')
    return `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Byline"><w:name w:val="Byline"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:smallCaps/></w:rPr></w:style>`;
  const centred = look === 'book' || look === 'tome';
  return `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Byline"><w:name w:val="Byline"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${centred ? '<w:jc w:val="center"/>' : ''}</w:pPr><w:rPr>${centred ? '<w:smallCaps/>' : '<w:i/>'}</w:rPr></w:style>`;
};

/** An issue's dateline (ADR 0545), from Normal: in the interface type, in small capitals, under
 * the title; centred under a Book's and a Tome's centred title, between rules in the Newspaper. */
const datelineStyle = (look: Look) => {
  const centred = look === 'book' || look === 'tome' ? '<w:jc w:val="center"/>' : '';
  const rules = look === 'newspaper' ? BORDER(['top', 'bottom']) : '';
  return `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Dateline"><w:name w:val="Dateline"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/>${rules}${centred}</w:pPr><w:rPr>${fonts('Arial')}<w:smallCaps/><w:sz w:val="20"/></w:rPr></w:style>`;
};

const stylesXml = (look: Look) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr>${fonts('Georgia')}<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:rPr>${fonts('Georgia')}</w:rPr></w:style>
${[1, 2, 3, 4, 5, 6].map((level) => headingStyle(look, level)).join('\n')}
${bylineStyle(look)}
${datelineStyle(look)}
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr>${fonts('Courier New')}<w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:i/></w:rPr></w:style>
${namedStyles(look)}
<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

/** One bullet and one decimal list definition, and a numbered instance for every list. */
function numberingXml(lists: { ordered: boolean; start: number }[]): string {
  const levels = (ordered: boolean) =>
    Array.from({ length: 9 }, (_, level) => {
      const text = ordered ? `%${level + 1}.` : '•';
      return `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
    }).join('');
  const instances = lists
    .map((list, index) => {
      const restart = list.ordered
        ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${list.start}"/></w:lvlOverride>`
        : '';
      return `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${list.ordered ? 1 : 0}"/>${restart}</w:num>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>${instances}</w:numbering>`;
}

/** The parts as the bytes of a .docx file, in the work's look (ADR 0553). */
export function toDocx(
  parts: Part[],
  options: { look?: Look; parts?: Map<string, string> } = {},
): Uint8Array {
  const look = options.look ?? 'plain';
  const builder = new Builder();
  builder.parts = options.parts ?? new Map();
  for (const part of parts) if (part.kind === 'heading' && part.id) builder.headings.add(part.id);
  let base = 0;
  // A bookmark's name is unique in a document: a part written twice gets one, the first time.
  const marked = new Set<string>();
  let marks = 0;
  for (const part of parts) {
    if (part.kind === 'heading') {
      base = part.depth;
      const first = part.id !== undefined && !marked.has(part.id);
      if (part.id) marked.add(part.id);
      const text =
        first && part.id
          ? `<w:bookmarkStart w:id="${marks}" w:name="${bookmark(part.id)}"/>${run(part.text)}<w:bookmarkEnd w:id="${marks++}"/>`
          : run(part.text);
      builder.para(text, { style: `Heading${Math.min(Math.max(part.depth, 1), 6)}` });
    } else if (part.kind === 'byline') {
      builder.para(run(part.text), { style: 'Byline' });
    } else if (part.kind === 'dateline') {
      builder.para(run(part.text), { style: 'Dateline' });
    } else if (part.kind === 'piece') {
      // Slots are the Newspaper look's; another look sets the pieces one after another.
      if (look === 'newspaper') builder.piece(part.slot);
    } else if (part.kind === 'picture') {
      builder.picture(part.mediaType, part.data);
    } else {
      const doc = parse(part.content);
      builder.blocks(doc.children, doc, new Map(), base);
    }
  }
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="webp" ContentType="image/webp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${builder.body.join('')}${section(builder.columns, builder.sections)}</w:body></w:document>`,
    ),
    'word/styles.xml': strToU8(stylesXml(look)),
    'word/numbering.xml': strToU8(numberingXml(builder.numbers)),
    'word/footnotes.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${NS}><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="1"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${builder.footnotes.join('')}</w:footnotes>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdFootnotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/><Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${builder.links
        .map(
          (link) =>
            `<Relationship Id="${link.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(link.url)}" TargetMode="External"/>`,
        )
        .join('')}${builder.images
        .map(
          (image, index) =>
            `<Relationship Id="rIdImage${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${image.name}"/>`,
        )
        .join('')}</Relationships>`,
    ),
  };
  for (const image of builder.images) files[`word/media/${image.name}`] = image.bytes;
  return zipSync(files);
}
