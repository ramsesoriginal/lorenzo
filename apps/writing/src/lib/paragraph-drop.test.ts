import { describe, expect, it } from 'vitest';
import { dropParagraph, type Span } from './paragraph-drop';

/** The blocks of a text whose paragraphs are separated by one blank line. */
const spans = (source: string): Span[] => {
  const out: Span[] = [];
  let at = 0;
  for (const words of source.split('\n\n')) {
    out.push({ from: at, to: at + words.length });
    at += words.length + 2;
  }
  return out;
};
const drop = (source: string, from: number, to: number, after: boolean) =>
  dropParagraph(source, spans(source), from, null, to, after);

describe('dropParagraph', () => {
  const text = 'One\n\nTwo\n\nThree';

  it('moves a paragraph down past another in its own text', () => {
    expect(drop(text, 0, 1, true)).toEqual({
      source: 'Two\n\nOne\n\nThree',
      target: null,
      caret: 5,
    });
    expect(drop(text, 0, 2, true)).toEqual({
      source: 'Two\n\nThree\n\nOne',
      target: null,
      caret: 12,
    });
    expect(drop(text, 0, 2, false)).toEqual({
      source: 'Two\n\nOne\n\nThree',
      target: null,
      caret: 5,
    });
  });

  it('moves a paragraph up, the last one too', () => {
    expect(drop(text, 2, 0, false)).toEqual({
      source: 'Three\n\nOne\n\nTwo',
      target: null,
      caret: 0,
    });
    expect(drop(text, 2, 0, true)).toEqual({
      source: 'One\n\nThree\n\nTwo',
      target: null,
      caret: 5,
    });
    expect(drop(text, 1, 0, false)).toEqual({
      source: 'Two\n\nOne\n\nThree',
      target: null,
      caret: 0,
    });
  });

  it('leaves the text alone where the drop is where the paragraph was', () => {
    expect(drop(text, 1, 1, true)).toBeNull();
    expect(drop(text, 1, 2, false)).toBeNull();
    expect(drop(text, 1, 0, true)).toBeNull();
  });

  it('moves a paragraph into another text, before, after, or into an empty one', () => {
    const other = { source: 'Alpha\n\nBeta', spans: spans('Alpha\n\nBeta') };
    expect(dropParagraph(text, spans(text), 1, other, 0, true)).toEqual({
      source: 'One\n\nThree',
      target: 'Alpha\n\nTwo\n\nBeta',
      caret: 7,
    });
    expect(dropParagraph(text, spans(text), 2, other, 0, false)).toEqual({
      source: 'One\n\nTwo',
      target: 'Three\n\nAlpha\n\nBeta',
      caret: 0,
    });
    expect(dropParagraph(text, spans(text), 0, { source: '', spans: [] }, 0, false)).toEqual({
      source: 'Two\n\nThree',
      target: 'One',
      caret: 0,
    });
  });
});
