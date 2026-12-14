// A newspaper piece takes a slot on the page (ADR 0544): Lead, Column, Box or Full width. Write
// shows it in a chip under a piece's title, beside its byline, which opens the slot menu; the
// Newspaper look sets the pieces on its grid in Read and print by it. Only a part placed directly
// in an Edition is a piece.
import { type MenuItem, openMenu } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { outlineOf } from './composition';
import { BRANDING_CSS_URL } from './config';
import { el } from './entry-dialog';
import { SLOTS, type Slot, slotLabel, slotOf, slotWords } from './slot-words';

const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;

/** Whether a part is a piece of an issue: placed directly in an Edition, its parent last in its
 * path. */
export const isPiece = (path: readonly { kind: string }[]) => path.at(-1)?.kind === 'edition';

/** Set the slot of `id`, read first for its version; answers the slot it now has. */
export async function setSlot(tenant: string, id: string, slot: Slot): Promise<Slot> {
  const current = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
      params: { path: { tenant_id: tenant, id } },
    }),
  );
  const saved = await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/slot', {
      params: { path: { tenant_id: tenant, id }, header: { 'if-match': current.version } },
      body: { slot },
    }),
  );
  return slotOf(saved.slot);
}

/** The chip under a piece's title: "On the page: Lead". It opens the slot menu; a change is a
 * structural change, with a toast and Undo. */
export function slotChip(options: {
  tenant: string;
  part: string;
  /** The Edition the piece is placed in, whose look says whether the slot shows. */
  edition: string;
  slot: string | null | undefined;
  done(title: string, undo: () => Promise<void>): void;
  failed(text: string): void;
}) {
  const { tenant, part, edition } = options;
  const chip = el('button', '', 'slot-chip');
  chip.type = 'button';
  chip.setAttribute('aria-haspopup', 'menu');
  let now: Slot = 'column';
  const show = (slot: Slot) => {
    now = slot;
    chip.textContent = slotWords(slot);
    chip.dataset.slot = slot;
  };
  show(slotOf(options.slot));

  const change = async (next: Slot) => {
    const before = now;
    if (next === before) return;
    try {
      show(await setSlot(tenant, part, next));
      options.done(`On the page: ${slotLabel(next)}`, async () =>
        show(await setSlot(tenant, part, before)),
      );
    } catch (error) {
      options.failed(error instanceof Error ? error.message : 'The slot could not be changed.');
    }
  };

  chip.addEventListener('click', async () => {
    const look = await outlineOf(tenant, edition)
      .then((work) => work.look)
      .catch(() => 'newspaper');
    const items: MenuItem[] = [
      { heading: 'On the page (pieces flow in outline order)' },
      ...SLOTS.map(({ value, label, line }) => ({
        label: `${label}: ${line}`,
        checked: value === now,
        run: () => void change(value),
      })),
    ];
    // A slot matters only in the Newspaper look; another look sets the pieces one after another.
    if (look !== 'newspaper')
      items.push({ separator: true }, { heading: 'Slots show in the Newspaper look.' });
    openMenu(chip, items, { label: 'On the page', sprite: SPRITE });
  });
  return chip;
}
