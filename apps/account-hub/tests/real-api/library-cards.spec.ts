import { expect, test } from '@playwright/test';
import { apiAs, ok } from '../../../inventory-web/tests/e2e/support/api';
import { signIn } from './support';

// ADR 0535: a library's card says how many people, campaigns and repositories it has, from the
// list itself and not one read per card.
test('a library card counts its people, campaigns and repositories', async ({ page, context }) => {
  const subject = `hub-cards-${crypto.randomUUID()}`;
  const api = await apiAs(subject, ['tenant_creator']);
  await ok(api.GET('/me'));
  const named = `Counted ${crypto.randomUUID()}`;
  const counted = await ok(api.POST('/tenants', { body: { name: named } }));
  await ok(api.POST('/tenants', { body: { name: `Empty ${crypto.randomUUID()}` } }));
  await ok(
    api.POST('/tenants/{tenant_id}/campaigns', {
      params: { path: { tenant_id: counted.id } },
      body: {
        name: 'One',
        slug: 'one',
        description: '',
        game_system: 'test',
        secret: false,
      },
    }),
  );
  await signIn(page, context, subject);
  await page.goto('/tenants');

  const card = page.locator('[data-card]', { hasText: named });

  await expect(card.locator('[data-counts]')).toHaveText('1 person · 1 campaign · 0 repositories');
  await expect(card.getByText('Updates waiting')).toBeHidden();
});
