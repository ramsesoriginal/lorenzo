// An entity's information, read and written (ADR 0101, 0109): its descriptions, notes, and the
// rest. The calls take the app's client, and the one that writes a new piece the viewer's languages,
// so each app keeps its own token and base URL; `informationApi` binds them.
import {
  type components,
  fetchAllPages,
  type LorenzoClient,
  MAX_PAGE_SIZE,
  unwrap,
} from '@lorenzo/api-client';
import { type BundleFields, saveInformationBundle } from '@lorenzo/information-editor';
import { errorMessage } from './internal/errorMessage';

export type Information = components['schemas']['InformationOut'];
type Payload = Information['payloads'][number];
export type TextPayload = Extract<Payload, { kind: 'description' }>;

/** What a form edits: the information's title, type and visibility, and its text. */
export type InformationDraft = {
  title: string;
  type: string;
  isPublic: boolean;
  content: string;
  /** The kind to save (ADR 0547): `undefined` leaves it, `null` clears it; a blank one is never sent. */
  epistemicKind?: string | null;
} & Partial<BundleFields>;

/** If-Match for a row read from a response body: its JSON `updated_at` (ADR 0108). */
const ifMatch = (row: { updated_at: string }) => ({ 'if-match': `W/"${row.updated_at}"` });

/** The first text payload, the one an editor changes; ADR 0101 has no route to add another. */
export const textOf = (info: Information): TextPayload | undefined =>
  info.payloads.find((p): p is TextPayload => p.kind === 'description');

/** Every piece of the entity's information the viewer may see, in order, of `types` if given (ADR 0109). */
export async function listInformation(
  client: LorenzoClient,
  tenantId: string,
  entityId: string,
  types?: string[],
): Promise<Information[]> {
  return fetchAllPages(async (page) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: {
          path: { tenant_id: tenantId, entity_id: entityId },
          query: { page, size: MAX_PAGE_SIZE, type: types },
        },
      }),
    ),
  );
}

/** The entity's description, the one of type `description`, if the viewer may see it. */
export async function getDescription(
  client: LorenzoClient,
  tenantId: string,
  entityId: string,
): Promise<Information | null> {
  const [description] = await unwrap(
    await client.GET('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: {
        path: { tenant_id: tenantId, entity_id: entityId },
        query: { type: ['description'], size: 1 },
      },
    }),
  ).then((page) => page.items);
  return description ?? null;
}

/** A new piece of information with one text payload, in the viewer's first language. */
export async function createInformation(
  client: LorenzoClient,
  locales: () => Promise<string[]>,
  tenantId: string,
  entityId: string,
  draft: InformationDraft,
): Promise<Information> {
  const [locale = 'en-US'] = await locales();
  if (draft.payloads && draft.receipt)
    return saveInformationBundle({
      client,
      tenantId,
      entityId,
      locale,
      draft: { ...draft, payloads: draft.payloads, receipt: draft.receipt },
    });
  return unwrap(
    await client.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: tenantId, entity_id: entityId } },
      body: {
        title: draft.title,
        type: draft.type,
        is_public: draft.isPublic,
        content: draft.content,
        locale,
        ...(draft.epistemicKind ? { epistemic_kind: draft.epistemicKind } : {}),
      },
    }),
  );
}

/**
 * Saves what changed: the text on its payload, then the title, type and visibility on the
 * information, each with If-Match. Two writes at most; if the second fails, the error says
 * the first went through.
 */
export async function updateInformation(
  client: LorenzoClient,
  tenantId: string,
  info: Information,
  draft: InformationDraft,
): Promise<void> {
  if (draft.payloads && draft.receipt) {
    await saveInformationBundle({
      client,
      tenantId,
      original: info,
      draft: { ...draft, payloads: draft.payloads, receipt: draft.receipt },
    });
    return;
  }
  const text = textOf(info);
  const textChanged = draft.content !== (text?.content ?? '');
  if (textChanged && !text) throw new Error('This information has no text to change.');
  if (text && textChanged) {
    await unwrap(
      await client.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
        params: { path: { tenant_id: tenantId, payload_id: text.id }, header: ifMatch(text) },
        body: { content: draft.content },
      }),
    );
  }
  const body = {
    ...(draft.title !== info.title && { title: draft.title }),
    ...(draft.type !== info.type && { type: draft.type }),
    ...(draft.isPublic !== info.is_public && { is_public: draft.isPublic }),
    ...(draft.epistemicKind !== undefined &&
      draft.epistemicKind !== (info.epistemic_kind ?? null) && {
        epistemic_kind: draft.epistemicKind,
      }),
  };
  if (Object.keys(body).length === 0) return;
  try {
    await unwrap(
      await client.PATCH('/tenants/{tenant_id}/information/{information_id}', {
        params: { path: { tenant_id: tenantId, information_id: info.id }, header: ifMatch(info) },
        body,
      }),
    );
  } catch (e) {
    if (!textChanged) throw e;
    const reason = errorMessage(e);
    throw new Error(`The text was saved, but the rest wasn't: ${reason}`);
  }
}

/** Deletes a piece of information and its payloads, unless someone changed it since it was read. */
export async function deleteInformation(
  client: LorenzoClient,
  tenantId: string,
  info: Information,
): Promise<void> {
  await unwrap(
    await client.DELETE('/tenants/{tenant_id}/information/{information_id}', {
      params: { path: { tenant_id: tenantId, information_id: info.id }, header: ifMatch(info) },
    }),
  );
}

/** Lets a character or group read a restricted piece of information (ADR 0038); idempotent. */
export async function addKnower(
  client: LorenzoClient,
  tenantId: string,
  informationId: string,
  knowerEntityId: string,
): Promise<void> {
  await unwrap(
    await client.PUT(
      '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
      {
        params: {
          path: {
            tenant_id: tenantId,
            information_id: informationId,
            knower_entity_id: knowerEntityId,
          },
        },
      },
    ),
  );
}

/**
 * What a description editor starts with: the description the item has, or a new one titled
 * with the item's name (ADR 0112). The title is the item's displayed name too (ADR 0019).
 */
export function descriptionDraft(info: Information | null, name: string): InformationDraft {
  if (!info) return { title: name, type: 'description', isPublic: true, content: '' };
  const content = textOf(info)?.content ?? '';
  return { title: info.title, type: 'description', isPublic: info.is_public, content };
}

/**
 * Saves a description draft: a change to the one there is, or a new one if it says anything:
 * some text, or a display title other than the name (an empty one shows the name, ADR 0067).
 */
export async function saveDescription(
  client: LorenzoClient,
  locales: () => Promise<string[]>,
  tenantId: string,
  entityId: string,
  info: Information | null,
  draft: InformationDraft,
  name: string,
): Promise<void> {
  if (info) return updateInformation(client, tenantId, info, draft);
  const titled = draft.title !== '' && draft.title !== name;
  if (
    draft.content.trim() ||
    titled ||
    draft.payloads?.some((p) => p.kind !== 'description' || p.content.trim())
  )
    await createInformation(client, locales, tenantId, entityId, draft);
}

/** The calls bound to an app's client and languages, as the app imports them. */
export function informationApi(client: LorenzoClient, locales: () => Promise<string[]>) {
  return {
    listInformation: (tenantId: string, entityId: string, types?: string[]) =>
      listInformation(client, tenantId, entityId, types),
    getDescription: (tenantId: string, entityId: string) =>
      getDescription(client, tenantId, entityId),
    createInformation: (tenantId: string, entityId: string, draft: InformationDraft) =>
      createInformation(client, locales, tenantId, entityId, draft),
    updateInformation: (tenantId: string, info: Information, draft: InformationDraft) =>
      updateInformation(client, tenantId, info, draft),
    deleteInformation: (tenantId: string, info: Information) =>
      deleteInformation(client, tenantId, info),
    addKnower: (tenantId: string, informationId: string, knowerEntityId: string) =>
      addKnower(client, tenantId, informationId, knowerEntityId),
    saveDescription: (
      tenantId: string,
      entityId: string,
      info: Information | null,
      draft: InformationDraft,
      name: string,
    ) => saveDescription(client, locales, tenantId, entityId, info, draft, name),
  };
}
