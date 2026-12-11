import {
  renderAudienceControl,
  renderEpistemicSection,
  renderInformationPayloads,
} from '@lorenzo/information-editor';
import { blobUrl, client } from '../../lib/api';

// An entity's information (ADR 0112): every piece of it, rendered, with adding, editing and
// deleting (ADR 0101, 0109). The item page's Information section for GMs is the whole list;
// Notes (ADR 0113) are the same list narrowed to one type, with their own words.

import { saveError } from '@lorenzo/entity-parts';
import { at, type Renderer, showDescriptions } from '../../lib/descriptions';
import { renderInfoForm } from '../../lib/entityParts';
import {
  createInformation,
  deleteInformation,
  type Information,
  type InformationDraft,
  listInformation,
  textOf,
  updateInformation,
} from '../../lib/information';
import { createStaleCache, RECENT_MS } from '../../lib/staleCache';
import { say } from '../../lib/statusLine';
import { cloneTemplate, requiredIn } from '../../lib/template';

// What a list shows and how it writes. The GM's whole Information section unless given.
export type InformationKind = {
  // Only information of these types.
  types?: string[];
  // Whether the viewer gets Add, Edit and Delete; the API still decides.
  canWrite: boolean;
  // What a new piece starts as.
  initial: InformationDraft;
  showType: boolean;
  addLabel: string;
  // Said when there's nothing to list.
  empty: string;
  visibilityLabel: string;
  visibilityNote?: string;
  // What a row says about itself: its type, who can read it.
  describe: (info: Information) => string;
  rowHeading: 'h3' | 'h4';
  // The characters the viewer plays (ADR 0548, addendum of 2026-12-11): each that knows a note
  // gets its confidence offered. Unset: no section where a note is read.
  knowers?: Knower[];
  // After a create or an edit is saved. If it throws after a create, the new piece is deleted.
  afterSave?: (
    saved: { id: string; isPublic: boolean },
    before: Information | null,
  ) => Promise<void>;
};

// A character the viewer plays, as the epistemic section takes it.
export type Knower = { entityId: string; name: string };

// Where a note is read, its section shows only if there is something to show: a character the
// viewer plays, whose confidence may be set, or the note's kind.
export function readsEpistemic(knowers: Knower[] | undefined, info: Information): boolean {
  if (knowers === undefined) return false;

  return knowers.length > 0 || Boolean(info.epistemic_kind);
}

export type InformationOptions = {
  tenantId: string;
  renderer: Renderer;
  // After any save or delete.
  onChanged?: () => void;
};

export type RenderedInformation = {
  // Shows the information of `entityId`, replacing what was shown. Without `kind`, the GM's
  // whole Information section.
  load(entityId: string, kind?: Partial<InformationKind>): Promise<void>;
  // Fetches the information of `entityId` of those types ahead of `load`.
  prefetch(entityId: string, types?: string[]): void;
};

const INFORMATION: InformationKind = {
  canWrite: true,
  initial: { title: '', type: 'note', isPublic: false, content: '' },
  showType: true,
  addLabel: 'Add information',
  empty: '',
  visibilityLabel: 'Players can read this',
  describe: (info) => `${info.type} · ${info.is_public ? 'Players can read this' : 'Private'}`,
  rowHeading: 'h3',
};

const draftOf = (info: Information): InformationDraft => ({
  title: info.title,
  type: info.type,
  isPublic: info.is_public,
  content: textOf(info)?.content ?? '',
});

function needsTitle(draft: InformationDraft) {
  if (!draft.title) throw new Error('Give it a title.');
}

const required = requiredIn('Information');

// The draft with its kind, only when the author changed it: an untouched section sends nothing.
// entity-parts hands the draft on whole to saveInformationBundle, which reads `epistemicKind`.
export function withKind(
  draft: InformationDraft,
  section: { kind(): string | null | undefined },
): InformationDraft & { epistemicKind?: string | null } {
  const kind = section.kind();

  return kind === undefined ? draft : { ...draft, epistemicKind: kind };
}

const keyOf = (entityId: string, types?: string[]) => `${entityId}|${types?.join(',') ?? ''}`;

// `root` is whatever contains <Information />.
export function renderInformation(
  root: HTMLElement,
  options: InformationOptions,
): RenderedInformation {
  const { tenantId, renderer } = options;

  const list = required<HTMLUListElement>(root, '[data-list]');
  const empty = required<HTMLElement>(root, '[data-empty]');
  const addMount = required<HTMLElement>(root, '[data-add-mount]');
  const add = required<HTMLButtonElement>(root, '[data-add]');
  const status = required<HTMLElement>(root, '[data-status]');
  const rowTemplates = {
    h3: required<HTMLTemplateElement>(root, '[data-row-template-h3]'),
    h4: required<HTMLTemplateElement>(root, '[data-row-template-h4]'),
  };

  // The lists fetched so far, to show at once while they're fetched again.
  const lists = createStaleCache<Information[]>((key) => {
    const [entityId, types] = key.split('|');

    return listInformation(tenantId, entityId, types ? types.split(',') : undefined);
  });

  // What's shown now. A load replaces it, which retires whatever an earlier one still has
  // in flight.
  let session: { entityId: string; kind: InformationKind } | null = null;

  // What the list has drawn, so a fetch that found the same needn't redraw it.
  let painted: Information[] | null = null;

  // The status line and the form's mount only show while they have something in them.
  function setMount(form: HTMLElement | null) {
    addMount.replaceChildren(...(form ? [form] : []));
    addMount.hidden = !form;
  }

  const fail = (error: unknown) => say(status, saveError(error), true);

  // Kind and certainty, collapsed after the text (RFC 0029 BL13). The confidence offered is that
  // of the viewer's own characters that know the note, and only once it is saved (ADR 0548,
  // addendum of 2026-12-11). `entityId`, the entry the note sits on, has its notes offered first
  // when choosing a verdict's evidence or a retelling's source (ADR 0549, addendum).
  function epistemic(
    info: Information | null,
    entityId: string,
    knowers?: Knower[],
    readOnly = false,
  ) {
    return renderEpistemicSection({
      client,
      tenantId,
      entityId,
      kind: info?.epistemic_kind ?? null,
      readOnly,
      knowers,
      ...(info ? { informationId: info.id } : {}),
    });
  }

  const formOptions = (kind: InformationKind, entityId: string) => ({
    renderer: at(renderer, entityId),
    showType: kind.showType,
    showVisibility: true,
    visibilityLabel: kind.visibilityLabel,
    visibilityNote: kind.visibilityNote,
  });

  function paint(shown: NonNullable<typeof session>, infos: Information[]) {
    const rows = infos.map((info) => renderRow(shown, info));

    painted = infos;
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0 || !empty.textContent;
  }

  // `quiet`: something is drawn already, so redraw only if the answer differs, and say nothing
  // if the fetch fails.
  async function reload(shown: NonNullable<typeof session>, maxAge = 0, quiet = false) {
    try {
      const infos = await lists.refresh(keyOf(shown.entityId, shown.kind.types), maxAge);

      if (session !== shown) return;
      if (quiet && JSON.stringify(infos) === JSON.stringify(painted)) return;

      paint(shown, infos);
    } catch (error) {
      if (session === shown && !quiet) fail(error);
    }
  }

  async function afterWrite(shown: NonNullable<typeof session>) {
    say(status, '');
    await reload(shown);
    options.onChanged?.();
  }

  function renderRow(shown: NonNullable<typeof session>, info: Information): HTMLLIElement {
    const { kind } = shown;
    const row = cloneTemplate<HTMLLIElement>(rowTemplates[kind.rowHeading], 'li');

    required<HTMLElement>(row, '[data-heading]').textContent = info.title || '(untitled)';
    required<HTMLElement>(row, '[data-describe]').textContent = kind.describe(info);

    renderInformationPayloads(required<HTMLElement>(row, '[data-text]'), {
      information: info,
      loadFile: (payload) => blobUrl(payload.url),
      renderText: (host, text) =>
        showDescriptions(host, renderer, [{ text, home: shown.entityId }]),
    });

    // Where the note is read: its kind as text, and the viewer's characters' confidence.
    if (readsEpistemic(kind.knowers, info))
      required<HTMLElement>(row, '[data-text]').after(
        epistemic(info, shown.entityId, kind.knowers, true).element,
      );

    const actions = required<HTMLElement>(row, '[data-actions]');

    if (!kind.canWrite) {
      actions.remove();
      return row;
    }

    actions.append(
      renderAudienceControl({
        client,
        tenantId,
        informationId: info.id,
        onSaved: () => afterWrite(shown),
      }),
    );

    const remove = required<HTMLButtonElement>(row, '[data-delete]');

    required<HTMLButtonElement>(row, '[data-edit]').addEventListener('click', () => {
      let saved = false;
      const section = epistemic(info, shown.entityId, kind.knowers);

      row.replaceChildren(
        renderInfoForm(root, {
          ...formOptions(kind, shown.entityId),
          extra: section.element,
          initial: draftOf(info),
          information: info,
          onSubmit: async (draft) => {
            needsTitle(draft);
            await updateInformation(tenantId, info, withKind(draft, section));
            saved = true;
            await kind.afterSave?.({ id: info.id, isPublic: draft.isPublic }, info);
          },
          onClose: () => {
            if (saved) {
              void afterWrite(shown);
            } else if (painted) {
              paint(shown, painted);
            }
          },
        }),
      );
    });

    remove.addEventListener('click', async () => {
      if (!window.confirm(`Delete “${info.title}”? This can't be undone.`)) return;

      remove.disabled = true;

      try {
        await deleteInformation(tenantId, info);
        await afterWrite(shown);
      } catch (error) {
        remove.disabled = false;
        fail(error);
      }
    });

    return row;
  }

  add.addEventListener('click', () => {
    const shown = session;

    if (!shown) return;

    const { kind, entityId } = shown;
    let saved = false;
    const section = epistemic(null, entityId, kind.knowers);

    add.hidden = true;
    setMount(
      renderInfoForm(root, {
        ...formOptions(kind, entityId),
        extra: section.element,
        initial: kind.initial,
        onSubmit: async (draft) => {
          needsTitle(draft);

          const created = await createInformation(tenantId, entityId, withKind(draft, section));

          try {
            await kind.afterSave?.({ id: created.id, isPublic: draft.isPublic }, null);
          } catch (error) {
            throw new Error(
              `The note was saved, but its audience wasn't changed. Your draft is here so you can try again: ${saveError(error)}`,
            );
          }

          saved = true;
        },
        onClose: () => {
          setMount(null);
          add.hidden = session !== shown || !kind.canWrite;

          if (saved) void afterWrite(shown);
        },
      }),
    );
  });

  return {
    async load(entityId, partial) {
      const kind: InformationKind = { ...INFORMATION, ...partial };
      const shown = { entityId, kind };

      session = shown;
      painted = null;
      list.replaceChildren();
      list.hidden = true;
      empty.textContent = kind.empty;
      empty.hidden = true;
      setMount(null);
      say(status, '');
      add.textContent = kind.addLabel;
      add.hidden = !kind.canWrite;

      const cached = lists.peek(keyOf(entityId, kind.types));

      if (cached) paint(shown, cached);

      await reload(shown, RECENT_MS, Boolean(cached));
    },

    prefetch: (entityId, types) => lists.prefetch(keyOf(entityId, types)),
  };
}
