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
  icon,
  metaLine,
  panel,
  emptyRegion,
  errorNotice,
  errorPage,
  loading,
} = createDom(BRANDING_CSS_URL);

export function locationHref(tenant: string, id: string, slug?: string | null) {
  return `/location/?${new URLSearchParams({ tenant, ...(slug ? { slug } : { id }) })}`;
}
