import AxeBuilder from '@axe-core/playwright';
import { ok } from './support/api.ts';
import { expect, test } from './support/fixtures.ts';

// ADR 0548, addendum of 2026-12-11: where a player reads a GM's note their character knows, its
// "Kind and certainty" shows the kind as text and lets them say how sure that character is; a note
// their character does not know offers no confidence.

const url = (world: { tenantId: string }, id: string) =>
  `/being/?tenant=${world.tenantId}&id=${id}`;

test('a player says how sure their character is of a note they read, and sees it again', async ({
  world,
  as,
}) => {
  const target = await world.npc('Goblin Chief');
  // A GM's rumour, told to the player's character; the player cannot edit it.
  const told = await ok(
    world.gm.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: world.tenantId, entity_id: target.entity_id } },
      body: {
        title: 'Rumour',
        type: 'note',
        is_public: false,
        content: 'The bridge is out.',
        locale: 'en',
        epistemic_kind: 'rumour',
      },
    }),
  );
  await ok(
    world.gm.api.PUT(
      '/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}',
      {
        params: {
          path: {
            tenant_id: world.tenantId,
            information_id: told.id,
            knower_entity_id: world.pia.character.entity_id,
          },
        },
        body: {},
      },
    ),
  );
  const name = world.pia.character.name;
  const page = await as(world.pia);
  await page.goto(url(world, target.entity_id));

  const row = page.locator('[data-being-notes] ul > li', { hasText: 'Rumour' });
  const section = row.locator('details.epistemic-section');
  await expect(section).toHaveCount(1);
  await expect(section).not.toHaveAttribute('open', '');
  // The player cannot edit it: the kind is text, not a field.
  await expect(row.getByRole('button', { name: 'Edit' })).toHaveCount(0);

  await section.locator('summary').click();
  await expect(section.getByText('Kind: rumour')).toBeVisible();
  await expect(section.getByLabel('Kind', { exact: true })).toHaveCount(0);
  const field = section.getByLabel(`How sure ${name} is`);
  await expect(field).toBeVisible();

  const axe = await new AxeBuilder({ page })
    .include('[data-being-notes] details.epistemic-section')
    .analyze();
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

  await field.fill('30');
  await section.getByRole('button', { name: 'Save how sure' }).click();
  await expect(section.getByText('Saved.')).toBeVisible();

  await page.reload();
  const again = page
    .locator('[data-being-notes] ul > li', { hasText: 'Rumour' })
    .locator('details.epistemic-section');
  await again.locator('summary').click();
  await expect(again.getByLabel(`How sure ${name} is`)).toHaveValue('30');
});

test("a note the player's character does not know offers no confidence", async ({ world, as }) => {
  const target = await world.npc('Goblin Chief');
  await world.note(target.entity_id, 'Common talk', 'Everyone knows this.', true);
  const page = await as(world.pia);
  await page.goto(url(world, target.entity_id));

  const section = page
    .locator('[data-being-notes] ul > li', { hasText: 'Common talk' })
    .locator('details.epistemic-section');
  await section.locator('summary').click();
  await expect(section.getByText('No kind given.')).toBeVisible();
  // The knower row is read when it is opened; nothing is offered once that has answered.
  await page.waitForLoadState('networkidle');
  await expect(section.getByRole('spinbutton')).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Save how sure' })).toHaveCount(0);
});
