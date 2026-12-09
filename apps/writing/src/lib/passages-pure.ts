// Where a part's restricted passages stand among its own blocks (ADR 0546), as the outline lists
// them: each passage stands before the block that follows it in the outline, or at the end.

export type OutlineElement = { id: string; kind: string; payloads?: string[] };
export type PassagePlace = { id: string; payloads: string[] };

/** The passages before each block of the part's own text, by the block's id; null for the end. */
export function passagePlaces(elements: readonly OutlineElement[]) {
  const places = new Map<string | null, PassagePlace[]>();
  let waiting: PassagePlace[] = [];
  for (const element of elements) {
    if (element.kind === 'passage')
      waiting.push({ id: element.id, payloads: element.payloads ?? [] });
    else if (element.kind === 'payload' && waiting.length) {
      places.set(element.id, waiting);
      waiting = [];
    }
  }
  if (waiting.length) places.set(null, waiting);
  return places;
}

/** The blocks to make a passage of: the selected ones, in the part's order, when they follow one
 * another there with nothing placed between them; null otherwise. */
export function passageRun(
  elements: readonly OutlineElement[],
  chosen: readonly string[],
): string[] | null {
  const wanted = new Set(chosen);
  const at = elements.map((e, i) => (wanted.has(e.id) ? i : -1)).filter((i) => i >= 0);
  if (!at.length || at.length !== wanted.size) return null;
  const run = elements.slice(at[0], (at.at(-1) ?? 0) + 1);
  if (run.length !== at.length || run.some((e) => e.kind !== 'payload')) return null;
  return run.map((e) => e.id);
}

export type Audience = { is_public: boolean; entity_ids: string[]; player_ids: string[] };

/**
 * Who the entry itself reaches (ADR 0546): a reader of one of its passages reads the entry's name,
 * as they read their passage, whether or not they read the rest of its text. `current` is the
 * entry's own audience now and `work` its text's; a reader in `dropped`, whom a passage no longer
 * gives the entry, keeps it only where the text or another passage still gives it.
 */
export function entryAudience(
  current: Audience,
  work: Audience,
  passages: readonly Audience[],
  dropped: Audience | null = null,
): Audience {
  const given = (key: 'entity_ids' | 'player_ids') =>
    new Set([work, ...passages].flatMap((a) => a[key]));
  const ids = (key: 'entity_ids' | 'player_ids') => {
    const keep = given(key);
    const gone = new Set((dropped?.[key] ?? []).filter((id) => !keep.has(id)));
    return [...new Set([...current[key], ...keep])].filter((id) => !gone.has(id)).sort();
  };
  return {
    is_public: current.is_public,
    entity_ids: ids('entity_ids'),
    player_ids: ids('player_ids'),
  };
}
