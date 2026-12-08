import { LorenzoApiError, type LorenzoClient, unwrap } from '@lorenzo/api-client';

/** The longest kind the API accepts (ADR 0547). */
export const KIND_MAX = 64;

/** A kind as the API stores it: trimmed, and blank means none (ADR 0547). */
export function normalizeKind(value: string): string | null {
  const kind = value.trim();
  if (kind.length > KIND_MAX) throw new Error(`A kind is at most ${KIND_MAX} characters.`);
  return kind || null;
}

/** A confidence typed into the field: blank is unstated, otherwise a whole number 0 to 100. */
export function parseConfidence(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const number = Number(text);
  if (!Number.isInteger(number) || number < 0 || number > 100)
    throw new Error('A confidence is a whole number from 0 to 100, or blank.');
  return number;
}

/** Words for a stated confidence; the stored value stays the number (RFC 0029 BL3). */
export function confidenceWords(confidence: number | null | undefined): string {
  if (confidence === null || confidence === undefined) return 'Not stated';
  if (confidence < 34) return `Doubts it (${confidence})`;
  if (confidence < 67) return `Suspects it (${confidence})`;
  return `Sure of it (${confidence})`;
}

export type EpistemicOptions = {
  client: LorenzoClient;
  tenantId: string;
  /** The row's current kind, shown as it is written. */
  kind?: string | null;
  /** One knower whose confidence this section also edits, once the row exists. */
  knower?: {
    entityId: string;
    name: string;
    informationId: string | (() => Promise<string | null>);
  };
};

export type EpistemicSection = {
  element: HTMLDetailsElement;
  /** The kind to save: `undefined` when unchanged, so a plain save sends nothing new (Z2). */
  kind(): string | null | undefined;
};

let sectionCount = 0;

/** Kind and confidence, collapsed, placed after the text, with nothing chosen (RFC 0029 BL13).
 * Suggestions and the knower's row are read only when the section is opened (Z5, Z7). */
export function renderEpistemicSection(options: EpistemicOptions): EpistemicSection {
  const id = `epistemic-${++sectionCount}`;
  const original = options.kind ?? null;
  const details = document.createElement('details');
  details.className = 'epistemic-section';
  const summary = document.createElement('summary');
  summary.textContent = 'Kind and certainty';
  const body = document.createElement('div');
  body.className = 'stack-tight';
  details.append(summary, body);

  const kindLabel = document.createElement('label');
  kindLabel.htmlFor = `${id}-kind`;
  kindLabel.textContent = 'Kind';
  const kindInput = document.createElement('input');
  kindInput.id = `${id}-kind`;
  kindInput.className = 'text-input';
  kindInput.maxLength = KIND_MAX;
  kindInput.value = original ?? '';
  kindInput.setAttribute('list', `${id}-kinds`);
  kindInput.setAttribute('aria-describedby', `${id}-kind-hint`);
  const kinds = document.createElement('datalist');
  kinds.id = `${id}-kinds`;
  const kindHint = document.createElement('p');
  kindHint.id = `${id}-kind-hint`;
  kindHint.className = 'caption';
  kindHint.textContent =
    'Your library’s own word, such as rumour, prophecy or guess. Leave it blank for a plain note.';
  body.append(kindLabel, kindInput, kinds, kindHint);

  let loaded = false;
  details.addEventListener('toggle', async () => {
    if (!details.open || loaded) return;
    loaded = true;
    try {
      const used = await unwrap(
        await options.client.GET('/tenants/{tenant_id}/information/epistemic-kinds', {
          params: { path: { tenant_id: options.tenantId } },
        }),
      );
      kinds.replaceChildren(
        ...used.map((row) => {
          const option = document.createElement('option');
          option.value = row.kind;
          return option;
        }),
      );
    } catch {
      // Suggestions are a convenience; any word may still be typed.
    }
    if (options.knower) body.append(await renderConfidence(options, id));
  });

  return {
    element: details,
    kind() {
      const kind = normalizeKind(kindInput.value);
      return kind === original ? undefined : kind;
    },
  };
}

async function renderConfidence(options: EpistemicOptions, id: string): Promise<HTMLElement> {
  const knower = options.knower as NonNullable<EpistemicOptions['knower']>;
  const field = document.createElement('div');
  field.className = 'stack-tight';
  const informationId =
    typeof knower.informationId === 'function'
      ? await knower.informationId()
      : knower.informationId;
  if (!informationId) {
    field.textContent = `Save the information before saying how sure ${knower.name} is.`;
    return field;
  }
  const path = {
    tenant_id: options.tenantId,
    information_id: informationId,
    knower_entity_id: knower.entityId,
  };
  let current: number | null = null;
  try {
    current = (
      await unwrap(
        await options.client.GET(
          '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
          { params: { path } },
        ),
      )
    ).confidence;
  } catch (error) {
    if (error instanceof LorenzoApiError && error.status === 404) {
      field.textContent = `${knower.name} does not know this yet.`;
      return field;
    }
    field.textContent = 'How sure they are could not be read. Close and reopen to try again.';
    return field;
  }
  const label = document.createElement('label');
  label.htmlFor = `${id}-confidence`;
  label.textContent = `How sure ${knower.name} is (0 to 100)`;
  const input = document.createElement('input');
  input.id = `${id}-confidence`;
  input.className = 'text-input';
  input.type = 'number';
  input.min = '0';
  input.max = '100';
  input.step = '1';
  input.value = current === null ? '' : String(current);
  const words = document.createElement('p');
  words.className = 'caption';
  words.textContent = confidenceWords(current);
  input.addEventListener('input', () => {
    try {
      words.textContent = confidenceWords(parseConfidence(input.value));
    } catch (error) {
      words.textContent = (error as Error).message;
    }
  });
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn btn-secondary';
  save.textContent = 'Save how sure';
  const status = document.createElement('p');
  status.className = 'caption';
  status.setAttribute('role', 'status');
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const confidence = parseConfidence(input.value);
      await unwrap(
        await options.client.PUT(
          '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
          { params: { path }, body: { confidence } },
        ),
      );
      status.textContent = 'Saved.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'It could not be saved.';
    } finally {
      save.disabled = false;
    }
  });
  field.append(label, input, words, save, status);
  return field;
}
