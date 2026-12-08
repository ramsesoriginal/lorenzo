import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { apiAs, ok, refreshTokenFor } from './support/api.ts';
import { API_URL, REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

/** The plus after the last part of a page, where "Add text" and "Add picture" are. */
async function addTextAtEnd(page: Page) {
  await page.getByRole('button', { name: 'Add a block here' }).last().click();
  await page.getByRole('menuitem', { name: 'Add text' }).click();
}

/** The signed-in writer's API client for each page `world` opens, for the helpers below. */
const apis = new WeakMap<Page, Awaited<ReturnType<typeof apiAs>>>();

/** Most tests type into the source, so their accounts are set to Show the source; a new account
 * opens formatted (ADR 0538). */
const SOURCE = { name: 'lorenzo:writing:layout', value: 'source' };

async function world(browser: Browser, { start = true, source = true } = {}) {
  const subject = `writer-${randomUUID()}`;
  const owner = await apiAs(`owner-${randomUUID()}`, ['tenant_creator']);
  const tenant = await ok(
    owner.POST('/tenants', { body: { name: `Writing library ${randomUUID()}` } }),
  );
  const api = await apiAs(subject);
  const user = await ok(api.GET('/me'));
  await ok(
    owner.POST('/tenants/{tenant_id}/memberships', {
      params: { path: { tenant_id: tenant.id } },
      body: { user_id: user.id, role: 'author' },
    }),
  );
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: SITE_URL,
          localStorage: [
            { name: REFRESH_TOKEN_KEY, value: await refreshTokenFor(subject) },
            ...(source ? [SOURCE] : []),
          ],
        },
      ],
    },
  });
  const page = await context.newPage();
  apis.set(page, api);
  await page.goto(`/?tenant=${tenant.id}`);
  if (start) {
    await startAs(page, 'scene', 'Across the water');
    // Initial sign-in, entry authorization and bundle creation can exceed five seconds on a cold
    // API.
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible({
      timeout: 15000,
    });
  }
  return { api, owner, user, subject, tenant, page, context };
}

const STARTS: Record<string, string> = {
  scene: 'A single scene',
  chapter: 'A chapter on its own',
  carrier: 'An in-world document',
  biography: 'A character’s account',
};

/** An item of the work page's ⋯ menu, "More for this work" (ADR 0536). */
async function more(page: Page, item: string) {
  await page.getByRole('button', { name: 'More for this work', exact: true }).click();
  await page.getByRole('menu').getByText(item, { exact: true }).click();
}

/** The work's outline and its settings, a place on the page reached from ⋯ (ADR 0536). */
const outlineSettings = (page: Page) => more(page, 'Contents and numbering…');

/**
 * Details is a context helper, closed until asked for with Ctrl+Alt+I or from ⋯ (ADR 0536). The
 * keys, not the menu: a menu runs its item on a timer, and some tests stop the clock. Read has no
 * Details: there the reading's own controls are on the page.
 */
async function openDetails(page: Page) {
  const work = page.locator('.work[data-mode]');
  await work.waitFor({ state: 'attached', timeout: 15000 });
  if ((await work.getAttribute('data-mode')) === 'read') return;
  const drawer = page.locator('#side-views');
  await drawer.waitFor({ state: 'attached', timeout: 15000 });
  if ((await drawer.getAttribute('data-open')) !== 'true')
    await page.keyboard.press('ControlOrMeta+Alt+i');
  await expect(drawer).toHaveAttribute('data-open', 'true');
}

/** The Undo of the toast that says `title`: one undo history for the page (ADR 0540). */
const undoToast = (page: Page, title: string | RegExp) =>
  page
    .getByRole('status')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Undo', exact: true });

/** The rail's row for the part named `name`, the line itself, not the parts nested in it. */
const railRow = (page: Page, name: string) =>
  page
    .locator('.rail-row')
    .filter({ has: page.locator('.t', { hasText: new RegExp(`^${name}$`) }) });

/** A Book with Chapters `names`, each holding its own name as its text, on the Edition's page. */
async function bookWith(page: Page, tenant: string, names: string[]) {
  await page.goto(`/?tenant=${tenant}`);
  await startAs(page, 'book', 'One page book');
  const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
  await expect(text).toBeVisible();
  await outlineSettings(page);
  for (const name of names) {
    await page.getByLabel('New chapter title').fill(name);
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await expect(railRow(page, name)).toBeVisible();
  }
  for (const name of names) {
    await railRow(page, name).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await text.fill(`${name} words here.`);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  }
  return text;
}

/**
 * Nothing on the page is wider than the window. Polled: the page lays itself out again when a media
 * query changes, which is just after the window does.
 */
const fits = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);

async function startAs(page: Page, kind: string, title: string) {
  if (kind === 'book') {
    // An empty Book on its Edition's page, for the tests of what a Book does. Home's "Write a book"
    // also makes Chapter 1 and opens it (RFC 0058 Q1); its own test covers that.
    const tenant = new URL(page.url()).searchParams.get('tenant');
    const api = apis.get(page);
    if (!tenant || !api) throw new Error('A Book is started from the shelf of a world');
    const book = await ok(
      api.POST('/tenants/{tenant_id}/writing/books', {
        params: { path: { tenant_id: tenant } },
        body: { id: randomUUID(), first_edition_id: randomUUID(), name: title },
      }),
    );
    await page.goto(`/write/?tenant=${tenant}&entry=${book.editions[0]?.id}`);
    return;
  }
  // Home names nothing: a new work opens as "Untitled", and is named on its own page.
  await page.getByRole('button', { name: 'Start something else', exact: true }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${STARTS[kind]}:`) }).click();
  if (!title) return;
  await expect(
    page.getByRole('heading', { level: 1, name: 'Untitled', exact: true }),
  ).toBeVisible();
  await more(page, 'Rename…');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
}

test('writing saves, preserves focus, and recovers an earlier saved revision', async ({
  browser,
}) => {
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The river remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await expect(text).toBeFocused();
    await text.fill('The river remembers every crossing.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // History and compare: the latest saved version against the page, word by word (M13).
    await more(page, 'History and compare…');
    await expect(page.getByRole('heading', { level: 1, name: /^History of/ })).toBeFocused();
    await expect(page.locator('.history-column ins')).toHaveText('every crossing');
    await page.getByRole('button', { name: 'Load this version as a draft' }).click();
    await expect(text).toHaveValue('The river remembers.');
    // Loading a version is a change like any other: it saves by itself, and can be undone.
    await expect(undoToast(page, /^Loaded the version of/)).toBeVisible();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'The river remembers.',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    const audit = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(audit.violations).toEqual([]);
    await more(page, 'Focus');
    await expect(page.locator('[data-site-header]')).toBeHidden();
    await page.getByRole('button', { name: 'Leave focus', exact: true }).click();
    await expect(page.locator('[data-site-header]')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('unsent text survives reload and typing during a save is not overwritten', async ({
  browser,
}) => {
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await page.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await text.fill('A draft kept in this browser.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'A draft kept in this browser.',
    );
    await page.unroute(`${API_URL}/tenants/**/payloads/*`);
    await page.getByRole('button', { name: 'Save now', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    await page.route(`${API_URL}/tenants/**/payloads/*`, async (route) => {
      if (route.request().method() === 'PATCH') {
        entered();
        await held;
      }
      await route.continue();
    });
    await text.fill('First in flight.');
    await started;
    await text.fill('Still writing while it saves.');
    release();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await expect(text).toHaveValue('Still writing while it saves.');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Still writing while it saves.',
    );
  } finally {
    await context.close();
  }
});

test('a concurrent edit stops autosave and keeps both versions for review', async ({ browser }) => {
  const { api, tenant, page, context } = await world(browser);
  try {
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const entity = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
        params: { path: { tenant_id: tenant.id, entity_id: entry } },
      }),
    );
    const payload = entity.information.find((i) => i.type === 'manuscript')?.payloads[0];
    if (!payload) throw new Error('No manuscript');
    await ok(
      api.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
        params: {
          path: { tenant_id: tenant.id, payload_id: payload.id },
          header: { 'if-match': `W/"${payload.updated_at}"` },
        },
        body: { content: 'Written in another tab.' },
      }),
    );
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('My unsent version.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'changed elsewhere',
    );
    await expect(page.locator('pre')).toHaveText('Written in another tab.');
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'My unsent version.',
    );
    await page.getByRole('button', { name: 'Continue with my draft' }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'My unsent version.',
    );
  } finally {
    await context.close();
  }
});

test('an unsent picture survives reload and saves with its text', async ({ browser }) => {
  const { page, context } = await world(browser);
  try {
    await page.route(`${API_URL}/tenants/**/information/*/payloads`, (route) => route.abort());
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    );
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'idea.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await page.reload();
    await expect(page.getByRole('button', { name: 'Block options' }).last()).toBeVisible();
    await page.unroute(`${API_URL}/tenants/**/information/*/payloads`);
    await page.getByRole('button', { name: 'Save now', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Block options' }).last()).toBeVisible();
  } finally {
    await context.close();
  }
});

test('revoking the Author role hides the draft instead of restoring local text', async ({
  browser,
}) => {
  const { owner, user, tenant, page, context } = await world(browser);
  try {
    await page.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Private pending work.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await ok(
      owner.DELETE('/tenants/{tenant_id}/memberships/{user_id}', {
        params: { path: { tenant_id: tenant.id, user_id: user.id } },
      }),
    );
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Private pending work.');
  } finally {
    await context.close();
  }
});

test('browser storage failure is visible while server saving remains possible', async ({
  browser,
}) => {
  const { page, context } = await world(browser);
  try {
    await page.addInitScript(() => {
      indexedDB.open = () => {
        throw new DOMException('No storage', 'QuotaExceededError');
      };
    });
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Browser recovery is unavailable');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Still saved on the server.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Still saved on the server.',
    );
  } finally {
    await context.close();
  }
});

test('two open tabs retain independent unsent versions', async ({ browser }) => {
  const { page, context } = await world(browser);
  try {
    await context.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    const second = await context.newPage();
    await second.goto(page.url());
    await expect(second.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('First tab draft.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await second
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Second tab draft.');
    await expect(second.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await second.reload();
    await openDetails(second);
    await second
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await expect(second.getByText('Other unsent drafts', { exact: true })).toBeVisible();
    const values = await second.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const open = indexedDB.open('lorenzo-writing-drafts');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const request = db.transaction('versions').objectStore('versions').getAll();
            request.onsuccess = () => {
              db.close();
              resolve(request.result.map((row) => row.draft.payloads[0].content));
            };
          };
        }),
    );
    expect(values).toContain('First tab draft.');
    expect(values).toContain('Second tab draft.');
  } finally {
    await context.close();
  }
});

test('changing accounts in the same browser does not load another author draft', async ({
  browser,
}) => {
  const { owner, tenant, page, context } = await world(browser);
  try {
    await page.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Only the first author typed this.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    const subject = `other-author-${randomUUID()}`;
    const other = await apiAs(subject);
    const user = await ok(other.GET('/me'));
    await ok(
      owner.POST('/tenants/{tenant_id}/memberships', {
        params: { path: { tenant_id: tenant.id } },
        body: { user_id: user.id, role: 'author' },
      }),
    );
    const token = await refreshTokenFor(subject);
    await page.evaluate(
      ({ key, token, source }) => {
        localStorage.clear();
        localStorage.setItem(key, token);
        localStorage.setItem(source.name, source.value);
      },
      { key: REFRESH_TOKEN_KEY, token, source: SOURCE },
    );
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue('');
    await expect(page.locator('body')).not.toContainText('Only the first author typed this.');
  } finally {
    await context.close();
  }
});

test('a long manuscript keeps the caret and saves without replacing the editor', async ({
  browser,
}, testInfo) => {
  const { api, tenant, page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const source = 'A long journey begins beside the river.\n'.repeat(7000);
    // Seed through the API: Chromium's insertText for this many lines also stalls in a
    // bare textarea. Exercise opening, typing and saving a book-length manuscript here.
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const entity = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
        params: { path: { tenant_id: tenant.id, entity_id: entry } },
      }),
    );
    const payload = entity.information.find((i) => i.type === 'manuscript')?.payloads[0];
    if (!payload) throw new Error('No manuscript');
    await ok(
      api.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
        params: {
          path: { tenant_id: tenant.id, payload_id: payload.id },
          header: { 'if-match': `W/"${payload.updated_at}"` },
        },
        body: { content: source },
      }),
    );
    await page.reload();
    await expect(text).toHaveValue(source);
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await text.focus();
    await text.press('Control+End');
    await text.press('a');
    const before = await text.evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved', {
      timeout: 15000,
    });
    await expect(text).toBeFocused();
    expect(await text.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(before);
    await expect(page.getByText('Session progress · +1 word', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('writing-desktop.png'), fullPage: false });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: testInfo.outputPath('writing-phone.png'), fullPage: false });
  } finally {
    await context.close();
  }
});

test('a Book has nested Chapters, mixed reading order and independent Editions', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Journeys');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill('Before departure.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const firstEdition = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    await page.getByLabel('New chapter title').fill('Departure');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await page.getByRole('link', { name: 'Departure', exact: true }).click();
    await manuscript.fill('The boat left.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await outlineSettings(page);
    await page.getByLabel('New chapter title').fill('At the shore');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await page.getByRole('link', { name: 'At the shore', exact: true }).click();
    await manuscript.fill('A light remained.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${firstEdition}&view=outline`);
    await page.getByRole('button', { name: 'Up: Departure', exact: true }).click();
    await expect(page.locator('ol > li').first()).toContainText('Departure');
    // Removing a Chapter preserves its subtree, which can be found and placed again.
    await page.getByRole('button', { name: 'Remove from outline', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Departure', exact: true })).toHaveCount(0);
    await page.getByText('Place an existing Chapter', { exact: true }).click();
    await page.getByLabel('Find a Chapter', { exact: true }).fill('Departure');
    await page.getByRole('button', { name: 'Find Chapters', exact: true }).click();
    await page.getByRole('button', { name: 'Departure', exact: true }).click();
    await page.getByRole('button', { name: 'Up: Departure', exact: true }).click();
    await expect(page.locator('ol > li').first()).toContainText('Departure');
    await page.screenshot({ path: test.info().outputPath('outline-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toHaveText(
      /Departure.*The boat left.*At the shore.*A light remained.*Before departure\./s,
    );
    await outlineSettings(page);
    await page.getByText('Editions', { exact: true }).click();
    await page.getByLabel('New edition title').fill('Revised edition');
    await page.getByRole('button', { name: 'Create independent edition', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Revised edition', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Departure', exact: true }).click();
    await expect(manuscript).toHaveValue('The boat left.');
    await manuscript.fill('The boat waited.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${firstEdition}&view=read`);
    await expect(page.locator('article')).toContainText('The boat left.');
    await expect(page.locator('article')).not.toContainText('The boat waited.');
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('reading-phone.png'), fullPage: true });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('reusing a Scene keeps tellings independent and supports a viewpoint biography', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The river remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const sceneId = new URL(page.url()).searchParams.get('entry');
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'biography', 'Ferryman');
    await text.fill('He knows every crossing.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('link', { name: 'Ferryman', exact: true })).toBeVisible();
    await startAs(page, 'book', 'River book');
    await expect(page.getByRole('heading', { name: 'River book', exact: true })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    for (let n = 0; n < 2; n++) {
      await page.getByText('Use a Scene', { exact: true }).click();
      await page.getByLabel('Find a Scene', { exact: true }).fill('Across the water');
      await page.getByRole('button', { name: 'Find Scenes', exact: true }).click();
      await page.getByRole('button', { name: 'Across the water', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Across the water', exact: true })).toHaveCount(
        n + 1,
      );
    }
    await page.getByRole('link', { name: 'Across the water', exact: true }).first().click();
    await expect(page.locator('article')).toContainText('The river remembers.');
    // A telling that uses the Scene's manuscript has its Details on the page, not in a drawer.
    await page.getByText('Details', { exact: true }).click();
    await page.getByText('Viewpoint', { exact: true }).click();
    await page.getByLabel('Viewpoint', { exact: true }).fill('Ferryman');
    await page.getByRole('button', { name: 'Find viewpoint', exact: true }).click();
    await page.getByRole('button', { name: 'Ferryman', exact: true }).click();
    await expect(page.getByText('Viewpoint: Ferryman', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('telling-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Make independent', exact: true }).click();
    await expect(text).toHaveValue('The river remembers.');
    await text.fill('The ferryman remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=read`);
    await expect(page.locator('article')).toHaveText(
      /The ferryman remembers.*The river remembers/s,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: test.info().outputPath('tellings-phone.png'), fullPage: true });
    await page.goto(`/?tenant=${tenant.id}&entry=${sceneId}`);
    await expect(text).toHaveValue('The river remembers.');
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('an invited reviewer reads one Edition, writes private notes and loses access on revocation', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  const subject = `reviewer-${randomUUID()}`;
  const reviewer = await apiAs(subject);
  await ok(reviewer.GET('/me'));
  const reviewContext = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: SITE_URL,
          localStorage: [
            { name: REFRESH_TOKEN_KEY, value: await refreshTokenFor(subject) },
            SOURCE,
          ],
        },
      ],
    },
  });
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'A review copy');
    await expect(page.getByRole('heading', { name: 'A review copy', exact: true })).toBeVisible();
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The river remembers the old bridge.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await page.getByRole('link', { name: 'Review and reviewers', exact: true }).click();
    await expect(page.locator('article')).toContainText('The river remembers the old bridge.');
    const reviewUrl = page.url();
    await page.getByText('Reviewers', { exact: true }).click();
    await page.getByLabel('Reviewer email').fill(`${subject}@e2e.test`);
    await page.getByRole('button', { name: 'Add reviewer', exact: true }).click();
    await expect(page.getByText(`${subject}@e2e.test`, { exact: false }).last()).toBeVisible();
    const reviewPage = await reviewContext.newPage();
    await reviewPage.goto(reviewUrl);
    await expect(reviewPage.locator('article')).toContainText(
      'The river remembers the old bridge.',
    );
    await expect(reviewPage.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveCount(
      0,
    );
    await reviewPage.getByText('Word count', { exact: true }).click();
    await expect(
      reviewPage.getByText('Assembled manuscript · 6 words', { exact: true }),
    ).toBeVisible();
    await reviewPage
      .getByLabel('Review note', { exact: true })
      .fill('Could the bridge appear earlier?');
    await reviewPage.getByRole('button', { name: 'Save note', exact: true }).click();
    await expect(
      reviewPage.getByText('Could the bridge appear earlier?', { exact: true }).first(),
    ).toBeVisible();
    await reviewPage.getByRole('button', { name: 'Edit your note', exact: true }).click();
    await reviewPage
      .getByLabel('Review note', { exact: true })
      .fill('Could the bridge appear in Chapter one?');
    await reviewPage.getByRole('button', { name: 'Save note', exact: true }).click();
    await expect(
      reviewPage.getByText('Could the bridge appear in Chapter one?', { exact: true }).first(),
    ).toBeVisible();
    await reviewPage.getByRole('button', { name: 'Export', exact: true }).focus();
    await reviewPage.getByRole('button', { name: 'Export', exact: true }).press('Enter');
    const exportPanel = reviewPage.getByRole('dialog', { name: 'Export' });
    await exportPanel.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(exportPanel.locator('article')).toContainText(
      'The river remembers the old bridge.',
    );
    await expect(exportPanel.locator('article')).not.toContainText('Could the bridge');
    const exported = reviewPage.waitForEvent('download');
    await exportPanel.getByRole('button', { name: 'Download LorenzoScript' }).click();
    expect(await (await exported).failure()).toBeNull();
    await exportPanel.getByRole('button', { name: 'Close' }).click();
    await expect(exportPanel).toBeHidden();
    await reviewPage.screenshot({
      path: test.info().outputPath('review-desktop.png'),
      fullPage: true,
    });
    await reviewPage.setViewportSize({ width: 390, height: 844 });
    expect(
      (await new AxeBuilder({ page: reviewPage }).exclude('.shell-bottom').analyze()).violations,
    ).toEqual([]);
    await reviewPage.screenshot({
      path: test.info().outputPath('review-phone.png'),
      fullPage: true,
    });
    await reviewPage
      .getByRole('button', { name: /^Add note on /i })
      .first()
      .click();
    await expect(
      reviewPage.getByText(/Your notes are private: only you and the Authors/),
    ).toBeVisible();
    await expect(reviewPage.getByLabel('Note on', { exact: true })).not.toHaveValue('');
    await reviewPage.emulateMedia({ colorScheme: 'dark' });
    await reviewPage.reload();
    await reviewPage
      .getByRole('button', { name: /^Add note on /i })
      .first()
      .click();
    await expect(reviewPage.getByLabel('Note on', { exact: true })).toBeVisible();
    expect(
      (await new AxeBuilder({ page: reviewPage }).exclude('.shell-bottom').analyze()).violations,
    ).toEqual([]);
    for (const name of ['Save note', 'Close']) {
      const box = await reviewPage.getByRole('button', { name, exact: true }).first().boundingBox();
      expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    }
    await reviewPage.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    await expect(
      page.getByText('Could the bridge appear in Chapter one?', { exact: true }),
    ).toBeVisible();
    await page.getByText('Reviewers', { exact: true }).click();
    await page.getByRole('button', { name: 'Revoke review access', exact: true }).click();
    // An already-open review is cleared by its next periodic authorization check.
    await expect(reviewPage.locator('article')).toHaveCount(0, { timeout: 40000 });
    await expect(reviewPage.getByRole('alert')).toBeVisible();
    await expect(reviewPage.getByRole('alert')).toContainText('no longer open to you');
    await expect(reviewPage.getByLabel('Review note', { exact: true })).toHaveCount(0);
    await expect(reviewPage.getByText('Word count', { exact: true })).toHaveCount(0);
    await reviewPage.reload();
    await expect(reviewPage.getByRole('alert')).toBeVisible();
    await expect(reviewPage.locator('article')).toHaveCount(0);
  } finally {
    await reviewContext.close();
    await context.close();
  }
});

test('move a Chapter into another Chapter, promote it and recover an unassigned draft', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Moving book');
    await expect(page.getByRole('heading', { name: 'Moving book', exact: true })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    for (const title of ['Arrival', 'Departure']) {
      await page.getByLabel('New chapter title').fill(title);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
    }
    await page.getByRole('link', { name: 'Arrival', exact: true }).click();
    const arrival = new URL(page.url()).searchParams.get('entry');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The harbour is quiet.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByLabel('Move: Arrival', { exact: true }).click();
    await page.getByLabel('Destination for Arrival').fill('Departure');
    await page.getByRole('button', { name: 'Find destination', exact: true }).click();
    await page.getByRole('button', { name: 'Departure', exact: true }).click();
    await page.getByRole('button', { name: 'Move here', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Arrival', exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: 'Departure', exact: true }).click();
    await outlineSettings(page);
    await page.getByLabel('Move: Arrival', { exact: true }).click();
    await page.getByRole('button', { name: 'Promote one level', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Arrival', exact: true })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByLabel('Move: Arrival', { exact: true }).click();
    await page.getByRole('button', { name: 'Make unassigned', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Arrival', exact: true })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${arrival}&view=outline`);
    await page.getByLabel('Move: Arrival', { exact: true }).click();
    await page.getByLabel('Destination for Arrival').fill('Moving book');
    await page.getByRole('button', { name: 'Find destination', exact: true }).click();
    await page.getByRole('button', { name: 'Moving book', exact: true }).click();
    await page.screenshot({ path: test.info().outputPath('move-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('move-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Move here', exact: true }).click();
    await expect(page.getByLabel('Destination for Arrival')).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=read`);
    await expect(page.locator('article')).toContainText('The harbour is quiet.');
  } finally {
    await context.close();
  }
});

test('extract complete prose and a child into a Chapter without changing the reading', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Collected journeys');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const prose = 'A **whole** passage[^a].\n\n[^a]: The local footnote stays.';
    await manuscript.fill(prose);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const edition = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    await page.getByLabel('New chapter title').fill('The crossing');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await page.getByRole('link', { name: 'The crossing', exact: true }).click();
    await manuscript.fill('The boat reached the shore.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByText('Extract a Chapter', { exact: true }).click();
    await page.getByLabel('First element', { exact: true }).selectOption('0');
    await page.getByLabel('Last element', { exact: true }).selectOption('1');
    await page.getByLabel('Extracted chapter title', { exact: true }).fill('At sea');
    await page.screenshot({
      path: test.info().outputPath('extraction-desktop.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('extraction-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Extract Chapter', exact: true }).click();
    await expect(page.getByRole('link', { name: 'At sea', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'The crossing', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('The local footnote stays.');
    await expect(page.locator('article')).toContainText('The boat reached the shore.');
    await outlineSettings(page);
    await page.getByRole('link', { name: 'At sea', exact: true }).click();
    await expect(manuscript).toHaveValue(prose);
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await expect(page.getByText('Session progress · 0 words', { exact: true })).toBeVisible();
    await outlineSettings(page);
    await expect(page.getByRole('link', { name: 'The crossing', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('split saved prose safely and extract its second part into a Chapter', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'A divided journey');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const first =
      '# Dawn\n\nFirst 🐉[^a].\n\n- One\n\n  Still the same list.\n\n[^a]: A local note.\n\n';
    const second = '# Dusk';
    await manuscript.fill(first + second);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await outlineSettings(page);
    await page.getByText('Split text', { exact: true }).click();
    const savedText = page.getByRole('textbox', { name: 'Text to split', exact: true });
    await expect(savedText).toHaveValue(first + second);
    await savedText.focus();
    await savedText.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(element.value.indexOf('  Still'), element.value.indexOf('  Still'));
    });
    await page.getByRole('button', { name: 'Choose section', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Split here', exact: true })).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Keep lists' })).toBeVisible();
    await savedText.focus();
    // Edge scrolls a readonly textarea on Ctrl+End without moving its selection.
    // Set the selected location explicitly, as for the rejected list boundary above.
    await savedText.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(element.value.length, element.value.length);
    });
    await page.getByRole('button', { name: 'Choose section', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'The second text block will begin:' }),
    ).toContainText(second);
    await page.screenshot({ path: test.info().outputPath('split-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('split-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Split here', exact: true }).click();
    await expect(page.getByText('Split text', { exact: true })).toHaveCount(2);
    await page.getByText('Extract a Chapter', { exact: true }).click();
    await page.getByLabel('First element', { exact: true }).selectOption('1');
    await page.getByLabel('Last element', { exact: true }).selectOption('1');
    await page.getByLabel('Extracted chapter title', { exact: true }).fill('A new beginning');
    await page.getByRole('button', { name: 'Extract Chapter', exact: true }).click();
    await expect(page.getByRole('link', { name: 'A new beginning', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('A local note.');
    await expect(page.locator('article')).toContainText('Dusk');
    await outlineSettings(page);
    await page.getByRole('link', { name: 'A new beginning', exact: true }).click();
    await expect(manuscript).toHaveValue(second);
  } finally {
    await context.close();
  }
});

test('join adjacent Chapters and follow the preserved source to its stable section', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant, api } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Joined journeys');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await expect(text).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    const ids: string[] = [];
    for (const [name, prose] of [
      ['Dawn', 'The first **account**.'],
      ['Dusk', 'The second account[^a].\n\n[^a]: A local note.'],
    ]) {
      await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await page.getByRole('link', { name, exact: true }).click();
      await expect(text).toBeVisible();
      const entryId = new URL(page.url()).searchParams.get('entry');
      if (!entryId) throw new Error('The Chapter address is missing.');
      ids.push(entryId);
      await text.fill(prose);
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    }
    await ok(
      api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: tenant.id, entity_id: ids[1] } },
        body: {
          type: 'note',
          title: 'Research',
          content: 'Keep this source note.',
          is_public: false,
          locale: 'en',
        },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByText('Join with previous', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Join chapters', exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('join-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('join-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Join chapters', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Dusk', exact: true })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${ids[1]}`);
    await expect(text).toHaveCount(0);
    await expect(page.getByText('Keep this source note.', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Open joined section in Dawn', exact: true }).click();
    await expect(page.locator('article')).toContainText('The first account.');
    await expect(page.locator('article')).toContainText('The second account');
    await expect(page.locator('article')).toContainText('A local note.');
    const anchor = new URL(page.url()).hash;
    await expect(page.locator(anchor)).toContainText('The second account');
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await expect(text.first()).toHaveValue('The first **account**.');
    const secondText = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await secondText.fill('A revised second account.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${ids[1]}`);
    await page.getByRole('link', { name: 'Open joined section in Dawn', exact: true }).click();
    await expect(page.locator('article')).toContainText('A revised second account.');
  } finally {
    await context.close();
  }
});

test('join a Chapter into its parent without moving the surrounding prose', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant, api } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'One continuous account');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await expect(text).toBeVisible();
    const parent = new URL(page.url()).searchParams.get('entry');
    if (!parent) throw new Error('The Edition address is missing.');
    await text.fill('Before the encounter.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${parent}&view=outline`);
    await page.getByLabel('New chapter title').fill('Encounter');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await page.getByRole('link', { name: 'Encounter', exact: true }).click();
    await expect(text).toBeVisible();
    const source = new URL(page.url()).searchParams.get('entry');
    await text.fill('Inside the encounter.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const readParent = () =>
      ok(
        api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant.id, id: parent } },
        }),
      );
    const original = await readParent();
    const entity = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
        params: { path: { tenant_id: tenant.id, entity_id: parent } },
      }),
    );
    const manuscript = entity.information.find((info) => info.type === 'manuscript');
    if (!manuscript) throw new Error('The parent manuscript is missing.');
    const infoResponse = await api.GET('/tenants/{tenant_id}/information/{information_id}', {
      params: { path: { tenant_id: tenant.id, information_id: manuscript.id } },
    });
    await ok(Promise.resolve(infoResponse));
    const after = await ok(
      api.POST('/tenants/{tenant_id}/information/{information_id}/texts', {
        params: {
          path: { tenant_id: tenant.id, information_id: manuscript.id },
          header: { 'if-match': infoResponse.response.headers.get('etag') ?? '' },
        },
        body: { content: 'After the encounter.', locale: 'en-US' },
      }),
    );
    const current = await readParent();
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
        params: {
          path: { tenant_id: tenant.id, id: parent },
          header: { 'if-match': current.version },
        },
        body: { elements: [...original.elements.map((e) => e.id), after.id] },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${parent}&view=outline`);
    await page.getByText('Join into parent', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Join chapters', exact: true })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('parent-join-desktop.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({
      path: test.info().outputPath('parent-join-phone.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Join chapters', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Encounter', exact: true })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${source}`);
    await expect(text).toHaveCount(0);
    await page
      .getByRole('link', { name: 'Open joined section in One continuous account', exact: true })
      .click();
    await expect(page.locator('article')).toContainText(
      /Before the encounter\.[\s\S]*Inside the encounter\.[\s\S]*After the encounter\./,
    );
    await expect(page.locator(new URL(page.url()).hash)).toContainText('Inside the encounter.');
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await page.getByRole('textbox', { name: 'Text 2', exact: true }).fill('Revised encounter.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  } finally {
    await context.close();
  }
});

test('extract a reusable Scene and make its second telling independent', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Shared crossings');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const prose = 'The river **remembers**.';
    await manuscript.fill(prose);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.locator('input[type=file]').setInputFiles({
      name: 'idea.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64',
      ),
    });
    await expect(page.getByRole('button', { name: 'Block options' }).last()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const edition = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    await page.getByText('Extract a Scene', { exact: true }).click();
    await page.getByLabel('Extracted scene title', { exact: true }).fill('At the crossing');
    await page.screenshot({
      path: test.info().outputPath('scene-extraction-desktop.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({
      path: test.info().outputPath('scene-extraction-phone.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Extract Scene', exact: true }).click();
    await expect(page.getByRole('link', { name: 'At the crossing', exact: true })).toHaveCount(1);
    await page.getByText('Use a Scene', { exact: true }).click();
    await page.getByLabel('Find a Scene', { exact: true }).fill('At the crossing');
    await page.getByRole('button', { name: 'Find Scenes', exact: true }).click();
    await page.getByRole('button', { name: 'At the crossing', exact: true }).click();
    await expect(page.getByRole('link', { name: 'At the crossing', exact: true })).toHaveCount(2);
    await page.getByRole('link', { name: 'At the crossing', exact: true }).last().click();
    await expect(page.locator('article')).toContainText('The river remembers.');
    await page.getByRole('button', { name: 'Make independent', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Block options' }).last()).toBeVisible();
    await expect(manuscript).toHaveValue(prose);
    await manuscript.fill('The ferryman remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=read`);
    await expect(page.locator('article')).toHaveText(
      /The river remembers.*The ferryman remembers/s,
    );
  } finally {
    await context.close();
  }
});

test('a Carrier inherits several forms and reads selected writing alongside its own prose', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill('The river remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const scene = new URL(page.url()).searchParams.get('entry');
    for (const name of ['Vellum', 'Coptic', 'Collected codex']) {
      await page.goto(`/?tenant=${tenant.id}`);
      await startAs(page, 'carrier', name);
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    await manuscript.fill('A note on this binding.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const carrier = new URL(page.url()).searchParams.get('entry');
    await outlineSettings(page);
    for (const name of ['Vellum', 'Coptic']) {
      await page.getByText('Carrier form', { exact: true }).click();
      await page.getByText('Carrier prototypes', { exact: true }).click();
      await page.getByLabel('Carrier prototypes', { exact: true }).fill(name);
      await page.getByRole('button', { name: 'Find carrier prototypes', exact: true }).click();
      await page.getByRole('button', { name, exact: true }).click();
      await expect(
        page.getByRole('button', { name: `Remove ${name}`, exact: true, includeHidden: true }),
      ).toHaveCount(1);
    }
    await page.getByText('Covered writing', { exact: true }).click();
    await page.getByLabel('Covered writing', { exact: true }).fill('Across the water');
    await page.getByRole('button', { name: 'Find covered writing', exact: true }).click();
    await page.getByRole('button', { name: 'Across the water', exact: true }).click();
    await page
      .getByRole('button', { name: 'Include block: The river remembers.', exact: true })
      .click();
    await expect(
      page.getByRole('link', { name: 'Across the water · selected block', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Up', exact: true }).last().click();
    await expect(page.locator('main')).toHaveText(
      /Across the water · selected block[\s\S]*A note on this binding/,
    );
    await page.getByText('Carrier form', { exact: true }).click();
    await page.screenshot({ path: test.info().outputPath('carrier-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('carrier-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toHaveText(
      /The river remembers.*A note on this binding/s,
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${scene}`);
    await manuscript.fill('The river changed.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${carrier}&view=read`);
    await expect(page.locator('article')).toContainText('The river changed.');
    await outlineSettings(page);
    await page.getByRole('button', { name: 'Remove coverage', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Remove coverage', exact: true })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${scene}`);
    await expect(manuscript).toHaveValue('The river changed.');
  } finally {
    await context.close();
  }
});

test('Chapter numbering follows the outline without changing titles', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser);
  try {
    const book = await ok(
      api.POST('/tenants/{tenant_id}/writing/books', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Numbered journeys' },
      }),
    );
    const edition = book.editions[0].id;
    const chapters = [];
    for (const name of ['Departure', 'Arrival', 'The ferry'])
      chapters.push(
        await ok(
          api.POST('/tenants/{tenant_id}/writing/chapters', {
            params: { path: { tenant_id: tenant.id } },
            body: { name },
          }),
        ),
      );
    const [first, second, nested] = chapters;
    const arrange = async (id: string, elements: string[]) => {
      const current = await ok(
        api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant.id, id } },
        }),
      );
      await ok(
        api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { tenant_id: tenant.id, id }, header: { 'if-match': current.version } },
          body: { elements },
        }),
      );
    };
    await arrange(edition, [first.id, second.id]);
    await arrange(first.id, [nested.id]);
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByLabel('Number Chapters', { exact: true }).check();
    await page.getByRole('combobox', { name: 'Number style', exact: true }).selectOption('roman');
    await page.getByRole('button', { name: 'Add level', exact: true }).click();
    const levelTwo = page.getByRole('group', { name: 'Level 2', exact: true });
    await levelTwo.getByLabel('Number style').selectOption('alphabetic_lower');
    await page.getByRole('button', { name: 'Save numbering', exact: true }).click();
    await expect(page.getByRole('link', { name: 'I Departure', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'II Arrival', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Up: Arrival', exact: true }).click();
    await expect(page.getByRole('link', { name: 'I Arrival', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    // The Read page assembles the whole outline, which a busy runner can take a while over.
    await expect(page.getByRole('heading', { name: 'II.a The ferry', exact: true })).toBeVisible({
      timeout: 20000,
    });
    await page.goto(`/?tenant=${tenant.id}&entry=${first.id}&view=outline`);
    await page.getByLabel('Use this number (optional)', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Save numbering', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'V Departure', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'V.a The ferry', exact: true })).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('numbering-desktop.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('button', { name: 'Save numbering', exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('numbering-phone.png'), fullPage: true });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'V Departure', exact: true })).toBeVisible();
    const unchanged = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: first.id } },
      }),
    );
    expect(unchanged.name).toBe('Departure');
  } finally {
    await context.close();
  }
});

test('structural contents link Chapters while special Chapters keep authored text', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser);
  try {
    const book = await ok(
      api.POST('/tenants/{tenant_id}/writing/books', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'River manuscript' },
      }),
    );
    const edition = book.editions[0].id;
    const chapters = [];
    for (const name of ['Guide', 'Crossing', 'Ferry', 'Glossary'])
      chapters.push(
        await ok(
          api.POST('/tenants/{tenant_id}/writing/chapters', {
            params: { path: { tenant_id: tenant.id } },
            body: { name },
          }),
        ),
      );
    const [guide, chapter, nested, glossary] = chapters;
    const arrange = async (id: string, elements: string[]) => {
      const current = await ok(
        api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant.id, id } },
        }),
      );
      await ok(
        api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { tenant_id: tenant.id, id }, header: { 'if-match': current.version } },
          body: { elements },
        }),
      );
    };
    await arrange(edition, [guide.id, chapter.id, glossary.id]);
    await arrange(chapter.id, [nested.id]);
    await ok(
      api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: tenant.id, entity_id: glossary.id } },
        body: {
          title: 'Manuscript',
          type: 'manuscript',
          content: '**Ferry**: a boat crossing the river.',
          is_public: false,
          locale: 'en',
        },
      }),
    );
    const outline = async (id: string) => {
      await page.goto(`/?tenant=${tenant.id}&entry=${id}&view=outline`);
      await expect(page.locator('details.card > summary', { hasText: /^Contents$/ })).toBeVisible();
    };
    // The save is done when its button is usable again: reading before that shows the old settings.
    const saveContents = async () => {
      const save = page.getByRole('button', { name: 'Save contents settings', exact: true });
      await save.click();
      // The button is disabled while the settings are saved, and gone or usable again when they are.
      await expect(
        page.getByRole('button', { name: 'Save contents settings', exact: true, disabled: true }),
      ).toHaveCount(0);
    };
    await outline(edition);
    await page.getByLabel('Show contents before the manuscript').check();
    await page.getByLabel('Contents label template').fill('{title}');
    await saveContents();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    let navigation = page.getByRole('navigation', { name: 'Contents', exact: true });
    await expect(navigation.getByRole('link')).toHaveText([
      'Guide',
      'Crossing',
      'Ferry',
      'Glossary',
    ]);
    await navigation.getByRole('link', { name: 'Ferry', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#element-${nested.id}$`));
    await expect(page.locator(`#element-${nested.id}`)).toBeInViewport();
    await outline(chapter.id);
    await page.getByLabel('Include in contents', { exact: true }).uncheck();
    await saveContents();
    await outline(guide.id);
    await page
      .getByRole('combobox', { name: 'Chapter type', exact: true })
      .selectOption('contents');
    await page.getByLabel('Include in contents', { exact: true }).uncheck();
    await saveContents();
    await outline(glossary.id);
    await page
      .getByRole('combobox', { name: 'Chapter type', exact: true })
      .selectOption('glossary');
    await saveContents();
    await outline(edition);
    await page.getByLabel('Show contents before the manuscript').uncheck();
    await page.getByLabel('Chapter levels to include').fill('1');
    await saveContents();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    navigation = page.getByRole('navigation', { name: 'Contents', exact: true });
    await expect(navigation.getByRole('link')).toHaveText(['Glossary']);
    await expect(page.locator('article')).toContainText('Ferry: a boat crossing the river.');
    await outline(edition);
    await page.getByLabel('Chapter levels to include').fill('3');
    await page.getByLabel('Contents label template').fill('<b>{title}</b>');
    await saveContents();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(navigation.getByRole('link')).toHaveText(['<b>Ferry</b>', '<b>Glossary</b>']);
    await expect(navigation.locator('b')).toHaveCount(0);
    await expect(page.locator('article')).toContainText('Ferry: a boat crossing the river.');
    await page.screenshot({ path: test.info().outputPath('contents-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('contents-phone.png'), fullPage: true });
    await page.goto(`/?tenant=${tenant.id}&review=${edition}`);
    const reviewContents = page.getByRole('navigation', { name: 'Contents', exact: true });
    await expect(reviewContents.getByRole('link')).toHaveText(['<b>Ferry</b>', '<b>Glossary</b>']);
    await reviewContents.getByRole('link', { name: '<b>Glossary</b>', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#review-entry-${glossary.id}$`));
    await expect(page.locator(`#review-entry-${glossary.id}`)).toBeInViewport();
  } finally {
    await context.close();
  }
});

test('word counts measure direct prose, repeated Carrier passages and highlighted text', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant, api } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry');
    if (!scene) throw new Error('Scene did not open');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByText('Current draft · 0 words', { exact: true })).toBeVisible();
    const source =
      '# Étoile\n\nThe [water**fall**](https://example.test/extra/words) sings.[^n] 猫[^n]\n\n{{TOC}}\n\n`omit these words` $x$\n\n[^n]: One small note.';
    await manuscript.fill(source);
    await expect(page.getByText('Current draft · 8 words', { exact: true })).toBeVisible();
    await expect(manuscript).toBeFocused();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const entry = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: scene } },
      }),
    );
    const payload = entry.elements.find((item) => item.kind === 'payload');
    if (!payload) throw new Error('Scene prose was not saved');
    const carrier = await ok(
      api.POST('/tenants/{tenant_id}/writing/carriers', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Long title outside the word count' },
      }),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/carriers/{id}/coverage', {
        params: {
          path: { tenant_id: tenant.id, id: carrier.id },
          header: { 'if-match': carrier.version },
        },
        body: {
          elements: [
            { id: randomUUID(), target_entity_id: scene },
            { id: randomUUID(), target_payload_id: payload.id },
          ],
        },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${carrier.id}&view=read`);
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByText('Assembled manuscript · 16 words', { exact: true })).toBeVisible();
    await page.getByText('Choose passages', { exact: true }).click();
    const choices = page.getByRole('checkbox', { name: /^Passage / });
    await expect(choices).toHaveCount(2);
    await choices.first().check();
    await expect(page.getByText('Chosen passages · 8 words', { exact: true })).toBeVisible();
    await choices.last().check();
    await expect(page.getByText('Chosen passages · 16 words', { exact: true })).toBeVisible();
    await page
      .getByRole('link', { name: 'waterfall', exact: true })
      .first()
      .evaluate((link) => {
        const range = document.createRange();
        range.selectNodeContents(link);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      });
    await expect(page.getByText('Highlighted passage · 1 word', { exact: true })).toBeVisible();
    // From the first passage's note, at the end of its chapter (ADR 0536), into the second passage.
    await page.locator('article').evaluate((article) => {
      const start = article.querySelector('.read-notes li p')?.firstChild;
      const end = article
        .querySelectorAll(':scope > section[id^="element-"]')[1]
        ?.querySelector('h1')?.firstChild;
      if (!start || !end) throw new Error('Missing the notes at the end of the chapter');
      const range = document.createRange();
      range.setStart(start, (start.textContent ?? '').indexOf('note') + 1);
      range.setEnd(end, 3);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    await expect(page.getByText('Highlighted passage · 2 words', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    // The count UI introduces no new accessibility violations.
    expect((await new AxeBuilder({ page }).include('details').analyze()).violations).toEqual([]);
  } finally {
    await context.close();
  }
});

test('personal targets persist independently for the draft and assembled reading', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const writeUrl = page.url();
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByLabel('Personal word target').fill('5');
    await page.getByRole('button', { name: 'Save target', exact: true }).click();
    await expect(page.getByText('Target saved.', { exact: true })).toBeVisible();
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill('The river remembers.');
    await expect(page.getByText('2 words remaining · target 5', { exact: true })).toBeVisible();
    await manuscript.fill('The river remembers every crossing.');
    await expect(page.getByText('Target reached · 5 words', { exact: true })).toBeVisible();
    await expect(manuscript).toBeFocused();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByLabel('Personal word target')).toHaveValue('5');
    const readUrl = new URL(writeUrl);
    readUrl.searchParams.set('view', 'read');
    await page.goto(readUrl.toString());
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByLabel('Personal word target')).toHaveValue('');
    await page.getByLabel('Personal word target').fill('10');
    await page.getByRole('button', { name: 'Save target', exact: true }).click();
    await expect(page.getByText('5 words remaining · target 10', { exact: true })).toBeVisible();
    await page.reload();
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByLabel('Personal word target')).toHaveValue('10');
    await page.getByRole('button', { name: 'Clear target', exact: true }).click();
    await expect(page.getByText('Target cleared.', { exact: true })).toBeVisible();
    await page.goto(writeUrl);
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await expect(page.getByLabel('Personal word target')).toHaveValue('5');
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('personal timer pauses, resumes, survives reload and stays separate from another account', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant, owner } = await world(browser);
  try {
    const now = new Date();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now);
    const openTimer = async () => {
      await openDetails(page);
      await page.getByText('Word count', { exact: true }).click();
      await page.getByText('Writing timer', { exact: true }).click();
    };
    await openTimer();
    await page.getByLabel('Minutes', { exact: true }).fill('1');
    await page.getByRole('button', { name: 'Start timer', exact: true }).click();
    await page.clock.runFor(10_000);
    await expect(page.getByRole('timer')).toHaveText('0:50');
    await page.getByRole('button', { name: 'Pause timer', exact: true }).click();
    await page.clock.runFor(15_000);
    await expect(page.getByRole('timer')).toHaveText('0:50');
    await page.reload();
    await openTimer();
    await expect(page.getByRole('timer')).toHaveText('0:50');
    await page.getByRole('link', { name: 'Your writing', exact: true }).click();
    await startAs(page, 'scene', '');
    // A single scene is in the start menu, which runs its item on a timer: the clock is paused.
    await page.clock.runFor(1000);
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible();
    await openTimer();
    await expect(page.getByRole('timer')).toHaveText('0:50');
    await page.getByRole('button', { name: 'Resume timer', exact: true }).click();
    await page.clock.runFor(10_000);
    await page.reload();
    await openTimer();
    await expect(page.getByRole('timer')).toHaveText('0:40');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.focus();
    await page.clock.runFor(40_000);
    await expect(page.getByText('Time elapsed.', { exact: true })).toBeVisible();
    await expect(manuscript).toBeFocused();
    await page.getByRole('button', { name: 'Reset timer', exact: true }).click();
    await expect(page.getByRole('timer')).toHaveText('1:00');
    await page.clock.resume();
    await page.setViewportSize({ width: 390, height: 844 });
    await openDetails(page);
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    // A second Author in the same tab must get their own default timer.
    const subject = `timer-other-${randomUUID()}`;
    const api = await apiAs(subject);
    const user = await ok(api.GET('/me'));
    await ok(
      owner.POST('/tenants/{tenant_id}/memberships', {
        params: { path: { tenant_id: tenant.id } },
        body: { user_id: user.id, role: 'author' },
      }),
    );
    const token = await refreshTokenFor(subject);
    await page.evaluate(({ key, token }) => localStorage.setItem(key, token), {
      key: REFRESH_TOKEN_KEY,
      token,
    });
    await page.reload();
    await openTimer();
    await expect(page.getByRole('timer')).toHaveText('25:00');
  } finally {
    await context.close();
  }
});

test('a timer remains usable when tab storage is unavailable', async ({ browser }) => {
  const { page, context } = await world(browser);
  try {
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      Storage.prototype.getItem = function (key) {
        if (key.startsWith('lorenzo:writing-timer:')) throw new Error('Storage blocked');
        return get.call(this, key);
      };
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('lorenzo:writing-timer:')) throw new Error('Storage blocked');
        return set.call(this, key, value);
      };
    });
    await page.reload();
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing timer', { exact: true }).click();
    await expect(
      page.getByText('This timer works here, but cannot be restored after reloading this tab.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Start timer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause timer', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('session goals count signed editing changes and rebase loaded revisions', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill('The river remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const open = async () => {
      await openDetails(page);
      await page.getByText('Word count', { exact: true }).click();
      await page.getByText('Writing session', { exact: true }).click();
    };
    await open();
    await page.getByLabel('Session word target').fill('2');
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await page.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await manuscript.fill('The river remembers every crossing.');
    await expect(page.getByText('Session progress · +2 words', { exact: true })).toBeVisible();
    await expect(page.getByText('Session target reached.', { exact: true })).toBeVisible();
    await expect(manuscript).toBeFocused();
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry',
    );
    await page.unroute(`${API_URL}/tenants/**/payloads/*`);
    await page.getByRole('button', { name: 'Save now', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await expect(page.getByText('Session progress · +2 words', { exact: true })).toBeVisible();
    await manuscript.fill('The river.');
    await expect(page.getByText('Session progress · -1 word', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await open();
    await expect(page.getByText('Session progress · -1 word', { exact: true })).toBeVisible();
    await more(page, 'History and compare…');
    await page.getByRole('button', { name: 'Load this version as a draft' }).click();
    await expect(manuscript).toHaveValue('The river remembers every crossing.');
    await expect(page.getByText('Session progress · -1 word', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await expect(page.getByText('Session progress · -1 word', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Finish session', exact: true }).click();
    await manuscript.fill('An ending.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await expect(page.getByText('Session progress · -1 word', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Start new session', exact: true }).click();
    await manuscript.fill('An ending follows here.');
    await expect(page.getByText('Session progress · +2 words', { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('session progress does not credit another version or leak to another account', async ({
  browser,
}) => {
  const { page, context, api, owner, tenant } = await world(browser);
  try {
    const open = async () => {
      await openDetails(page);
      await page.getByText('Word count', { exact: true }).click();
      await page.getByText('Writing session', { exact: true }).click();
    };
    await open();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const entity = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
        params: { path: { tenant_id: tenant.id, entity_id: entry } },
      }),
    );
    const payload = entity.information.find((i) => i.type === 'manuscript')?.payloads[0];
    if (!payload) throw new Error('No manuscript');
    await ok(
      api.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
        params: {
          path: { tenant_id: tenant.id, payload_id: payload.id },
          header: { 'if-match': `W/"${payload.updated_at}"` },
        },
        body: { content: 'Written elsewhere with many more words.' },
      }),
    );
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('My words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'changed elsewhere',
    );
    await page.getByRole('button', { name: 'Use saved manuscript', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Written elsewhere with many more words.',
    );
    await expect(page.getByText('Session progress · +2 words', { exact: true })).toBeVisible();
    const subject = `session-other-${randomUUID()}`;
    const other = await apiAs(subject);
    const user = await ok(other.GET('/me'));
    await ok(
      owner.POST('/tenants/{tenant_id}/memberships', {
        params: { path: { tenant_id: tenant.id } },
        body: { user_id: user.id, role: 'author' },
      }),
    );
    await page.evaluate(({ key, token }) => localStorage.setItem(key, token), {
      key: REFRESH_TOKEN_KEY,
      token: await refreshTokenFor(subject),
    });
    await page.reload();
    await open();
    await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeVisible();
    await expect(page.getByText('Session progress · +2 words', { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('session progress stays usable when local recovery is blocked', async ({ browser }) => {
  const { page, context } = await world(browser);
  try {
    await page.addInitScript(() => {
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      Storage.prototype.getItem = function (key) {
        if (key.startsWith('lorenzo:writing-session:')) throw new Error('Storage blocked');
        return get.call(this, key);
      };
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('lorenzo:writing-session:')) throw new Error('Storage blocked');
        return set.call(this, key, value);
      };
    });
    await page.reload();
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await expect(
      page.getByText(
        'Session progress works here, but cannot be restored after reloading this tab.',
      ),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('One');
    await expect(page.getByText('Session progress · +1 word', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('an author reviews Being names before adding a private Scene reference', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, api, owner, tenant } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry') as string;
    const biography = (name: string) =>
      ok(
        api.POST('/tenants/{tenant_id}/writing/biographies', {
          params: { path: { tenant_id: tenant.id } },
          body: { name },
        }),
      );
    const eira = await biography('Eira Vale');
    const other = await biography('Rowan');
    for (const name of ['Ash', 'Ash', 'Codebird', 'North Bank']) await biography(name);
    const elsewhere = await ok(owner.POST('/tenants', { body: { name: 'Other shelves' } }));
    await ok(
      owner.POST('/tenants/{tenant_id}/writing/biographies', {
        params: { path: { tenant_id: elsewhere.id } },
        body: { name: 'Eira Vale' },
      }),
    );
    const path = { tenant_id: tenant.id, source_kind: 'scenes' as const, source_id: scene };
    const refs = () =>
      api.GET('/tenants/{tenant_id}/{source_kind}/{source_id}/references', { params: { path } });
    const draft = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const source = 'Ei**ra** Vale meets Ash. `Codebird` rests.\n\nNorth\n\nBank';
    await draft.fill(source);
    await openDetails(page);
    await page
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await page.getByText('Suggested Being references', { exact: true }).click();
    const check = page.getByRole('button', { name: 'Check names', exact: true });
    const add = page.getByRole('button', { name: 'Add reference to Eira Vale', exact: true });
    await check.click();
    await expect(add).toBeVisible();
    await expect(page.getByText(/Several Beings share the name Ash/)).toBeVisible();
    for (const name of ['Codebird', 'North Bank', 'Ash'])
      await expect(
        page.getByRole('button', { name: `Add reference to ${name}`, exact: true }),
      ).toHaveCount(0);
    expect(await ok(refs())).toEqual([]);
    const edited = `${source} The bell rings.`;
    await draft.fill(edited);
    await add.click();
    await expect(page.getByText('The draft changed. Check names again.')).toBeVisible();
    expect(await ok(refs())).toEqual([]);
    await check.click();
    const before = await refs();
    await ok(
      api.PUT('/tenants/{tenant_id}/{source_kind}/{source_id}/references/{kind}/{target_id}', {
        params: {
          path: { ...path, kind: 'beings', target_id: other.id },
          header: { 'if-match': before.response.headers.get('etag') as string },
        },
        body: { is_shared: false },
      }),
    );
    await add.click();
    await expect(page.getByText('The references changed. Check names again.')).toBeVisible();
    expect((await ok(refs())).map((ref) => ref.id)).toEqual([other.id]);
    await check.click();
    await add.click();
    await expect(page.getByText('Eira Vale (beings)', { exact: false })).toBeVisible();
    const saved = await ok(refs());
    expect(saved.find((ref) => ref.id === eira.id)?.is_shared).toBe(false);
    await expect(draft).toHaveValue(edited);
    await page.getByText('Suggested Being references', { exact: true }).click();
    await check.click();
    await expect(page.getByText(/Several Beings share the name Ash/)).toBeVisible();
    await expect(add).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('reviewed manuscript links preserve the selected wording, undo and saved backlink', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, api, owner, tenant } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry') as string;
    const create = async (slug: string) => {
      const entry = await ok(
        api.POST('/tenants/{tenant_id}/writing/biographies', {
          params: { path: { tenant_id: tenant.id } },
          body: { name: 'Eira Vale' },
        }),
      );
      await ok(
        owner.PUT('/tenants/{tenant_id}/entities/{entity_id}/slug', {
          params: { path: { tenant_id: tenant.id, entity_id: entry.id } },
          body: { slug },
        }),
      );
      return entry.id;
    };
    const writer = await create('harbour-scribe');
    const guide = await create('north-guide');
    const other = await ok(owner.POST('/tenants', { body: { name: 'Other library' } }));
    await ok(
      owner.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: other.id } },
        body: { name: 'Eira Vale', slug: 'other-eira', kinds: ['being'], parents: [] },
      }),
    );
    const draft = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const source = 'eIRA Vale met Eira Vale.';
    await draft.fill(source);
    const select = async (start: number) =>
      draft.evaluate((el, from) => {
        const area = el as HTMLTextAreaElement;
        area.focus();
        area.setSelectionRange(from, from + 9);
      }, start);
    await select(0);
    await page
      .getByRole('toolbar', { name: 'Formatting' })
      .getByRole('button', { name: /^This is/ })
      .click();
    const find = page.getByRole('button', { name: 'Find matching entries', exact: true });
    const choice = page.getByRole('button', { name: 'Eira Vale (harbour-scribe)', exact: true });
    await expect(choice).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Eira Vale (north-guide)', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/other-eira/)).toHaveCount(0);
    await expect(draft).toHaveValue(source);
    await select(14);
    await choice.click();
    await expect(
      page.getByText('The selection changed. Select the name and search again.'),
    ).toBeVisible();
    await select(0);
    await find.click();
    const guideChoice = page.getByRole('button', { name: 'Eira Vale (north-guide)', exact: true });
    await expect(guideChoice).toBeVisible();
    await ok(
      owner.PUT('/tenants/{tenant_id}/entities/{entity_id}/slug', {
        params: { path: { tenant_id: tenant.id, entity_id: guide } },
        body: { slug: 'hill-guide' },
      }),
    );
    await guideChoice.click();
    await expect(page.getByText('The entry changed. Find matching entries again.')).toBeVisible();
    await find.click();
    await choice.click();
    const linked = '[[harbour-scribe|eIRA Vale]] met Eira Vale.';
    await expect(draft).toHaveValue(linked);
    await expect(draft).toBeFocused();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const backlinks = () =>
      ok(
        api.GET('/tenants/{tenant_id}/entities/{entity_id}/backlinks', {
          params: { path: { tenant_id: tenant.id, entity_id: writer } },
        }),
      );
    expect((await backlinks()).items.map((item) => item.entity_id)).toContain(scene);
    await draft.press('ControlOrMeta+z');
    await expect(draft).toHaveValue(source);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    expect((await backlinks()).items).toHaveLength(0);
    await select(0);
    await page
      .getByRole('toolbar', { name: 'Formatting' })
      .getByRole('button', { name: /^This is/ })
      .click();
    await expect(choice).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await choice.click();
    await expect(draft).toHaveValue(linked);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(draft).toHaveValue(linked);
  } finally {
    await context.close();
  }
});
test('an author reviews existing calendar dates before setting a Scene period', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, api, owner, tenant } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry') as string;
    const path = { tenant_id: tenant.id, scene_id: scene };
    const calendar = async (name: string, tenantId = tenant.id) =>
      ok(
        owner.POST('/tenants/{tenant_id}/calendars', {
          params: { path: { tenant_id: tenantId } },
          body: {
            name,
            is_public: true,
            definition: {
              format: 'lorenzo.calendar/1',
              moons: [],
              segments: [{ key: 'frost', name: 'Frost', days: 30, kind: 'month', in_week: true }],
            },
          },
        }),
      );
    const first = await calendar('Coast reckoning');
    const second = await calendar('Mountain reckoning');
    const period = (calendarId: string, day: number, tenantId = tenant.id) =>
      ok(
        owner.POST('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
          params: { path: { tenant_id: tenantId, calendar_id: calendarId } },
          body: { year: 42, segment: 'frost', day, is_public: true },
        }),
      );
    const chosen = await period(first.entity_id, 3);
    await period(first.entity_id, 4);
    await period(second.entity_id, 4);
    await period(first.entity_id, 5);
    const elsewhere = await ok(owner.POST('/tenants', { body: { name: 'Other dates' } }));
    const foreign = await calendar('Foreign calendar', elsewhere.id);
    await period(foreign.entity_id, 3, elsewhere.id);
    const getScene = () => api.GET('/tenants/{tenant_id}/scenes/{scene_id}', { params: { path } });
    const setPeriod = async (period_entity_id: string | null) => {
      const current = await getScene();
      await ok(
        api.PATCH('/tenants/{tenant_id}/scenes/{scene_id}', {
          params: { path, header: { 'if-match': current.response.headers.get('etag') as string } },
          body: { period_entity_id },
        }),
      );
    };
    const periods = () =>
      ok(
        api.GET('/tenants/{tenant_id}/calendar-periods', {
          params: { path: { tenant_id: tenant.id } },
        }),
      );
    const count = (await periods()).total;
    const draft = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const source = 'On 3 **Frost** 42 she recalled 4 Frost 42. `5 Frost 42`';
    await draft.fill(source);
    await openDetails(page);
    await page
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await page.getByText('Suggested period', { exact: true }).click();
    const check = page.getByRole('button', { name: 'Check dates', exact: true });
    const add = page.getByRole('button', {
      name: 'Set period to 3 Frost 42 (Coast reckoning)',
      exact: true,
    });
    await check.click();
    await expect(add).toBeVisible();
    await expect(page.getByText(/Several periods share the name 4 Frost 42/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Set period to 5 Frost/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Foreign calendar/ })).toHaveCount(0);
    expect((await ok(getScene())).period_entity_id).toBeNull();
    expect((await periods()).total).toBe(count);
    await draft.fill(`${source} Tomorrow.`);
    await add.click();
    await expect(page.getByText('The draft changed. Check dates again.')).toBeVisible();
    await check.click();
    await setPeriod(chosen.entity_id);
    await add.click();
    await expect(page.getByText('The Scene changed. Check dates again.')).toBeVisible();
    await check.click();
    await expect(
      page.getByText('This Scene already has a period. Use Period to change it.'),
    ).toBeVisible();
    await expect(add).toHaveCount(0);
    await setPeriod(null);
    await check.click();
    await page.setViewportSize({ width: 390, height: 844 });
    await openDetails(page);
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await add.click();
    await expect(page.getByText('Period: 3 Frost 42', { exact: true })).toBeVisible();
    expect((await ok(getScene())).period_entity_id).toBe(chosen.entity_id);
    await expect(draft).toHaveValue(`${source} Tomorrow.`);
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await page.reload();
    await openDetails(page);
    await page
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await expect(page.getByText('Period: 3 Frost 42', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Clear period', exact: true }).click();
    await expect(page.getByText('Period: 3 Frost 42', { exact: true })).toHaveCount(0);
    expect((await ok(getScene())).period_entity_id).toBeNull();
    expect((await periods()).total).toBe(count);
  } finally {
    await context.close();
  }
});
for (const variant of ['draft', 'placed', 'nested', 'parent']) {
  const depth = variant === 'draft' ? 0 : variant === 'placed' ? 1 : 3;
  const placed = depth > 0;
  const hasChildren = variant === 'parent';
  test(`copied manuscripts review updates (${variant}), protect unsaved drafts and preserve session credit`, async ({
    browser,
  }) => {
    test.setTimeout(120000);
    const { owner, api, tenant, page, context } = await world(browser);
    try {
      const repository = await ok(
        owner.POST('/tenants', { body: { name: 'River stories', kind: 'repository' } }),
      );
      const chapter = await ok(
        owner.POST('/tenants/{tenant_id}/writing/chapters', {
          params: { path: { tenant_id: repository.id } },
          body: { name: 'Copied crossing' },
        }),
      );
      await ok(
        owner.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
          params: { path: { tenant_id: repository.id, entity_id: chapter.id } },
          body: {
            title: 'Manuscript',
            type: 'manuscript',
            content: 'The original crossing.',
            locale: 'en',
            is_public: true,
          },
        }),
      );
      if (placed) {
        const book = await ok(
          owner.POST('/tenants/{tenant_id}/writing/books', {
            params: { path: { tenant_id: repository.id } },
            body: { name: 'Collected crossings' },
          }),
        );
        let edition = await ok(
          owner.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: { path: { tenant_id: repository.id, id: book.editions[0].id } },
          }),
        );
        for (let level = 1; level < depth; level++) {
          const parent = await ok(
            owner.POST('/tenants/{tenant_id}/writing/chapters', {
              params: { path: { tenant_id: repository.id } },
              body: { name: `Part ${level}` },
            }),
          );
          await ok(
            owner.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
              params: {
                path: { tenant_id: repository.id, id: edition.id },
                header: { 'if-match': edition.version },
              },
              body: { elements: [parent.id] },
            }),
          );
          edition = parent;
        }
        await ok(
          owner.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
            params: {
              path: { tenant_id: repository.id, id: edition.id },
              header: { 'if-match': edition.version },
            },
            body: { elements: [chapter.id] },
          }),
        );
      }
      if (hasChildren) {
        const child = await ok(
          owner.POST('/tenants/{tenant_id}/writing/chapters', {
            params: { path: { tenant_id: repository.id } },
            body: { name: 'Child passage' },
          }),
        );
        await ok(
          owner.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
            params: { path: { tenant_id: repository.id, entity_id: child.id } },
            body: {
              title: 'Manuscript',
              type: 'manuscript',
              content: 'Child stays here.',
              locale: 'en',
              is_public: true,
            },
          }),
        );
        const parent = await ok(
          owner.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: { path: { tenant_id: repository.id, id: chapter.id } },
          }),
        );
        await ok(
          owner.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
            params: {
              path: { tenant_id: repository.id, id: chapter.id },
              header: { 'if-match': parent.version },
            },
            body: { elements: [...parent.elements.map((item) => item.id), child.id] },
          }),
        );
      }
      await ok(
        owner.PUT('/tenants/{tenant_id}/subscribers/{subscriber_tenant_id}', {
          params: { path: { tenant_id: repository.id, subscriber_tenant_id: tenant.id } },
        }),
      );
      await ok(
        owner.PUT('/tenants/{tenant_id}/published', {
          params: { path: { tenant_id: repository.id } },
        }),
      );
      await ok(
        owner.POST('/tenants/{tenant_id}/repositories/{repository_id}/copy', {
          params: { path: { tenant_id: tenant.id, repository_id: repository.id } },
        }),
      );
      const entries = await ok(
        api.GET('/tenants/{tenant_id}/entities', {
          params: { path: { tenant_id: tenant.id }, query: { q: 'Copied crossing' } },
        }),
      );
      const local = entries.items[0].id;
      await page.goto(`/?tenant=${tenant.id}&entry=${local}`);
      const draft = page.getByRole('textbox', { name: 'Manuscript', exact: true });
      await expect(draft).toHaveValue('The original crossing.', { timeout: 15000 });
      await openDetails(page);
      await page
        .getByRole('complementary', { name: 'Details' })
        .getByText('Details', { exact: true })
        .click();
      const comparison = page.getByRole('dialog', { name: 'Repository comparison' });
      const openComparison = async () => {
        await page.getByRole('button', { name: 'Repository comparison', exact: true }).click();
        await comparison
          .getByRole('button', { name: 'Compare saved writing', exact: true })
          .click();
      };
      // The dialog makes the page behind it inert until it has finished closing.
      const closeComparison = async () => {
        await comparison.getByRole('button', { name: 'Close' }).click();
        await expect(comparison).toBeHidden();
      };
      await openComparison();
      await expect(
        page.getByText('The saved writing still matches the original copy.'),
      ).toBeVisible();
      const source = await ok(
        owner.GET('/tenants/{tenant_id}/entities/{entity_id}', {
          params: { path: { tenant_id: repository.id, entity_id: chapter.id } },
        }),
      );
      const payload = source.information.find((i) => i.type === 'manuscript')?.payloads[0];
      if (!payload) throw new Error('No source manuscript');
      await ok(
        owner.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
          params: {
            path: { tenant_id: repository.id, payload_id: payload.id },
            header: { 'if-match': `W/"${payload.updated_at}"` },
          },
          body: { content: '<img src=x onerror=alert(1)> Upstream crossing.' },
        }),
      );
      await closeComparison();
      await draft.fill('My saved crossing.');
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
      await openComparison();
      await expect(page.getByText('Both versions changed differently.')).toBeVisible();
      const review = page.locator('.repo-review-values');
      await expect(review).toContainText('The original crossing.');
      await expect(review).toContainText('My saved crossing.');
      await expect(review).toContainText('<img src=x onerror=alert(1)> Upstream crossing.');
      await expect(review.locator('img')).toHaveCount(0);
      const take = page.getByRole('button', {
        name: 'Take the update, and replace yours',
        exact: true,
      });
      await expect(take).toBeVisible();
      await expect(draft).toHaveValue('My saved crossing.');
      await closeComparison();
      await page.setViewportSize({ width: 390, height: 844 });
      await openDetails(page);
      await fits(page);
      expect(
        (await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations,
      ).toEqual([]);
      await page.screenshot({
        path: test.info().outputPath('comparison-phone.png'),
        fullPage: true,
      });
      await page.route('**/payloads/*', (route) =>
        route.request().method() === 'PATCH' ? route.abort() : route.continue(),
      );
      await draft.fill('My unsaved crossing.');
      await openComparison();
      await take.click();
      await expect(
        page.getByText('Save your draft and resolve any conflicts before accepting an update.'),
      ).toBeVisible();
      await expect(draft).toHaveValue('My unsaved crossing.');
      await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
        'Use Save now to retry.',
      );
      await page.unroute('**/payloads/*');
      await closeComparison();
      await page.getByRole('button', { name: 'Save now', exact: true }).click();
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
      await openDetails(page);
      await page.getByText('Word count', { exact: true }).click();
      await page.getByText('Writing session', { exact: true }).click();
      await page.getByLabel('Session word target').fill('100');
      await page.getByRole('button', { name: 'Start session', exact: true }).click();
      await expect(page.getByText('Session progress · 0 words', { exact: true })).toBeVisible();
      await openComparison();
      await take.click();
      await expect(page.getByText('Repository writing saved.', { exact: true })).toBeVisible();
      await expect(draft).toHaveValue('<img src=x onerror=alert(1)> Upstream crossing.');
      await closeComparison();
      await expect(page.getByText('Session progress · 0 words', { exact: true })).toBeVisible();
      await openComparison();
      await expect(
        page.getByText('The saved writing still matches the original copy.'),
      ).toBeVisible();
      await expect(take).toHaveCount(0);
      await page.reload();
      await expect(draft).toHaveValue('<img src=x onerror=alert(1)> Upstream crossing.');
      if (placed) {
        const saved = await ok(
          api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: { path: { tenant_id: tenant.id, id: local } },
          }),
        );
        expect(saved.parent_id).toBeTruthy();
        let root = saved;
        while (root.parent_id) {
          root = await ok(
            api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
              params: { path: { tenant_id: tenant.id, id: root.parent_id } },
            }),
          );
        }
        await page.goto(`/?tenant=${tenant.id}&entry=${root.id}&view=read`);
        // Continuous reading fetches each nested entry before its manuscript.
        await expect(page.locator('article')).toContainText('Upstream crossing.', {
          timeout: 15000,
        });
        await expect(page.locator('article')).toContainText('Copied crossing');
        if (hasChildren)
          await expect(page.locator('article')).toHaveText(/Upstream crossing.*Child stays here/s);
      }
    } finally {
      await context.close();
    }
  });
}

test("composition updates preserve stable elements and protect another tab's draft", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { owner, api, tenant, page, context } = await world(browser);
  try {
    const repository = await ok(
      owner.POST('/tenants', { body: { name: 'Collected stories', kind: 'repository' } }),
    );
    const chapter = await ok(
      owner.POST('/tenants/{tenant_id}/writing/chapters', {
        params: { path: { tenant_id: repository.id } },
        body: { name: 'Collected passage' },
      }),
    );
    const info = await ok(
      owner.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: repository.id, entity_id: chapter.id } },
        body: {
          type: 'manuscript',
          title: 'Writing',
          content: 'A passage to extract.',
          locale: 'en',
          is_public: false,
        },
      }),
    );
    await ok(
      owner.PUT('/tenants/{tenant_id}/subscribers/{subscriber_tenant_id}', {
        params: { path: { tenant_id: repository.id, subscriber_tenant_id: tenant.id } },
      }),
    );
    await ok(
      owner.PUT('/tenants/{tenant_id}/published', {
        params: { path: { tenant_id: repository.id } },
      }),
    );
    await ok(
      owner.POST('/tenants/{tenant_id}/repositories/{repository_id}/copy', {
        params: { path: { tenant_id: tenant.id, repository_id: repository.id } },
      }),
    );
    const entries = await ok(
      api.GET('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: tenant.id }, query: { q: 'Collected passage' } },
      }),
    );
    const local = entries.items[0].id;
    const before = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: local } },
      }),
    );
    const originalElement = before.elements[0].id;
    const outline = await ok(
      owner.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: repository.id, id: chapter.id } },
      }),
    );
    await ok(
      owner.POST('/tenants/{tenant_id}/writing/entries/{id}/extractions/{operation_id}', {
        params: {
          path: { tenant_id: repository.id, id: chapter.id, operation_id: randomUUID() },
          header: { 'if-match': outline.version },
        },
        body: {
          chapter_id: randomUUID(),
          name: 'Extracted passage',
          elements: [info.payloads[0].id],
        },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${local}`);
    const draft = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await expect(draft).toHaveValue('A passage to extract.', { timeout: 15000 });
    await page.route('**/payloads/*', (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await draft.fill('An unsent local passage.');
    await expect(page.getByRole('status', { name: 'Save status' })).toContainText(
      'Use Save now to retry.',
    );
    const reviewPage = await context.newPage();
    await reviewPage.goto(`/?tenant=${tenant.id}&entry=${local}&view=outline`);
    await reviewPage.getByRole('button', { name: 'Composition updates', exact: true }).click();
    const compare = reviewPage.getByRole('button', { name: 'Review composition updates' });
    await compare.click();
    await expect(reviewPage.locator('.repo-review')).toContainText('Extracted passage', {
      timeout: 15000,
    });
    // Select all clean only ticks, and never applies.
    const allClean = reviewPage.getByRole('button', { name: 'Select all clean' });
    if (await allClean.count()) {
      await allClean.click();
      await expect(
        reviewPage.getByText(/clean changes? selected\. Nothing is applied/),
      ).toBeVisible();
      await expect(
        reviewPage.getByRole('button', { name: 'Apply selected updates' }),
      ).toBeEnabled();
    }
    for (const radio of await reviewPage.locator('.repo-review input[value="theirs"]').all())
      await radio.check();
    await reviewPage.getByRole('button', { name: 'Apply selected updates' }).click();
    await expect(
      reviewPage.getByText(
        'There is unsaved writing in this composition. Save or recover it before accepting updates.',
      ),
    ).toBeVisible();
    await expect(draft).toHaveValue('An unsent local passage.');
    await page.unroute('**/payloads/*');
    await page.getByRole('button', { name: 'Save now', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await compare.click();
    await expect(reviewPage.locator('.repo-review')).toContainText('An unsent local passage.');
    for (const radio of await reviewPage.locator('.repo-review input[value="theirs"]').all())
      await radio.check();
    await reviewPage.setViewportSize({ width: 390, height: 844 });
    expect(
      await reviewPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page: reviewPage }).exclude('.shell-bottom').analyze()).violations,
    ).toEqual([]);
    await reviewPage.screenshot({
      path: test.info().outputPath('composition-review-phone.png'),
      fullPage: true,
    });
    await reviewPage.getByRole('button', { name: 'Apply selected updates' }).click();
    await expect(
      reviewPage.getByRole('link', { name: 'Extracted passage', exact: true }),
    ).toBeVisible({ timeout: 15000 });
    const after = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: local } },
      }),
    );
    const extracted = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: after.elements[0].id } },
      }),
    );
    expect(extracted.elements[0].id).toBe(originalElement);
    await reviewPage.goto(`/?tenant=${tenant.id}&entry=${extracted.id}`);
    await expect(reviewPage.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'A passage to extract.',
      { timeout: 15000 },
    );
  } finally {
    await context.close();
  }
});

test('saved export preview downloads source and prepares a clean printable manuscript', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context } = await world(browser);
  try {
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill(
      '# The crossing\n\nThe river remembers.\n\n' +
        Array.from(
          { length: 55 },
          (_, index) =>
            `Passage ${index + 1}. The ferryman waited beside the water. The boat carried stories from one bank to the other.`,
        ).join('\n\n'),
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const controls = page.getByRole('dialog', { name: 'Export' });
    await controls.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(controls.locator('article')).toContainText('The river remembers.');
    const downloading = page.waitForEvent('download');
    await controls.getByRole('button', { name: 'Download LorenzoScript' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('lorenzo-writing.zip');
    expect(await download.failure()).toBeNull();
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const frame = document.querySelector<HTMLIFrameElement>(
          'iframe[title="Printable manuscript"]',
        );
        if (!frame?.contentWindow) return;
        observer.disconnect();
        frame.contentWindow.print = () => {
          document.documentElement.dataset.printed =
            frame.contentDocument?.documentElement.outerHTML;
          frame.contentWindow?.dispatchEvent(new Event('afterprint'));
        };
      });
      observer.observe(document.body, { childList: true });
    });
    await controls.getByRole('button', { name: 'Print / Save as PDF' }).click();
    // The print layout waits for the manuscript fonts, which can be slow on a busy runner.
    await expect(page.locator('html')).toHaveAttribute('data-printed', /The river remembers/, {
      timeout: 20000,
    });
    const html = await page.locator('html').getAttribute('data-printed');
    expect(html).not.toContain('Preview saved writing');
    expect(html).not.toContain('<textarea');
    const printed = await context.newPage();
    await printed.goto(`${SITE_URL}/branding/fonts.css`);
    await printed.setContent(html ?? '');
    await printed.evaluate(() => document.fonts.ready);
    if (process.env.E2E_EXPORT_PDF)
      await printed.pdf({ path: process.env.E2E_EXPORT_PDF, format: 'A4', printBackground: true });
    await printed.close();
    await controls.getByRole('button', { name: 'Close' }).click();
    await expect(controls).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await controls.screenshot({ path: test.info().outputPath('export-phone.png') });
    await controls.getByRole('button', { name: 'Close' }).click();
    await expect(controls).toBeHidden();
    await manuscript.fill('Changed after preview.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await controls.getByRole('button', { name: 'Download LorenzoScript' }).click();
    await expect(controls.getByRole('status')).toContainText('Refresh the export preview');
    await expect(controls.locator('article')).toHaveCount(0);
    await controls.getByRole('button', { name: 'Close' }).click();
    await expect(controls).toBeHidden();
    await page.route(`${API_URL}/tenants/**/payloads/*`, (route) =>
      route.request().method() === 'PATCH' ? route.abort() : route.continue(),
    );
    await manuscript.fill('UNSENT writing must stay out of the export.');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await controls.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(controls.locator('article')).toContainText('Changed after preview.');
    await expect(controls.locator('article')).not.toContainText('UNSENT');
    await controls.getByRole('button', { name: 'Close' }).click();
    await expect(controls).toBeHidden();
    await expect(manuscript).toHaveValue('UNSENT writing must stay out of the export.');
  } finally {
    await context.close();
  }
});

test('export repeats composition with distinct footnotes, contents and original pictures', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context, tenant, api } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry');
    if (!scene) throw new Error('Scene did not open');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill(
        '# At the river\n\n{{TOC}}\n\nThe ferryman remembers.[^note]\n\n' +
          Array.from(
            { length: 12 },
            (_, index) =>
              `Crossing ${index + 1}. The boats carried books, letters and unfinished stories. On the opposite bank, another reader waited.`,
          ).join('\n\n') +
          '\n\n| Cargo | Count |\n| --- | --- |\n| Books | 12 |\n\n[^note]: A local note about the crossing.',
      );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 140;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      context.fillStyle = '#edf4f6';
      context.fillRect(0, 0, 600, 140);
      context.strokeStyle = '#48788a';
      context.lineWidth = 16;
      context.beginPath();
      context.moveTo(0, 70);
      context.bezierCurveTo(150, 10, 450, 130, 600, 70);
      context.stroke();
      context.fillStyle = '#70553c';
      context.beginPath();
      context.moveTo(240, 45);
      context.lineTo(360, 45);
      context.lineTo(330, 80);
      context.lineTo(270, 80);
      context.fill();
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await page.locator('input[type=file]').setInputFiles({
      name: 'river.png',
      mimeType: 'image/png',
      buffer: Buffer.from(image, 'base64'),
    });
    await expect(page.getByRole('button', { name: 'Block options' }).last()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const book = await ok(
      api.POST('/tenants/{tenant_id}/writing/books', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'River stories' },
      }),
    );
    const edition = book.editions[0].id;
    const chapters: string[] = [];
    const arrange = async (id: string, elements: string[]) => {
      const current = await ok(
        api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant.id, id } },
        }),
      );
      await ok(
        api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { tenant_id: tenant.id, id }, header: { 'if-match': current.version } },
          body: { elements },
        }),
      );
    };
    for (const name of ['Departure', 'Return']) {
      const chapter = await ok(
        api.POST('/tenants/{tenant_id}/writing/chapters', {
          params: { path: { tenant_id: tenant.id } },
          body: { name },
        }),
      );
      const telling = await ok(
        api.POST('/tenants/{tenant_id}/writing/tellings', {
          params: { path: { tenant_id: tenant.id } },
          body: { name: 'The ferryman', scene_id: scene, uses_scene_manuscript: true },
        }),
      );
      await arrange(chapter.id, [telling.id]);
      chapters.push(chapter.id);
    }
    await arrange(edition, chapters);
    const numbering = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
        params: { path: { tenant_id: tenant.id, id: edition } },
      }),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
        params: {
          path: { tenant_id: tenant.id, id: edition },
          header: { 'if-match': numbering.version },
        },
        body: { ...numbering.settings, enabled: true },
      }),
    );
    const contents = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}/contents', {
        params: { path: { tenant_id: tenant.id, id: edition } },
      }),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/entries/{id}/contents', {
        params: {
          path: { tenant_id: tenant.id, id: edition },
          header: { 'if-match': contents.version },
        },
        body: { ...contents.settings, enabled: true },
      }),
    );
    const carrier = await ok(
      api.POST('/tenants/{tenant_id}/writing/carriers', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Collected river stories' },
      }),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/carriers/{id}/coverage', {
        params: {
          path: { tenant_id: tenant.id, id: carrier.id },
          header: { 'if-match': carrier.version },
        },
        body: {
          elements: [
            { id: randomUUID(), target_entity_id: edition },
            { id: randomUUID(), target_entity_id: edition },
          ],
        },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${carrier.id}&view=read`);
    // Read is drawn first: an export asked for while Read still reads its parts waits behind them.
    await expect(page.locator('.work-body:not(.work-over)')).not.toHaveAttribute(
      'aria-busy',
      'true',
      {
        timeout: 20000,
      },
    );
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const controls = page.getByRole('dialog', { name: 'Export' });
    await controls.getByRole('button', { name: 'Preview saved writing' }).click();
    const article = controls.locator('article');
    await expect(article.locator('img')).toHaveCount(4);
    await expect(article.locator('.ls-footnotes')).toHaveCount(4);
    expect(
      await article.evaluate((el) => {
        const ids = [...el.querySelectorAll('[id]')].map((node) => node.id);
        return (
          new Set(ids).size === ids.length &&
          [...el.querySelectorAll('a[href^="#"]')].every((link) => {
            const id = link.getAttribute('href')?.slice(1);
            const target = id ? document.getElementById(id) : null;
            return target && el.contains(target);
          })
        );
      }),
    ).toBe(true);
    const contentsNav = article.getByRole('navigation', { name: 'Contents', exact: true });
    await expect(contentsNav).toHaveCount(2);
    expect(await contentsNav.nth(0).getByRole('link').first().getAttribute('href')).not.toBe(
      await contentsNav.nth(1).getByRole('link').first().getAttribute('href'),
    );
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const frame = document.querySelector<HTMLIFrameElement>(
          'iframe[title="Printable manuscript"]',
        );
        if (!frame?.contentWindow) return;
        observer.disconnect();
        frame.contentWindow.print = () => {
          document.documentElement.dataset.printed =
            frame.contentDocument?.documentElement.outerHTML;
          frame.contentWindow?.dispatchEvent(new Event('afterprint'));
        };
      });
      observer.observe(document.body, { childList: true });
    });
    await controls.getByRole('button', { name: 'Print / Save as PDF' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-printed', /A local note/, {
      timeout: 20000,
    });
    if (process.env.E2E_EXPORT_PDF) {
      const printed = await context.newPage();
      await printed.goto(`${SITE_URL}/branding/fonts.css`);
      await printed.setContent((await page.locator('html').getAttribute('data-printed')) ?? '');
      await printed.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode()));
      });
      await printed.pdf({ path: process.env.E2E_EXPORT_PDF, format: 'A4', printBackground: true });
      await printed.close();
    }
  } finally {
    await context.close();
  }
});

test('the shelf filters by kind, searches, and continues the work last opened', async ({
  browser,
}) => {
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Shelf chapter');
    await expect(page.getByRole('heading', { name: 'Shelf chapter', exact: true })).toBeVisible();
    await page.goto(`/?tenant=${tenant.id}`);
    // Continue is the first row (RFC 0058 Q1).
    const resume = page.getByRole('link', { name: /^Continue where you stopped Shelf chapter/ });
    await expect(resume).toBeVisible();
    await expect(page.locator('#writing a').first()).toHaveText(/^Continue where you stopped/);
    await expect(page.getByRole('link', { name: 'Across the water', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Chapters', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Across the water', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await page.getByLabel('Search your writing').fill('across');
    await expect(page.getByRole('link', { name: 'Shelf chapter', exact: true })).toHaveCount(0);
    await page.getByLabel('Search your writing').fill('nothing like this');
    await expect(page.getByText('No writing match')).toBeVisible();
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    await context.close();
  }
});

test('old addresses open the new ones and a work has a head, a drawer and a status bar', async ({
  browser,
}) => {
  const { page, context, tenant } = await world(browser);
  try {
    const entry = new URL(page.url()).searchParams.get('entry');
    expect(new URL(page.url()).pathname).toBe('/write/');
    await page.goto(`/?tenant=${tenant.id}&entry=${entry}`);
    await expect(page).toHaveURL(new RegExp(`/write/\\?tenant=${tenant.id}&entry=${entry}$`));
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Three little words');
    await expect(
      page.getByRole('button', { name: '3 words, open Count', exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/^Synced/)).toBeVisible();
    // Details is closed until asked for; a pane from 1200px, a sheet below it (ADR 0536).
    const details = page.getByRole('complementary', { name: 'Details' });
    await expect(details).toBeHidden();
    await page.keyboard.press('ControlOrMeta+Alt+i');
    await expect(details).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await openDetails(page);
    await expect(details).toBeVisible();
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    await context.close();
  }
});

test('blocks move by Alt and the arrow keys, are selected, and become a Chapter', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Blocks chapter');
    const first = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await first.fill('First part.');
    await addTextAtEnd(page);
    const second = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await second.fill('Second part.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await second.press('Alt+ArrowUp');
    await expect(page.getByRole('textbox', { name: /^(Manuscript|Text \d)$/ }).first()).toHaveValue(
      'Second part.',
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Add a block here' }).first().click();
    await page.getByRole('menuitem', { name: 'Add text' }).click();
    await expect(page.getByRole('textbox', { name: /^(Manuscript|Text \d)$/ })).toHaveCount(3);
    await page.getByRole('button', { name: 'Block options' }).nth(1).click();
    await page.getByRole('menuitem', { name: 'Remove text' }).click();
    await expect(page.getByRole('textbox', { name: /^(Manuscript|Text \d)$/ })).toHaveCount(2);
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Select this block' }).click();
    await expect(page.getByText('1 block selected')).toBeVisible();
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
    await page
      .getByRole('region', { name: 'Selected blocks' })
      .getByRole('button', { name: 'Make a Chapter' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill('Carved out');
    await dialog.getByRole('button', { name: 'Make a Chapter' }).click();
    await expect(page.getByText('1 block selected')).toHaveCount(0);
    await outlineSettings(page);
    await expect(page.getByRole('link', { name: 'Carved out', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a text block splits from its menu at the section the cursor is in, and says why not', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Split chapter');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Alpha section.\n\nBeta section.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 2));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Put the cursor' })).toBeVisible();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(20, 20));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'Beta section.',
    );
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Alpha section.\n\n',
    );
  } finally {
    await context.close();
  }
});

test('a new account writes formatted, and Show the source is remembered', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser, { start: false, source: false });
  try {
    await startAs(page, 'scene', 'Across the water');
    await expect(page.locator('.ls-semilive')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeHidden();
    await more(page, 'Show the source');
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toBeVisible();
    await more(page, 'Show the source');
    await expect(page.locator('.ls-semilive')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the Live layout shows paragraphs formatted and opens the one clicked to write in', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('# A heading\n\nA *slanted* paragraph.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await more(page, 'Show the source');
    await expect(page.locator('.ls-block h1')).toHaveText('A heading');
    await expect(page.locator('.ls-block em')).toHaveText('slanted');
    await page.locator('.ls-block').nth(1).click();
    const open = page.getByRole('textbox', { name: 'Edit this part' });
    await expect(open).toHaveText('A *slanted* paragraph.');
    await open.press('End');
    await open.pressSequentially(' More.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.locator('.ls-block').nth(1)).toContainText('More.');
    await expect(page.locator('.ls-block h1')).toHaveText('A heading');
  } finally {
    await context.close();
  }
});

test('the paragraph being written stays formatted, its markup only at the caret, and every byte kept', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('A *slanted* start.\n\nNext.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await more(page, 'Show the source');
    await page.locator('.ls-block').first().click();
    const open = page.getByRole('textbox', { name: 'Edit this part' });
    await open.press('End');
    await page.keyboard.type(' Then **bold** and [[Harbor|a link]]\\* too.');
    const stored = page.locator('textarea.editor-content');
    const typed = 'A *slanted* start. Then **bold** and [[Harbor|a link]]\\* too.';
    await expect(stored).toHaveValue(`${typed}\n\nNext.`);
    // The caret is at the end: no mark touches it, so none of the markup shows.
    const markup = open.locator('.ls-mk');
    await expect(open.locator('strong')).toHaveText('**bold**');
    await expect(markup.filter({ visible: true })).toHaveCount(0);
    // What shows, as laid out: the markup hidden, so not read either.
    await expect(open).toHaveText('A slanted start. Then bold and a link* too.', {
      useInnerText: true,
    });
    // Into the bold: its markup shows, and only its own.
    for (let k = 0; k < 35; k++) await page.keyboard.press('ArrowLeft');
    await expect(open.locator('strong .ls-mk').first()).toBeVisible();
    await expect(open.locator('em .ls-mk').first()).toBeHidden();
    // The open field passes axe, its markup open and closed.
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    // Typing inside keeps the text what was typed.
    await page.keyboard.type('very ');
    await expect(stored).toHaveValue(`${typed.replace('**bold**', '**very bold**')}\n\nNext.`);
    // Enter splits the paragraph, Backspace joins it again.
    await page.keyboard.press('Enter');
    await expect(stored).toHaveValue(`${typed.replace('**bold**', '**very \n\nbold**')}\n\nNext.`);
    await page.keyboard.press('Backspace');
    await expect(stored).toHaveValue(`${typed.replace('**bold**', '**very bold**')}\n\nNext.`);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // The preference: the source of the paragraph being written, remembered.
    await more(page, 'Show markup in the paragraph you write in');
    await page.locator('.ls-block').first().click();
    await expect(page.getByRole('textbox', { name: 'Edit this part' })).toHaveValue(
      typed.replace('**bold**', '**very bold**'),
    );
    await page.reload();
    await page.locator('.ls-block').first().click();
    await expect(page.locator('textarea.ls-semilive-field')).toHaveCount(1);
    await page.getByRole('button', { name: 'More for this work' }).click();
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Show markup in the paragraph you write in' }),
    ).toHaveAttribute('aria-checked', 'true');
  } finally {
    await context.close();
  }
});

test('the outline is a rail beside a Book’s pages and a sheet below 1100px', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Tree book');
    await outlineSettings(page);
    await page.getByLabel('New chapter title').fill('First chapter');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await page.getByRole('link', { name: 'First chapter', exact: true }).click();
    // The rail: the outline beside the page from 1100px, with the part on the page marked.
    const tree = page.getByRole('tree', { name: 'Outline' });
    await expect(tree).toBeVisible();
    await expect(tree.getByRole('treeitem', { name: /^Tree book, / })).toBeVisible();
    await expect(page.locator('[data-row] > .rail-row[aria-current="page"]')).toContainText(
      'First chapter',
    );
    // The page keeps its width beside the rail.
    expect((await page.locator('.work-text').boundingBox())?.width).toBeGreaterThan(500);
    await expect(tree.getByRole('treeitem', { name: /\d+ words?$/ }).first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(tree).toBeHidden();
    await page.getByRole('button', { name: 'Outline', exact: true }).click();
    await expect(tree).toBeVisible();
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    await context.close();
  }
});

test('a reorder can be undone from the outline page', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Undo book');
    await outlineSettings(page);
    for (const name of ['One', 'Two']) {
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(
        page.getByRole('link', { name: new RegExp(`^(\\d+\\.? )?${name}$`) }).first(),
      ).toBeVisible();
    }
    const chapters = page
      .locator('ol > li')
      .filter({ has: page.getByRole('link', { name: /One|Two/ }) });
    await expect(chapters.first()).toContainText('One');
    await page.getByRole('button', { name: /^Down: One/ }).click();
    await expect(chapters.first()).toContainText('Two');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(chapters.first()).toContainText('One');
  } finally {
    await context.close();
  }
});

test('a split can be undone once from the page it leads to', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Undo split chapter');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Alpha section.\n\nBeta section.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(20, 20));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toBeVisible();
    await undoToast(page, 'Text split').click();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Alpha section.\n\nBeta section.',
    );
    await expect(undoToast(page, 'Text split')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('one history undoes typing, a move and a split in the order they were made, and redoes', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant } = await world(browser);
  const saved = () =>
    expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved', {
      timeout: 15000,
    });
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Receiver');
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Receiver words.');
    await saved();
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Sender');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const second = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await text.fill('Alpha section.\n\nBeta section.');
    await saved();
    await text.press('ControlOrMeta+End');
    await page.keyboard.type(' More beta.');
    await saved();
    await addTextAtEnd(page);
    await second.fill('Wandering words.');
    await saved();
    await page.getByRole('button', { name: 'Block options' }).nth(1).click();
    await page.getByRole('menuitem', { name: 'Move to another Chapter' }).click();
    await page
      .getByRole('dialog', { name: 'Move to another Chapter' })
      .getByRole('button', { name: 'Receiver', exact: true })
      .click();
    await expect(second).toHaveCount(0, { timeout: 20000 });
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(20, 20));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(second).toHaveValue('Beta section. More beta.');

    // The palette's first entry is the step Undo takes back.
    await page.locator('[data-page-title]').click();
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('dialog.palette');
    await expect(palette.locator('.p-group').first()).toHaveText('Suggested');
    await expect(palette.locator('.p-opt').first()).toContainText('Undo: Text split');
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    // Ctrl+Z from the text and from anywhere on the page: the split, the move, the typing, in order.
    await second.focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(second).toHaveCount(0, { timeout: 20000 });
    await expect(text).toHaveValue('Alpha section.\n\nBeta section. More beta.');
    await page.locator('[data-page-title]').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(second).toHaveValue('Wandering words.', { timeout: 20000 });
    await page.keyboard.press('ControlOrMeta+z');
    await expect(second).toHaveValue('');
    await expect(second).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(second).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(text).toHaveValue('Alpha section.\n\nBeta section.');
    await expect(text).toBeFocused();
    await saved();

    // Redo puts the typing back; a server's operation is not redone.
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(text).toHaveValue('Alpha section.\n\nBeta section. More beta.');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(second).toHaveValue('');
    await saved();
    await page.goto(`/?tenant=${tenant.id}`);
    await page.getByRole('link', { name: 'Receiver', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Receiver words.',
    );
    await expect(second).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('in Live, Ctrl+Z undoes typing a step at a time, a new paragraph ending one', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('First paragraph.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await more(page, 'Show the source');
    await page.locator('.ls-block').first().click();
    const open = page.getByRole('textbox', { name: 'Edit this part' });
    await open.press('End');
    await open.pressSequentially(' More.');
    await open.press('Enter');
    await page.getByRole('textbox', { name: 'Edit this part' }).pressSequentially('Second.');
    // The source under the Live view: the steps are the paragraph's typing and the new one's.
    const source = page.locator('textarea.editor-content');
    await expect(source).toHaveValue('First paragraph. More.\n\nSecond.');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(source).toHaveValue('First paragraph. More.\n\n');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(source).toHaveValue('First paragraph.');
    await expect(page.getByRole('textbox', { name: 'Edit this part' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(source).toHaveValue('First paragraph. More.\n\n');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
  } finally {
    await context.close();
  }
});

test('an undo that a later change depends on refuses in words and offers History', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Refused chapter');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    const second = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await text.fill('Alpha section.\n\nBeta section.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(20, 20));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(second).toHaveValue('Beta section.');
    await second.press('ControlOrMeta+End');
    await page.keyboard.type(' Changed.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // The split's own Undo, past the typing that depends on it.
    await undoToast(page, 'Text split').click();
    const refusal = page
      .getByRole('alert')
      .filter({ hasText: 'Can’t undo this. It was changed since.' });
    await expect(refusal).toBeVisible({ timeout: 20000 });
    await expect(second).toHaveValue('Beta section. Changed.');
    // Nothing was skipped: Undo still takes back the typing first, then the split.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(second).toHaveValue('Beta section.');
    await refusal.getByRole('button', { name: 'Open History' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^History of/ })).toBeFocused();
  } finally {
    await context.close();
  }
});

test('History compares versions word by word and restores the selected paragraphs as one step', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context } = await world(browser);
  const saved = () =>
    expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved', {
      timeout: 15000,
    });
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The gate stood open.\n\nNobody came.\n\nThe end.');
    await saved();
    await text.fill('The gate stood shut.\n\nNobody came.\n\nThe very end.');
    await saved();
    await more(page, 'History and compare…');
    const title = page.getByRole('heading', { level: 1, name: 'History of “Across the water”' });
    await expect(title).toBeFocused();
    await expect(page.getByRole('combobox', { name: 'Newer version' })).toHaveValue('now');
    const older = page.locator('[data-older]');
    await expect(older.locator('del')).toHaveText(['open']);
    await expect(page.locator('.history-column ins')).toHaveText(['shut', 'very']);
    // The keyboard path: Tab to a paragraph of the older version, Enter restores it.
    await older.getByLabel('Paragraph 1 of the older version. Enter restores it.').focus();
    await page.keyboard.press('Enter');
    await expect(undoToast(page, 'Restored 1 paragraph')).toBeVisible();
    await expect(older.locator('del')).toHaveCount(0);
    await expect(page.locator('.history-column ins')).toHaveText(['very']);
    // Selected words restore the paragraphs they are in.
    await older.getByText('The end').selectText();
    await page.getByRole('button', { name: 'Restore the selected words' }).click();
    await expect(page.getByText('These two versions read the same.')).toBeVisible();
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.getByRole('link', { name: 'Back to “Across the water”' }).click();
    await expect(text).toHaveValue('The gate stood open.\n\nNobody came.\n\nThe end.');
    await saved();
    // Each restore is one step of the page's history.
    await page.locator('[data-page-title]').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(text).toHaveValue('The gate stood open.\n\nNobody came.\n\nThe very end.');
    // On a phone, one column with a switch.
    await page.setViewportSize({ width: 390, height: 844 });
    await more(page, 'History and compare…');
    await page.getByRole('button', { name: 'Older', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Older', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(older.locator('[data-pi]')).toHaveCount(3);
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.keyboard.press('Escape');
    await expect(title).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Find in work lists every place across the parts, footnotes included, and Replace all is one step', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    // South is open: Aldric in its text and in a footnote; North has him once.
    await text.fill('Aldric rode south.[^1]\n\n[^1]: Aldric’s horse.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await railRow(page, 'North').click();
    await expect(page.getByRole('heading', { name: 'North', exact: true })).toBeVisible();
    await text.fill('North words here. Aldric waits.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // Ctrl+F with words selected finds them in the whole work.
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(18, 24));
    await text.press('ControlOrMeta+f');
    const find = page.getByRole('searchbox', { name: 'Find' });
    await expect(find).toHaveValue('Aldric');
    await expect(find).toBeFocused();
    const hits = page.locator('.find-hit');
    await expect(hits).toHaveCount(3);
    await expect(hits.nth(2)).toContainText('South, in a footnote');
    await page.getByText('More options').click();
    await find.fill('aldric');
    await page.getByLabel('Match case').check();
    await expect(page.getByText('“aldric” is not in this work.')).toBeVisible();
    await page.getByLabel('Match case').uncheck();
    await expect(hits).toHaveCount(3);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    // A hit opens its part with the words selected.
    await hits.nth(1).click();
    await expect(page.getByRole('heading', { name: 'South', exact: true })).toBeVisible();
    await expect(text).toBeFocused();
    expect(
      await text.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
    ).toBe('Aldric');
    // Ctrl+H: Replace all, in every part, as one step.
    await text.press('ControlOrMeta+h');
    const replacement = page.getByRole('textbox', { name: 'Replace with' });
    await expect(replacement).toBeFocused();
    await replacement.fill('Aldric Venn');
    await page.getByRole('button', { name: 'Replace all', exact: true }).click();
    await expect(undoToast(page, 'Replaced “Aldric” 3 times')).toBeVisible({ timeout: 20000 });
    await expect(hits).toHaveCount(3);
    await expect(hits.first()).toContainText('Aldric Venn');
    await page.getByRole('link', { name: 'Back to “South”' }).click();
    await expect(text).toHaveValue('Aldric Venn rode south.[^1]\n\n[^1]: Aldric Venn’s horse.');
    await railRow(page, 'North').click();
    await expect(text).toHaveValue('North words here. Aldric Venn waits.');
    await page.locator('[data-page-title]').click();
    // Undo opens the part the step was made in, and takes back every text it changed.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('heading', { name: 'South', exact: true })).toBeVisible();
    await expect(text).toHaveValue('Aldric rode south.[^1]\n\n[^1]: Aldric’s horse.', {
      timeout: 20000,
    });
    await railRow(page, 'North').click();
    await expect(text).toHaveValue('North words here. Aldric waits.');
  } finally {
    await context.close();
  }
});

test('the word count in the status bar opens Details at Count', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Three small words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const count = page.getByRole('button', { name: '3 words, open Count' });
    await count.click();
    await expect(page.locator('#side-views')).toHaveAttribute('data-open', 'true');
    await expect(page.locator('#side-views :focus')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#side-views')).toHaveAttribute('data-open', 'false');
    await expect(count).toBeFocused();
  } finally {
    await context.close();
  }
});

test('[[ offers the names of entries and writes the chosen one', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Findable chapter');
    await expect(page.getByRole('heading', { name: 'Findable chapter' })).toBeVisible();
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'scene', '');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.pressSequentially('See [[Findable');
    await expect(page.getByRole('listbox', { name: 'Names' })).toBeVisible();
    await page.getByRole('option', { name: 'Findable chapter' }).click();
    await expect(text).toHaveValue('See [[Findable chapter]]');
  } finally {
    await context.close();
  }
});

test('a name is a link to its entry, and opens the entry’s card in Write and in Read', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant, owner } = await world(browser);
  try {
    // A being is the Owner's to make; an Author writes about her.
    await ok(
      owner.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Wren', slug: 'wren', kinds: ['being'], parents: [] },
      }),
    );
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('At the landing, [[Wren]] was waiting for [[Nobody here]].');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await more(page, 'Show the source');
    const surface = page.locator('.ls-semilive');
    const wren = surface.getByRole('link', { name: 'Wren', exact: true });
    await expect(wren).toHaveClass(/ls-entity/);
    // A name no entry has stays plain text.
    await expect(surface.getByRole('link', { name: 'Nobody here' })).toHaveCount(0);
    await expect(surface).toContainText('Nobody here');
    // A click on the name opens its card, and stays in the work.
    const address = page.url();
    const card = page.getByRole('tooltip');
    await wren.click();
    await expect(card).toContainText('Wren');
    await expect(card).toContainText('Being');
    expect(page.url()).toBe(address);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    // In the paragraph being written, the name opens it too, and Alt+Enter at the caret.
    await surface.getByText('was waiting').click();
    const name = surface.locator('.ls-block-open [data-m="link"]').first();
    await name.click();
    await expect(card).toContainText('Wren');
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.keyboard.press('Alt+Enter');
    await expect(card).toContainText('Wren');
    await page.keyboard.press('Escape');
    // Read: the name is a link that takes focus, and focus opens the card.
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    const read = page.locator('.work-body article.ls-content');
    const inRead = read.getByRole('link', { name: 'Wren', exact: true });
    await inRead.focus();
    await expect(card).toContainText('Wren');
    await expect(inRead).toHaveAttribute('aria-describedby', (await card.getAttribute('id')) ?? '');
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('the formatting bar appears over selected words, and every button has a key', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The ferryman waits.\n\nA second line of text.');
    const bar = page.getByRole('toolbar', { name: 'Formatting' });
    await expect(bar).toBeHidden();
    const select = (from: number, to: number) =>
      text.evaluate(
        (el: HTMLTextAreaElement, [a, z]) => {
          el.focus();
          el.setSelectionRange(a as number, z as number);
          el.dispatchEvent(new Event('select', { bubbles: true }));
        },
        [from, to],
      );
    await select(4, 12);
    await expect(bar).toBeVisible();
    // Never under the page head, and not over the selected line.
    const head = await page.locator('.work-head').boundingBox();
    const box = await bar.boundingBox();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0));
    await bar.getByRole('button', { name: 'Bold, Ctrl+B' }).click();
    await expect(text).toHaveValue('The **ferryman** waits.\n\nA second line of text.');
    await expect(text).toBeFocused();
    await bar.getByRole('button', { name: 'Text' }).click();
    await page.getByRole('menuitemradio', { name: /^Heading 2/ }).click();
    await expect(text).toHaveValue('## The **ferryman** waits.\n\nA second line of text.');
    await expect(text).toBeFocused();
    // Alt+F10 goes into the bar, the arrows move in it, Escape comes back with the selection kept.
    await select(20, 25);
    await page.keyboard.press('Alt+F10');
    await expect(bar.getByRole('button', { name: 'Text' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(bar.getByRole('button', { name: 'Italic, Ctrl+I' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(text).toHaveValue('## The **ferryman** *waits*.\n\nA second line of text.');
    await page.keyboard.press('Escape');
    await expect(text).toBeFocused();
    expect(
      await text.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]),
    ).toEqual([21, 26]);
    // The keys, from the text.
    await page.keyboard.press('Control+Alt+0');
    await expect(text).toHaveValue('The **ferryman** *waits*.\n\nA second line of text.');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('button', { name: 'Find matching entries' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    // Turned off, it stays away from a selection; Alt+F10 still brings it.
    await more(page, 'Show the formatting bar on a selection');
    await select(4, 12);
    await expect(bar).toBeHidden();
    await page.keyboard.press('Alt+F10');
    await expect(bar).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    // On a phone it is docked while the text is written, and starts with the block menu.
    await page.setViewportSize({ width: 430, height: 900 });
    await text.focus();
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute('data-docked', '');
    await fits(page);
    await bar.getByRole('button', { name: 'Paragraph' }).click();
    await expect(page.getByRole('menuitem', { name: /^Move to another Chapter/ })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the block menu is grouped, prints its keys, and opens from the keyboard and the palette', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Words to work on.');
    await text.focus();
    // The grip shows on the part being worked in.
    const grip = page.getByRole('button', { name: 'Block options' }).first();
    await expect(grip).toHaveCSS('opacity', '1');
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: 'Block options' });
    await expect(menu).toBeVisible();
    await expect(menu.locator('.menu-label')).toHaveText(['Move', 'Make', 'Readers and versions']);
    await expect(menu.getByRole('menuitem', { name: /^Copy link/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    // From the palette, outside the text.
    await text.evaluate((el) => (el as HTMLElement).blur());
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog').getByRole('combobox').fill('Block options');
    await page
      .getByRole('dialog')
      .getByRole('option', { name: /Block options/ })
      .click();
    await expect(menu).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a work is renamed from its page head', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    await more(page, 'Rename…');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Title')).toHaveValue('Across the water');
    await dialog.getByLabel('Title').fill('Over the river');
    await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Over the river', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Over the river', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a part dragged on the outline page lands where it is dropped, and can be undone', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Drag book');
    await expect(page.getByRole('heading', { name: 'Drag book' })).toBeVisible();
    await outlineSettings(page);
    for (const name of ['One', 'Two']) {
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^Drag: ${name}`) })).toBeVisible();
    }
    const chapters = page
      .locator('ol > li')
      .filter({ has: page.getByRole('link', { name: /One|Two/ }) });
    await expect(chapters.first()).toContainText('One');
    // The native drag events, driven directly.
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('ol > li')].filter((li) =>
        /One|Two/.test(li.textContent ?? ''),
      );
      const [one, two] = items as HTMLElement[];
      const data = new DataTransfer();
      one?.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      const box = two?.getBoundingClientRect();
      two?.dispatchEvent(
        new DragEvent('dragover', {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
          clientY: (box?.bottom ?? 0) - 1,
        }),
      );
      two?.dispatchEvent(
        new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
      );
    });
    await expect(chapters.first()).toContainText('Two');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(chapters.first()).toContainText('One');
  } finally {
    await context.close();
  }
});

test('a Chapter dropped on a rail row is nested there', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Nest book');
    await expect(page.getByRole('heading', { name: 'Nest book' })).toBeVisible();
    await outlineSettings(page);
    for (const name of ['Dawn', 'Dusk']) {
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^Drag: ${name}`) })).toBeVisible();
    }
    await page.reload();
    await expect(railRow(page, 'Dawn')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Drag: Dusk/ })).toBeVisible();
    await page.evaluate(() => {
      const item = [...document.querySelectorAll('ol > li')].find((li) =>
        /Dusk/.test(li.textContent ?? ''),
      ) as HTMLElement;
      const target = [...document.querySelectorAll<HTMLElement>('.rail-row')].find(
        (row) => row.querySelector('.t')?.textContent === 'Dawn',
      ) as HTMLElement;
      const box = target.getBoundingClientRect();
      const data = new DataTransfer();
      item.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      const middle = {
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
        clientY: box.top + box.height / 2,
      };
      target.dispatchEvent(new DragEvent('dragover', middle));
      target.dispatchEvent(new DragEvent('drop', middle));
    });
    await expect(page.getByRole('button', { name: /^Drag: Dusk/ })).toHaveCount(0);
    // In the rail, Dusk is a row inside Dawn now, one level deeper, straight after it.
    const dawn = page.getByRole('treeitem', { name: /^[\d.]+ Dawn, / });
    await expect(dawn).toHaveAttribute('aria-level', '2');
    await expect(dawn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('treeitem', { name: /^[\d.]+ Dusk, / })).toHaveAttribute(
      'aria-level',
      '3',
    );
  } finally {
    await context.close();
  }
});

test('a Chapter dropped on the edge of a rail row lands before it', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Edge book');
    await expect(page.getByRole('heading', { name: 'Edge book' })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    const outline = `/?tenant=${tenant.id}&entry=${edition}&view=outline`;
    await page.goto(outline);
    for (const name of ['Dawn', 'Dusk']) {
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^Drag: ${name}`) })).toBeVisible();
    }
    await page.getByRole('link', { name: 'Dawn', exact: true }).first().click();
    await outlineSettings(page);
    await page.getByLabel('New chapter title').fill('Inner');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Drag: Inner/ })).toBeVisible();
    await page.goto(outline);
    await expect(railRow(page, 'Inner')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Drag: Dusk/ })).toBeVisible();
    await page.evaluate(() => {
      const item = [...document.querySelectorAll('ol > li')].find((li) =>
        /Dusk/.test(li.textContent ?? ''),
      ) as HTMLElement;
      const target = [...document.querySelectorAll<HTMLElement>('.rail-row')].find(
        (row) => row.querySelector('.t')?.textContent === 'Inner',
      ) as HTMLElement;
      const box = target.getBoundingClientRect();
      const data = new DataTransfer();
      item.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      const at = { dataTransfer: data, bubbles: true, cancelable: true, clientY: box.top + 1 };
      target.dispatchEvent(new DragEvent('dragover', at));
      target.dispatchEvent(new DragEvent('drop', at));
    });
    await expect(page.getByRole('button', { name: /^Drag: Dusk/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'Dawn', exact: true }).first().click();
    await outlineSettings(page);
    const rows = page.locator('ol > li').filter({ has: page.getByRole('link') });
    await expect(rows.first()).toContainText('Dusk');
    await expect(rows.nth(1)).toContainText('Inner');
  } finally {
    await context.close();
  }
});

test('the rail reorders within a parent and joins on an Alt drop', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Tree book');
    await expect(page.getByRole('heading', { name: 'Tree book' })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    const outline = `/?tenant=${tenant.id}&entry=${edition}&view=outline`;
    await page.goto(outline);
    for (const name of ['Dawn', 'Dusk', 'Dune']) {
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^Drag: ${name}`) })).toBeVisible();
    }
    await page.goto(outline);
    await page.getByRole('link', { name: 'Dusk', exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Dusk words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const drop = async (dragged: string, target: string, where: 'top' | 'middle', alt = false) => {
      await page.goto(outline);
      await expect(
        page.getByRole('button', { name: new RegExp(`^Drag: ${dragged}`) }),
      ).toBeVisible();
      await expect(railRow(page, target)).toBeVisible();
      await page.evaluate(
        ([dragged, target, where, alt]) => {
          const item = [...document.querySelectorAll('ol > li')].find((li) =>
            (li.textContent ?? '').includes(dragged as string),
          ) as HTMLElement;
          const row = [...document.querySelectorAll<HTMLElement>('.rail-row')].find(
            (line) => line.querySelector('.t')?.textContent === target,
          ) as HTMLElement;
          const box = row.getBoundingClientRect();
          const data = new DataTransfer();
          item.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
          const at = {
            dataTransfer: data,
            bubbles: true,
            cancelable: true,
            altKey: alt as boolean,
            clientY: box.top + (where === 'top' ? 1 : box.height / 2),
          };
          row.dispatchEvent(new DragEvent('dragover', at));
          row.dispatchEvent(new DragEvent('drop', at));
        },
        [dragged, target, where, alt] as const,
      );
    };
    await drop('Dune', 'Dawn', 'top');
    await expect(
      page
        .locator('ol > li')
        .filter({ has: page.getByRole('link', { name: /Dawn|Dusk|Dune/ }) })
        .first(),
    ).toContainText('Dune', { timeout: 15000 });
    await drop('Dusk', 'Dawn', 'middle', true);
    await page.getByRole('dialog').getByRole('button', { name: 'Join chapters' }).click();
    await expect(page.getByRole('button', { name: /^Drag: Dusk/ })).toHaveCount(0, {
      timeout: 15000,
    });
  } finally {
    await context.close();
  }
});

test('a Chapter dropped on another Edition of its Book moves there', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Two editions');
    await expect(page.getByRole('heading', { name: 'Two editions' })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry') as string;
    const other = await ok(
      api.POST('/tenants/{tenant_id}/writing/editions', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Second edition', source_edition_id: edition },
      }),
    );
    const outline = `/?tenant=${tenant.id}&entry=${edition}&view=outline`;
    await page.goto(outline);
    await page.getByLabel('New chapter title').fill('Wanderer');
    await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Drag: Wanderer/ })).toBeVisible();
    await page.goto(outline);
    await expect(page.getByRole('button', { name: /^Drag: Wanderer/ })).toBeVisible();
    await expect(
      page
        .getByRole('list', { name: 'Other Editions' })
        .getByRole('link', { name: 'Second edition' }),
    ).toBeVisible();
    await page.evaluate(() => {
      const item = [...document.querySelectorAll('ol > li')].find((li) =>
        /Wanderer/.test(li.textContent ?? ''),
      ) as HTMLElement;
      const target = [
        ...document.querySelectorAll<HTMLElement>('[aria-label="Other Editions"] a.rail-row'),
      ].find((line) => line.textContent === 'Second edition') as HTMLElement;
      const box = target.getBoundingClientRect();
      const data = new DataTransfer();
      item.dispatchEvent(new DragEvent('dragstart', { dataTransfer: data, bubbles: true }));
      const at = {
        dataTransfer: data,
        bubbles: true,
        cancelable: true,
        clientY: box.top + box.height / 2,
      };
      target.dispatchEvent(new DragEvent('dragover', at));
      target.dispatchEvent(new DragEvent('drop', at));
    });
    await expect(page.getByRole('button', { name: /^Drag: Wanderer/ })).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${other.id}&view=outline`);
    await expect(page.getByRole('button', { name: /^Drag: Wanderer/ })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the shelf shows when each work was last edited, and how many there are', async ({
  browser,
}) => {
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('status', { name: 'Works shown' })).toContainText(
      /\d+ of \d+ works?/,
    );
    await expect(page.getByText(/Edited today/).first()).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a text can be moved to another Chapter from its menu', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Receiver');
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Receiver words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Sender');
    const sender = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await sender.fill('Wandering words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Move to another Chapter' }).click();
    const dialog = page.getByRole('dialog', { name: 'Move to another Chapter' });
    await dialog.getByRole('button', { name: 'Receiver', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveCount(0, {
      timeout: 20000,
    });
    await page.goto(`/?tenant=${tenant.id}`);
    await page.getByRole('link', { name: 'Receiver', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Receiver words.',
    );
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'Wandering words.',
    );
  } finally {
    await context.close();
  }
});

test('the export downloads Markdown with the headings and the source', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The river[^a] remembers.\n\n[^a]: A note.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Preview saved writing' }).click();
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download Markdown' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const path = await download.path();
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(path, 'utf8');
    expect(text).toMatch(/^# /);
    expect(text).toContain('The river[^a] remembers.');
  } finally {
    await context.close();
  }
});

test('the export downloads a Word document that Word-compatible tools can read', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The **river**[^a] remembers.\n\n- one\n- two\n\n[^a]: A note.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Preview saved writing' }).click();
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download Word' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.docx$/);
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(await download.path());
    // A .docx is a ZIP: it starts with PK and holds the document and its footnotes.
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
    const text = bytes.toString('latin1');
    expect(text).toContain('word/document.xml');
    expect(text).toContain('word/footnotes.xml');
  } finally {
    await context.close();
  }
});

test('Markdown files and a folder of them are imported as Chapters', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('button', { name: 'Write a book', exact: true })).toBeVisible();
    await page
      .getByLabel('Choose files to import')
      .setInputFiles(['tests/e2e/files/dawn.md', 'tests/e2e/files/dusk.md']);
    await expect(page.getByText(/Imported 2 Chapters, with 3 \[\[links\]\] to review/)).toBeVisible(
      {
        timeout: 30000,
      },
    );
    await page.getByRole('link', { name: /^Open “Imported writing”/ }).click();
    await outlineSettings(page);
    await expect(page.getByRole('link', { name: 'Dawn', exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Dusk at the ferry', exact: true }).first(),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Dusk at the ferry', exact: true }).first().click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Second words, see [[Ash]] and [[The Ferry]].',
    );
  } finally {
    await context.close();
  }
});

test('a Word document is imported as a Chapter, with its formatting as LorenzoScript', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('button', { name: 'Write a book', exact: true })).toBeVisible();
    await page.getByLabel('Choose files to import').setInputFiles('tests/e2e/files/ferry-log.docx');
    await expect(page.getByText(/Imported 1 Chapter, with 1 \[\[links\]\] to review/)).toBeVisible({
      timeout: 30000,
    });
    await page.getByRole('link', { name: /^Open “Ferry log”/ }).click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'The **night crossing** met [[Ash]] at the bank.\n\n## Arrival\n\n- Lanterns\n- Ropes',
    );
  } finally {
    await context.close();
  }
});

test('any work has a Write and Read switch in its page head', async ({ browser }) => {
  const { page, context, tenant } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Readable words.');
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('Readable words.');
    await expect(page).toHaveURL(new RegExp(`/read/\\?tenant=${tenant.id}`));
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await expect(text).toHaveValue('Readable words.');
  } finally {
    await context.close();
  }
});

test('a made Chapter can be taken back from the page it leads to', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Take back chapter');
    const first = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await first.fill('First part.');
    await addTextAtEnd(page);
    await page.getByRole('textbox', { name: 'Text 2', exact: true }).fill('Second part.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Block options' }).nth(1).click();
    await page.getByRole('menuitem', { name: 'Make a Chapter' }).click();
    await page.getByRole('dialog').getByLabel('Title').fill('Carved back');
    await page.getByRole('dialog').getByRole('button', { name: 'Make a Chapter' }).click();
    await expect(undoToast(page, 'Chapter “Carved back” made')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveCount(0);
    await undoToast(page, 'Chapter “Carved back” made').click();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'Second part.',
    );
  } finally {
    await context.close();
  }
});

test('a made Scene can be taken back from the page it leads to', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Take back scene');
    const first = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await first.fill('First part.');
    await addTextAtEnd(page);
    await page.getByRole('textbox', { name: 'Text 2', exact: true }).fill('Second part.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Block options' }).nth(1).click();
    await page.getByRole('menuitem', { name: 'Make a Scene' }).click();
    await page.getByRole('dialog').getByLabel('Title').fill('Carved scene');
    await page.getByRole('dialog').getByRole('button', { name: 'Make a Scene' }).click();
    await expect(undoToast(page, 'Scene “Carved scene” made')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveCount(0);
    await undoToast(page, 'Scene “Carved scene” made').click();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'Second part.',
    );
  } finally {
    await context.close();
  }
});

test('a join can be taken back from the outline it was made on', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Undone join');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await expect(text).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    for (const [name, prose] of [
      ['Dawn', 'Dawn words.'],
      ['Dusk', 'Dusk words.'],
    ]) {
      await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
      await page.getByLabel('New chapter title').fill(name);
      await page.getByRole('button', { name: 'Add chapter', exact: true }).click();
      await page.getByRole('link', { name, exact: true }).click();
      await expect(text).toBeVisible();
      await text.fill(prose);
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    }
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=outline`);
    await page.getByText('Join with previous', { exact: true }).click();
    await page.getByRole('button', { name: 'Join chapters', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Dusk', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo join', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Dusk', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Dusk', exact: true }).click();
    await expect(text).toHaveValue('Dusk words.');
  } finally {
    await context.close();
  }
});

test('the new pages pass axe in the dark theme and their controls are 44px on a phone', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.emulateMedia({ colorScheme: 'dark' });
    const axe = async () =>
      expect(
        (await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations,
      ).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    const small = async (names: string[]) => {
      for (const name of names) {
        const box = await page.getByRole('button', { name, exact: true }).first().boundingBox();
        expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
      }
    };
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Dark words.');
    await axe();
    await small(['More for this work', 'Block options', 'Add a block here']);
    // The Details sheet clears the status bar: its last controls can be reached.
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const exportDialog = page.getByRole('dialog', { name: 'Export' });
    await expect(exportDialog).toBeVisible();
    await exportDialog.getByRole('button', { name: 'Close' }).click();
    await expect(exportDialog).toBeHidden();
    await page.getByRole('button', { name: 'Close Details' }).click();
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('Dark words.');
    await axe();
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Dark chapter');
    await outlineSettings(page);
    await expect(page.getByLabel('New chapter title')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await axe();
    await page.goto(`/?tenant=${tenant.id}`);
    await axe();
    await small(['Write a book', 'Start something else']);
  } finally {
    await context.close();
  }
});

test('the Edition menu opens a section of the outline page', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Menu book');
    await expect(page.getByRole('heading', { name: 'Menu book' })).toBeVisible();
    await outlineSettings(page);
    await page.getByRole('button', { name: 'Edition menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Numbering' }).click();
    await expect(page.locator('details[open] > summary', { hasText: 'Numbering' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the source shows its markers quietly, in the same place as the text', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('# A title\n\nSome **bold** words and [[Ash]].');
    const layer = page.locator('.ls-hl-layer');
    await expect(layer).toHaveText(/Some \*\*bold\*\* words and \[\[Ash\]\]\./);
    await expect(layer.locator('.ls-hl-mark').first()).toBeVisible();
    // The layer lies exactly under the text area.
    const a = await layer.boundingBox();
    const b = await text.boundingBox();
    expect(Math.abs((a?.x ?? 0) - (b?.x ?? 99))).toBeLessThan(1);
    expect(Math.abs((a?.width ?? 0) - (b?.width ?? 99))).toBeLessThan(1);
    // A marker is a softer colour than the words beside it.
    const colours = await page.evaluate(() => {
      const mark = document.querySelector('.ls-hl-mark') as HTMLElement;
      return [
        getComputedStyle(mark).color,
        getComputedStyle(mark.parentElement as HTMLElement).color,
      ];
    });
    expect(colours[0]).not.toBe(colours[1]);
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
  } finally {
    await context.close();
  }
});

test('on a phone the reviewer writes a note in a sheet', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Sheet book');
    await expect(page.getByRole('heading', { name: 'Sheet book' })).toBeVisible();
    const edition = new URL(page.url()).searchParams.get('entry');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?tenant=${tenant.id}&review=${edition}`);
    const note = page.getByLabel('Review note', { exact: true });
    await expect(note).toBeHidden();
    await page.getByRole('button', { name: 'Write a note', exact: true }).click();
    await expect(note).toBeVisible();
    const axe = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
    expect(axe.violations).toEqual([]);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(note).toBeHidden();
    await page
      .getByRole('button', { name: /^Add note on /i })
      .first()
      .click();
    await expect(note).toBeVisible();
  } finally {
    await context.close();
  }
});

test('the header carries the bell with the unread count', async ({ browser }) => {
  const { owner, user, tenant, page, context } = await world(browser);
  try {
    await ok(
      owner.POST('/tenants/{tenant_id}/notifications', {
        params: { path: { tenant_id: tenant.id } },
        body: {
          recipient_user_id: user.id,
          type: 'announcement',
          title: 'The harbour is open',
          body: 'Come in.',
        },
      }),
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/?tenant=${tenant.id}`);
    const bell = page.getByRole('link', { name: /Notifications/ }).first();
    await expect(bell).toBeVisible();
    // Being made an author has already notified the person once; the new one makes two.
    await expect(bell).toHaveAttribute('aria-label', /Notifications, 2 unread/);
    await expect(bell).toHaveAttribute('href', /\/notifications\/$/);
  } finally {
    await context.close();
  }
});

test('a work is one page: its parts, Write and Read open in place, without a reload', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    // A mark on the window: a reload or a navigation would lose it.
    await page.evaluate(() => {
      (window as unknown as { kept: boolean }).kept = true;
    });
    const kept = () => page.evaluate(() => (window as unknown as { kept?: boolean }).kept);
    await railRow(page, 'North').click();
    await expect(text).toHaveValue('North words here.');
    await expect(page).toHaveURL(/\/write\/\?/);
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('North words here.');
    await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('ControlOrMeta+e');
    await expect(text).toHaveValue('North words here.');
    await railRow(page, 'South').click();
    await expect(text).toHaveValue('South words here.');
    // The rail counts each part's words, its own and those below it.
    const tree = page.getByRole('tree', { name: 'Outline' });
    await expect(tree.getByRole('treeitem', { name: /South, 3 words$/ })).toBeVisible();
    await expect(tree.getByRole('treeitem', { name: /^One page book, 6 words$/ })).toBeVisible();
    // The browser's Back goes to the part before, still in place.
    await page.goBack();
    await expect(text).toHaveValue('North words here.');
    await page.goBack();
    await expect(page.locator('article')).toContainText('North words here.');
    expect(await kept()).toBe(true);
  } finally {
    await context.close();
  }
});

test('focus stays in the text through Write, Read, a split and its Undo', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Focus chapter');
    const first = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await first.fill('Alpha section.\n\nBeta section.');
    await addTextAtEnd(page);
    const second = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await second.fill('Gamma section.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // Read shows the passage that had focus, focused; Write puts the caret back in it.
    await second.focus();
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('article')).toContainText('Gamma section.');
    expect(
      await page.evaluate(() => {
        const active = document.activeElement;
        return active?.id.startsWith('element-') ? active.textContent : null;
      }),
    ).toContain('Gamma section.');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(second).toBeFocused();
    // A split leaves the caret at the start of the second half; its Undo puts it back.
    await first.focus();
    await first.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(16, 16));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    const split = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await expect(split).toHaveValue('Beta section.');
    await expect(split).toBeFocused();
    expect(await split.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(0);
    await undoToast(page, 'Text split').click();
    await expect(first).toHaveValue('Alpha section.\n\nBeta section.');
    await expect(page.locator('textarea:focus')).toHaveCount(1);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  } finally {
    await context.close();
  }
});

test('the work page passes axe at 1440, 834 and 430 with its rail and Details', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await bookWith(page, tenant.id, ['East']);
    const axe = async (width: string) =>
      expect(
        (await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations,
        width,
      ).toEqual([]);
    const outline = page.getByRole('button', { name: 'Outline', exact: true });
    for (const [width, height] of [
      [1440, 900],
      [834, 1112],
      [430, 932],
    ]) {
      await page.setViewportSize({ width, height });
      await fits(page);
      await axe(`${width}, the page`);
      // Below 1100px the rail is a sheet that opens on request and closes on Escape.
      if (width < 1100) {
        await outline.click();
        await expect(page.getByRole('tree', { name: 'Outline' })).toBeVisible();
        await axe(`${width}, the rail open`);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('tree', { name: 'Outline' })).toBeHidden();
        await expect(outline).toBeFocused();
      }
      await openDetails(page);
      await axe(`${width}, Details open`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('complementary', { name: 'Details' })).toBeHidden();
    }
  } finally {
    await context.close();
  }
});

test('Read ends each chapter with its notes, numbered through it, and a note opens in place', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    for (const name of ['North', 'South']) {
      await railRow(page, name).click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await text.fill(
        `${name} road.[^a] ${name} ford.[^b]\n\n[^a]: The ${name} road floods.\n\n[^b]: The ${name} ford is shallow.`,
      );
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    }
    await railRow(page, 'One page book').click();
    await page.keyboard.press('ControlOrMeta+e');
    const article = page.locator('article');
    await expect(article).toContainText('South ford');
    const notes = article.locator('.read-notes');
    await expect(notes).toHaveCount(2);
    await expect(notes.nth(0).getByRole('listitem')).toHaveText([
      /The North road floods/,
      /The North ford is shallow/,
    ]);
    await expect(notes.nth(1).getByRole('listitem')).toHaveText([
      /The South road floods/,
      /The South ford is shallow/,
    ]);
    await expect(article.locator('.ls-footnotes')).toHaveCount(0);
    // Numbered through each chapter; the number opens its note beside the words, and closes it.
    const refs = article.getByRole('link', { name: /^Note \d$/ });
    await expect(refs).toHaveText(['1', '2', '1', '2']);
    await refs.nth(3).click();
    await expect(refs.nth(3)).toHaveAttribute('aria-expanded', 'true');
    await expect(article.getByRole('note')).toHaveText('The South ford is shallow.');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const audit = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
      expect(audit.violations).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await refs.nth(3).press('Enter');
    await expect(article.getByRole('note')).toHaveCount(0);
    // Its way back leads to the reference.
    await notes.nth(1).getByRole('link', { name: 'Back to note 2 in the text' }).click();
    await expect(page).toHaveURL(new RegExp(`#${await refs.nth(3).getAttribute('id')}$`));
  } finally {
    await context.close();
  }
});

test('Focus hides the chrome, turns Read’s pages by key, and leaves by Esc or its button', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill(
      Array.from(
        { length: 60 },
        (_, k) => `Passage ${k + 1}. The ferryman waited beside the water for the morning boat.`,
      ).join('\n\n'),
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('article')).toContainText('Passage 60.');
    await page.keyboard.press('ControlOrMeta+Shift+f');
    await expect(page.locator('[data-site-header]')).toBeHidden();
    await expect(page.locator('.work-head')).toBeHidden();
    const leave = page.getByRole('button', { name: 'Leave focus', exact: true });
    await expect(leave).toHaveAttribute('data-awake', '');
    // It fades when left alone, and comes back on any pointer.
    await expect(leave).not.toHaveAttribute('data-awake', '', { timeout: 5000 });
    await page.mouse.move(200, 200);
    await expect(leave).toHaveAttribute('data-awake', '');
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    // The page turns: down by the arrows and Space, back by Shift+Space and Page Up.
    await page.locator('article h1, h1[data-page-title]').first().click();
    const top = () => page.evaluate(() => scrollY);
    await page.keyboard.press('Space');
    await expect.poll(top).toBeGreaterThan(300);
    const once = await top();
    await page.keyboard.press('ArrowDown');
    await expect.poll(top).toBeGreaterThan(once + 300);
    await page.keyboard.press('Shift+Space');
    await page.keyboard.press('PageUp');
    await expect.poll(top).toBeLessThan(once);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-site-header]')).toBeVisible();
    await expect(leave).toBeHidden();
    // From the menu, and out by its button, on a phone too.
    await page.setViewportSize({ width: 390, height: 844 });
    await more(page, 'Focus');
    await expect(page.locator('.work-head')).toBeHidden();
    await fits(page);
    await leave.click();
    await expect(page.locator('.work-head')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('Print prints Read and nothing else of the screen, and Write comes back after', async ({
  browser,
}) => {
  test.setTimeout(90000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    await page.evaluate(() => {
      window.print = () => {
        const work = document.querySelector<HTMLElement>('.work');
        document.documentElement.dataset.printed = work?.dataset.mode ?? '';
        dispatchEvent(new Event('afterprint'));
      };
    });
    await text.focus();
    await page.keyboard.press('ControlOrMeta+p');
    await expect(page.locator('html')).toHaveAttribute('data-printed', 'read');
    await expect(page.locator('.work')).toHaveAttribute('data-mode', 'write');
    // What the page prints: the title and the reading, each chapter on a page of its own.
    await page.keyboard.press('ControlOrMeta+e');
    await railRow(page, 'One page book').click();
    await expect(page.locator('article')).toContainText('South words');
    await page.emulateMedia({ media: 'print' });
    for (const hidden of ['[data-site-header]', '.work-head', '.work-rail', '.shell-bottom'])
      await expect(page.locator(hidden).first()).toBeHidden();
    await expect(page.locator('details[data-reading-word-count]')).toBeHidden();
    await expect(page.locator('h1[data-page-title]')).toBeVisible();
    await expect(page.locator('article')).toBeVisible();
    const breaks = await page
      .locator('article > h2')
      .evaluateAll((headings) => headings.map((h) => getComputedStyle(h).breakBefore));
    expect(breaks.slice(1).every((value) => value === 'page')).toBe(true);
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => delete document.documentElement.dataset.printed);
    await more(page, 'Print…');
    await expect(page.locator('html')).toHaveAttribute('data-printed', 'read');
    await expect(page.locator('.work')).toHaveAttribute('data-mode', 'read');
  } finally {
    await context.close();
  }
});

test('a new account sees the mascot and Write a book, which opens Chapter 1 ready to type', async ({
  browser,
}) => {
  const { page, context, tenant } = await world(browser, { start: false });
  try {
    await expect(page.getByRole('heading', { name: 'Begin with a sentence' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('img', { name: /^Catileo asleep/ })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Search your writing' })).toHaveCount(0);
    // Each theme from a fresh load, so that no colour is caught in its transition.
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Begin with a sentence' })).toBeVisible();
      const audit = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
      expect(audit.violations).toEqual([]);
    }
    // The menu beside it names each other way to start in plain words (Q1, M20).
    await page.getByRole('button', { name: 'Start something else', exact: true }).click();
    await expect(page.getByRole('menuitem')).toHaveText([
      /^A single scene:/,
      /^A chapter on its own:/,
      /^An in-world document:/,
      /^A character’s account:/,
      'Import Markdown or Word files',
      'Import a folder of Markdown or Word files',
    ]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Write a book', exact: true }).click();
    // A Book, its first Edition and Chapter 1, open at Chapter 1 with the caret in its text.
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await expect(text).toBeFocused({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Chapter 1', exact: true })).toBeVisible();
    await expect(railRow(page, 'Untitled book')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Edition');
    await page.keyboard.type('The road began at the sea.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // Home now: Continue first, at Chapter 1 of the book, then the person's works.
    await page.goto(`/?tenant=${tenant.id}`);
    const resume = page.getByRole('link', { name: /^Continue where you stopped/ });
    await expect(resume).toHaveText(/Untitled book.*Chapter 1/);
    await expect(page.getByRole('list', { name: 'Your works' })).toContainText('Untitled book');
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await resume.click();
    await expect(text).toHaveValue('The road began at the sea.');
    await expect(page.getByRole('heading', { name: 'Chapter 1', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});
