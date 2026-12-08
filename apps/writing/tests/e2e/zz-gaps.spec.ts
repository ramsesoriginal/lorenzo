import { readFileSync } from 'node:fs';
import { type Page, test } from '@playwright/test';
import { refreshTokenFor } from './support/api.ts';
import { REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

const W = JSON.parse(readFileSync('scratch/world.json', 'utf8'));
const D = '/tmp/claude-0/s/709615695402/scratchpad/gap/';
test('gaps', async ({ browser }) => {
  test.setTimeout(240000);
  const token = await refreshTokenFor(W.subject);
  const make = async (width: number) => {
    const context = await browser.newContext({
      viewport: { width, height: 840 },
      storageState: {
        cookies: [],
        origins: [{ origin: SITE_URL, localStorage: [{ name: REFRESH_TOKEN_KEY, value: token }] }],
      },
    });
    const page: Page = await context.newPage();
    page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
    return { context, page };
  };
  for (const width of [1440, 834, 430]) {
    const { context, page } = await make(width);
    const shot = (n: string) => page.screenshot({ path: D + `B-${n}-${width}.png` });
    await page.goto(`/?tenant=${W.tenant}&entry=${W.edition}`);
    await page.locator('.work-body h1, .work-title').first().waitFor();
    await page.waitForTimeout(1200);
    await shot('root');
    if (width === 1440) {
      await page.keyboard.press('Control+\\');
      await page.waitForTimeout(400);
      await shot('root-closed');
      await page.goto(`/?tenant=${W.tenant}&entry=${W.chapters.Taren}`);
      await page.locator('.ls-block').first().waitFor();
      await page.waitForTimeout(800);
      await page.keyboard.press('Control+\\');
      await page.waitForTimeout(400);
      await shot('chapter-closed');
      await page.keyboard.press('Control+\\');
      await page.waitForTimeout(400);
      const row = page.locator('.rail-row').first();
      await row.hover();
      await row.locator('.more').click();
      await page.waitForTimeout(300);
      await shot('rootmenu');
      await page.keyboard.press('Escape');
      await page.goto(`/?tenant=${W.tenant}&entry=${W.edition}`);
      await page.locator('[data-gap]').last().waitFor();
      await page.waitForTimeout(800);
      await page.locator('[data-gap]').last().click();
      await page.waitForTimeout(300);
      await shot('addmenu');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'More for this work', exact: true }).click();
      await page.waitForTimeout(300);
      await shot('more');
      await page.keyboard.press('Escape');
    }
    await page.goto(`/?tenant=${W.tenant}&entry=${W.edition}&view=outline`);
    await page.locator('.work-body h1').first().waitFor();
    await page.waitForTimeout(1200);
    await shot('settings');
    await page.screenshot({ path: D + `B-settings-full-${width}.png`, fullPage: true });
    await context.close();
  }
});
