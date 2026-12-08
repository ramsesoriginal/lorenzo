import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { refreshTokenFor } from './support/api.ts';
import { REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

const W = JSON.parse(readFileSync('scratch/world.json', 'utf8'));
test('debug', async ({ browser }) => {
  const token = await refreshTokenFor(W.subject);
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [{ origin: SITE_URL, localStorage: [{ name: REFRESH_TOKEN_KEY, value: token }] }],
    },
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      console.log('console', m.text().slice(0, 300));
  });
  await page.goto(`/?tenant=${W.tenant}&entry=${W.edition}`);
  await page.getByRole('button', { name: 'Block options' }).first().waitFor();
  await page.waitForTimeout(500);
  console.log('crumb', await page.locator('.work-crumb').evaluate((e) => e.outerHTML));
  await page.locator('.work-crumb').click();
  await page.waitForTimeout(1500);
  console.log('dialogs', await page.locator('dialog').evaluateAll((d) => d.map((x) => x.outerHTML.slice(0, 300))));
});
