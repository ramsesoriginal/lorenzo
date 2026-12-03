import { expect, test } from './support/fixtures.ts';

// The bell in the header counts the unread notifications and goes to the hub, as in every app.
test('the bell in the header counts the unread notifications and goes to the hub', async ({
  world,
  as,
}) => {
  await world.gm.api.POST('/tenants/{tenant_id}/notifications', {
    params: { path: { tenant_id: world.tenantId } },
    body: {
      recipient_user_id: world.gm.userId,
      type: 'announcement',
      title: 'The harbour is open',
      body: 'Come in.',
    },
  });
  const page = await as(world.gm);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/beings/?tenant=${world.tenantId}`);
  const bell = page.getByRole('link', { name: /Notifications/ }).first();
  await expect(bell).toBeVisible();
  await expect(bell).toContainText('1');
  await expect(bell).toHaveAttribute('href', /\/notifications\/$/);
});
