// [[Mentions]] in Writing (ADR 0536, RFC 0058 M11): each name is looked up once per page by the
// shared descriptions renderer (packages/entity-parts), drawn as a quiet link to the entry's page,
// and opens the entry's card (packages/entry-preview) on a click, on focus, or with Alt+Enter at the
// caret while it is being written. A name no entry has stays plain text.
import {
  type AppLinks,
  createViewer,
  fill,
  getAppLinks,
  LorenzoApiError,
} from '@lorenzo/api-client';
import { createDescriptions, type Renderer } from '@lorenzo/entity-parts';
import { createCardCache, type EntryPreview, installEntryPreview } from '@lorenzo/entry-preview';
import { client, loadFile, unwrap } from './api';
import { API_BASE_URL } from './config';
import { pageFor, slugOf } from './mention-links';

let registry: AppLinks | undefined;
const loadAppLinks = async () => {
  registry = await getAppLinks(API_BASE_URL).catch(() => registry);
};

/** The entry each drawn link stands for, by its address, and each looked-up slug's entry. */
const byHref = new Map<string, { tenant: string; id: string }>();
const bySlug = new Map<string, { tenant: string; id: string }>();

const { descriptionRenderer } = createDescriptions({
  client,
  apiBaseUrl: API_BASE_URL,
  loadAppLinks,
  entityHref(tenant, entity, hint) {
    const target = { tenant, id: entity.entity_id };
    if (entity.slug) bySlug.set(`${tenant}\u0000${entity.slug}`, target);
    const template = pageFor(entity.kinds, hint);
    const page = template ? registry?.links[template] : undefined;
    // An entry no app has a page for is still a link: it opens its card, and goes nowhere.
    const href = page ? fill(page, { tenant, id: entity.entity_id }) : `#entry-${entity.entity_id}`;
    byHref.set(href, target);
    return href;
  },
  // Writing reviews its links itself, as they are written (reviewed-link.ts).
  linkNote: () => null,
  viewerLocales: createViewer(client).viewerLocales,
  // As everywhere in Writing: a picture is the manuscript's own, never fetched from elsewhere.
  externalImages: false,
});

// The renderer of the library shown, which keeps what it looked up for the page. A page shows one
// library at a time; another one gets a renderer of its own.
let current: { tenant: string; renderer: Renderer } | null = null;

/** The HTML of a text with its mentions resolved, for the texts of `tenant`. */
export async function renderWithMentions(tenant: string, source: string, home?: string) {
  if (current?.tenant !== tenant) current = { tenant, renderer: descriptionRenderer(tenant) };
  const { renderer } = current;
  await loadAppLinks();
  return (await renderer([source], [home]))[0]?.html ?? '';
}

const loadCard = createCardCache(
  async (tenant, id) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/entities/{entity_id}/preview', {
        params: { path: { tenant_id: tenant, entity_id: id } },
      }),
    ),
  (error) => error instanceof LorenzoApiError && error.status === 404,
);

/** A link drawn in a text, or a name being written in an open paragraph. */
const TRIGGER = '.work a.ls-entity, .work .ls-block-open [data-m="link"]';

let installed: EntryPreview | null = null;
let tenantNow = '';

const targetOf = (element: Element) => {
  if (element instanceof HTMLAnchorElement)
    return byHref.get(element.getAttribute('href') ?? '') ?? null;
  const slug = slugOf(element.textContent ?? '');
  return slug ? (bySlug.get(`${tenantNow}\u0000${slug}`) ?? null) : null;
};

/** The name at the caret, in the paragraph open for writing, when an entry has it. */
function nameAtCaret(): Element | null {
  const node = document.getSelection()?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  const name = element?.closest(TRIGGER);
  return name && targetOf(name) ? name : null;
}

/**
 * The cards of a work's page: one card for the page, opened by pointing at a name, focusing one,
 * clicking one or Alt+Enter at the caret. Installed once; `tenant` is the library now shown.
 */
export function mentionCards(tenant: string) {
  tenantNow = tenant;
  if (installed) return installed;
  const preview = installEntryPreview({
    selector: TRIGGER,
    targetOf,
    loadCard,
    loadPicture: (url) => loadFile({ url }),
  });
  installed = preview;
  // A click on a name opens its card, as the prototype's does, and does not leave the work: the
  // card is what a name is for while writing and reading. With Ctrl, ⌘ or Shift, or by middle
  // click, a link to an entry's page still opens the page.
  document.addEventListener(
    'click',
    (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
        return;
      const name = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
      if (!name || !targetOf(name)) return;
      if (name instanceof HTMLAnchorElement) {
        event.preventDefault();
        event.stopPropagation();
      }
      preview.show(name);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || !event.altKey || event.ctrlKey || event.metaKey) return;
      const name = nameAtCaret();
      if (!name) return;
      event.preventDefault();
      event.stopPropagation();
      preview.show(name);
    },
    true,
  );
  return preview;
}
