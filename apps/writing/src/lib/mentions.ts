// [[Mentions]] in Writing (ADR 0536, RFC 0058 M11): each name is looked up once per page by the
// shared descriptions renderer (packages/entity-parts), drawn as a quiet link to the entry's page,
// and opens the entry's card (entry-dialog.ts, the prototype's) on a click, or with Alt+Enter at
// the caret while it is being written. A name no entry has stays plain text.
import {
  type AppLinks,
  createViewer,
  fill,
  getAppLinks,
  LorenzoApiError,
} from '@lorenzo/api-client';
import { createDescriptions, type Renderer } from '@lorenzo/entity-parts';
import { createCardCache } from '@lorenzo/entry-preview';
import { client, unwrap } from './api';
import { writingAddress } from './composition';
import { API_BASE_URL } from './config';
import { MISSING_PART, resolvePart, unmarkMissing } from './cross-references';
import { cardOpenFor, closeEntryDialog, showEntryDialog, type WrotePart } from './entry-dialog';
import { appFor, countMentions, pageFor, slugOf } from './mention-links';
import { readWorkTexts } from './work-texts';

let registry: AppLinks | undefined;
const loadAppLinks = async () => {
  registry = await getAppLinks(API_BASE_URL).catch(() => registry);
};

/** An entry a name stands for: where it is, its slug, and its page if an app has one. */
type Target = { tenant: string; id: string; slug: string | null; template: string | null };

/** The entry each drawn link stands for, by its address, and each looked-up slug's entry. */
const byHref = new Map<string, Target>();
const bySlug = new Map<string, Target>();

const { descriptionRenderer } = createDescriptions({
  client,
  apiBaseUrl: API_BASE_URL,
  loadAppLinks,
  entityHref(tenant, entity, hint) {
    const template = pageFor(entity.kinds, hint);
    const target: Target = { tenant, id: entity.entity_id, slug: entity.slug ?? null, template };
    if (entity.slug) bySlug.set(`${tenant}\u0000${entity.slug}`, target);
    const page = template ? registry?.links[template] : undefined;
    // An entry no app has a page for is still a link: it opens its card, and goes nowhere.
    const href = page ? fill(page, { tenant, id: entity.entity_id }) : `#entry-${entity.entity_id}`;
    byHref.set(href, target);
    return href;
  },
  // Writing reviews its links itself, as they are written (reviewed-link.ts).
  linkNote: () => null,
  // A cross-reference shows its part's number, from the parts the page holds (ADR 0568).
  part: resolvePart,
  viewerLocales: createViewer(client).viewerLocales,
  // As everywhere in Writing: a picture is the manuscript's own, never fetched from elsewhere.
  externalImages: false,
});

// The renderer of the library shown, which keeps what it looked up for the page. A page shows one
// library at a time; another one gets a renderer of its own.
let current: { tenant: string; renderer: Renderer } | null = null;

/** The HTML of a text with its mentions resolved, for the texts of `tenant`. For Read and print
 * (`read`), a cross-reference to a part the work doesn't have is its words, or `??`, unmarked. */
export async function renderWithMentions(
  tenant: string,
  source: string,
  home?: string,
  read = false,
) {
  if (current?.tenant !== tenant) current = { tenant, renderer: descriptionRenderer(tenant) };
  const { renderer } = current;
  await loadAppLinks();
  const html = (await renderer([source], [home]))[0]?.html ?? '';
  if (!read || !html.includes(MISSING_PART)) return html;
  const drawn = document.createElement('template');
  drawn.innerHTML = html;
  unmarkMissing(drawn.content);
  return drawn.innerHTML;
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

let installed = false;
let tenantNow = '';
let workNow = '';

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

/** How many times the work shown names the entry with `slug`, in its saved texts. */
async function countIn(tenant: string, work: string, slug: string | null) {
  if (!slug || !work) return null;
  const texts = await readWorkTexts(tenant, work).catch(() => null);
  return texts
    ? countMentions(
        texts.map((text) => text.content),
        slug,
      )
    : null;
}

/** The parts whose bylines name the entry `id`, as far as the reader can see (ADR 0564). */
async function wroteBy(tenant: string, id: string): Promise<WrotePart[] | null> {
  try {
    const parts = await unwrap(
      await client.GET('/tenants/{tenant_id}/writing/bylines/{entity_id}', {
        params: { path: { tenant_id: tenant, entity_id: id } },
      }),
    );
    return parts.map((part) => ({
      name: part.name,
      href: writingAddress(tenant, part.id),
      work: part.path[0]?.name ?? null,
    }));
  } catch {
    return null;
  }
}

/** Open the card of the name `element`; a name whose entry cannot be read opens none. */
async function openCard(element: Element, takeFocus: boolean) {
  const target = targetOf(element);
  if (!target) return;
  const card = await loadCard(target.tenant, target.id).catch(() => null);
  if (!card || !element.isConnected) return;
  const page = target.template ? registry?.links[target.template] : undefined;
  const app = appFor(target.template);
  showEntryDialog(
    element,
    {
      card,
      page:
        page && app ? { href: fill(page, { tenant: target.tenant, id: target.id }), app } : null,
      count: countIn(target.tenant, workNow, target.slug),
      wrote: wroteBy(target.tenant, target.id),
    },
    takeFocus,
  );
}

/**
 * Open the card of the entry `id` of `tenant` beside `anchor`, as a name's would be: from a
 * Scene's card, whose references are its entries. Focus goes back to `returnTo` when it closes.
 */
export async function openEntryCard(
  anchor: Element,
  tenant: string,
  id: string,
  takeFocus: boolean,
  returnTo: HTMLElement | null,
) {
  if (!registry) await loadAppLinks();
  const card = await loadCard(tenant, id).catch(() => null);
  if (!card || !anchor.isConnected) return false;
  const template = pageFor(card.kinds);
  const page = template ? registry?.links[template] : undefined;
  const app = appFor(template);
  showEntryDialog(
    anchor,
    {
      card,
      page: page && app ? { href: fill(page, { tenant, id }), app } : null,
      count: countIn(tenant, workNow, card.slug ?? null),
      wrote: wroteBy(tenant, id),
    },
    takeFocus,
    returnTo,
  );
  return true;
}

/**
 * The cards of a work's page, opened by clicking a name or by Alt+Enter at the caret. Installed
 * once; `tenant` is the library shown and `work` the work whose mentions a card counts.
 */
export function mentionCards(tenant: string, work: string) {
  tenantNow = tenant;
  workNow = work;
  if (installed) return;
  installed = true;
  // A click on a name opens its card, as the prototype's does, and does not leave the work: the
  // card is what a name is for while writing and reading. With Ctrl, ⌘ or Shift, or by middle
  // click, a link to an entry's page still opens the page. Enter on a link is a click with no
  // pointer: the card then takes focus.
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
      if (cardOpenFor(name)) closeEntryDialog();
      else void openCard(name, event.detail === 0);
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
      void openCard(name, true);
    },
    true,
  );
}
