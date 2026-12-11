import { createViewer } from '@lorenzo/api-client';
import { client } from './api';

export type Knower = { entityId: string; name: string };

/** The characters of a person's seats in one library, each once, as the knowers a note's section offers. */
export function knowersOf(
  seats: { characters: { entity_id: string; name: string }[] }[],
): Knower[] {
  const found = new Map<string, Knower>();
  for (const seat of seats)
    for (const c of seat.characters)
      if (!found.has(c.entity_id)) found.set(c.entity_id, { entityId: c.entity_id, name: c.name });
  return [...found.values()];
}

const { seatsIn } = createViewer(client);

/**
 * The characters the signed-in person plays in a library, owned or shared, from the `GET /me` the
 * sign-in already read (kept by the read cache), so a page of notes asks nothing new. Without them a
 * note still reads as it did: a failure is no characters, never an error on the page.
 */
export function myCharacters(tenant: string): Promise<Knower[]> {
  return seatsIn(tenant)
    .then(knowersOf)
    .catch(() => []);
}

/** Whether a note read here shows its "Kind and certainty": when it has a kind, or the reader plays someone. */
export function showsEpistemic(kind: string | null | undefined, knowers: Knower[]): boolean {
  return Boolean(kind) || knowers.length > 0;
}
