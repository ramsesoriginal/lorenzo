// The card of a Scene that stands in the text (ADR 0552 N3): opened from its note in the margin,
// beside it, like an entry's card. It says what the Scene is about (its viewpoint, its period,
// the Beings, Facts and Events it refers to, each opening its own card) and whether its text is
// shared, and holds what is done to this place of it.
import { client, unwrap } from './api';
import { outlineOf } from './composition';
import { closeButton, el, isOpenCard, placeCard, showCard, svg } from './entry-dialog';
import { openEntryCard } from './mentions';

export type SceneCardActions = {
  /** Show its title in the text, or not; resolves once saved. */
  showTitle(show: boolean): Promise<void>;
  /** Give this place a text of its own, a copy of the Scene's. */
  makeIndependent(): void;
  rename(): void;
  /** Its own page. */
  open(): void;
  /** Its own page, with Details open: where its viewpoint and references are changed. */
  details(): void;
  remove(): void;
};

type Reference = { id: string; name: string; kind: 'beings' | 'facts' | 'events' };

const entityName = async (tenant: string, id: string) =>
  unwrap(
    await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
      params: { path: { tenant_id: tenant, entity_id: id } },
    }),
  )
    .then((entity) => entity.name)
    .catch(() => null);

/** What the card says of the telling `id`: read again each time it opens. */
async function readScene(tenant: string, id: string) {
  const outline = await outlineOf(tenant, id);
  const scene = outline.scene_id;
  const [viewpoint, details, references] = await Promise.all([
    outline.viewpoint_id ? entityName(tenant, outline.viewpoint_id) : null,
    scene
      ? client
          .GET('/tenants/{tenant_id}/scenes/{scene_id}', {
            params: { path: { tenant_id: tenant, scene_id: scene } },
          })
          .then(unwrap)
          .catch(() => null)
      : null,
    scene
      ? client
          .GET('/tenants/{tenant_id}/{source_kind}/{source_id}/references', {
            params: { path: { tenant_id: tenant, source_kind: 'scenes', source_id: scene } },
          })
          .then(unwrap)
          .catch(() => [] as Reference[])
      : ([] as Reference[]),
  ]);
  const period = details?.period_entity_id
    ? { id: details.period_entity_id, name: await entityName(tenant, details.period_entity_id) }
    : null;
  return {
    name: outline.name,
    shared: outline.uses_scene_manuscript,
    showsTitle: outline.shows_title !== false,
    viewpoint:
      outline.viewpoint_id && viewpoint ? { id: outline.viewpoint_id, name: viewpoint } : null,
    period: period?.name ? { id: period.id, name: period.name } : null,
    references: references as Reference[],
  };
}

/**
 * Open the card of the Scene told by `id` beside `anchor`, its note in the margin. Opened from a
 * key, it takes focus; closed, focus goes back to the note.
 */
export async function showSceneCard(
  anchor: HTMLElement,
  options: { tenant: string; id: string; takeFocus: boolean; actions: SceneCardActions },
) {
  const { tenant, actions } = options;
  const scene = await readScene(tenant, options.id);
  if (!anchor.isConnected) return;

  const box = el('div', '', 'entry-dialog scene-card');
  box.setAttribute('role', 'dialog');
  const heading = el('h2', scene.name, 'entry-dialog-name');
  heading.id = `scene-card-${crypto.randomUUID()}`;
  box.setAttribute('aria-labelledby', heading.id);

  const kind = el('div', '', 'entry-dialog-kind');
  kind.append(svg('kind-telling'), scene.shared ? 'Scene, shared' : 'Scene, own text');
  const says = el(
    'p',
    scene.shared
      ? 'Edits here change every place that uses this Scene.'
      : 'This place has a text of its own: edits here change only it.',
    'entry-dialog-count',
  );

  // Each entry opens its own card, in place of this one; closed, focus goes back to the note.
  const entry = (named: { id: string; name: string }) => {
    const link = el('button', named.name, 'scene-card-entry');
    link.type = 'button';
    link.addEventListener('click', (event) => {
      void openEntryCard(anchor, tenant, named.id, event.detail === 0, anchor);
    });
    return link;
  };
  const facts = el('dl', '', 'scene-card-facts');
  const line = (label: string, named: { id: string; name: string }[]) => {
    if (!named.length) return;
    const value = el('dd');
    named.forEach((one, i) => {
      if (i) value.append(', ');
      value.append(entry(one));
    });
    facts.append(el('dt', label), value);
  };
  line('Viewpoint', scene.viewpoint ? [scene.viewpoint] : []);
  line('When', scene.period ? [scene.period] : []);
  line(
    'Beings',
    scene.references.filter((r) => r.kind === 'beings'),
  );
  line(
    'Facts',
    scene.references.filter((r) => r.kind === 'facts'),
  );
  line(
    'Events',
    scene.references.filter((r) => r.kind === 'events'),
  );
  const none = el('p', 'No viewpoint, period or references yet: add them in Details.', 'caption');

  const titled = el('label', '', 'row scene-card-title');
  const check = el('input');
  check.type = 'checkbox';
  check.checked = scene.showsTitle;
  check.dataset.first = '';
  titled.append(check, 'Show the title in the text');
  check.addEventListener('change', () => {
    check.disabled = true;
    void actions
      .showTitle(check.checked)
      .catch(() => {
        check.checked = !check.checked;
      })
      .finally(() => {
        check.disabled = false;
      });
  });

  const act = (label: string, icon: string, run: () => void, className = 'btn btn-text') => {
    const button = el('button', '', className);
    button.type = 'button';
    button.append(svg(icon), label);
    button.addEventListener('click', () => {
      finish(false);
      run();
    });
    return button;
  };
  const go = el('div', '', 'entry-dialog-actions');
  go.append(
    act('Open the Scene', 'next', actions.open, 'btn btn-secondary'),
    act('Details…', 'info', actions.details, 'btn btn-secondary'),
  );
  const more = el('div', '', 'scene-card-more');
  if (scene.shared) more.append(act('Make an independent copy', 'fork', actions.makeIndependent));
  more.append(
    act('Rename…', 'edit', actions.rename),
    act('Remove from here', 'unassign', actions.remove, 'btn btn-text scene-card-danger'),
  );
  const closing = el('div', '', 'entry-dialog-actions');
  closing.append(closeButton());

  box.append(kind, heading, says);
  box.append(facts.children.length ? facts : none, titled, go, more, closing);
  const finish = showCard(anchor, box, { takeFocus: options.takeFocus, returnTo: anchor });
  placeCard(box, anchor);
  return { open: () => isOpenCard(box) };
}
