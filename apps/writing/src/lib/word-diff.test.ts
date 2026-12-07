import { describe, expect, it } from 'vitest';
import { compare, diffWords, hunks, paragraphs, restoreParagraphs, type Shown } from './word-diff';

const show = (side: Shown[]) =>
  side.map((p) =>
    p.pieces
      .map((x) =>
        x.kind === 'del' ? `[-${x.text}-]` : x.kind === 'ins' ? `{+${x.text}+}` : x.text,
      )
      .join(''),
  );

describe('diffWords', () => {
  it('marks words removed and added, keeping the rest', () => {
    expect(diffWords('The river remembers.', 'The old river remembers every crossing.')).toEqual([
      { kind: 'same', text: 'The ' },
      { kind: 'ins', text: 'old ' },
      { kind: 'same', text: 'river remembers' },
      { kind: 'ins', text: ' every crossing' },
      { kind: 'same', text: '.' },
    ]);
    expect(diffWords('', 'New.')).toEqual([{ kind: 'ins', text: 'New.' }]);
    expect(diffWords('Same.', 'Same.')).toEqual([{ kind: 'same', text: 'Same.' }]);
  });

  it('compares markup as written', () => {
    expect(diffWords('a *b* c', 'a **b** c')).toEqual([
      { kind: 'same', text: 'a *' },
      { kind: 'ins', text: '*' },
      { kind: 'same', text: 'b' },
      { kind: 'ins', text: '*' },
      { kind: 'same', text: '* c' },
    ]);
  });
});

describe('paragraphs and hunks', () => {
  it('splits at blank lines, keeping where each paragraph is', () => {
    expect(paragraphs('\nOne.\n\nTwo\nlines.\n \n\nThree.')).toEqual([
      { text: 'One.', from: 1, to: 7 },
      { text: 'Two\nlines.', from: 7, to: 21 },
      { text: 'Three.', from: 21, to: 27 },
    ]);
    expect(paragraphs('  ')).toEqual([]);
  });

  it('aligns paragraphs that stayed, and the runs between them that changed', () => {
    expect(hunks(['a', 'b', 'c'], ['a', 'B', 'c', 'd'])).toEqual([
      { same: true, old: [0, 1], now: [0, 1] },
      { same: false, old: [1, 2], now: [1, 2] },
      { same: true, old: [2, 3], now: [2, 3] },
      { same: false, old: [3, 3], now: [3, 4] },
    ]);
  });
});

describe('compare', () => {
  it('shows the older version with what was removed, the newer with what was added', () => {
    const c = compare('One.\n\nTwo old words.\n\nThree.', 'One.\n\nTwo new words.\n\nFour.');
    expect(show(c.old)).toEqual(['One.', 'Two [-old-] words.', '[-Three-].']);
    expect(show(c.now)).toEqual(['One.', 'Two {+new+} words.', '{+Four+}.']);
    expect(show(c.one)).toEqual(['One.', 'Two [-old-]{+new+} words.', '[-Three-]{+Four+}.']);
    expect(c.old.map((p) => p.index)).toEqual([0, 1, 2]);
    expect(c.changed).toBe(true);
    expect(compare('Same.', 'Same.').changed).toBe(false);
  });

  it('numbers a removed paragraph in the older version, and leaves it out of the newer', () => {
    const c = compare('One.\n\nGone.\n\nThree.', 'One.\n\nThree.');
    expect(show(c.old)).toEqual(['One.', '[-Gone.-]', 'Three.']);
    expect(c.old.map((p) => p.index)).toEqual([0, 1, 2]);
    expect(show(c.now)).toEqual(['One.', 'Three.']);
  });
});

describe('restoreParagraphs', () => {
  const older = 'One.\n\nTwo as it was.\n\nThree.\n\nGone.';
  const current = 'One!\n\nTwo as it is.\n\nThree.';

  it('puts back the changed run that holds a chosen paragraph, and nothing else', () => {
    expect(restoreParagraphs(older, current, new Set([1]))).toEqual({
      text: 'One!\n\nTwo as it was.\n\nThree.',
      restored: 1,
    });
    expect(restoreParagraphs(older, current, new Set([3]))).toEqual({
      text: 'One!\n\nTwo as it is.\n\nThree.\n\nGone.',
      restored: 1,
    });
    expect(restoreParagraphs(older, current, new Set([0, 1, 2, 3])).text).toBe(older);
    // A run of one paragraph become two comes back whole.
    expect(restoreParagraphs('A b.\n\nC.', 'A.\n\nB.\n\nC.', new Set([0]))).toEqual({
      text: 'A b.\n\nC.',
      restored: 1,
    });
  });

  it('says when a chosen paragraph already reads the same', () => {
    expect(restoreParagraphs(older, current, new Set([2]))).toEqual({ text: current, restored: 0 });
  });

  it('keeps every byte it does not restore, the spacing and the ending included', () => {
    const now = '  First.\n\n\nSecond, *changed*.\n \nThird.\n\n';
    const was = 'First.\n\nSecond.\n\nThird.';
    expect(restoreParagraphs(was, now, new Set([1])).text).toBe(
      '  First.\n\n\nSecond.\n\nThird.\n\n',
    );
    expect(restoreParagraphs('Only.', '', new Set([0])).text).toBe('Only.');
  });
});
