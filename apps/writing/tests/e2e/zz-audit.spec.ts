import { readFileSync } from 'node:fs';
import { type Page, test } from '@playwright/test';
import { refreshTokenFor } from './support/api.ts';
import { REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

const W = JSON.parse(readFileSync('scratch/world.json', 'utf8'));
const D = '/tmp/claude-0/s/709615695402/scratchpad/cmp/';
test('audit', async ({ browser }) => {
  test.setTimeout(180000);
  const token = await refreshTokenFor(W.subject);
  const make = async (width: number) => {
    const context = await browser.newContext({
      viewport: { width, height: 1000 - 160 },
      storageState: {
        cookies: [],
        origins: [{ origin: SITE_URL, localStorage: [{ name: REFRESH_TOKEN_KEY, value: token }] }],
      },
    });
    const page: Page = await context.newPage();
    page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
    return { context, page };
  };
  const { context, page } = await make(1440);
  const shot = (n: string) => page.screenshot({ path: D + `B-${n}.png` });
  await page.goto(`/?tenant=${W.tenant}`);
  await page.locator('.shelf-row').first().waitFor();
  await page.waitForTimeout(500);
  await shot('home-first');
  await page.goto(`/?tenant=${W.tenant}&entry=${W.chapters.Taren}`);
  await page.locator('.ls-block').first().waitFor();
  await page.waitForTimeout(800);
  await page.locator('.ls-block').nth(3).hover();
  await page.waitForTimeout(200);
  await shot('write-hover');
  await page.locator('.ls-fnref a').first().click();
  await page.waitForTimeout(200);
  await shot('note');
  await page.locator('.ls-block').nth(1).click();
  await page.waitForTimeout(200);
  await page.keyboard.press('Shift+F10');
  await page.waitForTimeout(400);
  await shot('blockmenu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More for this work', exact: true }).click();
  await page.waitForTimeout(300);
  await shot('more');
  await page.keyboard.press('Escape');
  const row = page.locator('.rail-row').nth(2);
  await row.hover();
  await row.locator('.more').click();
  await page.waitForTimeout(300);
  await shot('rowmenu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await page.locator('.work-body article').waitFor();
  await page.waitForTimeout(800);
  await shot('read');
  await page.locator('.work-body article a.ls-entity').nth(1).click();
  await page.waitForTimeout(700);
  {
    const b = await page.locator('.entry-preview').boundingBox();
    await page.screenshot({
      path: D + 'B-card.png',
      clip: {
        x: (b?.x ?? 0) - 200,
        y: (b?.y ?? 0) - 60,
        width: 600,
        height: (b?.height ?? 100) + 100,
      },
    });
  }
  await page.goto(`/?tenant=${W.tenant}`);
  await page.locator('.shelf-row').first().waitFor();
  await page.waitForTimeout(500);
  await shot('home');
  await context.close();
  const phone = await make(430);
  await phone.page.goto(`/?tenant=${W.tenant}&entry=${W.chapters.Taren}`);
  await phone.page.locator('.ls-block').first().waitFor();
  await phone.page.waitForTimeout(800);
  await phone.page.screenshot({ path: D + 'B-write-430.png' });
  await phone.context.close();
});
