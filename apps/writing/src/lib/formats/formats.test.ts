import { describe, expect, it } from 'vitest';
import type { Part } from './export-parts';
import {
  classBlocksToDivs,
  countLinks,
  divsToClassBlocks,
  fileStem,
  fromMarkdown,
  readFrontMatter,
  toMarkdown,
} from './markdown';

describe('Markdown out', () => {
  const parts: Part[] = [
    { kind: 'heading', depth: 1, text: 'I The crossing' },
    { kind: 'text', content: 'The river[^a] remembers.\n\n[^a]: A note.' },
    { kind: 'heading', depth: 2, text: 'Arrival' },
    { kind: 'text', content: 'Second[^a] text.\n\n[^a]: Another note.' },
    { kind: 'picture', mediaType: 'image/png', data: 'AAAA' },
  ];

  it('writes headings, source and pictures in order', () => {
    const md = toMarkdown(parts);
    expect(md.startsWith('# I The crossing\n\n')).toBe(true);
    expect(md).toContain('## Arrival');
    expect(md).toContain('![Manuscript illustration](data:image/png;base64,AAAA)');
    expect(md.endsWith('\n')).toBe(true);
  });

  it('writes a cross-reference as what it shows, and leaves code alone (ADR 0568)', () => {
    const three = '33333333-3333-4333-8333-333333333333';
    const gone = '99999999-9999-4999-8999-999999999999';
    const md = toMarkdown(
      [
        {
          kind: 'text',
          content: `See Chapter [[#${three}]], [[#${three}|the ford]], [[#${gone}]] and \`[[#${three}]]\`.\n\n\`\`\`\n[[#${three}]]\n\`\`\``,
        },
      ],
      { parts: new Map([[three, 'The *ford*']]) },
    );
    expect(md).toContain('See Chapter The \\*ford\\*, the ford, ?? and `[[#');
    expect(md).toContain(`\`\`\`\n[[#${three}]]\n\`\`\``);
  });

  it('keeps the footnotes of different texts apart', () => {
    const md = toMarkdown(parts);
    expect(md).toContain('[^t1-a]');
    expect(md).toContain('[^t2-a]');
    expect(md).not.toContain('[^a]');
  });

  it('writes a byline as an italic line, its words taken literally (ADR 0564)', () => {
    const md = toMarkdown([
      { kind: 'heading', depth: 2, text: 'Whispers' },
      { kind: 'byline', text: 'by Orlea *the* Vint_ and [Tam]' },
      { kind: 'text', content: 'Gossip.' },
    ]);
    expect(md).toBe('## Whispers\n\n*by Orlea \\*the\\* Vint\\_ and \\[Tam\\]*\n\nGossip.\n');
  });

  it('writes an issue’s dateline as an italic line under its title (ADR 0545)', () => {
    const md = toMarkdown([
      { kind: 'heading', depth: 1, text: 'The Crier' },
      { kind: 'dateline', text: 'No. 14 · 14 Reaping 1347' },
      { kind: 'text', content: 'News.' },
    ]);
    expect(md).toBe('# The Crier\n\n*No. 14 · 14 Reaping 1347*\n\nNews.\n');
  });

  it('leaves a piece’s slot out: it is the Newspaper look’s (ADR 0544)', () => {
    const md = toMarkdown([
      { kind: 'piece', slot: 'lead' },
      { kind: 'heading', depth: 2, text: 'Fire' },
      { kind: 'text', content: 'Smoke.' },
    ]);
    expect(md).toBe('## Fire\n\nSmoke.\n');
  });

  it('leaves a single text as it is', () => {
    expect(toMarkdown([{ kind: 'text', content: 'One[^x].\n\n[^x]: n' }])).toContain('[^x]');
  });
});

describe('file names', () => {
  it('makes a plain stem', () => {
    expect(fileStem('The Long Water: part 1')).toBe('The-Long-Water-part-1');
    expect(fileStem('???')).toBe('manuscript');
  });
});

describe('Markdown in', () => {
  it('takes the first heading as the title', () => {
    expect(fromMarkdown('x.md', '# Dawn\n\nThe first words.\n')).toEqual({
      title: 'Dawn',
      content: 'The first words.',
      named: true,
    });
  });

  it('falls back to the file name', () => {
    expect(fromMarkdown('the-long_water.md', 'Just text.')).toEqual({
      title: 'the long water',
      content: 'Just text.',
      named: false,
    });
  });

  it('reads and drops front matter, and keeps the title it names', () => {
    const doc = fromMarkdown('n.md', '---\ntitle: "Ferry log"\ntags: [a]\n---\n\nBody [[Ash]].');
    expect(doc).toEqual({
      title: 'Ferry log',
      content: 'Body [[Ash]].',
      named: true,
      dropped: ['tags'],
    });
  });

  it('takes a description and notes from front matter, and names the keys it leaves out (ADR 0565)', () => {
    const doc = fromMarkdown(
      'ferry.md',
      [
        '---',
        'title: Ferry log',
        "synopsis: 'The night crossing, as Ash told it.'",
        'notes: |',
        '  Check the tide tables.',
        '',
        '  Ask about the lantern.',
        'status: draft',
        'tags:',
        '  - river',
        '  - night',
        '---',
        'The crossing.',
      ].join('\n'),
    );
    expect(doc).toEqual({
      title: 'Ferry log',
      content: 'The crossing.',
      named: true,
      description: 'The night crossing, as Ash told it.',
      noteText: 'Check the tide tables.\n\nAsk about the lantern.',
      dropped: ['status', 'tags'],
    });
  });

  it('folds a > block and reads double quotes', () => {
    expect(
      readFrontMatter(
        'description: >\n  One line\n  and the next.\n\n  Another.\nnote: "A \\"quoted\\" word"',
      ),
    ).toEqual(
      new Map([
        ['description', 'One line and the next.\n\nAnother.'],
        ['note', 'A "quoted" word'],
      ]),
    );
  });

  it('handles Windows line ends and a byte order mark', () => {
    expect(fromMarkdown('n.md', '﻿# T\r\n\r\nA\r\nB')).toEqual({
      title: 'T',
      content: 'A\nB',
      named: true,
    });
  });

  it('counts the links to review', () => {
    expect(countLinks('See [[Ash]] and [[The Ferry]], not [x] or [[ ]')).toBe(2);
  });
});

describe('named styles in Markdown (ADR 0553)', () => {
  const styled = '{{.epigraph\nAll rivers run.\n\nThe Ferryman\n}}\n\nPlain words.';

  it('writes a class block as the fenced div Pandoc writes', () => {
    expect(toMarkdown([{ kind: 'text', content: styled }])).toBe(
      '::: epigraph\nAll rivers run.\n\nThe Ferryman\n:::\n\nPlain words.\n',
    );
  });

  it('writes more than one class, or an id, in braces, and nested blocks in turn', () => {
    expect(classBlocksToDivs('{{.in-world #letter\n{{.notice\nRead this.\n}}\n}}')).toBe(
      '::: {.in-world #letter}\n::: notice\nRead this.\n:::\n:::',
    );
  });

  it('leaves fenced code as it is', () => {
    const code = '```\n{{.notice\n}}\n```';
    expect(classBlocksToDivs(code)).toBe(code);
    expect(divsToClassBlocks('```\n::: notice\n:::\n```')).toBe('```\n::: notice\n:::\n```');
  });

  it('reads a fenced div back as the class block', () => {
    expect(
      fromMarkdown('a.md', '# Title\n\n::: epigraph\nAll rivers run.\n:::\n\nPlain.').content,
    ).toBe('{{.epigraph\nAll rivers run.\n}}\n\nPlain.');
    expect(divsToClassBlocks(':::: {.two-columns}\nLeft.\n\n::: notice :::\nBox.\n:::\n::::')).toBe(
      '{{.two-columns\nLeft.\n\n{{.notice\nBox.\n}}\n}}',
    );
  });

  it('leaves a fence it cannot read, and its closing fence, as they were', () => {
    expect(divsToClassBlocks('::: {lang=en}\nWords.\n:::')).toBe('::: {lang=en}\nWords.\n:::');
  });

  it('comes back as it went out', () => {
    expect(fromMarkdown('a.md', toMarkdown([{ kind: 'text', content: styled }])).content).toBe(
      styled,
    );
  });
});
