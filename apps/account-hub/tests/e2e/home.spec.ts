import { expect, test } from '@playwright/test';

// A deliberately minimal first slice: proves the page renders and the
// Authgear-aware script runs, without requiring a real Authgear session
// (that needs the manual client registration ADR 0071 calls out). Other
// flows have their own specs in this folder.
test('home page loads and reaches a settled auth state', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Lorenzo/);
  await expect(page.getByRole('link', { name: 'Lorenzo' }).first()).toBeVisible();

  // Either state is a valid outcome depending on whether PUBLIC_AUTHGEAR_*
  // is configured for this run - the point is the loading state resolves,
  // not which branch it resolves to.
  await expect(page.locator('#account-loading')).toBeHidden();
});

// The raw account page is kept for debugging and reached from the palette (ADR 0528).
test('the palette offers the debug page of the raw account data', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Search or run a command' });
  await palette.getByLabel('Search').fill('debug');
  await palette.getByRole('option', { name: /Debug: the raw account data/ }).click();
  await expect(page).toHaveURL(/\/debug\/me\/?$/);
});
