// What the "Told in" part of a Scene's page says of each telling (ADR 0555). Pure, so it is tested
// without a browser; tellings.ts does the fetching.
import type { Schema } from '@lorenzo/api-client';

type Telling = Schema<'SceneTellingSummary'>;

/** "Journeys › Second edition › Night", without an Edition named as its Book. */
export function placeOf(telling: Pick<Telling, 'within'>): string {
  const names: string[] = [];
  for (const [index, part] of telling.within.entries()) {
    const before = telling.within[index - 1];
    if (part.kind === 'edition' && before?.kind === 'book' && before.name === part.name) continue;
    names.push(part.name);
  }
  return names.join(' › ');
}

/** What a telling's line says under its name. */
export function aboutOf(telling: Telling): string {
  const place = placeOf(telling);
  return [
    place ? `In ${place}` : 'Not placed in a book yet',
    telling.own_text ? 'its own text' : 'the Scene’s text',
    telling.viewpoint ? `from ${telling.viewpoint.name}’s viewpoint` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
