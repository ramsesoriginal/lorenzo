import { client, fetchAllPages, type Schema, unwrap } from './api';
import { connectionsSection } from './connections-section';
import { dateLens } from './date-lens';
import { type dateQuery, LIST_NOTE, leftWords, TIE_WORDS, type Tie } from './date-words';
import {
  actions,
  audienceBadge,
  backLink,
  button,
  card,
  claim,
  el,
  empty,
  emptyRegion,
  errorNotice,
  errorPage,
  field,
  groupTitle,
  icon,
  link,
  loading,
  locationHref,
  message,
  metaLine,
  pageHead,
  say,
  sectionHead,
  statusLine,
  submit,
} from './dom';
import { canManage, libraryName, myLibraries } from './names';
import { start } from './sign-in';
import { queue } from './thumbnail';

type Stub = Schema<'LocationStub'>;
type Place = Schema<'LocationOut'>;

const tenantOf = () => new URLSearchParams(location.search).get('tenant');

/** Libraries first: a person opens Locations from the library they are working in. */
export async function mountHome() {
  const host = document.querySelector<HTMLElement>('#maps-home');
  if (!host || !claim(host)) return;
  const me = await start();
  if (!me || !host.isConnected) return;
  const load = async (): Promise<void> => {
    try {
      host.replaceChildren(loading('Opening your libraries…'));
      const libraries = await myLibraries();
      // The app begins at a gallery of Maps (MP1); with one library there is nothing to choose.
      const only = libraries.length === 1 ? libraries[0] : undefined;
      if (only) {
        location.replace(`/maps/?${new URLSearchParams({ tenant: only.id })}`);
        return;
      }
      const view = el('div', '', 'stack view');
      view.append(
        pageHead('Maps', { lede: 'The places of your libraries, from a whole world to one room.' }),
      );
      if (libraries.length) {
        const list = el('ul', '', 'list');
        for (const library of libraries) {
          const row = el('li');
          const text = el('div', '', 'stack-tight grow');
          text.append(link(library.name, `/maps/?${new URLSearchParams({ tenant: library.id })}`));
          row.append(text, el('span', library.role, 'chip'));
          list.append(row);
        }
        view.append(list);
      } else
        view.append(
          emptyRegion({ title: 'No libraries yet', text: 'You are not in a library yet.' }),
        );
      host.replaceChildren(view);
    } catch (error) {
      host.replaceChildren(errorPage(error, () => void load()));
    }
  };
  await load();
}

/** "1 Map", "3 Maps": on how many Maps this reader sees it drawn; nothing is said of none. */
function mapCount(stub: Stub): HTMLElement | null {
  const n = stub.map_count;
  return typeof n === 'number' && n > 0
    ? el('span', `${n} ${n === 1 ? 'Map' : 'Maps'}`, 'chip')
    : null;
}

/** Whether this reader writes Locations here: only then is a row told whether it is open to the library. */
let writing = false;
const enqueueRow = queue(4);

/**
 * What a row of the tree says beyond its name (MP1): the dates it is tied to, and for a writer whether
 * it is open to the library. Read when the row comes into view, a few at a time; a row that cannot be
 * read stays as its list gave it.
 */
function rowFacts(row: HTMLElement, tenant: string, id: string) {
  const when = el('span', '', 'status-text place-when');
  const state = el('span', '', 'place-state');
  row.append(when, state);
  const fill = async () => {
    const [dates, place] = await Promise.all([
      client
        .GET('/tenants/{tenant_id}/entities/{entity_id}/dates', {
          params: { path: { tenant_id: tenant, entity_id: id } },
          cache: 'no-cache',
        })
        .then((r) => r.data ?? [])
        .catch(() => []),
      writing
        ? client
            .GET('/tenants/{tenant_id}/locations/{location_id}', {
              params: { path: { tenant_id: tenant, location_id: id } },
              cache: 'no-cache',
            })
            .then((r) => r.data)
            .catch(() => undefined)
        : undefined,
    ]);
    if (!row.isConnected) return;
    when.textContent = dates
      .slice(0, 2)
      .map((d) => d.name)
      .join(' · ');
    if (place && place.is_public !== null && place.is_public !== undefined)
      state.replaceChildren(audienceBadge(place.is_public ? 'Open' : 'Closed', place.is_public));
  };
  if ('IntersectionObserver' in window) {
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      enqueueRow(fill);
    });
    watch.observe(row);
  } else enqueueRow(fill);
}

/** The Locations above this one, nearest first, as far as they can be read. */
async function ancestors(tenant: string, place: Place): Promise<Stub[]> {
  const found: Stub[] = [];
  let next = place.within;
  while (next && found.length < 12) {
    found.push(next);
    next = await client
      .GET('/tenants/{tenant_id}/locations/{location_id}', {
        params: { path: { tenant_id: tenant, location_id: next.id } },
      })
      .then((r) => r.data?.within ?? null)
      .catch(() => null);
  }

  return found;
}

/** "in A, within B, within C": where it sits, each step a link (the tree is not containment). */
function ancestryLine(tenant: string, above: readonly Stub[]): HTMLElement | null {
  if (above.length === 0) return null;
  const line = el('p', '', 'lede place-ancestry');
  above.forEach((stub, index) => {
    line.append(
      document.createTextNode(index === 0 ? 'in ' : ', within '),
      link(stub.name, locationHref(tenant, stub.id, stub.slug)),
    );
  });

  return line;
}

/** The roots of the tree, or the flat list when searching or when a date is asked for (ADR 0377). */
async function roots(tenant: string, q?: string, date: ReturnType<typeof dateQuery> = {}) {
  const dated = Object.keys(date).length > 0;

  return fetchAllPages(async (page) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/locations', {
        params: {
          path: { tenant_id: tenant },
          query:
            q || dated
              ? { ...(q ? { q } : {}), ...date, page, size: 100 }
              : { root: true, page, size: 100 },
        },
        cache: dated ? 'no-cache' : undefined,
      }),
    ),
  );
}

/** One Location in the flat list a date makes: its name, and how it is tied to the date. */
function datedItem(tenant: string, stub: Stub & { tie?: Tie | null }) {
  const item = el('li', '', stub.tie === 'other' ? 'map-other place-item' : 'place-item');
  const row = el('div', '', 'place-row');
  row.append(icon('kind-location'), link(stub.name, locationHref(tenant, stub.id, stub.slug)));
  const others = stub.kinds.filter((kind) => kind !== 'location');
  if (others.length) row.append(el('span', others.join(', ').replaceAll('_', ' '), 'chip'));
  if (stub.tie) row.append(el('span', TIE_WORDS[stub.tie], 'chip'));
  const maps = mapCount(stub);
  if (maps) row.append(maps);
  rowFacts(row, tenant, stub.id);
  item.append(row);
  return item;
}

async function partsOf(tenant: string, id: string) {
  return fetchAllPages(async (page) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/locations/{location_id}/parts', {
        params: { path: { tenant_id: tenant, location_id: id }, query: { page, size: 100 } },
      }),
    ),
  );
}

/** One Location in a tree: its name as a link, and what is inside it when it is opened. */
function treeItem(tenant: string, stub: Stub) {
  const item = el('li', '', 'place-item');
  const row = el('div', '', 'place-row');
  const toggle = el('button', '', 'place-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', `Show what is inside ${stub.name}`);
  toggle.append(icon('next', 'icon panel-chevron'));
  const inside = el('ul', '', 'place-tree');
  inside.hidden = true;
  let loaded = false;
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    inside.hidden = !open;
    if (!open || loaded) return;
    loaded = true;
    inside.replaceChildren(el('li', 'Opening…', 'status-text'));
    void partsOf(tenant, stub.id)
      .then((parts) => {
        inside.replaceChildren(
          ...(parts.length
            ? parts.map((part) => treeItem(tenant, part))
            : [el('li', 'Nothing inside yet.', 'status-text')]),
        );
      })
      .catch((error) => {
        loaded = false;
        const failed = el('li');
        failed.append(errorNotice(error, { noun: 'what is inside', compact: true }));
        inside.replaceChildren(failed);
      });
  });
  row.append(
    toggle,
    icon('kind-location'),
    link(stub.name, locationHref(tenant, stub.id, stub.slug)),
  );
  const others = stub.kinds.filter((kind) => kind !== 'location');
  if (others.length) row.append(el('span', others.join(', ').replaceAll('_', ' '), 'chip'));
  const maps = mapCount(stub);
  if (maps) row.append(maps);
  rowFacts(row, tenant, stub.id);
  item.append(row, inside);
  return item;
}

/** What each answer of "where is it?" says when the thing asked about is a place: how it is for them. */
const WHEREABOUTS_WORDS = {
  with_you: 'here',
  stashed: 'close by',
  elsewhere: 'elsewhere',
  unknown: 'unknown',
} as const;

/** The Maps this Location is drawn on, among those this reader may see ("On these Maps", screen 05). */
async function onTheseMaps(tenant: string, place: Place): Promise<HTMLElement> {
  const section = el('section', '', 'stack');
  try {
    const found = await unwrap(
      await client.GET('/tenants/{tenant_id}/maps', {
        params: { path: { tenant_id: tenant }, query: { placed: place.id, size: 50 } },
      }),
    );
    const list = el('ul', '', 'list');
    for (const chart of found.items) {
      const item = el('li');
      item.append(
        icon('kind-map'),
        link(chart.name, `/map/?${new URLSearchParams({ tenant, id: chart.id })}`),
      );
      list.append(item);
    }
    section.append(
      sectionHead('On these Maps', { count: found.items.length }),
      found.items.length ? list : empty('It is not drawn on any Map you can see.'),
    );
  } catch (error) {
    section.append(
      sectionHead('On these Maps'),
      errorNotice(error, {
        noun: 'the Maps it is on',
        compact: true,
        retry: () => void onTheseMaps(tenant, place).then((fresh) => section.replaceWith(fresh)),
      }),
    );
  }
  return section;
}

/** What each character the reader may ask for would say about where this Location is ("Where is…"). */
async function whereIs(tenant: string, place: Place): Promise<HTMLElement> {
  const section = el('section', '', 'stack');
  try {
    const found = await unwrap(
      await client.GET('/tenants/{tenant_id}/locations/{location_id}/whereabouts', {
        params: { path: { tenant_id: tenant, location_id: place.id }, query: { size: 50 } },
      }),
    );
    const list = el('ul', '', 'list');
    for (const answer of found.items) {
      const item = el('li', '', 'row-tight');
      item.append(el('span', answer.character.name, 'grow'));
      const words = el('span', WHEREABOUTS_WORDS[answer.state], 'status-text');
      item.append(words);
      // A place asked about is its own place, so naming it again says nothing.
      if (answer.place && answer.place.id !== place.id)
        item.append(
          document.createTextNode(' at '),
          link(answer.place.name, locationHref(tenant, answer.place.id, answer.place.slug)),
        );
      list.append(item);
    }
    section.append(
      sectionHead('Where is…', { count: found.items.length }),
      found.items.length ? list : empty('There is no character here to ask.'),
    );
  } catch (error) {
    section.append(
      sectionHead('Where is…'),
      errorNotice(error, {
        noun: 'who is here',
        compact: true,
        retry: () => void whereIs(tenant, place).then((fresh) => section.replaceWith(fresh)),
      }),
    );
  }
  return section;
}

/** A form that makes a Location: a root, or a part of `parent`. */
function createForm(tenant: string, parent: string | null, onDone: (place: Place) => void) {
  const form = el('form', '', 'stack');
  const name = field('Name');
  name.input.required = true;
  const slug = field('Link name (optional)');
  const order = field('Stack order (optional)', '', 'number');
  order.input.step = 'any';
  const open = field('Visible to everyone in the library', '', 'checkbox');
  const status = statusLine();
  const save = submit('Add Location');
  const grid = el('div', '', 'grid');
  grid.style.setProperty('--grid-min', '240px');
  grid.append(name.label, slug.label, order.label);
  form.append(grid, open.label, actions(save), status);
  const id = crypto.randomUUID();
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    save.disabled = true;
    void (async () => {
      try {
        const place = await unwrap(
          await client.POST('/tenants/{tenant_id}/locations', {
            params: { path: { tenant_id: tenant } },
            body: {
              id,
              name: name.input.value,
              slug: slug.input.value || null,
              is_public: open.input.checked,
              parent_id: parent,
              level_ordinal: order.input.value || null,
            },
          }),
        );
        onDone(place);
      } catch (error) {
        say(status, `${message(error)} Your draft is still here.`, true);
        save.disabled = false;
      }
    })();
  });
  return form;
}

export async function mountLocations() {
  const host = document.querySelector<HTMLElement>('#maps-locations');
  if (!host || !claim(host)) return;
  const me = await start();
  const tenant = tenantOf();
  if (!me || !tenant || !host.isConnected) return;
  const load = async (): Promise<void> => {
    try {
      host.replaceChildren(loading('Opening Locations…'));
      const manage = await canManage(tenant);
      writing = manage;
      const view = el('div', '', 'stack view');
      const search = field('Find a Location');
      search.input.type = 'search';
      const list = el('ul', '', 'place-tree');
      const status = statusLine();
      const note = el('p', '', 'status-text');
      note.setAttribute('role', 'status');
      const when = el('button', '', 'btn btn-secondary');
      when.type = 'button';
      const lens = await dateLens(
        tenant,
        () => {
          when.replaceChildren(
            icon('kind-calendar'),
            document.createTextNode(lens?.chosen() ? 'A date is chosen' : 'Any date'),
          );
          void show();
        },
        'Locations',
      );
      // The page's own actions (MP1): looking through a date, and adding a Location, first.
      const headActions: HTMLElement[] = [];
      when.append(icon('kind-calendar'), document.createTextNode('Any date'));
      const lensPanel = el('section', '', 'card card-body map-lens-panel');
      lensPanel.hidden = true;
      lensPanel.id = 'map-lens-panel';
      if (lens) {
        when.setAttribute('aria-controls', lensPanel.id);
        when.setAttribute('aria-expanded', 'false');
        when.addEventListener('click', () => {
          lensPanel.hidden = !lensPanel.hidden;
          when.setAttribute('aria-expanded', String(!lensPanel.hidden));
        });
        lensPanel.append(lens.element);
        headActions.push(when);
      }
      const add = manage ? el('section', '', 'card card-body map-make') : null;
      if (add) {
        add.hidden = true;
        add.id = 'map-add-location';
        add.append(
          createForm(tenant, null, (place) =>
            location.assign(locationHref(tenant, place.id, place.slug)),
          ),
        );
        const open = el('button', '', 'btn btn-primary');
        open.type = 'button';
        open.setAttribute('aria-controls', add.id);
        open.setAttribute('aria-expanded', 'false');
        open.append(icon('add'), document.createTextNode('Add a Location'));
        open.addEventListener('click', () => {
          add.hidden = !add.hidden;
          open.setAttribute('aria-expanded', String(!add.hidden));
        });
        headActions.push(open);
      }
      view.append(
        pageHead('Locations', {
          lede: 'A tree of “part of”. It is not containment.',
          actions: headActions,
        }),
      );
      if (add) view.append(add);
      view.append(lensPanel, search.label, status, note, list);
      let sequence = 0;
      async function show() {
        const mine = ++sequence;
        const query = search.input.value.trim();
        try {
          say(status, 'Opening…');
          const dated = lens?.chosen() === true;
          const found = await roots(
            tenant as string,
            query || undefined,
            dated ? lens?.query() : {},
          );
          if (mine !== sequence) return;
          say(status, '');
          note.textContent = dated
            ? [LIST_NOTE, lens?.leavesOut() ? leftWords(found.length, 'Location') : '']
                .join(' ')
                .trim()
            : '';
          list.replaceChildren(
            ...(found.length
              ? found.map((stub) =>
                  dated ? datedItem(tenant as string, stub) : treeItem(tenant as string, stub),
                )
              : [
                  el(
                    'li',
                    query ? 'No Location has that name.' : 'No Locations yet.',
                    'status-text',
                  ),
                ]),
          );
        } catch (error) {
          if (mine === sequence) say(status, message(error), true);
        }
      }
      search.input.addEventListener('input', () => void show());
      host.replaceChildren(view);
      await show();
    } catch (error) {
      host.replaceChildren(errorPage(error, () => void load()));
    }
  };
  await load();
}

/** The id of the entry the address names, by `id` or by link name. */
export async function resolveEntry(tenant: string, what = 'Location') {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  if (id) return id;
  const slug = params.get('slug');
  if (!slug) throw new Error(`This address does not name a ${what}.`);
  const entry = await unwrap(
    await client.GET('/tenants/{tenant_id}/entities/by-slug/{slug}', {
      params: { path: { tenant_id: tenant, slug } },
    }),
  );
  return entry.id;
}

export async function mountLocation() {
  const host = document.querySelector<HTMLElement>('#maps-location');
  if (!host || !claim(host)) return;
  const me = await start();
  const tenant = tenantOf();
  if (!me || !tenant || !host.isConnected) return;
  const render = async () => {
    const load = async (): Promise<void> => {
      try {
        host.replaceChildren(loading('Opening this Location…'));
        const id = await resolveEntry(tenant);
        const result = await client.GET('/tenants/{tenant_id}/locations/{location_id}', {
          params: { path: { tenant_id: tenant, location_id: id } },
        });
        const place = await unwrap(result);
        const version = result.response.headers.get('etag') ?? '';
        writing = place.can_manage === true;
        const [name, parts, above] = await Promise.all([
          libraryName(tenant),
          partsOf(tenant, place.id),
          ancestors(tenant, place),
        ]);
        const view = el('div', '', 'stack view');
        const crumbs = [backLink('Locations', `/locations/?${new URLSearchParams({ tenant })}`)];
        const meta: Node[] = [];
        if (name) meta.push(metaLine('kind-location', name));
        const others = place.kinds.filter((kind) => kind !== 'location');
        if (others.length) meta.push(el('span', others.join(', ').replaceAll('_', ' '), 'chip'));
        if (place.is_public !== null && place.is_public !== undefined)
          meta.push(
            audienceBadge(place.is_public ? 'Visible to everyone' : 'Restricted', place.is_public),
          );
        const head = pageHead(place.name, { crumbs, meta });
        // Where it sits, nearest first, in words (the tree is not containment, so "in" and "within").
        const where = ancestryLine(tenant, above);
        if (where) head.querySelector('h1')?.parentElement?.after(where);
        view.append(head);
        const inside = el('section', '', 'stack');
        const list = el('ul', '', 'place-tree');
        list.append(
          ...(parts.length
            ? parts.map((part) => treeItem(tenant, part))
            : [el('li', 'Nothing inside yet.', 'status-text')]),
        );
        inside.append(sectionHead('Inside', { count: parts.length }), list);
        // The parts and the connections are cards side by side where there is room (screen 05).
        const grid = el('div', '', 'map-location-grid');
        const insideCard = el('div', '', 'card card-body');
        insideCard.append(inside);
        const connectionsCard = el('div', '', 'card card-body');
        connectionsCard.append(
          await connectionsSection({
            tenant,
            place,
            writer: place.can_manage === true,
            again: render,
          }),
        );
        grid.append(insideCard, connectionsCard);
        view.append(grid);
        const askGrid = el('div', '', 'map-location-grid');
        const mapsCard = el('div', '', 'card card-body');
        const whereCard = el('div', '', 'card card-body');
        const [onMaps, whereabouts] = await Promise.all([
          onTheseMaps(tenant, place),
          whereIs(tenant, place),
        ]);
        mapsCard.append(onMaps);
        whereCard.append(whereabouts);
        askGrid.append(mapsCard, whereCard);
        view.append(askGrid);
        if (place.can_manage) view.append(manageSections(tenant, place, version, render));
        host.replaceChildren(view);
      } catch (error) {
        host.replaceChildren(errorPage(error, () => void load()));
      }
    };
    await load();
  };
  await render();
}

function manageSections(tenant: string, place: Place, version: string, again: () => Promise<void>) {
  const wrap = el('div', '', 'stack');
  const entity = { tenant_id: tenant, entity_id: place.id };

  // The name.
  const rename = el('form', '', 'stack');
  const name = field('Rename this Location', place.name);
  name.input.required = true;
  const renameStatus = statusLine();
  rename.append(name.label, actions(submit('Save name', 'secondary')), renameStatus);
  rename.addEventListener('submit', (event) => {
    event.preventDefault();
    void (async () => {
      try {
        await unwrap(
          await client.PATCH('/tenants/{tenant_id}/entities/{entity_id}', {
            params: { path: entity },
            headers: { 'If-Match': version },
            body: { name: name.input.value },
          }),
        );
        await again();
      } catch (error) {
        say(renameStatus, `${message(error)} Your change is still here.`, true);
      }
    })();
  });

  // Who sees it.
  const visibility = field('Everyone in the library can see this Location', '', 'checkbox');
  visibility.input.checked = place.is_public === true;
  const visibilityStatus = statusLine();
  const saveVisibility = button('Save visibility', async () => {
    const current = await client.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: entity },
    });
    const audience = await unwrap(current);
    const saved = await client.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: entity },
      headers: { 'If-Match': current.response.headers.get('etag') ?? '' },
      body: { ...audience, is_public: visibility.input.checked },
    });
    await unwrap(saved);
    await again();
  });

  // Where it sits: in another Location, or on its own at the top.
  const parent = el('form', '', 'stack');
  const find = field('Move it into (type a name)');
  find.input.type = 'search';
  const choices = el('select', '', 'text-input');
  choices.setAttribute('aria-label', 'Locations that match');
  const order = field('Stack order (optional)', place.level_ordinal ?? '', 'number');
  order.input.step = 'any';
  const moveStatus = statusLine();
  const move = submit('Move here', 'secondary');
  move.disabled = true;
  let lookup = 0;
  find.input.addEventListener('input', () => {
    const mine = ++lookup;
    const query = find.input.value.trim();
    if (!query) {
      choices.replaceChildren();
      move.disabled = true;
      return;
    }
    void roots(tenant, query).then((found) => {
      if (mine !== lookup) return;
      choices.replaceChildren(
        ...found
          .filter((stub) => stub.id !== place.id)
          .map((stub) => {
            const option = el('option', stub.name);
            option.value = stub.id;
            return option;
          }),
      );
      move.disabled = choices.options.length === 0;
    });
  });
  parent.append(
    find.label,
    choices,
    order.label,
    actions(
      move,
      button(
        'Make it a top-level Location',
        async () => {
          await unwrap(
            await client.DELETE('/tenants/{tenant_id}/locations/{location_id}/part-of', {
              params: { path: { tenant_id: tenant, location_id: place.id } },
            }),
          );
          await again();
        },
        { variant: 'secondary' },
      ),
    ),
    moveStatus,
  );
  parent.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!choices.value) return;
    void (async () => {
      try {
        await unwrap(
          await client.PUT('/tenants/{tenant_id}/locations/{location_id}/part-of', {
            params: { path: { tenant_id: tenant, location_id: place.id } },
            body: { parent_entity_id: choices.value, level_ordinal: order.input.value || null },
          }),
        );
        await again();
      } catch (error) {
        say(moveStatus, message(error), true);
      }
    })();
  });

  const edit = el('section', '', 'stack');
  edit.append(
    sectionHead('Edit'),
    card(
      groupTitle('h3', 'Name'),
      rename,
      groupTitle('h3', 'Who can see it'),
      visibility.label,
      actions(saveVisibility),
      visibilityStatus,
      groupTitle('h3', 'Where it sits'),
      parent,
    ).root,
  );
  const add = el('section', '', 'stack');
  add.append(
    sectionHead('Add a Location inside'),
    card(
      createForm(tenant, place.id, (made) =>
        location.assign(locationHref(tenant, made.id, made.slug)),
      ),
    ).root,
  );
  wrap.append(add, edit);
  return wrap;
}
