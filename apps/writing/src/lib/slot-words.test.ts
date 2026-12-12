import { describe, expect, it } from 'vitest';
import { SLOTS, slotLabel, slotOf, slotWords } from './slot-words';

describe('slot words', () => {
  it('reads no slot as a Column', () => {
    expect(slotOf(null)).toBe('column');
    expect(slotOf(undefined)).toBe('column');
    expect(slotOf('sidebar')).toBe('column');
    expect(slotOf('lead')).toBe('lead');
  });

  it('names each slot for the chip', () => {
    expect(slotWords('lead')).toBe('On the page: Lead');
    expect(slotWords('column')).toBe('On the page: Column');
    expect(slotLabel('full')).toBe('Full width');
  });

  it('lists the four slots in the order of the decision', () => {
    expect(SLOTS.map((s) => s.label)).toEqual(['Lead', 'Column', 'Box', 'Full width']);
  });
});
