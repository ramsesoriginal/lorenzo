// A newspaper piece's place on the page (ADR 0544), in words. Kept apart from the chip so that it
// can be tested without a browser.

/** Each slot as the API names it; Column is kept as no slot at all. */
export type Slot = 'lead' | 'column' | 'box' | 'full';

/** Each slot, with the line its menu says about it, in the order the menu lists them. */
export const SLOTS: readonly { value: Slot; label: string; line: string }[] = [
  { value: 'lead', label: 'Lead', line: 'two columns wide' },
  { value: 'column', label: 'Column', line: 'one column' },
  { value: 'box', label: 'Box', line: 'one column, ruled round' },
  { value: 'full', label: 'Full width', line: 'across the page' },
];

/** The slot a read's `slot` stands for: none is a Column. */
export const slotOf = (slot: string | null | undefined): Slot =>
  SLOTS.some((s) => s.value === slot) ? (slot as Slot) : 'column';

/** "Lead", "Full width": the slot's name. */
export const slotLabel = (slot: Slot) => SLOTS.find((s) => s.value === slot)?.label ?? 'Column';

/** The chip's words: "On the page: Lead". */
export const slotWords = (slot: Slot) => `On the page: ${slotLabel(slot)}`;
