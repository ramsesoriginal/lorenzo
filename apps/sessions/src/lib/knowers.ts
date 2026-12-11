type Seat = { tenant_id: string; characters: { entity_id: string; name: string }[] };

/** The characters the viewer plays in a library, once each, from `GET /me`'s seats: the ones whose
 * confidence they may set where they read a note (ADR 0548). A character in two of their campaigns
 * is one character. */
export function myCharacters(seats: Seat[], tenant: string) {
  const found = new Map<string, { entityId: string; name: string }>();
  for (const seat of seats) {
    if (seat.tenant_id !== tenant) continue;
    for (const c of seat.characters)
      if (!found.has(c.entity_id)) found.set(c.entity_id, { entityId: c.entity_id, name: c.name });
  }
  return [...found.values()];
}
