// The page builders are packages/page-dom, shared with the other apps that draw pages this way
// (ADR 0528); this binds the ones that draw an icon to where this app serves the brand's atlas,
// and keeps the links that are this app's own.
import { createDom } from '@lorenzo/page-dom';
import { BRANDING_CSS_URL } from './config';

export {
  actions,
  card,
  claim,
  el,
  empty,
  field,
  groupTitle,
  link,
  linkButton,
  message,
  pageHead,
  say,
  sectionHead,
  select,
  statusLine,
  submit,
  suspendControls,
} from '@lorenzo/page-dom';

export const {
  audienceBadge,
  backLink,
  button,
  errorPage,
  icon,
  metaLine,
  panel,
  emptyRegion,
  errorNotice,
  loading,
} = createDom(BRANDING_CSS_URL);

export function relationshipHref(tenant: string, id: string) {
  return `/relationship/?${new URLSearchParams({ tenant, id })}`;
}

/** The social page of one entry: its relationships by type, and a group's members. */
export function entryHref(tenant: string, id: string) {
  return `/entry/?${new URLSearchParams({ tenant, id })}`;
}
