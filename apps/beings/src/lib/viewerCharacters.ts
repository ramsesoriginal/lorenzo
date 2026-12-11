// The characters the viewer plays, for a note's confidence where it is read (ADR 0548, addendum of
// 2026-12-11). Worked out from the seats `GET /me` already gives; pure, so tested without a browser.

export type ViewerCharacter = { entityId: string; name: string };

type Seat = { characters: readonly { entity_id: string; name: string }[] };

/** Every character of the viewer's seats, once each, in the order the seats name them. */
export function charactersOf(seats: readonly Seat[]): ViewerCharacter[] {
  const found = new Map<string, ViewerCharacter>();

  for (const seat of seats) {
    for (const character of seat.characters) {
      if (!found.has(character.entity_id)) {
        found.set(character.entity_id, { entityId: character.entity_id, name: character.name });
      }
    }
  }

  return [...found.values()];
}

/** Whether a read note gets its "Kind and certainty": when it has a kind, or the viewer plays
 * someone who might know it. A GM who plays no one gets nothing on a plain note. */
export function showsReadSection(
  kind: string | null | undefined,
  characters: readonly ViewerCharacter[],
): boolean {
  return !!kind || characters.length > 0;
}
