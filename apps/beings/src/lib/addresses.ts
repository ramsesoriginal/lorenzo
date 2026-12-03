// What an address names (ADR 0135): the logic is packages/entity-parts, shared with the other app
// that reads addresses this way; this binds it to this app's client and its words.
import { createAddresses } from '@lorenzo/entity-parts';
import { client } from './api';
import { resolveSlugs } from './slugs';

export { type AddressedTenant, isId, tenantNamed } from '@lorenzo/entity-parts';

export const { tenantIdFor, tenantAddress, addressedTenant, beingNamed } = createAddresses(
  client,
  resolveSlugs,
);

export const unknownSlug = (value: string) => `Nothing here has the link name “${value}”.`;
