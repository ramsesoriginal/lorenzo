// Descriptions as LorenzoScript (RFC 0027, ADR 0108): rendering them with this tenant's entities
// resolved, and what links to an entity. The renderer is shared (packages/entity-parts); what this
// app decides for itself is where a link leads and what is said about one that does not. Writing
// them is information.ts's.
import { createDescriptions } from '@lorenzo/entity-parts';
import { client } from './api';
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

export { showDescriptions } from '@lorenzo/entity-parts';
