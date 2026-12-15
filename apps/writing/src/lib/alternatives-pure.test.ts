import { describe, expect, it } from 'vitest';
import {
  alternativesWords,
  counterWords,
  shownAlternative,
  stepAlternative,
  swipeStep,
} from './alternatives-pure';

describe('a slot of alternatives on the page', () => {
  const three = ['pleading', 'gloating', 'silent'];

  it('shows the one remembered, else the used one, else the first', () => {
    expect(shownAlternative(three, 'gloating', 'silent')).toBe('silent');
    expect(shownAlternative(three, 'gloating', 'gone')).toBe('gloating');
    expect(shownAlternative(three, null, null)).toBe('pleading');
    expect(shownAlternative([], 'gloating', 'silent')).toBeUndefined();
  });

  it('steps round, and not at all with one alone', () => {
    expect(stepAlternative(three, 'pleading', 1)).toBe('gloating');
    expect(stepAlternative(three, 'silent', 1)).toBe('pleading');
    expect(stepAlternative(three, 'pleading', -1)).toBe('silent');
    expect(stepAlternative(['pleading'], 'pleading', 1)).toBeUndefined();
  });

  it('says where it stands, and how many there are', () => {
    expect(counterWords(three, 'gloating')).toBe('2 of 3');
    expect(alternativesWords(3)).toBe('3 alternatives');
    expect(alternativesWords(1)).toBe('1 alternative');
  });

  it('reads a swipe across as a step, and one up or down as none', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, 10)).toBe(-1);
    expect(swipeStep(30, 0)).toBeUndefined();
    expect(swipeStep(80, 60)).toBeUndefined();
  });
});
