import { LorenzoApiError, type LorenzoClient, unwrap } from '@lorenzo/api-client';
import { renderLinks } from './links';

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
  /** Where a note is read: the kind is shown as text and only a confidence can change. */
  readOnly?: boolean;
  /**
   * The characters the reader plays (ADR 0548, addendum of 2026-12-11). Each one that already
   * knows the note gets its confidence offered; one that does not is left out, and none is added.
   */
  knowers?: { entityId: string; name: string }[];
  /** The note, once it exists; a confidence can only be said about a saved note. */
  informationId?: string | (() => Promise<string | null>);
  /** The note's entry: its other notes are offered first when choosing a linked note. */
  entityId?: string;
};

export type EpistemicSection = {
  element: HTMLDetailsElement;
  /** The kind to save: `undefined` when unchanged (or read-only), so a plain save sends nothing (Z2). */
  kind(): string | null | undefined;
};

let sectionCount = 0;

/** Kind and confidence, collapsed, placed after the text, with nothing chosen (RFC 0029 BL13).
 * Suggestions and the knowers' rows are read only when the section is opened (Z5, Z7). */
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

  let kindInput: HTMLInputElement | null = null;
  const kinds = document.createElement('datalist');
  if (options.readOnly) {
    const shown = document.createElement('p');
    shown.textContent = original ? `Kind: ${original}` : 'No kind given.';
    body.append(shown);
  } else {
    const kindLabel = document.createElement('label');
    kindLabel.htmlFor = `${id}-kind`;
    kindLabel.textContent = 'Kind';
    kindInput = document.createElement('input');
    kindInput.id = `${id}-kind`;
    kindInput.className = 'text-input';
    kindInput.maxLength = KIND_MAX;
    kindInput.value = original ?? '';
    kindInput.setAttribute('list', `${id}-kinds`);
    kindInput.setAttribute('aria-describedby', `${id}-kind-hint`);
    kinds.id = `${id}-kinds`;
    const kindHint = document.createElement('p');
    kindHint.id = `${id}-kind-hint`;
    kindHint.className = 'caption';
    kindHint.textContent =
      'Your library’s own word, such as rumour, prophecy or guess. Leave it blank for a plain note.';
    body.append(kindLabel, kindInput, kinds, kindHint);
  }

  let loaded = false;
  details.addEventListener('toggle', async () => {
    if (!details.open || loaded) return;
    loaded = true;
    const suggestions = options.readOnly ? Promise.resolve() : loadSuggestions(options, kinds);
    let resolving: Promise<string | null> | null = null;
    const informationId = () =>
      (resolving ??= Promise.resolve(
        typeof options.informationId === 'function'
          ? options.informationId()
          : (options.informationId ?? null),
      ));
    const resolved = { ...options, informationId };
    const links = options.informationId
      ? informationId().then((note) =>
          note
            ? renderLinks({
                client: options.client,
                tenantId: options.tenantId,
                informationId: note,
                ...(options.entityId ? { entityId: options.entityId } : {}),
                ...(options.readOnly ? { readOnly: true } : {}),
              })
            : null,
        )
      : Promise.resolve(null);
    const [, confidence, linked] = await Promise.all([
      suggestions,
      renderConfidence(resolved, id),
      links,
    ]);
    if (confidence) body.append(confidence);
    if (linked) body.append(linked);
  });

  return {
    element: details,
    kind() {
      if (!kindInput) return undefined;
      const kind = normalizeKind(kindInput.value);
      return kind === original ? undefined : kind;
    },
  };
}

async function loadSuggestions(options: EpistemicOptions, kinds: HTMLDataListElement) {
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
}

type Known = { entityId: string; name: string; confidence: number | null };

/** The confidence of the reader's characters that know the note: nothing when none does, that
 * character straight away when one does, and a choice first when several do. */
async function renderConfidence(
  options: EpistemicOptions,
  id: string,
): Promise<HTMLElement | null> {
  const knowers = options.knowers ?? [];
  if (knowers.length === 0 || !options.informationId) return null;
  const informationId =
    typeof options.informationId === 'function'
      ? await options.informationId()
      : options.informationId;
  if (!informationId) return null;
  const pathOf = (knower: string) => ({
    tenant_id: options.tenantId,
    information_id: informationId,
    knower_entity_id: knower,
  });

  let failed = false;
  const rows = await Promise.all(
    knowers.map(async (knower): Promise<Known | null> => {
      try {
        const row = await unwrap(
          await options.client.GET(
            '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
            { params: { path: pathOf(knower.entityId) } },
          ),
        );
        return { ...knower, confidence: row.confidence ?? null };
      } catch (error) {
        if (!(error instanceof LorenzoApiError && error.status === 404)) failed = true;
        return null;
      }
    }),
  );
  const known = rows.filter((row): row is Known => row !== null);
  const field = document.createElement('div');
  field.className = 'stack-tight';
  if (known.length === 0) {
    if (!failed) return null;
    field.textContent =
      'How sure your character is could not be read. Close and reopen to try again.';
    return field;
  }

  let chosen = known[0] as Known;
  const label = document.createElement('label');
  label.htmlFor = `${id}-confidence`;
  const input = document.createElement('input');
  input.id = `${id}-confidence`;
  input.className = 'text-input';
  input.type = 'number';
  input.min = '0';
  input.max = '100';
  input.step = '1';
  const words = document.createElement('p');
  words.className = 'caption';
  const status = document.createElement('p');
  status.className = 'caption';
  status.setAttribute('role', 'status');
  const show = () => {
    label.textContent = `How sure ${chosen.name} is (0 to 100)`;
    input.value = chosen.confidence === null ? '' : String(chosen.confidence);
    words.textContent = confidenceWords(chosen.confidence);
    status.textContent = '';
  };

  if (known.length > 1) {
    const pickLabel = document.createElement('label');
    pickLabel.htmlFor = `${id}-knower`;
    pickLabel.textContent = 'As which character';
    const pick = document.createElement('select');
    pick.id = `${id}-knower`;
    pick.className = 'text-input';
    for (const row of known) {
      const option = document.createElement('option');
      option.value = row.entityId;
      option.textContent = row.name;
      pick.append(option);
    }
    pick.addEventListener('change', () => {
      chosen = known.find((row) => row.entityId === pick.value) ?? chosen;
      show();
    });
    field.append(pickLabel, pick);
  }
  show();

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
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      const confidence = parseConfidence(input.value);
      const target = chosen;
      await unwrap(
        await options.client.PUT(
          '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
          { params: { path: pathOf(target.entityId) }, body: { confidence } },
        ),
      );
      target.confidence = confidence;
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
