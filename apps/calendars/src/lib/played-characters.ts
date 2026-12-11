import type { Schema } from '@lorenzo/api-client';

/** A character the viewer plays, as the note's "Kind and certainty" section takes it (ADR 0548). */
export type PlayedCharacter = { entityId: string; name: string };

/** The characters the viewer plays in one library, from the seats `GET /me` already returned:
 * each seat's characters once, whichever campaigns they share. */
export function playedCharacters(
  seats: Pick<Schema<'MePlayerOut'>, 'tenant_id' | 'characters'>[],
  tenantId: string,
): PlayedCharacter[] {
  const found = new Map<string, PlayedCharacter>();
  for (const seat of seats) {
    if (seat.tenant_id !== tenantId) continue;
    for (const c of seat.characters)
      if (!found.has(c.entity_id)) found.set(c.entity_id, { entityId: c.entity_id, name: c.name });
  }
  return [...found.values()];
}
