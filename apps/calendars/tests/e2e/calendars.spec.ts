import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { apiAs, ok, refreshTokenFor } from './support/api.ts';
import { AUTHGEAR_URL, REFRESH_TOKEN_KEY, SITE_URL, SUBJECT_COOKIE } from './support/env.ts';
import { buildWorld } from './support/world.ts';

/** Chooses what to write on the day on show, from the panel's "Add to this day" menu. */
async function addToDay(page: Page, item: string) {
  await page.getByRole('button', { name: 'Add to this day', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/** The chip of a month or festival in the strip above the grid. */
const segmentChip = (page: Page, name: string) =>
  page.locator('.seg-chip').filter({ has: page.getByText(name, { exact: true }) });

/** The cell of one day: its button, which names the date, and what is written beneath it. */
const dayCell = (page: Page, name: string) =>
  page.locator('.day').filter({ has: page.getByRole('button', { name, exact: true }) });

async function signedIn(browser: Browser, subject: string): Promise<Page> {
  const token = await refreshTokenFor(subject);
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [{ origin: SITE_URL, localStorage: [{ name: REFRESH_TOKEN_KEY, value: token }] }],
    },
  });
  return context.newPage();
}
/** Chooses a theme in the Appearance dialog of the account menu, as the web shell has it. */
async function chooseTheme(page: Page, choice: 'System' | 'Light' | 'Dark') {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Appearance…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await dialog
    .getByRole('radiogroup', { name: 'Theme' })
    .getByRole('radio', { name: choice })
    .click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
}

test('the header offers the skip link, the page links and the account once signed in', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/?tenant=${world.tenantId}`);
  await expect(page.getByRole('heading', { name: 'Calendars', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeAttached();
  const pages = page.getByRole('navigation', { name: 'Pages' });
  await expect(pages.getByRole('link', { name: 'Calendar', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(pages.getByRole('link', { name: 'Events' })).toBeVisible();
  // The account is one button that opens its menu, which has the way out.
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeVisible();
  // One library needs no switcher; with two it is in the header and switching reopens the list.
  await expect(page.getByRole('combobox', { name: 'Library or repository' })).toBeHidden();
  await ok(world.api.POST('/tenants', { body: { name: 'Second library' } }));
  await page.reload();
  const switcher = page.getByRole('combobox', { name: 'Library or repository' });
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('option')).toHaveCount(2);
  await switcher.selectOption({ label: 'Second library' });
  await expect(page).toHaveURL(/\/\?tenant=/);
  await expect(switcher.locator('option:checked')).toHaveText('Second library');
  await page.context().close();
});
test('Home draws the calendars as cards, offers New calendar to writers only, and Continue after one was opened', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?tenant=${world.tenantId}`);
  await expect(
    page.getByRole('heading', { name: 'Calendars', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('.page-sub')).toContainText('The calendars of');
  const card = page
    .locator('.calendar-card')
    .filter({ has: page.getByRole('link', { name: 'Isles calendar', exact: true }) });
  await expect(card).toContainText('Last changed');
  // Nothing to continue yet; the apps are offered where the registry names some.
  await expect(page.getByRole('heading', { name: 'Continue' })).toHaveCount(0);

  // The whole card opens the calendar, not only its name.
  await card.click({ position: { x: 250, y: 60 } });
  await expect(
    page.getByRole('heading', { name: 'Isles calendar', exact: true, level: 1 }),
  ).toBeVisible();

  // Back home through the tab: what was opened is offered.
  await page
    .getByRole('navigation', { name: 'Pages' })
    .getByRole('link', { name: 'Calendar', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Continue' })).toBeVisible();
  await expect(
    page
      .locator('.home-tiles')
      .first()
      .getByRole('link', { name: /Isles calendar/ }),
  ).toBeVisible();

  // The page's main action opens the form that makes a calendar.
  await page.getByRole('button', { name: 'New calendar' }).click();
  await expect(page.getByLabel('Calendar name', { exact: true })).toBeVisible();

  // Someone who cannot write is offered no such thing.
  const reader = await signedIn(browser, world.readerSubject);
  await reader.goto(`/?tenant=${world.tenantId}`);
  await expect(reader.getByRole('link', { name: 'Isles calendar', exact: true })).toBeVisible();
  await expect(reader.getByRole('button', { name: 'New calendar' })).toHaveCount(0);
  await page.context().close();
  await reader.context().close();
});

test('the bell in the header counts the unread notifications and goes to the hub', async ({
  browser,
}) => {
  const world = await buildWorld();
  await ok(
    world.api.POST('/tenants/{tenant_id}/notifications', {
      params: { path: { tenant_id: world.tenantId } },
      body: {
        recipient_user_id: world.ownerId,
        type: 'announcement',
        title: 'The harbour is open',
        body: 'Come in.',
      },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/?tenant=${world.tenantId}`);
  const bell = page.getByRole('link', { name: /Notifications/ }).first();
  await expect(bell).toBeVisible();
  await expect(bell).toContainText('1');
  await expect(bell).toHaveAttribute('href', /\/notifications\/$/);
  await page.context().close();
});

test('a day lists the Sessions that start on it or cover it, linked to the Sessions app', async ({
  browser,
}) => {
  const world = await buildWorld();
  const periods = await ok(
    world.api.GET('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
      params: {
        path: { tenant_id: world.tenantId, calendar_id: world.calendarId },
        query: { year: 3286, size: 100 },
      },
    }),
  );
  const day = periods.items.find((p) => p.segment === 'segment-6' && p.day === 16);
  expect(day).toBeDefined();
  const campaign = await ok(
    world.api.POST('/tenants/{tenant_id}/campaigns', {
      params: { path: { tenant_id: world.tenantId } },
      body: {
        name: 'The harbour job',
        slug: 'the-harbour-job',
        description: '',
        game_system: 'test',
        secret: false,
      },
    }),
  );
  // A Session is prepared in a campaign one runs.
  await ok(
    world.api.PUT('/tenants/{tenant_id}/campaigns/{campaign_id}/gms/{user_id}', {
      params: {
        path: { tenant_id: world.tenantId, campaign_id: campaign.id, user_id: world.ownerId },
      },
    }),
  );
  const created = await ok(
    world.api.POST('/tenants/{tenant_id}/sessions', {
      params: { path: { tenant_id: world.tenantId } },
      body: {
        name: 'The blackout',
        campaign_id: campaign.id,
        start_period_id: day?.entity_id ?? null,
      },
    }),
  );
  // Its game time also covers the 17th, which it does not start on.
  const next = periods.items.find((p) => p.segment === 'segment-6' && p.day === 17);
  expect(next).toBeDefined();
  const saved = await world.api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
    params: { path: { tenant_id: world.tenantId, entity_id: created.id } },
  });
  await ok(
    world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/dates', {
      params: {
        path: { tenant_id: world.tenantId, entity_id: created.id },
        header: { 'if-match': saved.response.headers.get('etag') ?? '' },
      },
      body: { period_ids: [next?.entity_id ?? ''] },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6&day=16`,
  );
  const panel = page.locator('aside');
  await expect(panel.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible();
  const session = panel.getByRole('link', { name: 'The blackout', exact: true });
  await expect(session).toBeVisible();
  await expect(session).toHaveAttribute('href', /\/session\/\?tenant=.*&id=/);
  await expect(panel.getByText('Starts here', { exact: true })).toBeVisible();
  // A day the Session covers lists it too, and says it does not start there.
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6&day=17`,
  );
  await expect(panel.getByRole('heading', { name: '17 Quirm 3286', exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'The blackout', exact: true })).toBeVisible();
  await expect(panel.getByText('Covers this day', { exact: true })).toBeVisible();
  // A day it neither starts nor covers lists none.
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6&day=19`,
  );
  await expect(panel.getByRole('heading', { name: '19 Quirm 3286', exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Sessions', exact: true })).toHaveCount(0);
  await page.context().close();
});

test('the arrow keys move through the days of the month and Page Down to the next segment', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-1`,
  );
  const day = (name: string) => page.getByRole('button', { name, exact: true });
  await day('1 Rimsep 3286').focus();
  await page.keyboard.press('ArrowRight');
  await expect(day('2 Rimsep 3286')).toBeFocused();
  // A week is seven days.
  await page.keyboard.press('ArrowDown');
  await expect(day('9 Rimsep 3286')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(day('1 Rimsep 3286')).toBeFocused();
  // Page Down changes the segment, and the strip says which is on show.
  await page.keyboard.press('PageDown');
  await expect(segmentChip(page, 'Sogmen')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Sogmen', exact: true, level: 2 })).toBeVisible();
  await page.context().close();
});

test('the status bar says which date is on show and whether anything is written on it', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1440, height: 900 });
  const open = (day: number) =>
    page.goto(
      `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6&day=${day}`,
    );
  await open(16);
  await expect(page.locator('[data-shell-meta]')).toHaveText('16 Quirm 3286 · period written');
  // Opening a day that has nothing creates nothing, and says so.
  await open(5);
  await expect(page.locator('[data-shell-meta]')).toHaveText('5 Quirm 3286 · nothing written');
  await page.context().close();
});

test('on a phone the day panel is a sheet: there when a date is chosen, gone with Close', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  const panel = page.locator('.calendar-layout > aside');
  await segmentChip(page, 'Quirm').click();
  await expect(page.locator('.day')).toHaveCount(27);
  // Nothing is chosen yet, so no sheet is over the page.
  await expect(panel).toBeHidden();
  // An address that names a segment and no day does not put the sheet over the grid either.
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6`,
  );
  await expect(page.locator('.day')).toHaveCount(27);
  await expect(panel).toBeHidden();
  await page.getByRole('button', { name: '16 Quirm 3286', exact: true }).click();
  await expect(panel).toBeVisible();
  expect(await panel.evaluate((node) => getComputedStyle(node).position)).toBe('fixed');
  const box = await panel.boundingBox();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(800);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: '16 Quirm 3286', exact: true })).toBeFocused();
  // Beside the grid, at a desktop width, the panel is always there and has no Close.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Close', exact: true })).toBeHidden();
  await page.context().close();
});

test('imported irregular year is browsable without creating periods, and dated information stays separate', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/periods')) writes.push(r.url());
  });
  const periods = () =>
    ok(
      world.api.GET('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
        params: {
          path: { tenant_id: world.tenantId, calendar_id: world.calendarId },
          query: { size: 100 },
        },
      }),
    );
  const before = await periods();
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await expect(page.getByRole('heading', { name: 'Isles calendar', exact: true })).toBeVisible();
  await expect(page.locator('.seg-chip')).toHaveCount(19);
  await expect(page.locator('.day')).toHaveCount(27);
  await expect(page.locator('.weekday').first()).toHaveText('Montag');
  const firstMoon = page.locator('.day').first().locator('.moon-phase').first();
  await expect(firstMoon).toHaveAttribute('title', /^Maira:/);
  await expect(firstMoon.locator('use')).toHaveAttribute('href', /#icon-moon-/);
  await expect(page.locator('.day-button').first()).toHaveAttribute(
    'aria-description',
    /Maira:.*Mendra:.*Galon:/,
  );
  await segmentChip(page, 'Nordtage').click();
  await expect(page.locator('.day')).toHaveCount(2);
  await segmentChip(page, 'Quirm').click();
  const diaryDay = page.getByRole('button', { name: '16 Quirm 3286', exact: true });
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit by the harbour.');
  await expect(dayCell(page, '17 Quirm 3286')).toContainText('Harbour storm');
  await expect(dayCell(page, '18 Quirm 3286')).toContainText('Recurring · Harbour feast');
  await diaryDay.click();
  await expect(
    page.locator('aside').getByText('A lantern was lit by the harbour.', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('aside .selected-moons')).toContainText('Maira:');
  await page.getByRole('button', { name: '17 Quirm 3286', exact: true }).click();
  await page.getByRole('link', { name: 'Harbour storm', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Harbour storm', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('A storm reaches the harbour.', { exact: true })).toBeVisible();
  // An Event is under the Events tab, not Calendar.
  await expect(page.getByRole('link', { name: 'Events', exact: true }).first()).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goBack();
  // The arrows step the month; the year's field reaches another year.
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3286');
  await expect(segmentChip(page, 'Emsest')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  await expect(segmentChip(page, 'Quirm')).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Year', { exact: true }).fill('3287');
  await page.getByRole('button', { name: 'Open year', exact: true }).click();
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3287');
  await expect(page.getByRole('link', { name: /Harbour feast/ })).toBeVisible();
  expect(writes).toEqual([]);
  expect((await periods()).total).toBe(before.total);
  await page.screenshot({ path: test.info().outputPath('desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('phone-moons.png'), fullPage: true });
  await page.context().close();
});
test('authoring creates periods explicitly and edits ordered information and story-event dates', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await page.getByRole('button', { name: '2 Rimsep 3286', exact: true }).click();
  await addToDay(page, 'A note on this day');
  await page.getByLabel('Note title', { exact: true }).fill('Harbour log');
  await page.getByLabel('Text', { exact: true }).fill('The beacon is repaired.');
  await page.locator('input[type=file]').setInputFiles({
    name: 'beacon.png',
    mimeType: 'image/png',
    buffer: await page.screenshot(),
  });
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByText('The beacon is repaired.', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Harbour log', exact: true })).toBeVisible();
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await page.getByRole('button', { name: '3 Rimsep 3286', exact: true }).click();
  await addToDay(page, 'An Event');
  await page.getByLabel('Entry name', { exact: true }).fill('Beacon relit');
  await page.getByRole('button', { name: 'Create dated entry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Beacon relit', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '3 Rimsep 3286', exact: true })).toBeVisible();
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await page.getByRole('button', { name: '4 Rimsep 3286', exact: true }).click();
  await addToDay(page, 'An existing Event or Fact…');
  await page.getByLabel('Find a fact or event').fill('Beacon relit');
  await page.getByRole('button', { name: 'Search entries', exact: true }).click();
  await page.getByRole('button', { name: 'Beacon relit', exact: true }).click();
  await expect(page.getByRole('link', { name: '3 Rimsep 3286', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '4 Rimsep 3286', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove date association', exact: true }).last().click();
  await expect(page.getByRole('link', { name: '4 Rimsep 3286', exact: true })).toHaveCount(0);
  await page.context().close();
});
test('definition conflict retains the draft until the saved version has been reviewed', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await page.getByRole('button', { name: 'Edit the calendar', exact: true }).click();
  await page.getByLabel('Segment name', { exact: true }).first().fill('Rimsep draft');
  await page.getByRole('button', { name: 'Preview this year', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save definition', exact: true })).toBeEnabled();
  const path = { tenant_id: world.tenantId, entity_id: world.calendarId };
  const response = await world.api.GET('/tenants/{tenant_id}/calendars/{entity_id}', {
    params: { path },
  });
  const saved = await ok(Promise.resolve(response));
  const second = saved.definition.segments[1];
  if (!second) throw new Error('Missing fixture segment');
  second.name = 'Sogmen upstream';
  await ok(
    world.api.PUT('/tenants/{tenant_id}/calendars/{entity_id}/definition', {
      params: { path, header: { 'if-match': response.response.headers.get('etag') ?? '' } },
      body: saved.definition,
    }),
  );
  await page.getByRole('button', { name: 'Save definition', exact: true }).click();
  await expect(page.getByText(/Someone changed this calendar/)).toBeVisible();
  await expect(page.getByLabel('Segment name', { exact: true }).first()).toHaveValue(
    'Rimsep draft',
  );
  await expect(page.getByRole('button', { name: 'Save definition', exact: true })).toBeDisabled();
  await expect(page.locator('pre')).toContainText('Sogmen upstream');
  await page
    .getByRole('button', { name: 'I reviewed it; keep my draft against this version', exact: true })
    .click();
  await page.getByRole('button', { name: 'Preview this year', exact: true }).click();
  await page.getByRole('button', { name: 'Save definition', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Rimsep draft', exact: true })).toBeVisible();
  await page.context().close();
});
test('readers see permitted names and dates without private information or author controls', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.readerSubject);
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await segmentChip(page, 'Quirm').click();
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit by the harbour.');
  await expect(dayCell(page, '17 Quirm 3286')).toContainText('Harbour storm');
  await expect(page.getByText('A storm reaches the harbour.', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Secret tide|Hidden landing|Secret rite/)).toHaveCount(0);
  await page.getByRole('button', { name: '17 Quirm 3286', exact: true }).click();
  await page.getByRole('link', { name: 'Harbour storm', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Harbour storm', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('A storm reaches the harbour.', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No notes are available to you here.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add note', exact: true })).toHaveCount(1);
  await page.context().close();
});
test('a calendar can be created through structured preview and opened on a phone after PKCE login', async ({
  browser,
}) => {
  const world = await buildWorld();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addCookies([{ name: SUBJECT_COOKIE, value: world.subject, url: AUTHGEAR_URL }]);
  const page = await context.newPage();
  await page.goto(`/?tenant=${world.tenantId}`);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Calendars', exact: true })).toBeVisible();
  await page.getByText('Create a calendar', { exact: true }).click();
  await page.getByLabel('Calendar name', { exact: true }).fill('Tide reckoning');
  await page.getByLabel('Segment name', { exact: true }).fill('High tide');
  await page.getByLabel('Days', { exact: true }).fill('12');
  await page.getByLabel('Preview year', { exact: true }).fill('9');
  await page.getByRole('button', { name: 'Preview this year', exact: true }).click();
  await page.getByRole('button', { name: 'Create calendar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tide reckoning', exact: true })).toBeVisible();
  await expect(page.locator('.day')).toHaveCount(12);
  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('body *'))
      .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
      .map((e) => ({ tag: e.tagName, cls: e.className, width: e.getBoundingClientRect().width })),
  );
  expect(overflow).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('phone.png'), fullPage: true });
  await context.close();
});

test('recurring observance creation and rule edits do not materialize occurrences', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  const periods = () =>
    ok(
      world.api.GET('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
        params: {
          path: { tenant_id: world.tenantId, calendar_id: world.calendarId },
          query: { size: 100 },
        },
      }),
    );
  const before = await periods();
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await page.getByRole('button', { name: '5 Rimsep 3286', exact: true }).click();
  await addToDay(page, 'A recurring observance…');
  await page.getByLabel('Observance name', { exact: true }).fill('Lantern feast');
  await page.getByLabel('Every N years', { exact: true }).fill('3');
  await page.locator('aside').getByLabel('Year offset', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Create recurring observance', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Lantern feast', exact: true })).toBeVisible();
  await page.getByText('Edit recurrence', { exact: true }).click();
  await page.getByLabel('Day', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Save recurrence', exact: true }).click();
  await expect(page.getByText(/6 Rimsep, every 3 year/)).toBeVisible();
  expect((await periods()).total).toBe(before.total);
  await page.context().close();
});

test('home recovers from a deleted remembered library without substituting explicit URLs', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.addInitScript(() =>
    localStorage.setItem('lorenzo:lastTenant', '00000000-0000-0000-0000-000000000001'),
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Calendars', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Isles calendar', exact: true })).toBeVisible();
  await page.goto('/?tenant=00000000-0000-0000-0000-000000000001');
  await expect(page.getByText(/This library is not available to this account/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Isles calendar', exact: true })).toHaveCount(0);
  await page.context().close();
});

// The shared header remains usable before authentication and at phone widths.
test('signed-out welcome follows the system appearance at phone and desktop widths', async ({
  browser,
}) => {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Calendars', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    // At phone width the header shows the spark alone (identity 12.2); the lockup is for wider screens.
    await expect(page.locator('.brand-spark')).toBeVisible();
    expect(
      await page
        .locator('.brand-spark')
        .evaluate((node) => (node as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: test.info().outputPath(`welcome-${scheme}-phone.png`),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    // One library or none is one row: the spark and the product's name (D29), the wordmark is for the
    // header of several libraries.
    await expect(page.locator('.brand-spark')).toBeVisible();
    await expect(page.locator('[data-site-header] .prod')).toHaveText('Calendars');
    await page.screenshot({
      path: test.info().outputPath(`welcome-${scheme}-desktop.png`),
      fullPage: true,
    });
    await context.close();
  }
});

test('month content is cached and moon names remain available when selecting a day on a phone', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1280, height: 900 });
  // A month's notes and dated entries come in one request (ADR 0324), not two per saved day.
  const reads: string[] = [];
  const summaries: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') return;
    if (/\/(information|entries)\?/.test(r.url())) reads.push(r.url());
    if (r.url().includes('/period-summaries')) summaries.push(r.url());
  });
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await segmentChip(page, 'Quirm').click();
  await expect(page.locator('.day-content').filter({ hasText: 'Loading notes' })).toHaveCount(0);
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit by the harbour.');
  // Only the selected day's own panel reads a period by itself; no cell does.
  expect(reads.length).toBeLessThanOrEqual(2);
  const loaded = summaries.length;
  expect(loaded).toBeGreaterThan(0);
  await segmentChip(page, 'Nordtage').click();
  await segmentChip(page, 'Quirm').click();
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit by the harbour.');
  // Another month asks once more; coming back to Quirm asks for nothing.
  expect(summaries.length).toBeLessThanOrEqual(loaded + 1);
  expect(reads.length).toBeLessThanOrEqual(2);
  await page.screenshot({
    path: test.info().outputPath('month-content-desktop.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '16 Quirm 3286', exact: true }).click();
  await expect(page.locator('aside .selected-moons')).toContainText('Maira:');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('month-notes-phone.png'), fullPage: true });
  await page.context().close();
});

test('whole year reuses month content and supports keyboard tabs, festivals and leap years without writes', async ({
  browser,
}) => {
  const world = await buildWorld();
  const path = { tenant_id: world.tenantId, entity_id: world.calendarId };
  const response = await world.api.GET('/tenants/{tenant_id}/calendars/{entity_id}', {
    params: { path },
  });
  const saved = await ok(Promise.resolve(response));
  saved.definition.segments[3].kind = 'festival';
  saved.definition.segments[3].in_week = false;
  saved.definition.segments[18].when = { every: 4, offset: 2 };
  await ok(
    world.api.PUT('/tenants/{tenant_id}/calendars/{entity_id}/definition', {
      params: { path, header: { 'if-match': response.response.headers.get('etag') ?? '' } },
      body: saved.definition,
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.setViewportSize({ width: 1280, height: 900 });
  const writes: string[] = [];
  const reads: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/tenants/'))
      writes.push(request.url());
    if (request.method() === 'GET' && /\/(information|entries)\?/.test(request.url()))
      reads.push(request.url());
  });
  const periods = () =>
    ok(
      world.api.GET('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
        params: {
          path: { tenant_id: world.tenantId, calendar_id: world.calendarId },
          query: { size: 100 },
        },
      }),
    );
  const before = await periods();
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await segmentChip(page, 'Quirm').click();
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit');
  await page.getByRole('tab', { name: 'Month', exact: true }).press('End');
  const yearPanel = page.getByRole('tabpanel', { name: 'Whole year', exact: true });
  await expect(page.getByRole('tab', { name: 'Whole year', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(yearPanel.locator('.year-segment h2')).toHaveText(
    saved.definition.segments.map((segment) => segment.name),
  );
  await expect(yearPanel.locator('.day')).toHaveCount(387);
  await expect(yearPanel.locator('.festival .day')).toHaveCount(2);
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit');
  await expect(dayCell(page, '17 Quirm 3286')).toContainText('Harbour storm');
  await expect(dayCell(page, '18 Quirm 3286')).toContainText('Recurring · Harbour feast');
  await expect(yearPanel.locator('.day-content').filter({ hasText: 'Loading notes' })).toHaveCount(
    0,
  );
  const loaded = reads.length;
  await page.getByRole('tab', { name: 'Whole year', exact: true }).press('Home');
  await expect(segmentChip(page, 'Quirm')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('tab', { name: 'Month', exact: true }).press('ArrowRight');
  await expect(yearPanel.locator('.day-content').filter({ hasText: 'Loading notes' })).toHaveCount(
    0,
  );
  expect(reads.length).toBe(loaded);
  await page.screenshot({ path: test.info().outputPath('whole-year-desktop.png') });
  await page.getByRole('button', { name: 'Next year', exact: true }).click();
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3287');
  await expect(page.getByRole('tab', { name: 'Whole year', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(yearPanel.locator('.year-segment')).toHaveCount(18);
  await expect(yearPanel.locator('.day')).toHaveCount(386);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Whole year', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(yearPanel.locator('.day')).toHaveCount(386);
  expect((await periods()).total).toBe(before.total);
  expect(writes).toEqual([]);
  await page.context().close();
});

test('whole year on a phone keeps reader visibility and returns from day detail to the selected date', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.readerSubject);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&view=year`);
  const panel = page.getByRole('tabpanel', { name: 'Whole year', exact: true });
  await expect(panel.locator('.day')).toHaveCount(387);
  await expect(panel.locator('.day-content').filter({ hasText: 'Loading notes' })).toHaveCount(0);
  await expect(
    page.getByText(/Secret tide|Hidden landing|Secret rite|A storm reaches/),
  ).toHaveCount(0);
  const day = page.getByRole('button', { name: '16 Quirm 3286', exact: true });
  await expect(dayCell(page, '16 Quirm 3286')).toContainText('A lantern was lit');
  await day.click();
  await expect(
    page.locator('aside').getByText('A lantern was lit by the harbour.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to calendar', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Back to calendar', exact: true }).click();
  await expect(day).toBeFocused();
  await expect(day).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('whole-year-phone.png') });
  await page.getByRole('tab', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Back to calendar', exact: true })).toHaveCount(0);
  await expect(page.locator('.day')).toHaveCount(27);
  await page.context().close();
});

test('Event order shows evidence, keeps conflicting selections, and stays absent for readers', async ({
  browser,
}) => {
  const world = await buildWorld();
  async function event(name: string) {
    return ok(
      world.api.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: world.tenantId } },
        body: { name, kinds: ['event'], parents: [] },
      }),
    );
  }
  const first = await event('The bell rings');
  const second = await event('The gates close');
  const third = await event('The flight begins');
  // The reader can read this Event, but private relationships remain undisclosed.
  await ok(
    world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: {
        path: { tenant_id: world.tenantId, entity_id: first.id },
        header: { 'if-match': `W/"${first.updated_at}"` },
      },
      body: { is_public: true },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${first.id}`);
  const panel = page.locator('[data-event-order]');
  // The head's button opens the card and takes the reader to it.
  await page.getByRole('button', { name: 'Order and causes', exact: true }).click();
  await expect(panel).toHaveAttribute('open', '');
  await panel.getByLabel('Find an Event').fill('The gates');
  await panel.getByRole('button', { name: 'Search Events', exact: true }).click();
  await panel.getByRole('button', { name: second.name, exact: true }).click();
  await panel.getByRole('button', { name: 'Compare Events', exact: true }).click();
  await expect(panel).toContainText('Linearized · no recorded ordering path');
  await panel.getByLabel('Relationship', { exact: true }).selectOption('causes');
  await panel.getByRole('button', { name: 'Add relationship', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Relationship recorded.');
  await panel.getByRole('button', { name: 'Compare Events', exact: true }).click();
  await expect(panel).toContainText('Causal · a recorded chain of causes');
  await expect(panel).toContainText('The bell rings caused The gates close');
  await panel.getByLabel('Find an Event').fill('The flight');
  await panel.getByRole('button', { name: 'Search Events', exact: true }).click();
  await panel.getByRole('button', { name: third.name, exact: true }).click();
  // Another editor changes the first Event's order after this page read its version.
  const path = { tenant_id: world.tenantId, event_id: first.id };
  const saved = await world.api.GET('/tenants/{tenant_id}/events/{event_id}/relationships', {
    params: { path },
  });
  await ok(
    world.api.PUT('/tenants/{tenant_id}/events/{event_id}/relationships/{other_event_id}', {
      params: {
        path: { ...path, other_event_id: third.id },
        header: { 'if-match': saved.response.headers.get('etag') ?? '' },
      },
      body: { kind: 'order', direction: 'outgoing' },
    }),
  );
  await panel.getByRole('button', { name: 'Add relationship', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Your selection is kept');
  await expect(panel.getByText(`Selected Event: ${third.name}`, { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Refresh saved relationships', exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Saved relationships refreshed');
  await panel.getByLabel('Relationship', { exact: true }).selectOption('before');
  await panel.getByRole('button', { name: 'Add relationship', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Relationship recorded.');
  await panel.getByRole('button', { name: 'Compare Events', exact: true }).click();
  await expect(panel).toContainText('Ruled · recorded ordering');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('event-order-phone.png') });
  await panel.getByRole('button', { name: 'Remove', exact: true }).last().click();
  await expect(panel.getByRole('status')).toHaveText('Relationship removed.');
  const reader = await signedIn(browser, world.readerSubject);
  const graphRequests: string[] = [];
  reader.on('request', (r) => {
    if (r.url().includes('/relationships') || r.url().includes('/events/compare'))
      graphRequests.push(r.url());
  });
  await reader.goto(`/entry/?tenant=${world.tenantId}&id=${first.id}`);
  await expect(
    reader.getByRole('heading', { name: first.name, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(reader.locator('[data-event-order]')).toHaveCount(1);
  await reader.locator('[data-event-order] summary').click();
  await expect(
    reader.getByText('No shared relationships are available in your view.'),
  ).toBeVisible();
  await expect(reader.getByRole('button', { name: 'Add relationship', exact: true })).toHaveCount(
    0,
  );
  expect(graphRequests.filter((url) => url.includes('/relationships'))).toHaveLength(1);
  await page.context().close();
  await reader.context().close();
});

test('standalone Events can be found by participating being without acquiring a date', async ({
  browser,
}) => {
  const world = await buildWorld();
  const being = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'Aster the traveller', kinds: ['being'], parents: [] },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/events/?tenant=${world.tenantId}`);
  await page.getByRole('button', { name: 'New Event', exact: true }).click();
  await page.getByLabel('Event name', { exact: true }).fill('The beacon is lit');
  await page.getByRole('button', { name: 'Create Event', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'The beacon is lit', exact: true, level: 1 }),
  ).toBeVisible();
  const eventId = new URL(page.url()).searchParams.get('id');
  if (!eventId) throw new Error('Created Event address is missing.');
  const roster = page.locator('[data-participants]');
  await roster.getByText('Participating beings', { exact: true }).click();
  await roster.getByLabel('Find a participating being', { exact: true }).fill('Aster');
  await roster.getByRole('button', { name: 'Search beings', exact: true }).click();
  await roster.getByRole('button', { name: being.name, exact: true }).click();
  await roster.getByRole('button', { name: 'Add participant', exact: true }).click();
  await expect(roster.getByText('Participation recorded.', { exact: true })).toBeVisible();
  const dates = await ok(
    world.api.GET('/tenants/{tenant_id}/entities/{entity_id}/dates', {
      params: { path: { tenant_id: world.tenantId, entity_id: eventId } },
    }),
  );
  expect(dates).toEqual([]);
  await page.getByRole('link', { name: 'All Events', exact: true }).click();
  await page.getByText('Participants and causes', { exact: true }).click();
  await page.getByLabel('Filter by being', { exact: true }).fill('Aster');
  await page.getByRole('button', { name: 'Search beings', exact: true }).click();
  await page.getByRole('button', { name: being.name, exact: true }).click();
  await expect(page.locator('[data-event-list] > li')).toHaveCount(1);
  await expect(page.locator('[data-event-list]')).toContainText('The beacon is lit');
  await expect(page.locator('[data-event-list] .event-meta')).toHaveText(
    'Undated · Aster the traveller',
  );
  // The time filter is a strip of a calendar's year: a range on it keeps the Events dated inside it,
  // and an undated Event is not among them.
  const handle = page.getByRole('slider', { name: 'From', exact: true });
  await expect(page.getByText('Any time', { exact: true }).first()).toBeVisible();
  await page.locator('.time-filter-seg').first().click();
  await expect(handle).toBeVisible();
  await expect(page.getByText('No Events match these filters.', { exact: true })).toBeVisible();
  await handle.press('End');
  await page.getByRole('button', { name: 'Any time', exact: true }).click();
  await expect(page.locator('[data-event-list] > li')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'List order', exact: true }).selectOption('order');
  await page.getByRole('button', { name: 'Find Events', exact: true }).click();
  await expect(page.getByText('1 Event.', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'The beacon is lit', exact: true }).click();
  await page
    .locator('[data-participants]')
    .getByText('Participating beings', { exact: true })
    .click();
  await page
    .locator('[data-participants]')
    .getByRole('button', { name: 'Remove participant', exact: true })
    .click();
  await expect(page.getByText('Participation removed.', { exact: true })).toBeVisible();
  const reader = await signedIn(browser, world.readerSubject);
  await reader.goto(`/events/?tenant=${world.tenantId}`);
  await expect(
    reader.getByRole('heading', { name: 'Events', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(reader.getByText('Participants and causes', { exact: true })).toHaveCount(0);
  await expect(reader.getByRole('button', { name: 'New Event', exact: true })).toHaveCount(1);
  await expect(reader.getByRole('link', { name: 'The beacon is lit', exact: true })).toHaveCount(0);
  await page.context().close();
  await reader.context().close();
});

test('calendar addresses and named or numbered date links preserve identity without creating dates', async ({
  browser,
}) => {
  const world = await buildWorld();
  const path = { tenant_id: world.tenantId, entity_id: world.calendarId };
  await ok(
    world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/slug', {
      params: { path },
      body: { slug: 'reckoning' },
    }),
  );
  const event = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'A date remembered', kinds: ['event'], parents: [], slug: 'arrival' },
    }),
  );
  await ok(
    world.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: world.tenantId, entity_id: event.id } },
      body: {
        title: 'Dates',
        is_public: false,
        locale: 'en',
        type: 'note',
        content:
          '[[calendar/reckoning]] {{cal reckoning 3286/Quirm/16}} {{cal reckoning 3286/6/16}} {{cal missing 0}}',
      },
    }),
  );
  const page = await signedIn(browser, world.subject);
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/periods')) writes.push(r.url());
  });
  await page.goto(`/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286`);
  await expect(page).toHaveURL(/slug=reckoning/);
  await page.goto(`/entry/?tenant=${world.tenantId}&id=arrival`);
  await expect(
    page.getByRole('heading', { name: event.name, exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page).toHaveURL(/slug=arrival/);
  await expect(page.locator('a.ls-cal')).toHaveCount(2);
  await expect(page.locator('a.ls-cal').first()).toHaveText('16 Quirm 3286');
  await page.locator('a.ls-cal').first().click();
  await expect(segmentChip(page, 'Quirm')).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.locator('aside').getByRole('heading', { name: '16 Quirm 3286', exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
  await page.goto(`/entry/?tenant=${world.tenantId}&slug=arrival`);
  await page.getByText('Name, link name and audience', { exact: true }).click();
  await page.getByLabel('Link name', { exact: true }).fill(event.id);
  await page.getByRole('button', { name: 'Save link name', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`slug=${event.id}`));
  await expect(
    page.getByRole('heading', { name: event.name, exact: true, level: 1 }),
  ).toBeVisible();
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${event.id}`);
  await expect(page).toHaveURL(new RegExp(`slug=${event.id}`));
  await page.context().close();
});

test('prefetched Event information survives in-app navigation only after fresh access and stays out of storage', async ({
  browser,
}) => {
  const world = await buildWorld();
  const tenant_id = world.tenantId;
  const author = await apiAs(`calendar-other-author-${crypto.randomUUID()}`);
  const me = await ok(author.GET('/me'));
  await ok(
    world.api.POST('/tenants/{tenant_id}/memberships', {
      params: { path: { tenant_id } },
      body: { user_id: me.id, role: 'author' },
    }),
  );
  const event = await ok(
    author.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id } },
      body: {
        name: 'A private departure',
        slug: 'private-departure',
        kinds: ['event'],
        parents: [],
      },
    }),
  );
  await ok(
    author.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id, entity_id: event.id } },
      body: {
        title: 'Private record',
        type: 'note',
        content: 'Private cache marker',
        is_public: false,
        locale: 'en',
      },
    }),
  );
  const page = await signedIn(browser, world.subject);
  let entityReads = 0;
  let capabilityReads = 0;
  const writes: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path.endsWith(`/entities/${event.id}`)) entityReads++;
    if (path.endsWith('/events/access')) capabilityReads++;
    if (request.method() !== 'GET' && path.startsWith(`/tenants/${tenant_id}/`)) writes.push(path);
  });
  await page.goto(`/events/?tenant=${tenant_id}`);
  const open = page.getByRole('link', { name: event.name, exact: true });
  await expect(open).toBeVisible();
  await page.evaluate(() => Reflect.set(window, 'calendarNavigationMarker', 'same document'));
  const prefetched = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/entities/${event.id}`),
  );
  await open.hover();
  await (await prefetched).finished();
  await open.click();
  await expect(page.getByText('Private cache marker', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, 'calendarNavigationMarker'))).toBe(
    'same document',
  );
  expect(entityReads).toBe(1);
  expect(capabilityReads).toBeGreaterThanOrEqual(2);
  expect(
    await page.evaluate(() =>
      [localStorage, sessionStorage].some((store) =>
        Object.values(store).some((value) => String(value).includes('Private cache marker')),
      ),
    ),
  ).toBe(false);
  const campaigns = await ok(
    world.api.GET('/tenants/{tenant_id}/campaigns', { params: { path: { tenant_id } } }),
  );
  const campaign = campaigns.items[0];
  if (!campaign) throw new Error('Missing fixture campaign.');
  await ok(
    world.api.PUT('/tenants/{tenant_id}/campaigns/{campaign_id}/admin-opt-out', {
      params: { path: { tenant_id, campaign_id: campaign.id } },
    }),
  );
  await page.getByRole('link', { name: 'All Events', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Events', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: event.name, exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByText('Private cache marker', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: event.name, exact: true, level: 1 })).toHaveCount(
    0,
  );
  expect(writes).toEqual([]);
  await page.context().close();
});

test('a write finishing after leaving an Event does not reload the new view', async ({
  browser,
}) => {
  const world = await buildWorld();
  const path = { tenant_id: world.tenantId };
  const event = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path },
      body: { name: 'Before departure', kinds: ['event'], parents: [] },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${event.id}`);
  await page.getByText('Name, link name and audience', { exact: true }).click();
  await page.getByLabel('Entry name', { exact: true }).fill('After departure');
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(`**/entities/${event.id}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      started.resolve();
      await release.promise;
    }
    await route.continue();
  });
  await page.evaluate(() => Reflect.set(window, 'pendingWriteMarker', 'still here'));
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      new URL(response.url()).pathname.endsWith(`/entities/${event.id}`),
  );
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await started.promise;
  try {
    await page.getByRole('link', { name: 'All Events', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Before departure', exact: true })).toBeVisible();
  } finally {
    release.resolve();
  }
  await (await saved).finished();
  await expect
    .poll(
      async () =>
        (
          await ok(
            world.api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
              params: { path: { ...path, entity_id: event.id } },
            }),
          )
        ).name,
    )
    .toBe('After departure');
  await expect(page.getByRole('heading', { name: 'Events', exact: true, level: 1 })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, 'pendingWriteMarker'))).toBe('still here');
  await page.context().close();
});

for (const preferred of ['dark', 'light'] as const) {
  test(`explicit ${preferred} appearance choice survives navigation, history and reloads`, async ({
    browser,
  }) => {
    const world = await buildWorld();
    const page = await signedIn(browser, world.subject);
    await page.emulateMedia({ colorScheme: preferred === 'dark' ? 'light' : 'dark' });
    await page.goto(`/?tenant=${world.tenantId}`);
    await expect(page.getByRole('link', { name: 'Isles calendar', exact: true })).toBeVisible();
    await chooseTheme(page, preferred === 'dark' ? 'Dark' : 'Light');
    await expect(page.locator('html')).toHaveAttribute('data-theme', preferred);
    await page.getByRole('link', { name: 'Isles calendar', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Isles calendar', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', preferred);
    await page.goBack();
    await expect(
      page.getByRole('heading', { name: 'Calendars', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', preferred);
    await page.goForward();
    await expect(
      page.getByRole('heading', { name: 'Isles calendar', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', preferred);
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Isles calendar', exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', preferred);
    // The dialog shows what is chosen.
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Appearance…' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Appearance' })
        .getByRole('radiogroup', { name: 'Theme' })
        .getByRole('radio', { name: preferred === 'dark' ? 'Dark' : 'Light' }),
    ).toHaveAttribute('aria-checked', 'true');
    await page.context().close();
  });
}

test('appearance choice survives page swaps when preference storage is unavailable', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem;
    const set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (key) {
      if (key === 'lorenzo:calendars:theme')
        throw new DOMException('Storage unavailable', 'SecurityError');
      return get.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === 'lorenzo:calendars:theme')
        throw new DOMException('Storage unavailable', 'SecurityError');
      set.call(this, key, value);
    };
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?tenant=${world.tenantId}`);
  await chooseTheme(page, 'Dark');
  await page.getByRole('link', { name: 'Isles calendar', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Isles calendar', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(errors).toEqual([]);
  await page.context().close();
});

test('learning is explicit, versioned and separate from note audiences', async ({ browser }) => {
  const world = await buildWorld();
  const path = { tenant_id: world.tenantId };
  const create = (name: string, kinds: ('event' | 'being' | 'fact')[]) =>
    ok(
      world.api.POST('/tenants/{tenant_id}/entities', {
        params: { path },
        body: { name, kinds, parents: [] },
      }),
    );
  const event = await create('Prisoner interrogation', ['event']);
  const being = await create('Mara', ['being']);
  const fact = await create('Hidden passage', ['fact']);
  const info = await ok(
    world.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { ...path, entity_id: fact.id } },
      body: {
        title: 'Waterfall entrance',
        locale: 'en',
        type: 'note',
        content: 'Behind the waterfall.',
        is_public: false,
      },
    }),
  );
  const eventPath = { ...path, event_id: event.id };
  const participants = await world.api.GET('/tenants/{tenant_id}/events/{event_id}/participants', {
    params: { path: eventPath },
  });
  await ok(
    world.api.PUT('/tenants/{tenant_id}/events/{event_id}/participants/{being_id}', {
      params: {
        path: { ...eventPath, being_id: being.id },
        header: { 'if-match': participants.response.headers.get('etag') ?? '' },
      },
    }),
  );
  const audience = () =>
    ok(
      world.api.GET('/tenants/{tenant_id}/information/{information_id}/audience', {
        params: { path: { ...path, information_id: info.id } },
      }),
    );
  const before = await audience();
  const outer = await world.api.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
    params: { path: { ...path, entity_id: event.id } },
  });
  await ok(
    world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: {
        path: { ...path, entity_id: event.id },
        header: { 'if-match': outer.response.headers.get('etag') ?? '' },
      },
      body: { is_public: true, entity_ids: [], player_ids: [] },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${event.id}`);
  const panel = page.locator('[data-learning]');
  await panel.locator('summary').click();
  await expect(panel.getByText('No learning history is recorded for this Event.')).toBeVisible();
  await panel.getByLabel('Who learned?').selectOption(being.id);
  await panel.getByLabel('Find an entry with notes').fill('Hidden passage');
  await panel.getByRole('button', { name: 'Search entries', exact: true }).click();
  await panel.getByRole('button', { name: 'Hidden passage', exact: true }).click();
  await expect(panel.getByLabel('Note learned').locator('option')).toHaveCount(2);
  await panel.getByLabel('Note learned').selectOption(info.id);
  await panel.getByRole('button', { name: 'Record learning', exact: true }).click();
  await expect(
    panel.getByText('Learning recorded. Audiences are unchanged.', { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText('Mara learned Waterfall entrance (Hidden passage).', { exact: true }),
  ).toBeVisible();
  expect(await audience()).toEqual(before);
  await panel.getByRole('link', { name: 'Learning recorded for Mara', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Recorded learning', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Waterfall entrance', exact: true })).toBeVisible();
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${fact.id}`);
  await page.getByText('Recorded learning', { exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Prisoner interrogation', exact: true }),
  ).toBeVisible();
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${event.id}`);
  await panel.locator('summary').click();
  // A change after the panel was loaded must not silently overwrite the saved version.
  await ok(
    world.api.PATCH('/tenants/{tenant_id}/entities/{entity_id}', {
      params: { path: { ...path, entity_id: event.id } },
      body: { name: 'Interrogation revised' },
    }),
  );
  await panel.getByRole('button', { name: 'Remove learning record', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('Your selection is kept');
  await expect(panel.getByLabel('Who learned?')).toHaveValue('');
  await panel.getByRole('button', { name: 'Refresh saved learning', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Saved learning refreshed.');
  await panel.getByRole('button', { name: 'Remove learning record', exact: true }).click();
  await expect(panel.getByText('No learning history is recorded for this Event.')).toBeVisible();
  expect(await audience()).toEqual(before);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('learning-phone.png'), fullPage: true });
  const reader = await signedIn(browser, world.readerSubject);
  const requests: string[] = [];
  reader.on('request', (r) => {
    if (r.url().includes('/event-learning') || r.url().includes('/learning-version'))
      requests.push(r.url());
  });
  await reader.goto(`/entry/?tenant=${world.tenantId}&id=${event.id}`);
  await expect(
    reader.getByRole('heading', { name: 'Interrogation revised', exact: true }),
  ).toBeVisible();
  await expect(reader.locator('[data-learning]')).toHaveCount(0);
  await expect(reader.getByText('Recorded learning', { exact: true })).toHaveCount(0);
  expect(requests).toEqual([]);
  await reader.context().close();
  await page.context().close();
});

test('shared Event order is readable without exposing private relationships or editing controls', async ({
  browser,
}) => {
  const world = await buildWorld();
  const path = { tenant_id: world.tenantId };
  async function create(name: string, publicEntry = true) {
    const e = await ok(
      world.api.POST('/tenants/{tenant_id}/entities', {
        params: { path },
        body: { name, kinds: ['event'], parents: [] },
      }),
    );
    if (publicEntry)
      await ok(
        world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
          params: {
            path: { ...path, entity_id: e.id },
            header: { 'if-match': `W/"${e.updated_at}"` },
          },
          body: { is_public: true },
        }),
      );
    return e;
  }
  const arrival = await create('Arrival at the harbour');
  const departure = await create('Departure from the harbour');
  const secret = await create('Secret midnight meeting', false);
  async function relate(a: string, b: string, kind: 'order' | 'causes') {
    const p = { ...path, event_id: a };
    const current = await world.api.GET('/tenants/{tenant_id}/events/{event_id}/relationships', {
      params: { path: p },
    });
    await ok(
      world.api.PUT('/tenants/{tenant_id}/events/{event_id}/relationships/{other_event_id}', {
        params: {
          path: { ...p, other_event_id: b },
          header: { 'if-match': current.response.headers.get('etag') ?? '' },
        },
        body: { kind, direction: 'outgoing' },
      }),
    );
  }
  await relate(arrival.id, secret.id, 'causes');
  await relate(secret.id, departure.id, 'causes');
  await relate(arrival.id, departure.id, 'order');
  const reader = await signedIn(browser, world.readerSubject);
  await reader.goto(`/entry/?tenant=${world.tenantId}&id=${arrival.id}`);
  const readPanel = reader.locator('[data-event-order]');
  await readPanel.locator('summary').click();
  await expect(
    readPanel.getByText('No shared relationships are available in your view.'),
  ).toBeVisible();
  await expect(
    readPanel.getByRole('button', { name: 'Add relationship', exact: true }),
  ).toHaveCount(0);
  await expect(reader.locator('[data-participants], [data-learning]')).toHaveCount(0);
  const staff = await signedIn(browser, world.subject);
  await staff.goto(`/entry/?tenant=${world.tenantId}&id=${arrival.id}`);
  const panel = staff.locator('[data-event-order]');
  await panel.locator('summary').click();
  const direct = panel
    .locator('.row')
    .filter({ hasText: 'Happened before' })
    .filter({ hasText: departure.name });
  await expect(direct).toContainText('Private relationship');
  await direct.getByRole('button', { name: 'Share relationship', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Relationship shared. Readers still need access to both Events.',
  );
  await reader.reload();
  await readPanel.locator('summary').click();
  await expect(readPanel.getByRole('link', { name: departure.name, exact: true })).toBeVisible();
  await expect(readPanel).not.toContainText(secret.name);
  await readPanel.getByLabel('Find an Event').fill('Departure');
  await readPanel.getByRole('button', { name: 'Search Events', exact: true }).click();
  await readPanel.getByRole('button', { name: departure.name, exact: true }).click();
  await readPanel.getByRole('button', { name: 'Compare Events', exact: true }).click();
  await expect(readPanel).toContainText('Ruled · recorded ordering');
  await expect(readPanel).not.toContainText('Causal · a recorded chain of causes');
  await reader.getByRole('link', { name: 'All Events', exact: true }).click();
  await reader.getByLabel('List order', { exact: true }).selectOption('order');
  await reader.getByRole('button', { name: 'Find Events', exact: true }).click();
  await expect(reader.locator('#content').getByRole('status')).toHaveText('3 Events.');
  await expect(reader.locator('[data-event-list]')).toContainText(
    'Linearized · no visible recorded ordering path',
  );
  await expect(reader.locator('[data-event-list]')).not.toContainText(secret.name);
  await expect(reader.getByText('Participants and causes', { exact: true })).toHaveCount(0);
  await expect(reader.getByText('Causes', { exact: true })).toBeVisible();
  await reader.setViewportSize({ width: 390, height: 844 });
  expect(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );
  await reader.screenshot({
    path: test.info().outputPath('reader-order-phone.png'),
    fullPage: true,
  });
  await direct.getByRole('button', { name: 'Make relationship private', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Relationship is private.');
  await reader.goto(`/entry/?tenant=${world.tenantId}&id=${arrival.id}`);
  await readPanel.locator('summary').click();
  await expect(
    readPanel.getByText('No shared relationships are available in your view.'),
  ).toBeVisible();
  await reader.context().close();
  await staff.context().close();
});

test('players create their own Events and Facts and contribute only their own notes', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.readerSubject);
  await page.goto(`/events/?tenant=${world.tenantId}`);
  await page.getByRole('button', { name: 'New Event', exact: true }).click();
  await page.getByLabel('Event name', { exact: true }).fill('A player records arrival');
  await page.getByRole('button', { name: 'Create Event', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'A player records arrival', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Learning', { exact: true })).toHaveCount(0);
  await page.getByText('Name, link name and audience', { exact: true }).click();
  await page.getByLabel('Entry name', { exact: true }).fill('Arrival, corrected');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Arrival, corrected', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Add note', exact: true }).click();
  await page.getByLabel('Note title', { exact: true }).fill('My recollection');
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('We arrived before supper.');
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByText('We arrived before supper.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit note', exact: true })).toHaveCount(1);
  await page.goto(`/events/?tenant=${world.tenantId}`);
  await page.getByRole('button', { name: 'New Event', exact: true }).click();
  await page.getByLabel('Entry kind', { exact: true }).selectOption('fact');
  await page.getByLabel('Event name', { exact: true }).fill('The harbour has a beacon');
  await page.getByRole('button', { name: 'Create Fact', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'The harbour has a beacon', exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.context().close();
});

test('a note keeps its kind and an untouched Kind and certainty section sends none', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  const entry = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'The lighthouse rumour', kinds: ['event'], parents: [] },
    }),
  );
  const bodies: Record<string, unknown>[] = [];
  page.on('request', (request) => {
    if (/\/information(\/[^/]+)?$/.test(new URL(request.url()).pathname)) {
      const method = request.method();
      if (method === 'POST' || method === 'PATCH') bodies.push(request.postDataJSON() ?? {});
    }
  });
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${entry.id}`);
  await page.getByRole('button', { name: 'Add note', exact: true }).click();
  await page.getByLabel('Note title', { exact: true }).fill('Harbour talk');
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('The keeper is a ghost.');
  const section = page.locator('details.epistemic-section');
  await expect(section).not.toHaveAttribute('open', '');
  const order = await page.evaluate(() => {
    const form = document.querySelector('form');
    const text = form?.querySelector('textarea');
    const details = form?.querySelector('details.epistemic-section');
    return Boolean(
      text && details && text.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  expect(order).toBe(true);
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByText('The keeper is a ghost.', { exact: true })).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  for (const body of bodies) expect(body).not.toHaveProperty('epistemic_kind');

  await page.getByRole('button', { name: 'Edit note', exact: true }).click();
  await page.getByText('Kind and certainty', { exact: true }).click();
  await expect(page.getByLabel('Confidence')).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('form').analyze();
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
  await page.getByLabel('Kind', { exact: true }).fill('rumour');
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit note', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Edit note', exact: true }).click();
  await page.getByText('Kind and certainty', { exact: true }).click();
  await expect(page.getByLabel('Kind', { exact: true })).toHaveValue('rumour');
  await page.context().close();
});

test('a GM adds a verdict in Kind and certainty and the note shows it where it is read', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  const entry = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'The lighthouse inquiry', kinds: ['event'], parents: [] },
    }),
  );
  for (const [title, content] of [
    ['Harbour talk', 'The keeper is a ghost.'],
    ['Keeper seen alive', 'The keeper bought bread today.'],
  ])
    await ok(
      world.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: world.tenantId, entity_id: entry.id } },
        body: {
          title,
          content,
          type: 'note',
          locale: 'en',
          is_public: false,
          // A kind, so the read view shows the section to a GM who plays no character.
          ...(title === 'Harbour talk' ? { epistemic_kind: 'rumour' } : {}),
        },
      }),
    );
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${entry.id}`);
  const card = (title: string) =>
    page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card('Harbour talk').getByRole('button', { name: 'Edit note', exact: true }).click();
  const form = page.locator('form').filter({ has: page.getByLabel('Note title', { exact: true }) });
  await form.getByText('Kind and certainty', { exact: true }).click();
  const section = form.locator('details.epistemic-section');
  await section.getByLabel('Verdict', { exact: true }).selectOption({ label: 'Refutes' });
  await section
    .getByLabel('Evidence note', { exact: true })
    .selectOption({ label: 'Keeper seen alive' });
  await section.getByRole('button', { name: 'Add verdict', exact: true }).click();
  await expect(section.getByText('Verdict saved.', { exact: true })).toBeVisible();
  await expect(section.getByText('Outcome: Refuted', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.reload();
  const read = card('Harbour talk').locator('details.epistemic-section');
  await read.getByText('Kind and certainty', { exact: true }).click();
  await expect(read.getByText('Outcome: Refuted', { exact: true })).toBeVisible();
  await expect(read.getByText(/^Refutes — judged by «Keeper seen alive»/)).toBeVisible();
  await expect(read.getByRole('button', { name: 'Add verdict', exact: true })).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('details.epistemic-section[open]').analyze();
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
  await page.context().close();
});

test('Event creation visibility and participant note audiences remain separate', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(`/events/?tenant=${world.tenantId}`);
  await page.getByRole('button', { name: 'New Event', exact: true }).click();
  await page.getByLabel('Event name', { exact: true }).fill('The participants meet');
  await page.getByLabel('Entry visibility', { exact: true }).selectOption('participants');
  await page.getByRole('button', { name: 'Create Event', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'The participants meet', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Entry visibility', { exact: true })).toHaveValue('participants');
  const id = new URL(page.url()).searchParams.get('id');
  if (!id) throw new Error('Missing Event identity');
  const audience = await ok(
    world.api.GET('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: { path: { tenant_id: world.tenantId, entity_id: id } },
    }),
  );
  expect(audience.shared_with_participants).toBe(true);
  expect(audience.is_public).toBe(false);
  await page.getByRole('button', { name: 'Add note', exact: true }).click();
  await page.getByLabel('Note title', { exact: true }).fill('Shared recollection');
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('The lantern was blue.');
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(page.getByText('The lantern was blue.', { exact: true })).toBeVisible();
  await page.getByText('Who can read this', { exact: true }).click();
  await page.getByLabel('Participants in this Event', { exact: true }).check();
  await page.getByRole('button', { name: 'Save audience', exact: true }).click();
  await expect(page.getByText('Audience saved.', { exact: true })).toBeVisible();
  await page.getByLabel('Entry visibility', { exact: true }).selectOption('restricted');
  await page.getByRole('button', { name: 'Save Event visibility', exact: true }).click();
  await expect(page.getByLabel('Entry visibility', { exact: true })).toHaveValue('restricted');
  await page.context().close();
});

test('Event managers create an ordinary group snapshot including an untracked NPC', async ({
  browser,
}) => {
  const world = await buildWorld();
  const tenant_id = world.tenantId;
  const event = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id } },
      body: { name: 'The council gathers', kinds: ['event'], parents: [] },
    }),
  );
  const being = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id } },
      body: { name: 'Untracked guide', kinds: ['being'], parents: [] },
    }),
  );
  const roster = await world.api.GET('/tenants/{tenant_id}/events/{event_id}/participants', {
    params: { path: { tenant_id, event_id: event.id } },
  });
  await ok(
    world.api.PUT('/tenants/{tenant_id}/events/{event_id}/participants/{being_id}', {
      params: {
        path: { tenant_id, event_id: event.id, being_id: being.id },
        header: { 'if-match': roster.response.headers.get('etag') ?? '' },
      },
    }),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/entry/?tenant=${tenant_id}&id=${event.id}`);
  const participants = page.locator('[data-participants]');
  await participants.getByText('Participating beings', { exact: true }).click();
  await participants.getByText('Create group from event participants', { exact: true }).click();
  await expect(
    participants.getByText('1 participating being(s) will be copied.', { exact: true }),
  ).toBeVisible();
  await expect(
    participants.getByText(/Groups and their members are readable by library participants/),
  ).toBeVisible();
  await participants.getByLabel('Group name', { exact: true }).fill('Council companions');
  await participants.getByRole('button', { name: 'Create group', exact: true }).click();
  const open = participants.getByRole('link', { name: 'Council companions', exact: true });
  await expect(open).toBeVisible();
  const groupId = new URL(
    (await open.getAttribute('href')) ?? '',
    'http://example.test',
  ).searchParams.get('id');
  if (!groupId) throw new Error('Group identity missing');
  const members = await ok(
    world.api.GET('/tenants/{tenant_id}/groups/{group_entity_id}/members', {
      params: { path: { tenant_id, group_entity_id: groupId } },
    }),
  );
  expect(members.map((member) => member.id)).toEqual([being.id]);
  const tracked = await world.api.GET('/tenants/{tenant_id}/characters/{character_id}', {
    params: { path: { tenant_id, character_id: being.id } },
  });
  expect(tracked.response.status).toBe(404);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.context().close();
});

test('the Events time filter marks the days things are dated on and keeps the Events inside a range', async ({
  browser,
}) => {
  const world = await buildWorld();
  const before = world.definition.segments
    .slice(0, 5)
    .reduce((sum: number, s: { days: number }) => sum + s.days, 0);
  const storm = before + 17;
  const base = `/events/?tenant=${world.tenantId}&calendar=${world.calendarId}&year=3286`;
  const page = await signedIn(browser, world.subject);
  await page.goto(base);
  await expect(page.locator('.time-filter-marks > i').first()).toBeAttached();
  await expect(
    page.locator('[data-event-list] > li').filter({ hasText: 'Harbour storm' }),
  ).toBeVisible();
  await page.goto(`${base}&from=${storm - 3}&to=${storm + 3}`);
  await expect(page.getByText('Harbour storm', { exact: true })).toBeVisible();
  await expect(page.locator('.time-filter-out')).toContainText(' to ');
  await page.goto(`${base}&from=1&to=${storm - 5}`);
  await expect(page.getByText('No Events match these filters.', { exact: true })).toBeVisible();
  // A handle moves by key, and Any time clears the range.
  const to = page.getByRole('slider', { name: 'To', exact: true });
  await to.focus();
  await to.press('End');
  await expect(page.getByText('Harbour storm', { exact: true })).toBeVisible();
  // A range over the whole year is any time, and the handles stand at its two ends.
  await expect(page.locator('.time-filter-out')).toHaveText('Any time');
  await expect(page.getByRole('slider', { name: 'From', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '1',
  );
});

test('the month arrows carry on into the neighbouring year at the ends of a year', async ({
  browser,
}) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-1`,
  );
  await expect(segmentChip(page, 'Rimsep')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Previous month', exact: true }).click();
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3285');
  await expect(segmentChip(page, 'Rimsep')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.seg-chip[aria-pressed="true"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next month', exact: true }).click();
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3286');
  await expect(segmentChip(page, 'Rimsep')).toHaveAttribute('aria-pressed', 'true');
});

test('a day mark says what kind of thing is on the day', async ({ browser }) => {
  const world = await buildWorld();
  const page = await signedIn(browser, world.subject);
  await page.goto(
    `/calendar/?tenant=${world.tenantId}&id=${world.calendarId}&year=3286&segment=segment-6`,
  );
  // The month has a note (the 16th) and an Event (the 17th), and nothing it would call a Fact.
  await expect(page.locator('.day-mark--note').first()).toBeAttached();
  await expect(page.locator('.day-mark--event').first()).toBeAttached();
  await expect(page.locator('.day-mark--fact')).toHaveCount(0);
  // The panel names the kinds too: the Event is under Events, and Facts says there are none.
  await page.getByRole('button', { name: '17 Quirm 3286', exact: true }).click();
  const panel = page.locator('aside');
  await expect(panel.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Harbour storm', exact: true })).toBeVisible();
  await expect(panel.getByText('No Facts dated here.', { exact: true })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Recurring', exact: true })).toBeVisible();
  await expect(panel.getByText('Nothing recurs on this day.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '18 Quirm 3286', exact: true }).click();
  await expect(panel.getByRole('link', { name: /Harbour feast/ })).toBeVisible();
});

test('an Event says which Sessions presented it in a played Scene', async ({ browser }) => {
  const world = await buildWorld();
  const events = await ok(
    world.api.GET('/tenants/{tenant_id}/events', {
      params: { path: { tenant_id: world.tenantId }, query: { q: 'Harbour storm' } },
    }),
  );
  const storm = events.items[0];
  expect(storm).toBeDefined();
  const campaign = await ok(
    world.api.POST('/tenants/{tenant_id}/campaigns', {
      params: { path: { tenant_id: world.tenantId } },
      body: {
        name: 'The harbour job',
        slug: 'the-harbour-job',
        description: '',
        game_system: 'test',
        secret: false,
      },
    }),
  );
  await ok(
    world.api.PUT('/tenants/{tenant_id}/campaigns/{campaign_id}/gms/{user_id}', {
      params: {
        path: { tenant_id: world.tenantId, campaign_id: campaign.id, user_id: world.ownerId },
      },
    }),
  );
  const session = await ok(
    world.api.POST('/tenants/{tenant_id}/sessions', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'The blackout', campaign_id: campaign.id, start_period_id: null },
    }),
  );
  const scene = await ok(
    world.api.POST('/tenants/{tenant_id}/scenes', {
      params: { path: { tenant_id: world.tenantId } },
      body: { name: 'The lamps go out', is_public: false },
    }),
  );
  const fresh = await world.api.GET('/tenants/{tenant_id}/sessions/{session_id}', {
    params: { path: { tenant_id: world.tenantId, session_id: session.id } },
  });
  const played = await ok(
    world.api.POST('/tenants/{tenant_id}/sessions/{session_id}/scenes', {
      params: {
        path: { tenant_id: world.tenantId, session_id: session.id },
        header: { 'if-match': fresh.response.headers.get('etag') ?? '' },
      },
      body: {
        scene_entity_id:
          (scene as { entity_id?: string; id?: string }).entity_id ?? (scene as { id: string }).id,
        is_shared: false,
      },
    }),
  );
  const appearance = played.scenes[0];
  const again = await world.api.GET('/tenants/{tenant_id}/sessions/{session_id}', {
    params: { path: { tenant_id: world.tenantId, session_id: session.id } },
  });
  await ok(
    world.api.POST(
      '/tenants/{tenant_id}/sessions/{session_id}/scenes/{appearance_id}/presentations',
      {
        params: {
          path: {
            tenant_id: world.tenantId,
            session_id: session.id,
            appearance_id: appearance?.id ?? '',
          },
          header: { 'if-match': again.response.headers.get('etag') ?? '' },
        },
        body: { event_id: storm?.entity_id ?? '', is_shared: false },
      },
    ),
  );
  const page = await signedIn(browser, world.subject);
  await page.goto(`/entry/?tenant=${world.tenantId}&id=${storm?.entity_id}`);
  const card = page.locator('section.card', { hasText: 'Where it was presented' });
  await expect(card.getByRole('link', { name: 'The blackout', exact: true })).toHaveAttribute(
    'href',
    /\/session\/\?tenant=.*&id=/,
  );
  await expect(card).toContainText('The lamps go out');
  // An Event no Scene presented says nothing of the kind.
  const other = events.items.find((e) => e.entity_id !== storm?.entity_id);
  if (other) {
    await page.goto(`/entry/?tenant=${world.tenantId}&id=${other.entity_id}`);
    await expect(page.getByText('Where it was presented', { exact: true })).toHaveCount(0);
  }
});

test('a visitor who is not signed in can still choose the appearance, from the palette', async ({
  browser,
}) => {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByRole('button', { name: /Search or go anywhere/ }).click();
  await page.getByRole('option', { name: /Change theme/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Appearance' });
  await dialog
    .getByRole('radiogroup', { name: 'Theme' })
    .getByRole('radio', { name: 'Dark' })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a player sets how sure their character is where they read a GM note it knows', async ({
  browser,
}) => {
  const world = await buildWorld();
  const tenant_id = world.tenantId;
  const seat = (await ok(world.reader.GET('/me'))).players.find((p) => p.tenant_id === tenant_id);
  if (!seat) throw new Error('The reader has no seat');
  const character = await ok(
    world.api.POST('/tenants/{tenant_id}/characters', {
      params: { path: { tenant_id } },
      body: { name: 'Wren', owner_player_id: seat.id, player_ids: [] },
    }),
  );
  const event = await ok(
    world.api.POST('/tenants/{tenant_id}/entities', {
      params: { path: { tenant_id } },
      body: { name: 'Talk at the docks', kinds: ['event'], parents: [] },
    }),
  );
  await ok(
    world.api.PUT('/tenants/{tenant_id}/entities/{entity_id}/audience', {
      params: {
        path: { tenant_id, entity_id: event.id },
        header: { 'if-match': `W/"${event.updated_at}"` },
      },
      body: { is_public: true },
    }),
  );
  async function note(title: string, content: string, isPublic: boolean) {
    return ok(
      world.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id, entity_id: event.id } },
        body: {
          title,
          type: 'note',
          is_public: isPublic,
          content,
          locale: 'en',
          epistemic_kind: 'rumour',
        },
      }),
    );
  }
  const known = await note('Harbour whisper', 'The keeper hides a key.', false);
  await note('Public talk', 'The beacon is lit nightly.', true);
  await ok(
    world.api.PUT('/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}', {
      params: {
        path: { tenant_id, information_id: known.id, knower_entity_id: character.entity_id },
      },
    }),
  );
  // The second note is open to everyone, but Wren does not know it.

  const page = await signedIn(browser, world.readerSubject);
  await page.goto(`/entry/?tenant=${tenant_id}&id=${event.id}`);
  const card = (title: string) =>
    page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const whisper = card('Harbour whisper');
  await expect(whisper.getByRole('button', { name: 'Edit note', exact: true })).toHaveCount(0);
  const section = whisper.locator('details.epistemic-section');
  await expect(section).not.toHaveAttribute('open', '');
  await section.getByText('Kind and certainty', { exact: true }).click();
  await expect(section.getByText('Kind: rumour', { exact: true })).toBeVisible();
  const confidence = section.getByLabel('How sure Wren is');
  await expect(confidence).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('details.epistemic-section[open]').analyze();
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
  await confidence.fill('80');
  await section.getByRole('button', { name: 'Save how sure', exact: true }).click();
  await expect(section.getByRole('status')).toHaveText('Saved.');
  await page.reload();
  await whisper.locator('details.epistemic-section').getByText('Kind and certainty').click();
  await expect(whisper.getByLabel('How sure Wren is')).toHaveValue('80');

  const talk = card('Public talk').locator('details.epistemic-section');
  await talk.getByText('Kind and certainty', { exact: true }).click();
  await expect(talk.getByText('Kind: rumour', { exact: true })).toBeVisible();
  await expect(talk.getByLabel(/How sure/)).toHaveCount(0);
  await page.context().close();
});
