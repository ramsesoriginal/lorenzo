import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ok } from './support/api.ts';
import { expect, test } from './support/fixtures.ts';
import { packed } from './support/scenes.ts';
import type { World } from './support/world.ts';

// ADR 0548, addendum of 2026-12-11: where a player reads a GM's note, the "Kind and certainty"
// section shows its kind and lets the player say how sure their character is, but only for a
// character that already knows the note.

const notes = (page: Page) => page.getByRole('region', { name: 'Notes' });
const note = (page: Page, text: string) =>
  notes(page).getByRole('listitem').filter({ hasText: text });

/** A GM's note on `entityId`; `knower` is told it, as a GM does. */
async function gmNote(
  world: World,
  entityId: string,
  text: string,
  options: { isPublic: boolean; knower?: string; kind?: string },
) {
  const made = await ok(
    world.gm.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: world.tenantId, entity_id: entityId } },
      body: {
        title: 'Note',
        type: 'note',
        is_public: options.isPublic,
        content: text,
        locale: 'en',
        ...(options.kind ? { epistemic_kind: options.kind } : {}),
      },
    }),
  );
  if (options.knower)
    await ok(
      world.gm.api.PUT(
        '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
        {
          params: {
            path: {
              tenant_id: world.tenantId,
              information_id: made.id,
              knower_entity_id: options.knower,
            },
          },
        },
      ),
    );
}

test("a player sets their character's confidence where they read a GM's note", async ({
  world,
  as,
}) => {
  const { spellbook } = await packed(world, world.pia);
  const ashfang = world.pia.character;
  await gmNote(world, spellbook, 'The binding is cursed.', {
    isPublic: false,
    knower: ashfang.entity_id,
    kind: 'rumour',
  });
  await gmNote(world, spellbook, 'Everyone has heard of it.', { isPublic: true });

  const pia = await as(world.pia);
  await pia.goto(`/item/?tenant=${world.tenantId}&id=${spellbook}`);

  const known = note(pia, 'The binding is cursed.');
  await expect(known).toBeVisible();
  const summary = known.getByText('Kind and certainty');
  await expect(known.locator('details.epistemic-section')).not.toHaveAttribute('open');
  await summary.click();
  await expect(known.getByText('Kind: rumour')).toBeVisible();
  const sure = known.getByLabel(`How sure ${ashfang.name} is (0 to 100)`);
  await expect(sure).toBeVisible();

  const axe = await new AxeBuilder({ page: pia })
    .include('section, [role="region"]')
    .disableRules(['region'])
    .analyze();
  // Known and outside this app: lorenzoscript-editor's "1." button is named "Numbered list".
  const serious = axe.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .filter(
      (v) =>
        !(
          v.id === 'label-content-name-mismatch' &&
          v.nodes.every((n) => n.target.join(' ').includes('Numbered list'))
        ),
    );
  expect(serious).toEqual([]);

  await sure.fill('80');
  await known.getByRole('button', { name: 'Save how sure' }).click();
  await expect(known.getByText('Saved.')).toBeVisible();

  await pia.reload();
  const again = note(pia, 'The binding is cursed.');
  await again.getByText('Kind and certainty').click();
  await expect(again.getByLabel(`How sure ${ashfang.name} is (0 to 100)`)).toHaveValue('80');

  // A note Ashfang doesn't know: the section opens, but offers no confidence.
  const unknown = note(pia, 'Everyone has heard of it.');
  await unknown.getByText('Kind and certainty').click();
  await expect(unknown.getByText('No kind given.')).toBeVisible();
  await expect(unknown.getByLabel(/How sure/)).toHaveCount(0);
});
