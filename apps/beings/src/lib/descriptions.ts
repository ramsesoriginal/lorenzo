// Descriptions as LorenzoScript (RFC 0027, ADR 0108): rendering them with this tenant's entities
// resolved, and what links to an entity. The renderer is shared (packages/entity-parts); what this
// app decides for itself is where a link leads and what is said about one that does not. Writing
// them is information.ts's.
import {
  createDescriptions,
  type Renderer,
  type Shown,
  showDescriptions as show,
} from '@lorenzo/entity-parts';
import { client, unwrap } from './api';
import { loadAppLinks } from './appLinks';
import { API_BASE_URL } from './config';
import { entityHref, linkNote } from './entityLinks';
import { viewerLocales } from './me';

export { at, type Backlink, type Rendered, type Renderer, type Shown } from '@lorenzo/entity-parts';

export const { descriptionRenderer, getBacklinks } = createDescriptions({
  client,
  apiBaseUrl: API_BASE_URL,
  loadAppLinks,
  entityHref,
  linkNote,
  viewerLocales,
});

/** Shows each text as its own block; links to items point into inventory-web, which the registry says where to find (ADR 0273). */
export async function showDescriptions(container: HTMLElement, renderer: Renderer, shown: Shown[]) {
  await loadAppLinks();
  return show(container, renderer, shown);
}

/** The Sessions a being takes part in, as far as the viewer may read them (ADR 0531). */
export async function getBeingSessions(tenantId: string, entityId: string) {
  return unwrap(
    await client.GET('/tenants/{tenant_id}/beings/{entity_id}/sessions', {
      params: { path: { tenant_id: tenantId, entity_id: entityId } },
    }),
  );
}
