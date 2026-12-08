import { describe, expect, it } from 'vitest';
import { barSide } from './selection-bar';

// Lines 20px high; a field from 100 to 300, so ten lines; a bar 40px high, two lines.
const line = (top: number) => ({ top, bottom: top + 20, left: 0, right: 100 });
const at = (first: number, last = first, head = 0) =>
  barSide({
    first: line(first),
    last: line(last),
    field: { top: 100, bottom: 300 },
    height: 40,
    head,
    view: 800,
  });

describe('where the formatting bar goes', () => {
  it('goes above a selection on the first line, where it covers no text', () => {
    expect(at(100)).toEqual({ side: 'above', top: 52 });
  });

  it('goes below a selection on the last line', () => {
    expect(at(280).side).toBe('below');
  });

  it('goes above when both sides cover as many lines', () => {
    expect(at(180).side).toBe('above');
  });

  it('goes on the side with fewer lines of the text under it', () => {
    // From the fourth line to the ninth: two lines of text above it, under half a line below.
    expect(at(160, 260)).toEqual({ side: 'below', top: 288 });
    // From the second line to the eighth: under a line above, more than one below.
    expect(at(120, 240).side).toBe('above');
  });

  it('never goes under the page head', () => {
    expect(at(100, 100, 80).side).toBe('below');
  });
});
