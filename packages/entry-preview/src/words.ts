import type { EntryCard } from './types';

/** What the card calls each kind of entry, in the order the API lists an entry's kinds (ADR 0557). */
const KIND_LABELS: readonly (readonly [string, string])[] = [
  ['item', 'Item'],
  ['item_instance', 'Inventory item'],
  ['being', 'Being'],
  ['character', 'Character'],
  ['fact', 'Fact'],
  ['calendar', 'Calendar'],
  ['clock', 'Clock'],
  ['calendar_period', 'Calendar period'],
  ['event', 'Event'],
  ['observance', 'Observance'],
  ['book', 'Book'],
  ['carrier', 'Carrier'],
  ['edition', 'Edition'],
  ['chapter', 'Chapter'],
  ['scene_telling', 'Scene telling'],
  ['scene', 'Scene'],
  ['scene_appearance', 'Scene appearance'],
  ['session', 'Session'],
  ['location', 'Location'],
  ['map', 'Map'],
  ['connection', 'Connection'],
  ['relationship', 'Relationship'],
  ['social_web', 'Social web'],
  ['feature', 'Feature'],
  ['feature_instance', 'Feature instance'],
];

/**
 * The words under a card's name: every kind the entry has, in that order (an entry may be any
 * number of them, RFC 0059), a Character standing for the Being it also is; "Entry" for none.
 */
export function kindLabel(kinds: readonly string[]): string {
  const words = KIND_LABELS.filter(
    ([kind]) => kinds.includes(kind) && !(kind === 'being' && kinds.includes('character')),
  ).map(([, word]) => word);
  return words.length ? words.join(' · ') : 'Entry';
}

/** A stat on a card as the person reads it: "weight 3". */
export function statText(stat: EntryCard['stats'][number]): string {
  return `${stat.name.replace(/_/g, ' ')} ${stat.value}`;
}
