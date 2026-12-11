// Where a Scene is told (ADR 0555): each telling in the books, whose text it has, its viewpoint,
// and a link to it in Writing. A telling of the Scene's own text changes when the Scene's
// manuscript does; one with its own text was made independent there.
import { fill, getAppLinks } from '@lorenzo/api-client';
import { client, unwrap } from './api';
import { API_BASE_URL } from './config';
import { el, emptyRegion, link, sectionHead } from './dom';
import { aboutOf } from './telling-words';

export async function tellingsPanel(tenant: string, scene: string) {
  const [tellings, registry] = await Promise.all([
    client
      .GET('/tenants/{tenant_id}/writing/scenes/{scene_id}/tellings', {
        params: { path: { tenant_id: tenant, scene_id: scene } },
      })
      .then(unwrap),
    getAppLinks(API_BASE_URL),
  ]);
  const host = el('div', '', 'stack');
  host.append(sectionHead('Told in', { count: tellings.length }));
  if (!tellings.length) {
    host.append(
      emptyRegion({
        title: 'Not told in a book yet',
        text: 'A book in Writing that uses this Scene shows here, with whose text it has.',
        compact: true,
      }),
    );
    return host;
  }
  const template = registry.links.manuscript;
  const list = el('ul', '', 'list');
  for (const telling of tellings) {
    const item = el('li', '', 'stack-tight');
    item.append(
      template
        ? link(telling.name, fill(template, { tenant, id: telling.id }))
        : el('span', telling.name),
      el('span', aboutOf(telling), 'status-text'),
    );
    list.append(item);
  }
  host.append(list);
  return host;
}
