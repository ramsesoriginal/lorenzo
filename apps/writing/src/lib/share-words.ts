// Share's words, apart from its reads so that they can be tested alone (ADR 0536, ADR 0546 R3).

export type Readers = { is_public: boolean; entity_ids: string[]; player_ids: string[] };
export type Choice = 'staff' | 'everyone' | 'some';

export const choiceOf = (readers: Readers): Choice =>
  readers.is_public
    ? 'everyone'
    : readers.entity_ids.length || readers.player_ids.length
      ? 'some'
      : 'staff';

/** Who reads, in a few words: "GMs and Authors only", "Everyone in this library", "Mira, Joss and
 * the GMs". Names come from `names`; one it doesn't know is "someone". */
export function readersInWords(readers: Readers, names: ReadonlyMap<string, string>): string {
  if (readers.is_public) return 'Everyone in this library';
  const named = [...readers.entity_ids, ...readers.player_ids]
    .map((id) => names.get(id) ?? 'someone')
    .sort((a, b) => a.localeCompare(b));
  if (!named.length) return 'GMs and Authors only';
  const shown = named.length > 3 ? [...named.slice(0, 2), `${named.length - 2} more`] : named;
  return `${shown.join(', ')} and the GMs`;
}

/** "2 passages have readers of their own", or nothing for a work without any. */
export const passagesLine = (count: number) =>
  count === 0
    ? ''
    : `${count === 1 ? 'One passage has' : `${count} passages have`} readers of their own. ` +
      'Changing who reads the work doesn’t change who reads them.';
