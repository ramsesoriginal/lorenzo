import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ok } from './support/api.ts';
import { expect, test } from './support/fixtures.ts';

// RFC 0029 BL13 (ADR 0547/0548): a note's form has "Kind and certainty" after the text, collapsed,
// nothing chosen; a kind set there is saved and shown again; an untouched section sends no kind.

const url = (world: { tenantId: string }, id: string) =>
  `/being/?tenant=${world.tenantId}&id=${id}`;

/** Every information write's JSON body the page sends, kept in order. */
function writes(page: Page) {
  const bodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (!['POST', 'PATCH'].includes(request.method())) return;
    if (!/\/information(\/[^/]+)?$/.test(new URL(request.url()).pathname)) return;
    bodies.push(request.postDataJSON() ?? {});
  });
  return bodies;
}

test('the kind section sits collapsed after the text, saves a kind and shows it again', async ({
  world,
  as,
}) => {
  const target = world.pia.character.entity_id;
  await world.note(target, 'Rumour', 'The bridge is out.');
  const page = await as(world.gm);
  await page.goto(url(world, target));

  const row = page.locator('[data-being-notes] ul > li', { hasText: 'Rumour' });
  await row.getByRole('button', { name: 'Edit' }).click();
  const form = page.locator('[data-being-notes] form');
  const section = form.locator('details.epistemic-section');

  await expect(section).toHaveCount(1);
  await expect(section).not.toHaveAttribute('open', '');
  // After the note's text in the form's order.
  const after = await form.evaluate((el) => {
    const text = el.querySelector('textarea');
    const details = el.querySelector('details.epistemic-section');
    return !!text && !!details && !!(text.compareDocumentPosition(details) & 4);
  });
  expect(after).toBe(true);
  await expect(section.getByRole('button', { name: 'Save how sure' })).toHaveCount(0);

  await section.locator('summary').click();
  await section.getByLabel('Kind').fill('rumour');
  const axe = await new AxeBuilder({ page }).include('[data-being-notes] form').analyze();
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
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);

  const page1 = await ok(
    world.gm.api.GET('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: world.tenantId, entity_id: target }, query: { type: ['note'] } },
    }),
  );
  expect(page1.items.find((info) => info.title === 'Rumour')?.epistemic_kind).toBe('rumour');

  await row.getByRole('button', { name: 'Edit' }).click();
  const again = page.locator('[data-being-notes] form details.epistemic-section');
  await again.locator('summary').click();
  await expect(again.getByLabel('Kind')).toHaveValue('rumour');
});

test('an untouched kind section sends no kind, adding or editing', async ({ world, as }) => {
  const target = world.pia.character.entity_id;
  const page = await as(world.gm);
  const bodies = writes(page);
  await page.goto(url(world, target));

  await page.getByRole('button', { name: 'Add a note' }).click();
  const add = page.locator('[data-add-mount] form');
  await expect(add.locator('details.epistemic-section')).not.toHaveAttribute('open', '');
  await add.getByLabel('Label').fill('Plain');
  await add.getByLabel('Note', { exact: true }).fill('Nothing special.');
  await add.getByRole('button', { name: 'Save' }).click();
  const row = page.locator('[data-being-notes] ul > li', { hasText: 'Plain' });
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Edit' }).click();
  const form = page.locator('[data-being-notes] form');
  await form.getByLabel('Label').fill('Plainer');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('[data-being-notes] ul > li', { hasText: 'Plainer' })).toBeVisible();

  expect(bodies.length).toBeGreaterThan(0);
  for (const body of bodies) expect(body).not.toHaveProperty('epistemic_kind');
});
