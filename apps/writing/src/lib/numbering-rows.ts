// The numbering of a work as the settings place shows it (ADR 0380, RFC 0058's "Contents and
// numbering"): one row per level, each with its style, where "No number" at a level ends the
// numbering there, and at the first level turns it off. Pure, so it is tested without a browser.

export type Style = 'decimal' | 'roman' | 'roman_lower' | 'alphabetic' | 'alphabetic_lower';
export type Level = {
  style: Style;
  start: number;
  restart_per_parent: boolean;
  include_parents: boolean;
};
export type Settings = { enabled: boolean; levels?: Level[] };
export type Row = { style: Style | 'none'; start: number; include_parents: boolean };

/** The styles a level can have, as the place offers them. */
export const STYLES: readonly (readonly [Style | 'none', string])[] = [
  ['decimal', '1, 2, 3'],
  ['roman', 'I, II, III'],
  ['alphabetic', 'A, B, C'],
  ['alphabetic_lower', 'a, b, c'],
  ['roman_lower', 'i, ii, iii'],
  ['none', 'No number'],
];

/** What each level is called: the parts of the work, then the parts inside them. */
export const levelName = (index: number) =>
  ['Chapters', 'Inside chapters', 'Inside those'][index] ?? `Level ${index + 1}`;

const DEFAULT: Level = {
  style: 'decimal',
  start: 1,
  restart_per_parent: true,
  include_parents: true,
};

/** The rows shown for `settings`: at least three, and one more than its levels. */
export function rowsOf(settings: Settings): Row[] {
  const levels = settings.levels?.length ? settings.levels : [DEFAULT];
  const count = Math.max(3, levels.length + 1);
  return Array.from({ length: count }, (_, i) => {
    const level = levels[i];
    // Turned off, the first level says so and the others keep what they were.
    const off = i === 0 && !settings.enabled;
    return {
      style: off || !level ? 'none' : level.style,
      start: level?.start ?? 1,
      include_parents: level?.include_parents ?? true,
    };
  });
}

/**
 * The settings the rows say: the levels up to the first "No number". A first level of "No number"
 * turns numbering off and keeps the levels as they were, so that turning it on again restores them.
 */
export function settingsOf(rows: Row[], before: Settings): Settings {
  const end = rows.findIndex((row) => row.style === 'none');
  const used = end === -1 ? rows : rows.slice(0, end);
  if (!used.length) return { ...before, enabled: false };
  const old = before.levels ?? [];
  return {
    ...before,
    enabled: true,
    levels: used.map((row, i) => ({
      style: row.style as Style,
      start: Math.max(1, Math.round(row.start) || 1),
      restart_per_parent: old[i]?.restart_per_parent ?? true,
      include_parents: i === 0 ? true : row.include_parents,
    })),
  };
}

const roman = (n: number) => {
  const table: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let out = '';
  let left = n;
  for (const [value, mark] of table)
    while (left >= value) {
      out += mark;
      left -= value;
    }
  return out;
};

const letters = (n: number) => {
  let out = '';
  let left = n;
  while (left > 0) {
    left -= 1;
    out = String.fromCharCode(65 + (left % 26)) + out;
    left = Math.floor(left / 26);
  }
  return out;
};

/** `n` in `style`. */
export function formatNumber(n: number, style: Style): string {
  switch (style) {
    case 'decimal':
      return String(n);
    case 'roman':
      return roman(n);
    case 'roman_lower':
      return roman(n).toLowerCase();
    case 'alphabetic':
      return letters(n);
    case 'alphabetic_lower':
      return letters(n).toLowerCase();
  }
}

/** How the second part, and the first part inside it, would be numbered: "Example: 2, 2.1". */
export function example(settings: Settings): string {
  if (!settings.enabled || !settings.levels?.length) return 'Nothing is numbered.';
  const [first, second] = settings.levels;
  if (!first) return 'Nothing is numbered.';
  const top = formatNumber(first.start + 1, first.style);
  if (!second) return `Example: ${top}`;
  const inner = formatNumber(second.start, second.style);
  return `Example: ${top}, ${second.include_parents ? `${top}.${inner}` : inner}`;
}
