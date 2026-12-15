import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import { apiAs, ok, refreshTokenFor } from './support/api.ts';
import { API_URL, REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

/** The plus after the last part of a page, whose menu adds Text, a Picture or a chapter. */
async function addTextAtEnd(page: Page) {
  await page.getByRole('button', { name: 'Add a block here' }).last().click();
  await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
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

/** The work's numbering, contents and Editions, a place on the page reached from ⋯ (ADR 0536). */
const outlineSettings = async (page: Page) => {
  // The menu offers what the part on the page has: it is shown first.
  await expect(page.getByRole('button', { name: 'Block options' }).first()).toBeVisible();
  await more(page, 'Contents and numbering…');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Contents and numbering', exact: true }),
  ).toBeVisible();
};

/** A setting of Contents and numbering is saved as it is changed; its status says when. */
const settingSaved = (page: Page) => expect(page.locator('.settings-status')).toHaveText('Saved');

/** An item of the menu of the rail's row for `name`; the row's ⋯ shows on hover. */
async function rowMenu(page: Page, name: string, item: string | RegExp) {
  const row = railRow(page, name);
  await row.hover();
  await row.locator('.more').click();
  // An item's name ends with its keys, as "Move up Alt ↑".
  await page.getByRole('menuitem', { name: item }).first().click();
}

/**
 * Add a chapter named `name` and open it: at the end of the book, from its row's ⋯, or inside the
 * part shown, from its Add menu. It opens as "Untitled chapter" with its title selected, to type.
 */
async function addChapter(page: Page, name: string, where: 'book' | 'here' = 'book') {
  if (where === 'book') {
    const top = page.locator('.rail-root');
    await top.hover();
    await top.locator('.more').click();
    await page.getByRole('menuitem', { name: 'Add a chapter', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Add a block here' }).last().click();
    await page.getByRole('menuitem', { name: /^A chapter( inside this one)?$/ }).click();
  }
  const title = page.getByRole('heading', { level: 1, name: 'Untitled chapter', exact: true });
  // The chapter is made, the outline read again and the new page drawn: a while on a busy runner.
  await expect(title).toBeFocused({ timeout: 20000 });
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(railRow(page, name)).toBeVisible();
}

/** Place what was written elsewhere at the end of the part shown, from its Add menu. */
async function placeHere(
  page: Page,
  kind: 'chapter' | 'scene',
  name: string,
  text: RegExp = /^Its text, shared/,
  from: Locator = page.getByRole('button', { name: 'Add a block here' }).last(),
) {
  await from.click();
  await page
    .getByRole('menuitem', {
      name: kind === 'chapter' ? 'A chapter you wrote before…' : 'A Scene from elsewhere…',
      exact: true,
    })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('searchbox').fill(name);
  await dialog.getByRole('button', { name: 'Find', exact: true }).click();
  await dialog
    .getByRole('list', { name: 'Found' })
    .getByRole('button', { name, exact: true })
    .click();
  // A Scene asks which text it is told with here: its own, shared, unless said otherwise.
  if (kind === 'scene') {
    await dialog.getByRole('radio', { name: text }).check();
    await dialog.getByRole('button', { name: 'Place it', exact: true }).click();
  }
  await expect(dialog).toHaveCount(0);
}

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

/** Select `words` in the review page's text, as a reader drags over them. */
async function selectWords(page: Page, words: string) {
  await page
    .locator('article section')
    .filter({ hasText: words })
    .first()
    .evaluate((section, w) => {
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(w) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + w.length);
        document.getSelection()?.removeAllRanges();
        document.getSelection()?.addRange(range);
        return;
      }
    }, words);
}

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
  for (const name of names) {
    await addChapter(page, name);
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
  // Made, numbered and opened: several calls in turn before the title is drawn.
  await expect(page.getByRole('heading', { level: 1, name: 'Untitled', exact: true })).toBeVisible({
    timeout: 15000,
  });
  await more(page, 'Rename…');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible({
    timeout: 15000,
  });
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
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Journeys');
    const manuscript = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await manuscript.fill('Before departure.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const firstEdition = new URL(page.url()).searchParams.get('entry');
    // The book's row adds a chapter at its end; the Add menu of a chapter adds one inside it.
    await addChapter(page, 'Departure');
    await manuscript.fill('The boat left.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await addChapter(page, 'At the shore', 'here');
    await manuscript.fill('A light remained.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // The book's page lists its parts under its own text.
    await railRow(page, 'Journeys').click();
    await expect(page.getByRole('list', { name: 'In this part' }).locator('.work-part')).toHaveText(
      [/Departure/],
    );
    // The first part moves up past the book's own text: the reading order mixes them.
    await rowMenu(page, 'Departure', 'Move up');
    await expect(
      page.getByRole('status').filter({ hasText: 'before the text' }).first(),
    ).toBeVisible();
    // Taking a Chapter out keeps it and what is in it, and it can be placed again.
    await rowMenu(page, 'Departure', 'Take out of the outline (keeps the text)');
    await expect(railRow(page, 'Departure')).toHaveCount(0);
    await railRow(page, 'Journeys').click();
    await placeHere(page, 'chapter', 'Departure');
    // Placing it again reads the outline anew before the rail shows what is inside it.
    await expect(railRow(page, 'At the shore')).toBeVisible({ timeout: 15000 });
    await rowMenu(page, 'Departure', 'Move up');
    await page.screenshot({ path: test.info().outputPath('outline-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    // The Read page assembles the whole outline, which a busy runner can take a while over.
    await expect(page.locator('article')).toHaveText(
      /Departure.*The boat left.*At the shore.*A light remained.*Before departure\./s,
      { timeout: 20000 },
    );
    await rowMenu(page, 'Journeys', 'Editions…');
    await page.getByLabel('Name of the new edition').fill('Revised edition');
    await page.getByRole('button', { name: 'Make another edition', exact: true }).click();
    // The Edition is copied on the server, then opened: a first draw.
    await expect(page.getByRole('heading', { name: 'Revised edition', exact: true })).toBeVisible({
      timeout: 15000,
    });
    await railRow(page, 'Departure').click();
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
    for (let n = 0; n < 2; n++) {
      await placeHere(page, 'scene', 'Across the water');
      await expect(railRow(page, 'Across the water')).toHaveCount(n + 1);
    }
    await railRow(page, 'Across the water').first().click();
    // A telling that uses the Scene's text is written here, in the Scene's own text, and says so.
    await expect(text).toHaveValue('The river remembers.');
    await expect(page.locator('.work-shared')).toHaveText(
      'Shared: edits here change every place that uses this Scene.',
    );
    await text.fill('The river remembers all.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // The other telling, drawn in its place, shows the same text.
    const drawing = page.locator('.work-body[aria-busy]');
    await railRow(page, 'Across the water').last().click();
    await expect(railRow(page, 'Across the water').last()).toHaveAttribute('aria-current', 'page');
    await expect(drawing).toHaveCount(0);
    await expect(text).toHaveValue('The river remembers all.');
    await railRow(page, 'Across the water').first().click();
    await expect(railRow(page, 'Across the water').first()).toHaveAttribute('aria-current', 'page');
    await expect(drawing).toHaveCount(0);
    await expect(text).toHaveValue('The river remembers all.');
    // Its Details are the telling's own: its viewpoint.
    await openDetails(page);
    await page
      .getByRole('complementary', { name: 'Details' })
      .getByText('Details', { exact: true })
      .click();
    await page.getByText('Viewpoint', { exact: true }).click();
    await page.getByLabel('Viewpoint', { exact: true }).fill('Ferryman');
    await page.getByRole('button', { name: 'Find viewpoint', exact: true }).click();
    await page.getByRole('button', { name: 'Ferryman', exact: true }).click();
    await expect(page.getByText('Viewpoint: Ferryman', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('telling-desktop.png'), fullPage: true });
    await more(page, 'Make an independent copy');
    await expect(page.locator('.work-shared')).toHaveCount(0);
    await expect(text).toHaveValue('The river remembers all.');
    await text.fill('The ferryman remembers.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=read`);
    await expect(page.locator('article')).toHaveText(
      /The ferryman remembers.*The river remembers all/s,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: test.info().outputPath('tellings-phone.png'), fullPage: true });
    await page.goto(`/?tenant=${tenant.id}&entry=${sceneId}`);
    await expect(text).toHaveValue('The river remembers all.');
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('an invited reviewer reads one Edition, comments on its words and loses access on revocation (ADR 0567)', async ({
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
    // The reviewer selects words and comments on them; a mark beside the block opens the thread.
    await selectWords(reviewPage, 'the old bridge');
    await reviewPage.getByRole('button', { name: 'Comment', exact: true }).click();
    const card = reviewPage.locator('.comment-card');
    await expect(card.locator('.comment-quote')).toHaveText('the old bridge');
    await card
      .getByRole('textbox', { name: 'Comment', exact: true })
      .fill('Could the bridge appear earlier?');
    await card.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(card).toBeHidden();
    const mark = reviewPage.getByRole('button', { name: '1 comment on this block. Open' });
    await mark.click();
    await expect(card).toContainText('Could the bridge appear earlier?');
    // Their own words, edited from the message's ⋯.
    await card.getByRole('button', { name: 'Your message: more' }).click();
    await reviewPage.getByRole('menuitem', { name: 'Edit' }).click();
    await card
      .getByRole('textbox', { name: 'Your comment', exact: true })
      .fill('Could the bridge appear in Chapter one?');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card).toContainText('Could the bridge appear in Chapter one?');
    await reviewPage.keyboard.press('Escape');
    await expect(card).toBeHidden();
    // A thread on the whole part, from the part's own Comment.
    await reviewPage.getByRole('button', { name: 'Comment on A review copy' }).click();
    await card.getByRole('textbox', { name: 'Comment', exact: true }).fill('A lovely start.');
    await card.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(
      reviewPage.getByRole('button', { name: '1 comment on this part. Open' }),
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
    // On a phone a thread opens as a sheet from the bottom, in the dark too.
    await reviewPage.emulateMedia({ colorScheme: 'dark' });
    await reviewPage.reload();
    await reviewPage.getByRole('button', { name: '1 comment on this block. Open' }).click();
    await expect(card).toBeVisible();
    const sheet = await card.boundingBox();
    expect(Math.round((sheet?.y ?? 0) + (sheet?.height ?? 0))).toBe(844);
    expect(
      (await new AxeBuilder({ page: reviewPage }).exclude('.shell-bottom').analyze()).violations,
    ).toEqual([]);
    await reviewPage.keyboard.press('Escape');
    await reviewPage.emulateMedia({ colorScheme: 'light' });
    // The Author reads the reviewer's threads, and replies; the reviewer reads the reply.
    await page.reload();
    await page.getByRole('button', { name: '1 comment on this block. Open' }).click();
    const authorCard = page.locator('.comment-card');
    await expect(authorCard).toContainText('Could the bridge appear in Chapter one?');
    await authorCard.getByRole('textbox', { name: 'Reply', exact: true }).fill('Moved it up.');
    await authorCard.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(authorCard).toContainText('Moved it up.');
    // The card stays open with the thread as saved, ready for another reply; Escape closes it.
    await expect(authorCard.getByRole('textbox', { name: 'Reply', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(authorCard).toBeHidden();
    // A thread the Author starts is not the reviewer's to read.
    await page.getByRole('button', { name: 'Comment on A review copy' }).click();
    await authorCard.getByRole('textbox', { name: 'Comment', exact: true }).fill('Note to self.');
    await authorCard.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(page.getByRole('button', { name: '2 comments on this part. Open' })).toBeVisible();
    await reviewPage.reload();
    await reviewPage.getByRole('button', { name: '1 comment on this block. Open' }).click();
    await expect(card).toContainText('Moved it up.');
    await reviewPage.keyboard.press('Escape');
    await expect(
      reviewPage.getByRole('button', { name: '1 comment on this part. Open' }),
    ).toBeVisible();
    await reviewPage.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(reviewPage.getByRole('dialog', { name: 'Comments' })).not.toContainText(
      'Note to self.',
    );
    await reviewPage
      .getByRole('dialog', { name: 'Comments' })
      .getByRole('button', { name: 'Close' })
      .click();
    await page.getByText('Reviewers', { exact: true }).click();
    await page.getByRole('button', { name: 'Revoke review access', exact: true }).click();
    // An already-open review is cleared by its next periodic authorization check.
    await expect(reviewPage.locator('article')).toHaveCount(0, { timeout: 40000 });
    await expect(reviewPage.getByRole('alert')).toBeVisible();
    await expect(reviewPage.getByRole('alert')).toContainText('no longer open to you');
    await expect(reviewPage.locator('.comment-mark')).toHaveCount(0);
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
    for (const title of ['Arrival', 'Departure']) await addChapter(page, title);
    await railRow(page, 'Arrival').click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Arrival', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The harbour is quiet.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const level = (n: number) =>
      page.locator(`.rail-item[aria-level="${n}"]`, { hasText: 'Arrival' });
    // A row's ⋯ moves it elsewhere: into another chapter or book, up a level, or out on its own.
    await rowMenu(page, 'Arrival', 'Move to another book…');
    let dialog = page.getByRole('dialog', { name: 'Move “Arrival” elsewhere' });
    await dialog.getByLabel('Destination for Arrival').fill('Departure');
    await dialog.getByRole('button', { name: 'Find destination', exact: true }).click();
    await dialog.getByRole('button', { name: 'Departure', exact: true }).click();
    await page.screenshot({ path: test.info().outputPath('move-desktop.png'), fullPage: true });
    await dialog.getByRole('button', { name: 'Move here', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(level(3)).toBeVisible();
    await rowMenu(page, 'Arrival', 'Move to another book…');
    dialog = page.getByRole('dialog', { name: 'Move “Arrival” elsewhere' });
    await dialog.getByRole('button', { name: 'Promote one level', exact: true }).click();
    await expect(level(2)).toBeVisible();
    await rowMenu(page, 'Arrival', 'Move to another book…');
    dialog = page.getByRole('dialog', { name: 'Move “Arrival” elsewhere' });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('move-phone.png'), fullPage: true });
    await dialog.getByRole('button', { name: 'Make unassigned', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(railRow(page, 'Arrival')).toHaveCount(0);
    // On its own it can be placed again, from the Add menu of the book's page.
    await railRow(page, 'Moving book').click();
    await placeHere(page, 'chapter', 'Arrival');
    await expect(railRow(page, 'Arrival')).toBeVisible();
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}&view=read`);
    await expect(page.locator('article')).toContainText('The harbour is quiet.');
  } finally {
    await context.close();
  }
});

test('prose becomes a Chapter and the chapter after it nests inside, the reading unchanged', async ({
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
    await addChapter(page, 'The crossing');
    await manuscript.fill('The boat reached the shore.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await page.getByRole('button', { name: 'Start session', exact: true }).click();
    // The book's prose becomes a Chapter from the selection bar, and the chapter after it goes
    // inside the new one, from the rail: the reading is the same.
    await railRow(page, 'Collected journeys').click();
    await expect(manuscript).toHaveValue(prose);
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Select this block' }).click();
    await page
      .getByRole('region', { name: 'Selected blocks' })
      .getByRole('button', { name: 'Make a Chapter' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill('At sea');
    await page.screenshot({
      path: test.info().outputPath('extraction-desktop.png'),
      fullPage: true,
    });
    await dialog.getByRole('button', { name: 'Make a Chapter' }).click();
    await expect(railRow(page, 'At sea')).toBeVisible();
    await rowMenu(page, 'The crossing', 'Nest under the one above');
    await expect(
      page.locator('.rail-item[aria-level="3"]', { hasText: 'The crossing' }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('extraction-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toHaveText(
      /At sea.*A whole passage.*The local footnote stays.*The crossing.*The boat reached the shore/s,
    );
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await railRow(page, 'At sea').click();
    await expect(manuscript).toHaveValue(prose);
    // Moving words is not writing them: the session counts none of them.
    await openDetails(page);
    await page.getByText('Word count', { exact: true }).click();
    await page.getByText('Writing session', { exact: true }).click();
    await expect(page.getByText('Session progress · 0 words', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('split saved prose between sections and make its second part a Chapter', async ({
  browser,
}) => {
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
    // A split falls between whole sections, never inside a list: the block menu says so.
    await manuscript.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(element.value.indexOf('  Still'), element.value.indexOf('  Still'));
    });
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'never inside a list' })).toBeVisible();
    await manuscript.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(element.value.length, element.value.length);
    });
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Split at the cursor' }).click();
    const secondText = page.getByRole('textbox', { name: 'Text 2', exact: true });
    await expect(secondText).toHaveValue(second);
    await expect(manuscript).toHaveValue(first);
    await page.screenshot({ path: test.info().outputPath('split-desktop.png'), fullPage: true });
    // The second text becomes a Chapter of its own.
    await page.getByRole('button', { name: 'Block options' }).nth(1).click();
    await page.getByRole('menuitem', { name: 'Select this block' }).click();
    await page
      .getByRole('region', { name: 'Selected blocks' })
      .getByRole('button', { name: 'Make a Chapter' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Title').fill('A new beginning');
    await dialog.getByRole('button', { name: 'Make a Chapter' }).click();
    await expect(railRow(page, 'A new beginning')).toBeVisible();
    // The rail can show it before the part is drawn again, inert until then.
    await expect(page.locator('.work-body[aria-busy]')).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('split-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('A local note.');
    await expect(page.locator('article')).toContainText('Dusk');
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await railRow(page, 'A new beginning').click();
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
      await addChapter(page, name);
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
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}`);
    await rowMenu(page, 'Dusk', 'Join with the one above…');
    await expect(page.getByRole('button', { name: 'Join chapters', exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('join-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('join-phone.png'), fullPage: true });
    await page.getByRole('button', { name: 'Join chapters', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(railRow(page, 'Dusk')).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${ids[1]}`);
    await expect(text).toHaveCount(0);
    await expect(page.getByText('Keep this source note.', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Open joined section in Dawn', exact: true }).click();
    // The Read page assembles the whole outline, which a busy runner can take a while over.
    await expect(page.locator('article')).toContainText('The first account.', { timeout: 20000 });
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
    await addChapter(page, 'Encounter');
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
    // The first chapter's "one above" is the book it is in.
    await page.goto(`/?tenant=${tenant.id}&entry=${parent}`);
    await rowMenu(page, 'Encounter', 'Join with the one above…');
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
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(railRow(page, 'Encounter')).toHaveCount(0);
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
    // The text and the picture become a Scene, from the selection.
    for (const at of ['first', 'last'] as const) {
      await page.getByRole('button', { name: 'Block options' })[at]().click();
      await page.getByRole('menuitem', { name: 'Select this block' }).click();
    }
    await expect(page.getByText('2 blocks selected')).toBeVisible();
    await page
      .getByRole('region', { name: 'Selected blocks' })
      .getByRole('button', { name: 'Make a Scene' })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(page.locator('[data-payload][data-making]')).toHaveCount(2);
    await dialog.getByLabel('Title', { exact: true }).fill('At the crossing');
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
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(dialog.getByLabel('Show its title in the text')).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Make a Scene' }).click();
    await expect(railRow(page, 'At the crossing')).toHaveCount(1);
    // It stays in its place in the text, in full, marked as a Scene, with no heading (ADR 0552).
    const scene = page.locator('.work-scene');
    await expect(scene).toHaveCount(1);
    await expect(scene.locator('.scene-mark')).toHaveText('Scene, shared');
    await expect(scene.getByRole('heading')).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Scene “At the crossing”' })).toHaveValue(prose);
    // The same Scene, told again: from the Add menu, found by its name.
    await placeHere(page, 'scene', 'At the crossing');
    await expect(railRow(page, 'At the crossing')).toHaveCount(2);
    await expect(scene).toHaveCount(2);
    // Written in one place, a shared Scene changes in the other at once.
    const texts = page.getByRole('textbox', { name: 'Scene “At the crossing”' });
    await texts.first().fill('The river **remembers** all.');
    await expect(texts.last()).toHaveValue('The river **remembers** all.', { timeout: 10000 });
    await texts.first().fill(prose);
    await expect(texts.last()).toHaveValue(prose, { timeout: 10000 });
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await scene.first().hover();
    await page.screenshot({ path: test.info().outputPath('scenes-in-text-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({
      path: test.info().outputPath('scenes-in-text-phone.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await railRow(page, 'At the crossing').last().click();
    await expect(page.locator('.work-shared')).toBeVisible();
    await expect(manuscript).toHaveValue(prose);
    await more(page, 'Make an independent copy');
    await expect(page.locator('.work-shared')).toHaveCount(0);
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
    await more(page, 'Form and covered writing…');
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
    await more(page, 'Form and covered writing…');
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
    await page.goto(`/?tenant=${tenant.id}&entry=${edition}`);
    await outlineSettings(page);
    await page
      .getByRole('combobox', { name: 'Style: Chapters', exact: true })
      .selectOption('roman');
    await settingSaved(page);
    await page
      .getByRole('combobox', { name: 'Style: Inside chapters', exact: true })
      .selectOption('alphabetic_lower');
    await settingSaved(page);
    await expect(page.getByText('Example: II, II.a', { exact: true })).toBeVisible();
    const numbered = (name: string) =>
      page.getByRole('treeitem', { name: new RegExp(`^${name},`) });
    await expect(numbered('I Departure')).toBeVisible();
    await expect(numbered('II Arrival')).toBeVisible();
    await rowMenu(page, 'Arrival', 'Move up');
    await expect(numbered('I Arrival')).toBeVisible();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    // The Read page assembles the whole outline, which a busy runner can take a while over.
    await expect(page.getByRole('heading', { name: 'II.a The ferry', exact: true })).toBeVisible({
      timeout: 20000,
    });
    await page.goto(`/?tenant=${tenant.id}&entry=${first.id}`);
    await outlineSettings(page);
    const own = page.getByLabel('Use this number', { exact: true });
    await own.fill('5');
    await own.press('Tab');
    await settingSaved(page);
    await expect(numbered('V Departure')).toBeVisible();
    await expect(numbered('V\\.a The ferry')).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('numbering-desktop.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(own).toBeVisible();
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('numbering-phone.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.reload();
    await expect(numbered('V Departure')).toBeVisible();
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
      await page.goto(`/?tenant=${tenant.id}&entry=${id}`);
      await outlineSettings(page);
    };
    // A text setting is saved when it is left, as any change is.
    const type = async (label: string, value: string) => {
      const input = page.getByLabel(label, { exact: true });
      await input.fill(value);
      await input.press('Tab');
      await settingSaved(page);
    };
    await outline(edition);
    await page.getByLabel('Show a contents list at the start').check();
    await settingSaved(page);
    await type('Each line', '{title}');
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
    await page.getByLabel('List it in the contents', { exact: true }).uncheck();
    await settingSaved(page);
    await outline(guide.id);
    await page.getByRole('combobox', { name: 'What it is', exact: true }).selectOption('contents');
    await settingSaved(page);
    await page.getByLabel('List it in the contents', { exact: true }).uncheck();
    await settingSaved(page);
    await outline(glossary.id);
    await page.getByRole('combobox', { name: 'What it is', exact: true }).selectOption('glossary');
    await settingSaved(page);
    await outline(edition);
    await page.getByLabel('Show a contents list at the start').uncheck();
    await settingSaved(page);
    await type('Levels it lists', '1');
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    navigation = page.getByRole('navigation', { name: 'Contents', exact: true });
    await expect(navigation.getByRole('link')).toHaveText(['Glossary']);
    await expect(page.locator('article')).toContainText('Ferry: a boat crossing the river.');
    await outline(edition);
    await type('Levels it lists', '3');
    await type('Each line', '<b>{title}</b>');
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

test('“This is…” links the selected words to an entry found by name, in either layout, with Undo and a backlink', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, api, owner, tenant } = await world(browser);
  try {
    const scene = new URL(page.url()).searchParams.get('entry') as string;
    const create = async (name: string, slug: string) => {
      const entry = await ok(
        api.POST('/tenants/{tenant_id}/writing/biographies', {
          params: { path: { tenant_id: tenant.id } },
          body: { name },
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
    const writer = await create('Eira Vale', 'harbour-scribe');
    await create('North guide', 'north-guide');
    // Another library's entry of the same name is never offered.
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
        area.dispatchEvent(new Event('select', { bubbles: true }));
      }, start);
    const bar = page.getByRole('toolbar', { name: 'Formatting' });
    await select(0);
    await bar.getByRole('button', { name: /^This is/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Link “eIRA Vale”', exact: true });
    // It searches for the selected words to begin with, and says what each entry is.
    await expect(dialog.getByRole('searchbox')).toHaveValue('eIRA Vale');
    const eira = dialog.getByRole('button', { name: /^Eira Vale/ });
    await expect(eira).toHaveCount(1);
    await expect(eira).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.setViewportSize({ width: 1280, height: 720 });
    await eira.click();
    await expect(dialog).toHaveCount(0);
    const linked = '[[harbour-scribe|eIRA Vale]] met Eira Vale.';
    await expect(draft).toHaveValue(linked);
    await expect(draft).toBeFocused();
    await expect(
      page.getByRole('status').filter({ hasText: '“eIRA Vale” is Eira Vale' }),
    ).toBeVisible();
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

    // Ctrl+K from the text; another name searched for, and Enter takes the first found.
    await select(14);
    await page.keyboard.press('ControlOrMeta+k');
    const second = page.getByRole('dialog', { name: 'Link “Eira Vale”', exact: true });
    await second.getByRole('searchbox').fill('north');
    await expect(second.getByRole('button', { name: /^North guide/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(second).toHaveCount(0);
    await expect(draft).toHaveValue('eIRA Vale met [[north-guide|Eira Vale]].');

    // Escape gives the text back with the words still selected.
    await select(0);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(draft).toBeFocused();
    await expect
      .poll(() => draft.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, 9]);

    // Formatted, as a new account writes: the words selected on the page are the ones linked.
    await more(page, 'Show the source');
    await expect(page.locator('.ls-semilive')).toBeVisible();
    await expect(
      page.locator('.ls-semilive').getByRole('link', { name: 'Eira Vale' }),
    ).toBeVisible();
    // Into the paragraph, then the first two words selected from the keyboard.
    await page.locator('.ls-semilive').getByText('eIRA Vale met').click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 9; i++) await page.keyboard.press('Shift+ArrowRight');
    await expect(bar).toBeVisible();
    await bar.getByRole('button', { name: /^This is/ }).click();
    await page
      .getByRole('dialog', { name: 'Link “eIRA Vale”' })
      .getByRole('button', { name: /^Eira Vale/ })
      .click();
    const all = '[[harbour-scribe|eIRA Vale]] met [[north-guide|Eira Vale]].';
    const hidden = page.locator('.work-text textarea.editor-content').first();
    await expect(hidden).toHaveValue(all);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.reload();
    await expect(page.locator('.work-text textarea.editor-content').first()).toHaveValue(all);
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
    // The page reloads with the outline as updated; on a phone the outline is a closed sheet.
    await expect(railRow(reviewPage, 'Extracted passage')).toHaveCount(1, { timeout: 15000 });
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
          body: {
            name: 'The ferryman',
            scene_id: scene,
            uses_scene_manuscript: true,
            shows_title: true,
          },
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
    await page.getByRole('menuitem', { name: 'Text', exact: true }).click();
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
    // The block being made a Chapter is marked while it is named, and only then.
    const making = page.locator('[data-payload][data-making]');
    await expect(making).toHaveCount(1);
    await expect(making.getByRole('textbox')).toHaveValue('Second part.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(making).toHaveCount(0);
    await page
      .getByRole('region', { name: 'Selected blocks' })
      .getByRole('button', { name: 'Make a Chapter' })
      .click();
    await expect(making).toHaveCount(1);
    await dialog.getByLabel('Title').fill('Carved out');
    await dialog.getByRole('button', { name: 'Make a Chapter' }).click();
    await expect(page.getByText('1 block selected')).toHaveCount(0);
    await expect(making).toHaveCount(0);
    await expect(railRow(page, 'Carved out')).toBeVisible();
  } finally {
    await context.close();
  }
});

/**
 * Drag `grip` with the mouse, as a writer does, to the top or the bottom half of `onto`: at a
 * point of that half in the window, moving there in steps so that each step is a dragover.
 */
async function dragGrip(page: Page, grip: Locator, onto: Locator, half: 'top' | 'bottom') {
  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  if (!from) throw new Error('The grip is not shown');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const box = await onto.boundingBox();
  const view = page.viewportSize();
  if (!box || !view) throw new Error('The drop target is not shown');
  const middle = box.y + box.height / 2;
  const [low, high] =
    half === 'top'
      ? [Math.max(box.y, 0), Math.min(middle, view.height)]
      : [Math.max(middle, 0), Math.min(box.y + box.height, view.height)];
  if (high - low < 2) throw new Error(`The ${half} of the drop target is not in the window`);
  const x = box.x + Math.min(40, box.width / 2);
  // A point of that half the target is under, not the page's head.
  const ys = Array.from({ length: 9 }, (_, i) => low + ((high - low) * (i + 1)) / 10);
  const shown = await onto.evaluate(
    (node, [px, list]) =>
      (list as number[]).filter((py) => node.contains(document.elementFromPoint(px as number, py))),
    [x, ys] as const,
  );
  const y = shown[Math.floor(shown.length / 2)];
  if (y === undefined) throw new Error(`The ${half} of the drop target is covered`);
  for (const step of [0.3, 0.7, 1, 1]) await page.mouse.move(x, from.y + (y - from.y) * step);
  await page.mouse.up();
}

test('a block’s grip drags it to another place, and formatted a paragraph’s grip drags the paragraph', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    // Tall enough for a text in Source and the grip of the next one.
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Dragged chapter');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('One.\n\nTwo.\n\nThree.');
    await addTextAtEnd(page);
    await page.getByRole('textbox', { name: 'Text 2', exact: true }).fill('Other.');
    const saved = page.getByRole('status', { name: 'Save status' });
    await expect(saved).toHaveText('Saved');
    const texts = page.getByRole('textbox', { name: /^(Manuscript|Text \d)$/ });
    const part = (words: string) =>
      page.locator('.work-text [data-payload]').filter({ hasText: words });
    const grip = (words: string) => part(words).getByRole('button', { name: 'Block options' });

    // In Source the grip drags its whole block, here above the first.
    await part('Other.').hover();
    await dragGrip(page, grip('Other.'), part('One.'), 'top');
    await expect(texts.first()).toHaveValue('Other.');
    await expect(saved).toHaveText('Saved');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(texts.first()).toHaveValue('One.\n\nTwo.\n\nThree.');

    // Formatted, it drags the paragraph it stands beside: here "One." after "Three.".
    await more(page, 'Show the source');
    const block = (words: string) => page.locator('.ls-block').filter({ hasText: words });
    await block('One.').hover();
    await dragGrip(page, grip('One.'), block('Three.'), 'bottom');
    await expect(page.locator('.ls-block')).toHaveText(['Two.', 'Three.', 'One.', 'Other.']);
    await expect(saved).toHaveText('Saved');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.locator('.ls-block')).toHaveText(['One.', 'Two.', 'Three.', 'Other.']);

    // Into another text, before its paragraph.
    await block('Two.').hover();
    await dragGrip(page, grip('Two.'), block('Other.'), 'top');
    await expect(page.locator('.ls-block')).toHaveText(['One.', 'Three.', 'Two.', 'Other.']);
    await expect(saved).toHaveText('Saved');
    await page.reload();
    await expect(page.locator('.ls-block')).toHaveText(['One.', 'Three.', 'Two.', 'Other.']);
    await expect(part('Other.').locator('.ls-block')).toHaveText(['Two.', 'Other.']);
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

test('words selected on the page, in one paragraph or across several, are typed over and deleted as one (ADR 0554)', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill(
      'The ferryman knew every crossing, and none of them twice.\n\nHe rowed with **both** hands, slowly.\n\nThe far bank waited.\n\nNobody came.',
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await more(page, 'Show the source');
    const blocks = page.locator('.ls-semilive-blocks > .ls-block');
    await expect(blocks).toHaveCount(4);
    const drag = async (from: Locator, fromWords: string, to: Locator, toWords: string) => {
      const box = async (where: Locator, words: string) =>
        where.evaluate((el, w) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            const at = t.textContent?.indexOf(w) ?? -1;
            if (at < 0) continue;
            const r = document.createRange();
            r.setStart(t, at);
            r.setEnd(t, at + 1);
            const b = r.getBoundingClientRect();
            return { x: b.left + 1, y: b.top + b.height / 2 };
          }
          throw new Error(w);
        }, words);
      const a = await box(from, fromWords);
      const z = await box(to, toWords);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + z.x) / 2, (a.y + z.y) / 2, { steps: 4 });
      await page.mouse.move(z.x, z.y, { steps: 4 });
      await page.mouse.up();
    };
    const source = page.locator('textarea.editor-content').first();
    // From the middle of one paragraph to the middle of the next, none of them open: Backspace
    // takes all of it, the bold's markup too, and typing goes on where it was.
    await drag(blocks.nth(0), 'every', blocks.nth(1), 'hands');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('X');
    await expect(source).toHaveValue(
      'The ferryman knew Xhands, slowly.\n\nThe far bank waited.\n\nNobody came.',
    );
    // From the paragraph being written on into the next one.
    await drag(page.locator('.ls-block-open'), 'X', blocks.nth(1), 'bank');
    // Focus stays in the text, on the paragraph that was open, so the keys reach it.
    await expect(blocks.nth(0)).toBeFocused();
    await page.keyboard.type('Y');
    await expect(source).toHaveValue('The ferryman knew Ybank waited.\n\nNobody came.');
    // Undo takes back one edit at a time.
    await page.keyboard.press('Control+z');
    await expect(source).toHaveValue(
      'The ferryman knew Xhands, slowly.\n\nThe far bank waited.\n\nNobody came.',
    );
    // A word in a paragraph not open: a double click opens it with the word selected.
    await page.keyboard.press('Escape');
    await blocks
      .nth(2)
      .getByText('Nobody came.')
      .dblclick({ position: { x: 5, y: 5 } });
    await page.keyboard.type('Everybody');
    await expect(source).toHaveValue(
      'The ferryman knew Xhands, slowly.\n\nThe far bank waited.\n\nEverybody came.',
    );
    // Words dragged over in one paragraph not open: typing replaces just them.
    await page.keyboard.press('Escape');
    await drag(blocks.nth(1), 'far', blocks.nth(1), 'waited');
    await page.keyboard.type('near bank ');
    await expect(source).toHaveValue(
      'The ferryman knew Xhands, slowly.\n\nThe near bank waited.\n\nEverybody came.',
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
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
    await addChapter(page, 'First chapter');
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

test('a reorder can be undone from the outline', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Undo book');
    for (const name of ['One', 'Two']) await addChapter(page, name);
    const chapters = page.locator('.rail-item[aria-level="2"] .t');
    await expect(chapters).toHaveText(['One', 'Two']);
    await rowMenu(page, 'One', 'Move down');
    await expect(chapters).toHaveText(['Two', 'One']);
    await undoToast(page, 'Moved “One” down').click();
    await expect(chapters).toHaveText(['One', 'Two']);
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

test('a name is a link to its entry, and opens the entry’s card beside it in Write and in Read', async ({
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
    // A click on the name opens its card, a dialog beside the line, and stays in the work.
    const address = page.url();
    const card = page.getByRole('dialog', { name: 'Wren', exact: true });
    await wren.click();
    await expect(card).toContainText('Being');
    await expect(card).toContainText('Named once in this work');
    await expect(card.getByRole('link', { name: 'Open in Beings' })).toBeVisible();
    expect(page.url()).toBe(address);
    // Beside the line, never over it.
    const line = await wren.boundingBox();
    const box = await card.boundingBox();
    expect(
      (box?.y ?? 0) >= (line?.y ?? 0) + (line?.height ?? 0) ||
        (box?.y ?? 0) + (box?.height ?? 0) <= (line?.y ?? 0),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    // Pointing at a name opens nothing: the page stays still while it is read.
    await wren.hover();
    await page.waitForTimeout(600);
    await expect(card).toBeHidden();
    // In the paragraph being written, the name opens it too, and Alt+Enter at the caret, which
    // gives the card the focus and takes it back, with the caret, on Escape.
    await surface.getByText('was waiting').click();
    const name = surface.locator('.ls-block-open [data-m="link"]').first();
    await name.click();
    await expect(card).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    await page.keyboard.press('Alt+Enter');
    await expect(card.getByRole('link', { name: 'Open in Beings' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
    expect(
      await page.evaluate(() => Boolean(document.activeElement?.closest('.ls-semilive'))),
    ).toBe(true);
    // Read: the name is a link that takes focus, and Enter opens the card, which Close shuts.
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    const read = page.locator('.work-body article.ls-content');
    const inRead = read.getByRole('link', { name: 'Wren', exact: true });
    await inRead.focus();
    await expect(card).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(card.getByRole('link', { name: 'Open in Beings' })).toBeFocused();
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await page.screenshot({ path: test.info().outputPath('entry-card.png') });
    await card.getByRole('button', { name: /^Close/ }).click();
    await expect(card).toBeHidden();
    await expect(inRead).toBeFocused();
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
    const link = page.getByRole('dialog', { name: /^Link “/ });
    await expect(link).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(link).toHaveCount(0);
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

test('Share names who reads the work and gives the chosen player the whole of it', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { owner, user, tenant, page, context } = await world(browser);
  try {
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const campaign = await ok(
      owner.POST('/tenants/{tenant_id}/campaigns', {
        params: { path: { tenant_id: tenant.id } },
        body: {
          name: 'The table',
          slug: `the-table-${randomUUID().slice(0, 8)}`,
          description: '',
          game_system: 'test',
          secret: false,
        },
      }),
    );
    // The writer runs the table, so its players are offered by name.
    await ok(
      owner.PUT('/tenants/{tenant_id}/campaigns/{campaign_id}/gms/{user_id}', {
        params: { path: { tenant_id: tenant.id, campaign_id: campaign.id, user_id: user.id } },
      }),
    );
    const reader = await apiAs(`reader-${randomUUID()}`);
    const readerUser = await ok(reader.GET('/me'));
    await ok(
      owner.POST('/tenants/{tenant_id}/campaigns/{campaign_id}/players', {
        params: { path: { tenant_id: tenant.id, campaign_id: campaign.id } },
        body: { user_id: readerUser.id },
      }),
    );
    const read = () =>
      reader.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: entry } },
      });
    expect((await read()).response.ok).toBe(false);

    // A new work is read by GMs and Authors only, and the head says so in words.
    const share = page.getByRole('button', { name: /Share$/ });
    await expect(share).toContainText('GMs and Authors only');
    await share.click();
    const dialog = page.getByRole('dialog', { name: 'Share “Across the water”' });
    await expect(dialog.getByRole('radio', { name: /GMs and Authors only/ })).toBeChecked();
    await dialog.getByRole('radio', { name: /Some people/ }).check();
    // Each name says quietly what it is: here, a player of the table.
    await dialog.getByRole('checkbox', { name: /Player$/ }).check();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(share).toContainText('and the GMs');
    expect((await read()).response.ok).toBe(true);

    // Sharing is a step of the page's one history: Undo takes it back.
    await undoToast(page, /^Shared with/).click();
    await expect(share).toContainText('GMs and Authors only');
    await expect.poll(async () => (await read()).response.ok).toBe(false);
    await more(page, 'Share “Across the water”…');
    await dialog.getByRole('radio', { name: /Some people/ }).check();
    await dialog.getByRole('checkbox', { name: /Player$/ }).check();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(share).toContainText('and the GMs');
    expect((await read()).response.ok).toBe(true);

    // Back to GMs and Authors only: the player reads nothing of it again.
    await more(page, 'Share “Across the water”…');
    await dialog.getByRole('radio', { name: /GMs and Authors only/ }).check();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(share).toContainText('GMs and Authors only');
    expect((await read()).response.ok).toBe(false);
  } finally {
    await context.close();
  }
});

test('Who can see this… makes paragraphs a passage in place, edited there and returned with Undo', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { api, page, context, tenant } = await world(browser, { start: false });
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Kept back');
    const saved = page.getByRole('status', { name: 'Save status' });
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Open words.\n\nSecret words.\n\nMore open words.');
    await expect(saved).toHaveText('Saved');

    // A selection inside a text: the paragraphs it touches become the passage, from the keys.
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(15, 20));
    await page.keyboard.press('Control+Alt+KeyV');
    const who = page.getByRole('dialog', { name: 'Who can see this passage' });
    // It says what the choice means before it is made.
    await expect(who).toHaveAccessibleDescription(
      'It stays in its place in “Kept back”. Anyone else reads “Kept back” without it, and nothing shows that it is missing.',
    );
    await expect(who.getByRole('radio', { name: /GMs and Authors only/ })).toBeChecked();
    await expect(who.getByRole('radio', { name: /Everyone who reads this work/ })).toHaveCount(0);
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(who).toBeHidden();

    const passage = page.getByRole('region', { name: 'Passage with readers of its own' });
    // Made, its readers given it, and the page drawn again: give it the time.
    await expect(passage.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(
      /^Secret words\./,
      { timeout: 15000 },
    );
    await expect(passage.getByRole('button', { name: /Who can see this passage/ })).toContainText(
      'GMs and Authors only',
    );
    await expect(
      page.getByRole('status').filter({ hasText: 'Passage made: only GMs and Authors can see it' }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Open words.\n\n',
    );
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'More open words.',
    );

    // Written in place and saved to the passage.
    await passage.getByRole('textbox', { name: 'Passage', exact: true }).fill('Secret, rewritten.');
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    await expect
      .poll(async () => {
        const texts = await ok(
          api.GET('/tenants/{tenant_id}/writing/entries/{id}/texts', {
            params: { path: { tenant_id: tenant.id, id: entry } },
          }),
        );
        return texts.items[0]?.texts.find((t) => t.passage_id)?.content;
      })
      .toBe('Secret, rewritten.');
    await page.reload();
    await expect(passage.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(
      'Secret, rewritten.',
      { timeout: 15000 },
    );
    // Its text is shown as the page's are: formatted while typing, and as its source again.
    await more(page, 'Show the source');
    await expect(passage.locator('.ls-semilive')).toHaveCount(1);
    await expect(passage.getByText('Secret, rewritten.')).toBeVisible();
    await more(page, 'Show the source');
    await expect(passage.locator('.ls-semilive')).toHaveCount(0);
    await expect(passage.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(
      'Secret, rewritten.',
    );

    // Everyone who reads the work: its text returns to the work in its place, and Undo makes the
    // passage again.
    await passage.getByRole('button', { name: /Who can see this passage/ }).click();
    await who.getByRole('radio', { name: /Everyone who reads this work/ }).check();
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(passage).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveValue(
      'Secret, rewritten.',
    );
    await undoToast(page, 'Passage returned to the work').click();
    await expect(passage.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(
      'Secret, rewritten.',
      { timeout: 15000 },
    );
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('a block made a passage from its menu has chosen readers, said in words, and Undo returns it', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { owner, page, context, tenant } = await world(browser, { start: false });
  try {
    await ok(
      owner.POST('/tenants/{tenant_id}/characters', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Wren', player_ids: [] },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Chosen readers');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Only for Wren.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');

    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: /Who can see this…/ }).click();
    const who = page.getByRole('dialog', { name: 'Who can see this passage' });
    await who.getByRole('radio', { name: /Chosen people/ }).check();
    // Save without a name says what is missing.
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(
      who.getByRole('status').filter({ hasText: 'Choose at least one name' }),
    ).toBeVisible();
    await who.getByRole('checkbox', { name: /^Wren/ }).check();
    // Wren doesn't read the rest of the work, and the dialog says so before it is saved.
    await expect(who.getByText('Wren doesn’t read the rest of this work')).toBeVisible();
    await who.getByRole('button', { name: 'Save', exact: true }).click();

    const passage = page.getByRole('region', { name: 'Passage with readers of its own' });
    const badge = passage.getByRole('button', { name: /Who can see this passage/ });
    // Made, its readers given it and the work, and the page drawn again: give it the time.
    await expect(badge).toContainText('Wren and the GMs', { timeout: 15000 });
    await expect(passage.getByRole('textbox', { name: 'Passage', exact: true })).toHaveValue(
      'Only for Wren.',
    );

    // Its readers change from its badge, and back with Undo.
    await badge.click();
    await who.getByRole('radio', { name: /GMs and Authors only/ }).check();
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(badge).toContainText('GMs and Authors only', { timeout: 15000 });
    await undoToast(page, 'Now only GMs and Authors can see the passage').click();
    await expect(
      page
        .getByRole('region', { name: 'Passage with readers of its own' })
        .getByRole('button', { name: /Who can see this passage/ }),
    ).toContainText('Wren and the GMs', { timeout: 15000 });

    // Making it can be undone too: the block is the work's again.
    await undoToast(page, 'Passage made: Wren and the GMs can see it').click();
    await expect(passage).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'Only for Wren.',
    );
  } finally {
    await context.close();
  }
});

test('a passage’s words are counted, found by Find in work and kept in a History of their own', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { api, page, context, tenant } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Open words.\n\nThe harbour secret.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(18, 25));
    await page.keyboard.press('Control+Alt+KeyV');
    await page
      .getByRole('dialog', { name: 'Who can see this passage' })
      .getByRole('button', { name: 'Save', exact: true })
      .click();
    const passage = page
      .getByRole('region', { name: 'Passage with readers of its own' })
      .getByRole('textbox', { name: 'Passage', exact: true });
    await expect(passage).toHaveValue(/^The harbour secret\./);
    await passage.fill('The harbour secret, told.');
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    await expect
      .poll(async () => {
        const texts = await ok(
          api.GET('/tenants/{tenant_id}/writing/entries/{id}/texts', {
            params: { path: { tenant_id: tenant.id, id: entry } },
          }),
        );
        return texts.items[0]?.texts.find((t) => t.passage_id)?.content;
      })
      .toBe('The harbour secret, told.');
    // The part's words include the passage's.
    await expect(page.locator('.work-meta')).toContainText('6 words');

    // Find in work finds it, and opens it with the words selected.
    await passage.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 11));
    await passage.press('ControlOrMeta+f');
    await expect(page.getByRole('searchbox', { name: 'Find' })).toHaveValue('harbour');
    const hits = page.locator('.find-hit');
    await expect(hits).toHaveCount(1);
    await hits.first().click();
    await expect(passage).toBeFocused();
    expect(
      await passage.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
    ).toBe('harbour');

    // History offers the passage's own versions.
    await more(page, 'History and compare…');
    // Chosen first among its picks, labelled Text, and kept chosen as History is drawn again.
    const which = page.getByRole('combobox', { name: /^Text/ });
    await which.selectOption({ index: 1 });
    await expect(
      page.getByRole('heading', { level: 1, name: /^History of “.+, passage 1”$/ }),
    ).toBeVisible();
    await expect(page.getByRole('combobox', { name: /^Text/ })).toHaveValue(/.+/);
    await expect(page.locator('.history-column ins').first()).toContainText('told');
  } finally {
    await context.close();
  }
});

/** A writer who runs a campaign with one player, `reader`, offered by name in Share. */
type Client = Awaited<ReturnType<typeof apiAs>>;

async function tableWith(owner: Client, tenant: string, writer: string) {
  const campaign = await ok(
    owner.POST('/tenants/{tenant_id}/campaigns', {
      params: { path: { tenant_id: tenant } },
      body: {
        name: 'The table',
        slug: `the-table-${randomUUID().slice(0, 8)}`,
        description: '',
        game_system: 'test',
        secret: false,
      },
    }),
  );
  await ok(
    owner.PUT('/tenants/{tenant_id}/campaigns/{campaign_id}/gms/{user_id}', {
      params: { path: { tenant_id: tenant, campaign_id: campaign.id, user_id: writer } },
    }),
  );
  const subject = `reader-${randomUUID()}`;
  const reader = await apiAs(subject);
  const readerUser = await ok(reader.GET('/me'));
  await ok(
    owner.POST('/tenants/{tenant_id}/campaigns/{campaign_id}/players', {
      params: { path: { tenant_id: tenant, campaign_id: campaign.id } },
      body: { user_id: readerUser.id },
    }),
  );
  return { reader, subject };
}

/** Everything of the entry `entry` that reaches `reader`: its texts, outline and export. */
async function reaches(reader: Client, tenant: string, entry: string) {
  const path = { tenant_id: tenant, id: entry };
  const [texts, outline, exported] = await Promise.all([
    reader.GET('/tenants/{tenant_id}/writing/entries/{id}/texts', { params: { path } }),
    reader.GET('/tenants/{tenant_id}/writing/entries/{id}', { params: { path } }),
    reader.GET('/tenants/{tenant_id}/writing/entries/{id}/export', { params: { path } }),
  ]);
  return {
    texts: texts.data?.items.flatMap((item) => item.texts) ?? [],
    elements: outline.data?.elements ?? [],
    exported: JSON.stringify(exported.data ?? null),
  };
}

test('a player outside a passage reads the work without a word, badge or count of it', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { owner, user, page, context, tenant } = await world(browser, { start: false });
  try {
    const { reader, subject } = await tableWith(owner, tenant.id, user.id);
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Open and kept');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Everyone reads this.\n\nOnly the GMs know.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(25, 30));
    await page.keyboard.press('Control+Alt+KeyV');
    const who = page.getByRole('dialog', { name: 'Who can see this passage' });
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Passage with readers of its own' })).toBeVisible(
      { timeout: 15000 },
    );

    // The work is the player's to read; the passage is not.
    await page.getByRole('button', { name: /Share$/ }).click();
    const share = page.getByRole('dialog', { name: 'Share “Open and kept”' });
    await expect(share.getByText('One passage has readers of their own.')).toBeVisible();
    await share.getByRole('radio', { name: /Some people/ }).check();
    await share.getByRole('checkbox', { name: /Player$/ }).check();
    await share.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(share).toBeHidden();

    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const seen = await reaches(reader, tenant.id, entry);
    expect(seen.texts.map((t) => t.content).join(' ')).toContain('Everyone reads this.');
    expect(seen.texts.some((t) => t.passage_id)).toBe(false);
    expect(seen.elements.map((e) => e.kind)).not.toContain('passage');
    expect(seen.exported).toContain('Everyone reads this.');
    expect(seen.exported).not.toContain('Only the GMs know');

    // In Read, as the player: the work's words, and nothing of the passage.
    const theirs = await browser.newContext({
      storageState: {
        cookies: [],
        origins: [
          {
            origin: SITE_URL,
            localStorage: [{ name: REFRESH_TOKEN_KEY, value: await refreshTokenFor(subject) }],
          },
        ],
      },
    });
    try {
      const reading = await theirs.newPage();
      await reading.goto(`/?tenant=${tenant.id}&entry=${entry}&view=read`);
      const article = reading.locator('article');
      await expect(article).toContainText('Everyone reads this.', { timeout: 15000 });
      await expect(article).not.toContainText('Only the GMs know');
      await expect(reading.locator('.passage-badge, .work-passage')).toHaveCount(0);
      // Its count is of the words they read.
      await expect(reading.getByRole('treeitem', { name: /, 3 words$/ })).toBeVisible();
    } finally {
      await theirs.close();
    }
  } finally {
    await context.close();
  }
});

test('a player who reads only a passage gets nothing of the rest of the work, nor its count', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { owner, user, page, context, tenant } = await world(browser, { start: false });
  try {
    const { reader } = await tableWith(owner, tenant.id, user.id);
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Kept from them');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The GMs read this part.\n\nThe player reads only this.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(30, 35));
    await page.keyboard.press('Control+Alt+KeyV');
    const who = page.getByRole('dialog', { name: 'Who can see this passage' });
    await who.getByRole('radio', { name: /Chosen people/ }).check();
    await who.getByRole('checkbox', { name: /Player$/ }).check();
    await expect(who.getByText(/doesn’t read the rest of this work/)).toBeVisible();
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    const passage = page.getByRole('region', { name: 'Passage with readers of its own' });
    await expect(passage.getByRole('button', { name: /Who can see this passage/ })).toContainText(
      'and the GMs',
      { timeout: 15000 },
    );
    const id = (await passage.getAttribute('data-passage')) as string;

    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const seen = await reaches(reader, tenant.id, entry);
    for (const t of seen.texts) expect(t.passage_id).toBe(id);
    expect(seen.texts.map((t) => t.content).join(' ')).not.toContain('The GMs read this part');
    expect(seen.elements.filter((e) => e.kind === 'payload')).toEqual([]);
    expect(seen.exported).not.toContain('The GMs read this part');
    // The passage itself is theirs to read.
    const theirs = await ok(
      reader.GET('/tenants/{tenant_id}/information/{information_id}', {
        params: { path: { tenant_id: tenant.id, information_id: id } },
      }),
    );
    expect(JSON.stringify(theirs)).toContain('The player reads only this.');
  } finally {
    await context.close();
  }
});

test('a book is named from its crumb, its chapter titled in place, and deleted keeping it', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Untitled book');
    const crumb = page.locator('.work-crumb');
    await expect(page.getByRole('button', { name: 'Block options' })).toBeVisible();
    // A book not named yet offers it, even beside the rail.
    await expect(crumb.getByText('Name it', { exact: true })).toBeVisible();
    await crumb.click();
    const dialog = page.getByRole('dialog', { name: 'Name this book' });
    await dialog.getByRole('textbox').fill('Named at last');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(crumb).toHaveText('Named at last');
    await expect(railRow(page, 'Named at last')).toBeVisible();

    // A chapter's title is written on its page, as its text is.
    await addChapter(page, 'Kept chapter');
    const title = page.getByRole('heading', { level: 1, name: 'Kept chapter', exact: true });
    await title.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Kept still');
    await page.keyboard.press('Enter');
    await expect(railRow(page, 'Kept still')).toBeVisible();

    // Closed, the outline gives its room back: the page is centred in the window, not squeezed.
    const text = page.locator('.work-text');
    await page.getByRole('button', { name: 'Outline', exact: true }).click();
    await expect(page.getByRole('tree', { name: 'Outline' })).toBeHidden();
    const box = await text.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(600);
    expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - 640)).toBeLessThan(40);
    await page.getByRole('button', { name: 'Outline', exact: true }).click();
    await expect(page.getByRole('tree', { name: 'Outline' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Kept still' })).toBeVisible();
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('link', { name: 'Named at last', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Named at last', exact: true }).click();
    await more(page, 'Delete this book…');
    const sure = page.getByRole('dialog', { name: 'Delete “Named at last”?' });
    // Keeping what is in it is the default.
    await expect(sure.getByRole('radio', { name: /^Keep it on Home/ })).toBeChecked();
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await sure.getByRole('button', { name: 'Delete the book', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Write a book', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Named at last', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Kept still', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a book is deleted with its chapters when the writer chooses to', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Short lived');
    for (const name of ['Gone one', 'Gone two']) await addChapter(page, name);
    await more(page, 'Delete this book…');
    const sure = page.getByRole('dialog', { name: 'Delete “Short lived”?' });
    await sure.getByRole('radio', { name: 'Delete them too', exact: true }).check();
    await sure
      .getByRole('button', { name: 'Delete the book and the 2 chapters and scenes', exact: true })
      .click();
    // Each part is emptied and deleted in turn, a dozen requests, which a busy runner takes a while over.
    await expect(page.getByRole('button', { name: 'Write a book', exact: true })).toBeVisible({
      timeout: 15000,
    });
    for (const name of ['Short lived', 'Gone one', 'Gone two'])
      await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

/**
 * Drag the part `dragged` onto the rail's row `target`, at its top edge, its middle or its bottom
 * edge: from the list of parts on the page, or from its own row of the rail. The native drag
 * events, driven directly.
 */
async function dragOnto(
  page: Page,
  dragged: string,
  target: string,
  at: 'top' | 'middle' | 'bottom',
  options: { alt?: boolean; from?: 'page' | 'rail' } = {},
) {
  const source =
    options.from === 'rail'
      ? railRow(page, dragged)
      : page.locator('.work-part').filter({ hasText: new RegExp(`${dragged}`) });
  await expect(source).toHaveCount(1);
  const onto = page
    .locator('.rail-row')
    .filter({ has: page.locator('.t', { hasText: new RegExp(`^${target}$`) }) })
    .or(page.locator('a.rail-row', { hasText: new RegExp(`^${target}$`) }));
  await expect(onto).toHaveCount(1);
  const data = await page.evaluateHandle(() => new DataTransfer());
  await source.dispatchEvent('dragstart', { dataTransfer: data });
  const box = await onto.boundingBox();
  if (!box) throw new Error(`${target} is not shown`);
  const y = { top: box.y + 1, middle: box.y + box.height / 2, bottom: box.y + box.height - 1 }[at];
  const event = { dataTransfer: data, clientY: y, altKey: options.alt ?? false };
  await onto.dispatchEvent('dragover', event);
  await onto.dispatchEvent('drop', event);
}

/** The names of the rail's rows at `level`, in their order. */
const railNames = (page: Page, level: number) =>
  page.locator(`.rail-item[aria-level="${level}"] > .rail-row .t`);

test('a part opened before shows at once, and as the server has it once read again (ADR 0556)', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Kept book');
    await addChapter(page, 'One');
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('One words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const one = new URL(page.url()).searchParams.get('entry') as string;
    await addChapter(page, 'Two');
    const title = (name: string) => page.getByRole('heading', { level: 1, name, exact: true });
    // Read once more after the typing, which forgets what One's text was.
    await railRow(page, 'One').click();
    await expect(page.getByText('One words.').first()).toBeVisible({ timeout: 15000 });
    await railRow(page, 'Two').click();
    await expect(title('Two')).toBeVisible({ timeout: 15000 });
    // Past the moment within which a read asked again shares the answer, and is not read again.
    await page.waitForTimeout(2100);

    // Changed elsewhere meanwhile, and every read of the API held: One shows at once, as it was.
    const path = { tenant_id: tenant.id };
    const entity = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}', {
        params: { path: { ...path, entity_id: one } },
      }),
    );
    const info = entity.information.find((i) => i.type === 'manuscript')?.id as string;
    const editor = await ok(
      api.GET('/tenants/{tenant_id}/information/{information_id}/editor', {
        params: { path: { ...path, information_id: info } },
      }),
    );
    const payload = editor.payloads[0] as { id: string; updated_at: string; locale?: string };
    await ok(
      api.PATCH('/tenants/{tenant_id}/payloads/{payload_id}', {
        params: {
          path: { ...path, payload_id: payload.id },
          header: { 'if-match': `W/"${payload.updated_at}"` },
        },
        body: { content: 'One words, changed.', locale: payload.locale ?? 'en-US' },
      }),
    );
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/tenants/**', async (route) => {
      if (route.request().method() === 'GET') await held;
      await route.continue();
    });
    await railRow(page, 'One').click();
    await expect(title('One')).toBeVisible({ timeout: 1000 });
    await expect(page.getByText('One words.', { exact: true }).first()).toBeVisible({
      timeout: 1000,
    });
    // Read again behind it, it is drawn as the server has it.
    answer();
    await expect(page.getByText('One words, changed.').first()).toBeVisible({ timeout: 15000 });
    await page.unroute('**/tenants/**');
  } finally {
    await context.close();
  }
});

test('the Scenes placed in a Chapter are rearranged in its text, at once: by keys, by their menu and dragged', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    for (const name of ['Dawn', 'Dusk', 'Noon']) {
      await page.goto(`/?tenant=${tenant.id}`);
      await startAs(page, 'scene', name);
      await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill(`${name} prose.`);
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    }
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Day book');
    await addChapter(page, 'One');
    for (const name of ['Dawn', 'Noon', 'Dusk']) {
      await placeHere(page, 'scene', name);
      // Said once the page is drawn again with it.
      await expect(
        page
          .getByRole('status')
          .filter({ hasText: `Placed “${name}”` })
          .first(),
      ).toBeVisible({ timeout: 20000 });
    }
    // Each Scene stands in the text, its own words in it, not a row below.
    await expect(page.locator('.work-part')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Scene “Noon”', exact: true })).toHaveValue(
      'Noon prose.',
    );
    const titles = page.locator('.work-scene .work-scene-title');
    const grip = (name: string) =>
      page.getByRole('button', { name: `Scene “${name}”: move or more` });
    // Each move is said once the page is drawn again with it, and the next waits for that.
    const order = async (names: string[], said?: string) => {
      if (said)
        await expect(page.getByRole('status').filter({ hasText: said }).first()).toBeVisible({
          timeout: 15000,
        });
      await expect(titles).toHaveText(names, { timeout: 15000 });
      await expect(railNames(page, 3)).toHaveText(names);
    };
    await order(['Dawn', 'Noon', 'Dusk']);

    // Alt and the arrows, as on the rail; the focus stays on the Scene moved.
    await grip('Dawn').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await order(['Noon', 'Dawn', 'Dusk'], 'Moved “Dawn” down');
    await expect(grip('Dawn')).toBeFocused();

    // Its grip has the menu.
    await grip('Dusk').click();
    await page.getByRole('menuitem', { name: /^Move up/ }).click();
    await order(['Noon', 'Dusk', 'Dawn'], 'Moved “Dusk” up');

    // Dragged, before another: in a window where the toasts are below the text, once each Scene
    // drawn again shows its text, and scrolled so that both are in it.
    await page.setViewportSize({ width: 1280, height: 1400 });
    for (const name of ['Noon', 'Dusk', 'Dawn'])
      await expect(page.getByRole('textbox', { name: `Scene “${name}”`, exact: true })).toHaveValue(
        `${name} prose.`,
        { timeout: 15000 },
      );
    const noon = page.getByRole('group', { name: 'Scene “Noon”' });
    await noon.evaluate((scene) => window.scrollBy(0, scene.getBoundingClientRect().top - 200));
    await dragGrip(page, grip('Dawn'), noon, 'top');
    await order(['Dawn', 'Noon', 'Dusk'], 'Moved “Dawn”');
    await page.reload();
    await order(['Dawn', 'Noon', 'Dusk']);

    // Taken out of the text, it stays a Scene, and Undo puts it back.
    await grip('Noon').click();
    await page.getByRole('menuitem', { name: 'Remove from here' }).click();
    await expect(titles).toHaveText(['Dawn', 'Dusk'], { timeout: 15000 });
    await undoToast(page, 'Removed “Noon” from here').click();
    await expect(titles).toHaveText(['Dawn', 'Noon', 'Dusk'], { timeout: 15000 });
    await expect(railNames(page, 3)).toHaveText(['Dawn', 'Noon', 'Dusk'], { timeout: 15000 });

    // A move shows at once, while the server is still to answer, and the rail follows its answer
    // (ADR 0556).
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/composition', async (route) => {
      await held;
      await route.continue();
    });
    await grip('Dusk').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(titles).toHaveText(['Dawn', 'Dusk', 'Noon'], { timeout: 1000 });
    await expect(grip('Dusk')).toBeFocused();
    await expect(railNames(page, 3)).toHaveText(['Dawn', 'Noon', 'Dusk']);
    answer();
    await expect(railNames(page, 3)).toHaveText(['Dawn', 'Dusk', 'Noon'], { timeout: 15000 });
    await page.unroute('**/composition');

    // Refused, it goes back to where the server has it, and the page says why.
    await page.route('**/composition', (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/problem+json',
        body: JSON.stringify({ title: 'Forbidden', detail: 'This outline can’t be changed.' }),
      }),
    );
    await grip('Dusk').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(titles).toHaveText(['Dusk', 'Dawn', 'Noon'], { timeout: 1000 });
    await expect(page.getByText('This outline can’t be changed.').first()).toBeVisible({
      timeout: 15000,
    });
    await expect(titles).toHaveText(['Dawn', 'Dusk', 'Noon'], { timeout: 15000 });
    await page.unroute('**/composition');
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('a Scene’s note in the margin opens its card: what it is about, its title, its text', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser, { start: false, source: false });
  try {
    const t = { tenant_id: tenant.id };
    const write = (entity_id: string, content: string) =>
      ok(
        api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
          params: { path: { ...t, entity_id } },
          body: {
            type: 'manuscript',
            title: 'Manuscript',
            content,
            is_public: false,
            locale: 'en',
          },
        }),
      );
    const mira = await ok(
      api.POST('/tenants/{tenant_id}/writing/biographies', {
        params: { path: t },
        body: { name: 'Mira' },
      }),
    );
    const book = await ok(
      api.POST('/tenants/{tenant_id}/writing/books', {
        params: { path: t },
        body: { name: 'River' },
      }),
    );
    const chapter = await ok(
      api.POST('/tenants/{tenant_id}/writing/chapters', {
        params: { path: t },
        body: { name: 'The ferry' },
      }),
    );
    const own = await write(chapter.id, 'The ferry waited at the bank.');
    const scene = await ok(
      api.POST('/tenants/{tenant_id}/scenes', {
        params: { path: t },
        body: { name: 'The crossing', is_public: false },
      }),
    );
    await write(scene.id, 'Across the dark water the boat moved slowly.');
    const refs = { ...t, source_kind: 'scenes' as const, source_id: scene.id };
    const listed = await api.GET('/tenants/{tenant_id}/{source_kind}/{source_id}/references', {
      params: { path: refs },
    });
    await ok(
      api.PUT('/tenants/{tenant_id}/{source_kind}/{source_id}/references/{kind}/{target_id}', {
        params: {
          path: { ...refs, kind: 'beings', target_id: mira.id },
          header: { 'if-match': listed.response.headers.get('etag') as string },
        },
        body: { is_shared: false },
      }),
    );
    const telling = await ok(
      api.POST('/tenants/{tenant_id}/writing/tellings', {
        params: { path: t },
        body: {
          name: 'The crossing',
          scene_id: scene.id,
          uses_scene_manuscript: true,
          shows_title: false,
        },
      }),
    );
    const told = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { ...t, id: telling.id } },
      }),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/tellings/{id}/viewpoint', {
        params: { path: { ...t, id: telling.id }, header: { 'if-match': told.version } },
        body: { viewpoint_id: mira.id },
      }),
    );
    for (const [id, elements] of [
      [chapter.id, [own.payloads[0].id, telling.id]],
      [book.editions[0].id, [chapter.id]],
    ] as const) {
      const now = await ok(
        api.GET('/tenants/{tenant_id}/writing/entries/{id}', { params: { path: { ...t, id } } }),
      );
      await ok(
        api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
          params: { path: { ...t, id }, header: { 'if-match': now.version } },
          body: { elements: [...elements] },
        }),
      );
    }
    await page.goto(`/?tenant=${tenant.id}&entry=${chapter.id}`);
    const inText = page.getByRole('group', { name: 'Scene “The crossing”, shared' });
    // The first draw of the whole part: under a full parallel run it takes up to 7 seconds here.
    await expect(inText.getByText('Across the dark water the boat moved slowly.')).toBeVisible({
      timeout: 15000,
    });
    const note = page.getByRole('button', { name: 'Scene, shared: details of “The crossing”' });
    const card = page.getByRole('dialog', { name: 'The crossing' });

    // From the keyboard it takes focus, says what the Scene is about, and Escape gives focus back.
    await note.focus();
    await page.keyboard.press('Enter');
    await expect(card).toContainText('Scene, shared');
    await expect(card).toContainText('Edits here change every place that uses this Scene.');
    await expect(card.getByRole('definition')).toHaveText(['Mira', 'Mira']);
    const titled = card.getByRole('checkbox', { name: 'Show the title in the text' });
    await expect(titled).toBeFocused();
    await expect(titled).not.toBeChecked();
    expect((await new AxeBuilder({ page }).include('.scene-card').analyze()).violations).toEqual(
      [],
    );
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(note).toBeFocused();

    // Its title, shown in the text and hidden again by Undo.
    const heading = inText.getByRole('heading', { name: 'The crossing' });
    await expect(heading).toBeHidden();
    await note.click();
    await titled.check();
    await expect(heading).toBeVisible();
    await undoToast(page, 'Showing the title of “The crossing”').click();
    await expect(page.getByRole('heading', { name: 'The crossing' })).toBeHidden({
      timeout: 15000,
    });

    // A reference opens its entry's card in its place.
    await note.click();
    await card.getByRole('definition').first().getByRole('button', { name: 'Mira' }).click();
    await expect(page.getByRole('dialog', { name: 'Mira' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // An independent copy: this place has a text of its own, with the same words.
    await note.click();
    await card.getByRole('button', { name: 'Make an independent copy' }).click();
    const ownText = page.getByRole('group', { name: 'Scene “The crossing”', exact: true });
    await expect(ownText.getByText('Across the dark water the boat moved slowly.')).toBeVisible({
      timeout: 15000,
    });
    await page.getByRole('button', { name: 'Scene, own text: details of “The crossing”' }).click();
    await expect(card).toContainText('Scene, own text');
    await expect(card.getByRole('button', { name: 'Make an independent copy' })).toHaveCount(0);

    // Details… opens its page with Details open.
    await card.getByRole('button', { name: 'Details…' }).click();
    await expect(page.getByRole('complementary', { name: 'Details' })).toHaveAttribute(
      'data-open',
      'true',
      { timeout: 15000 },
    );
  } finally {
    await context.close();
  }
});

test('a Scene is used again where it is wanted, with its text shared, copied or new', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'scene', 'Crossing');
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Across the water.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'River book');
    await addChapter(page, 'Ferry');
    const text = page.locator('.work-text [data-payload] textarea').first();
    await text.fill('Mira waited.\n\nThe bell rang.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // What the page shows, in order: its texts and the Scenes between them.
    const shown = () =>
      page
        .locator('.work-text')
        .evaluate((root) =>
          [...root.querySelectorAll<HTMLElement>('[data-payload] textarea, .work-scene')].map(
            (node) =>
              node.matches('.work-scene')
                ? `${node.getAttribute('aria-label')}`
                : (node as HTMLTextAreaElement).value.trim(),
          ),
        );

    // After the paragraph the cursor is in: its block is split there, and the Scene told with a
    // new, empty text of its own.
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: 'Use a Scene after this paragraph…' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('searchbox').fill('Crossing');
    await dialog.getByRole('button', { name: 'Find', exact: true }).click();
    await dialog
      .getByRole('list', { name: 'Found' })
      .getByRole('button', { name: 'Crossing' })
      .click();
    await expect(dialog.getByRole('group', { name: 'Tell “Crossing” here with' })).toBeVisible();
    await expect(dialog.getByRole('radio', { name: /^Its text, shared/ })).toBeChecked();
    expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
    await dialog.getByRole('radio', { name: /^A new text of the same moment/ }).check();
    await dialog.getByRole('button', { name: 'Place it', exact: true }).click();
    await expect
      .poll(shown, { timeout: 20000 })
      .toEqual(['Mira waited.', 'Scene “Crossing”', 'The bell rang.']);
    await expect(page.getByText('A text of its own, empty so far: write it here.')).toBeVisible();
    // Its title is not shown: it reads as part of the text.
    await expect(page.locator('.work-scene .work-scene-title')).toBeHidden();

    // Undo takes it out and makes the text one block again.
    await undoToast(page, 'Placed “Crossing”').click();
    await expect.poll(shown, { timeout: 20000 }).toEqual(['Mira waited.\n\nThe bell rang.']);

    // At the end, twice, shared: both are the Scene's own words, and a copy to rewrite.
    await placeHere(page, 'scene', 'Crossing');
    await expect.poll(shown, { timeout: 20000 }).toHaveLength(2);
    await placeHere(page, 'scene', 'Crossing');
    await expect.poll(shown, { timeout: 20000 }).toHaveLength(3);
    await placeHere(page, 'scene', 'Crossing', /^A copy to rewrite/);
    await expect
      .poll(shown, { timeout: 20000 })
      .toEqual([
        'Mira waited.\n\nThe bell rang.',
        'Scene “Crossing”, shared',
        'Scene “Crossing”, shared',
        'Scene “Crossing”',
      ]);
    const copy = page.getByRole('group', { name: 'Scene “Crossing”', exact: true });
    await expect(copy.getByRole('textbox')).toHaveValue('Across the water.');
  } finally {
    await context.close();
  }
});

test('a part dragged from its parent’s page onto the rail lands there, and can be undone', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Drag book');
    for (const name of ['One', 'Two']) await addChapter(page, name);
    await railRow(page, 'Drag book').click();
    await expect(
      page.getByRole('list', { name: 'In this part' }).locator('.work-part'),
    ).toHaveCount(2);
    await dragOnto(page, 'One', 'Two', 'bottom');
    await expect(railNames(page, 2)).toHaveText(['Two', 'One']);
    await expect(page.locator('.work-part .grow')).toHaveText(['Two', 'One']);
    await undoToast(page, 'Moved “One”').click();
    await expect(railNames(page, 2)).toHaveText(['One', 'Two']);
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
    for (const name of ['Dawn', 'Dusk']) await addChapter(page, name);
    await railRow(page, 'Nest book').click();
    await dragOnto(page, 'Dusk', 'Dawn', 'middle');
    // The move is saved, then the book's page drawn again, which a busy runner takes a while over.
    await expect(page.locator('.work-part .grow')).toHaveText(['Dawn'], { timeout: 15000 });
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
    for (const name of ['Dawn', 'Dusk']) await addChapter(page, name);
    await railRow(page, 'Dawn').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dawn' })).toBeVisible();
    await addChapter(page, 'Inner', 'here');
    await railRow(page, 'Edge book').click();
    await dragOnto(page, 'Dusk', 'Inner', 'top');
    await expect(railNames(page, 3)).toHaveText(['Dusk', 'Inner']);
    await expect(railNames(page, 2)).toHaveText(['Dawn']);
  } finally {
    await context.close();
  }
});

test('the rail reorders within a parent at once and joins on an Alt drop', async ({ browser }) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Tree book');
    for (const name of ['Dawn', 'Dusk']) await addChapter(page, name);
    await page.getByRole('textbox', { name: 'Manuscript', exact: true }).fill('Dusk words.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await addChapter(page, 'Dune');
    // The row shows in its new place at once, while the server is still to answer (ADR 0556).
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/composition', async (route) => {
      await held;
      await route.continue();
    });
    await dragOnto(page, 'Dune', 'Dawn', 'top', { from: 'rail' });
    await expect(railNames(page, 2)).toHaveText(['Dune', 'Dawn', 'Dusk'], { timeout: 1000 });
    answer();
    await expect(page.getByRole('status').filter({ hasText: 'Moved “Dune”' }).first()).toBeVisible({
      timeout: 15000,
    });
    await page.unroute('**/composition');
    await expect(railNames(page, 2)).toHaveText(['Dune', 'Dawn', 'Dusk']);
    // Refused, it goes back to where the server has it.
    await page.route('**/composition', (route) =>
      route.fulfill({
        status: 403,
        contentType: 'application/problem+json',
        body: JSON.stringify({ title: 'Forbidden', detail: 'This outline can’t be changed.' }),
      }),
    );
    await page.locator('[data-row]', { hasText: 'Dusk' }).first().focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(railNames(page, 2)).toHaveText(['Dune', 'Dusk', 'Dawn'], { timeout: 1000 });
    await expect(page.getByText('This outline can’t be changed.').first()).toBeVisible({
      timeout: 15000,
    });
    await expect(railNames(page, 2)).toHaveText(['Dune', 'Dawn', 'Dusk'], { timeout: 15000 });
    await page.unroute('**/composition');
    await dragOnto(page, 'Dusk', 'Dawn', 'middle', { from: 'rail', alt: true });
    await page.getByRole('dialog').getByRole('button', { name: 'Join chapters' }).click();
    await expect(railNames(page, 2)).toHaveText(['Dune', 'Dawn'], { timeout: 15000 });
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
    await page.reload();
    await addChapter(page, 'Wanderer');
    await expect(
      page
        .getByRole('list', { name: 'Other Editions' })
        .getByRole('link', { name: 'Second edition' }),
    ).toBeVisible();
    await dragOnto(page, 'Wanderer', 'Second edition', 'middle', { from: 'rail' });
    await expect(railRow(page, 'Wanderer')).toHaveCount(0);
    await page.goto(`/?tenant=${tenant.id}&entry=${other.id}`);
    await expect(railRow(page, 'Wanderer')).toBeVisible();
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

test('the export downloads Markdown with the headings, the bylines and the source', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context } = await world(browser);
  try {
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('The river[^a] remembers.\n\n{{.epigraph\nAll rivers run.\n}}\n\n[^a]: A note.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // Signed by a name that is no entry (ADR 0564).
    await page.locator('.byline-chip').click();
    await page.getByRole('menu', { name: 'Byline' }).getByText('Type a name…').click();
    const named = page.getByRole('dialog', { name: 'A name that is no entry' });
    await named.getByRole('textbox', { name: 'Name' }).fill('The *Editor*');
    await named.getByRole('button', { name: 'Add byline' }).click();
    await expect(page.locator('.byline-chip')).toHaveText('by The *Editor*');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(dialog.locator('.read-byline')).toHaveText('by The *Editor*');
    const downloading = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download Markdown' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.md$/);
    const path = await download.path();
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(path, 'utf8');
    expect(text).toMatch(/^# Across the water\n\n\*by The \\\*Editor\\\*\*\n\n/);
    expect(text).toContain('The river[^a] remembers.');
    // A named style goes out as the fenced div Pandoc writes (ADR 0553).
    expect(text).toContain('::: epigraph\nAll rivers run.\n:::');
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
      .fill(
        'The **river**[^a] remembers.\n\n- one\n- two\n\n{{.notice\nMind the current.\n}}\n\n[^a]: A note.',
      );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // The file takes the work's look for its typefaces (ADR 0553).
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await sheet.getByRole('radio', { name: /^Tome/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'tome');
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
    const { strFromU8, unzipSync } = await import('fflate');
    const files = unzipSync(new Uint8Array(bytes));
    const read = (name: string) => strFromU8(files[name] ?? new Uint8Array());
    // A named style is a paragraph style of its name, and Tome sets its headings in small capitals.
    expect(read('word/document.xml')).toContain(
      '<w:pStyle w:val="NoticeBox"/></w:pPr><w:r><w:t xml:space="preserve">Mind the current.',
    );
    expect(read('word/styles.xml')).toContain('<w:name w:val="Notice box"/>');
    expect(read('word/styles.xml')).toContain('<w:smallCaps/>');
  } finally {
    await context.close();
  }
});

test('a folder of folders comes in as nested Chapters, with front matter as description and notes', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant, api } = await world(browser, { start: false });
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await expect(page.getByRole('button', { name: 'Write a book', exact: true })).toBeVisible();
    // As "Import a folder of Markdown or Word files" asks for it.
    const picker = page.getByLabel('Choose files to import');
    await picker.evaluate((input: HTMLInputElement) => {
      input.webkitdirectory = true;
    });
    await picker.setInputFiles('tests/e2e/files/Ferry');
    await expect(
      page.getByText('Imported 6 Chapters; front matter keys left out: status.'),
    ).toBeVisible({ timeout: 30000 });
    await page.getByRole('link', { name: 'Open “Ferry”' }).click();
    // The top folder's own file is the Book's text; each folder a Chapter, numbers in order.
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'The book opens on the water.',
    );
    const rows = page.locator('.rail-row .t');
    await expect(rows).toHaveText([
      'Ferry',
      'The crossing',
      'Dawn on deck',
      'Part 2',
      'Dusk',
      'Part 10',
      'Night',
    ]);
    await expect(page.getByRole('treeitem', { name: /^1\.1 Dawn on deck/ })).toHaveAttribute(
      'aria-level',
      '3',
    );
    // The folder's own file gives its Chapter its name, text, description and notes.
    await railRow(page, 'The crossing').click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'The crossing begins.',
    );
    const chapter = new URL(page.url()).searchParams.get('entry') ?? '';
    const texts = await ok(
      api.GET('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: tenant.id, entity_id: chapter } },
      }),
    );
    const said = JSON.stringify(texts);
    expect(said).toContain('Ash takes the night ferry.');
    expect(said).toContain('Check the tide tables.');
    expect(said).not.toContain('draft');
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
    await expect(railRow(page, 'Dawn')).toBeVisible();
    await expect(railRow(page, 'Dusk at the ferry')).toBeVisible();
    await railRow(page, 'Dusk at the ferry').click();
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
    await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('Carved scene');
    await page.getByRole('dialog').getByRole('button', { name: 'Make a Scene' }).click();
    await expect(undoToast(page, 'Scene “Carved scene” made')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Text 2', exact: true })).toHaveCount(0);
    // It stays where it was, now a Scene (ADR 0552).
    await expect(page.getByRole('textbox', { name: 'Scene “Carved scene”' })).toHaveValue(
      'Second part.',
    );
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
    for (const [name, prose] of [
      ['Dawn', 'Dawn words.'],
      ['Dusk', 'Dusk words.'],
    ] as const) {
      await addChapter(page, name);
      await text.fill(prose);
      await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    }
    await rowMenu(page, 'Dusk', 'Join with the one above…');
    await page.getByRole('button', { name: 'Join chapters', exact: true }).click();
    await expect(railRow(page, 'Dusk')).toHaveCount(0);
    await undoToast(page, 'Joined “Dusk” into “Dawn”').click();
    await expect(railRow(page, 'Dusk')).toBeVisible();
    await railRow(page, 'Dusk').click();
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
    await expect(page.getByLabel('Use this number', { exact: true })).toBeVisible();
    await axe();
    await page.goto(`/?tenant=${tenant.id}`);
    await axe();
    await small(['Write a book', 'Start something else']);
  } finally {
    await context.close();
  }
});

test('the book’s row in the outline opens its Editions', async ({ browser }) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'Menu book');
    await expect(page.getByRole('heading', { name: 'Menu book' })).toBeVisible();
    await rowMenu(page, 'Menu book', 'Editions…');
    await expect(page.getByRole('heading', { name: 'Editions', exact: true })).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Make another edition' })).toBeVisible();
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

test('a Look chosen in its sheet sets how Read and print show the book, and Undo returns it', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    await railRow(page, 'North').click();
    await text.fill('North road.[^a] North ford.\n\n[^a]: The North road floods.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const frame = page.locator('.work');
    await expect(frame).toHaveAttribute('data-look', 'plain');
    // The sheet: four looks, each said in a sentence, the current one chosen.
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await expect(sheet).toContainText('How Read and print show “One page book”');
    const looks = sheet.getByRole('radio');
    await expect(looks).toHaveCount(5);
    await expect(sheet.getByRole('radio', { name: /^Plain/ })).toBeChecked();
    await expect(sheet.getByRole('radio', { name: /^Plain/ })).toBeFocused();
    expect((await new AxeBuilder({ page }).include('.look-sheet').analyze()).violations).toEqual(
      [],
    );
    // Choosing the same look again changes nothing; Cancel neither.
    await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await more(page, 'Look…');
    await sheet.getByRole('radio', { name: /^Tome/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(frame).toHaveAttribute('data-look', 'tome');
    await expect(undoToast(page, 'Look: Tome')).toBeVisible();
    // The look is the Edition's: kept on reload, and on each of its Chapters.
    await page.reload();
    await expect(frame).toHaveAttribute('data-look', 'tome');
    // In Read, Tome puts each note in the margin beside its words, where there is room.
    await page.setViewportSize({ width: 1440, height: 900 });
    await railRow(page, 'One page book').click();
    await page.keyboard.press('ControlOrMeta+e');
    const article = page.locator('article');
    await expect(article).toContainText('South words');
    const margin = article.locator('.read-margin-note');
    await expect(margin).toHaveCount(1);
    await expect(margin).toBeVisible();
    await expect(article.locator('.read-notes').first()).toBeHidden();
    // Where the column has no room beside the measure, the notes stay at the chapter's end.
    await page.setViewportSize({ width: 834, height: 900 });
    await expect(margin).toBeHidden();
    await expect(article.locator('.read-notes').first()).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 });
    // Each chapter's first letter is dropped.
    expect(
      await article
        .locator('h2 + section > p')
        .first()
        .evaluate((p) => getComputedStyle(p, '::first-letter').float),
    ).toBe('left');
    await expect(margin).toContainText('The North road floods.');
    // The heading carries its ornament and small capitals.
    const heading = article.locator('h2').first();
    expect(await heading.evaluate((h) => getComputedStyle(h, '::after').content)).toContain('❦');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      // Read is drawn again as the window changes: audit it once its title is back.
      await expect(page.locator('h1[data-page-title]')).toBeVisible();
      await expect(margin.first()).toBeVisible();
      const audit = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
      expect(audit.violations).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    // Book: a title page, and each chapter's first letter dropped.
    await more(page, 'Look…');
    await sheet.getByRole('radio', { name: /^Book/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(frame).toHaveAttribute('data-look', 'book');
    await expect(margin).toBeHidden();
    await expect(article.locator('.read-notes').first()).toBeVisible();
    const title = page.locator('.work-body > h1');
    expect(await title.evaluate((h) => getComputedStyle(h).textAlign)).toBe('center');
    await page.emulateMedia({ media: 'print' });
    expect(await title.evaluate((h) => getComputedStyle(h).breakAfter)).toBe('page');
    await page.emulateMedia({ media: 'screen' });
    // Scroll: one column, no page between chapters in print.
    await more(page, 'Look…');
    await sheet.getByRole('radio', { name: /^Scroll/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(frame).toHaveAttribute('data-look', 'scroll');
    await page.emulateMedia({ media: 'print' });
    const breaks = await page
      .locator('article > h2')
      .evaluateAll((headings) => headings.map((h) => getComputedStyle(h).breakBefore));
    expect(breaks.some((value) => value === 'page')).toBe(false);
    await page.emulateMedia({ media: 'screen' });
    // Undo returns the look before, here and on the server.
    await undoToast(page, 'Look: Scroll').click();
    await expect(frame).toHaveAttribute('data-look', 'book');
    await page.reload();
    await expect(frame).toHaveAttribute('data-look', 'book');
  } finally {
    await context.close();
  }
});

test('a block given a style from its grip is labelled while written and drawn in Read, with Undo', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, tenant } = await world(browser);
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Styled chapter');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill(
      'Opening words.\n\nAll things pass.\n\nThe road ran on.[^a]\n\nDear Captain, the ford is shallow.[^b]\n\n[^a]: A note of the road.\n\n[^b]: The letter’s own note.',
    );
    const saved = page.getByRole('status', { name: 'Save status' });
    await expect(saved).toHaveText('Saved');
    // Formatted, the text area holds the source out of sight.
    const source = page.locator('.work-text [data-payload] textarea.editor-content').first();
    // Formatted, the grip's "Style…" lists Plain and the six styles, Plain checked.
    await more(page, 'Show the source');
    const block = (words: string) => page.locator('.ls-block').filter({ hasText: words });
    const style = async (words: string, name: string) => {
      await block(words).hover();
      await page
        .locator('.work-text [data-payload]')
        .getByRole('button', { name: 'Block options' })
        .click();
      await page.getByRole('menuitem', { name: 'Style…' }).click();
      await page.getByRole('menuitemradio', { name, exact: true }).click();
    };
    await block('All things pass.').hover();
    await page
      .locator('.work-text [data-payload]')
      .getByRole('button', { name: 'Block options' })
      .click();
    await page.getByRole('menuitem', { name: 'Style…' }).click();
    await expect(page.getByRole('menuitemradio')).toHaveText([
      'Plain',
      'Epigraph',
      'Pull-quote',
      'Notice box',
      'Two columns',
      'Front page',
      'In-world document',
    ]);
    await expect(page.getByRole('menuitemradio', { name: 'Plain', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('menuitemradio', { name: 'Epigraph', exact: true }).click();
    // One edit of the text, said in a toast with Undo; the block carries its label.
    await expect(undoToast(page, 'Style: Epigraph')).toBeVisible();
    await expect(block('All things pass.')).toHaveAttribute('data-style', 'Epigraph');
    await expect(source).toHaveValue(/\n\n\{\{\.epigraph\nAll things pass\.\n\}\}\n\n/);
    await expect(saved).toHaveText('Saved');
    // Written in, its two lines stay out of sight and the label stays.
    await block('All things pass.').click();
    const open = page.locator('.ls-block-open');
    await expect(open).toHaveAttribute('data-style', 'Epigraph');
    await expect(open).not.toContainText('{{');
    await page.keyboard.press('End');
    await page.keyboard.type(' In time.');
    await expect(source).toHaveValue(/\{\{\.epigraph\nAll things pass\. In time\.\n\}\}/);
    await page.keyboard.press('Escape');
    await expect(saved).toHaveText('Saved');
    // Its name changes in place; Plain takes the lines away; Undo puts them back.
    await style('All things pass.', 'Notice box');
    await expect(source).toHaveValue(/\{\{\.notice\nAll things pass\. In time\.\n\}\}/);
    await style('All things pass.', 'Plain');
    await expect(source).not.toHaveValue(/\{\{/);
    await undoToast(page, 'Style: Plain').click();
    await expect(source).toHaveValue(/\{\{\.notice\n/);
    await style('Dear Captain', 'In-world document');
    await expect(saved).toHaveText('Saved');
    // In Read, each is drawn as its style; the letter keeps its own note at its foot.
    await page.keyboard.press('ControlOrMeta+e');
    const article = page.locator('article');
    const notice = article.locator('.notice');
    await expect(notice).toContainText('All things pass. In time.');
    expect(await notice.evaluate((n) => getComputedStyle(n).borderTopStyle)).toBe('solid');
    const letter = article.locator('.in-world');
    await expect(letter.locator('.in-world-notes')).toContainText('The letter’s own note.');
    await expect(article.locator('.read-notes')).not.toContainText('The letter’s own note.');
    await expect(article.locator('.read-notes')).toContainText('A note of the road.');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const audit = await new AxeBuilder({ page }).exclude('.shell-bottom').analyze();
      expect(audit.violations).toEqual([]);
    }
    await page.emulateMedia({ colorScheme: 'light' });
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
      'Import a Writing archive (.zip)',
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
    // Numbered from the start, as the prototype's new books are (ADR 0380's Addendum).
    await outlineSettings(page);
    await page.getByRole('button', { name: 'Numbering and contents of “Untitled book”' }).click();
    await expect(page.getByRole('combobox', { name: 'Style: Chapters', exact: true })).toHaveValue(
      'decimal',
    );
  } finally {
    await context.close();
  }
});

test('a Scene whose title is not shown reads as part of the text around it', async ({
  browser,
}) => {
  const { page, context, tenant, api } = await world(browser);
  try {
    const path = (id: string) => ({ params: { path: { tenant_id: tenant.id, id } } });
    const write = (entity_id: string, content: string) =>
      ok(
        api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
          params: { path: { tenant_id: tenant.id, entity_id } },
          body: {
            type: 'manuscript',
            title: 'Manuscript',
            content,
            is_public: false,
            locale: 'en',
          },
        }),
      );
    const chapter = await ok(
      api.POST('/tenants/{tenant_id}/writing/chapters', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'The ferry' },
      }),
    );
    const own = await write(chapter.id, 'The ferry waited.');
    const scene = await ok(
      api.POST('/tenants/{tenant_id}/scenes', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'The crossing', is_public: false },
      }),
    );
    await write(scene.id, 'Across the dark water.');
    const tell = (name: string, shows_title: boolean) =>
      ok(
        api.POST('/tenants/{tenant_id}/writing/tellings', {
          params: { path: { tenant_id: tenant.id } },
          body: { name, scene_id: scene.id, uses_scene_manuscript: true, shows_title },
        }),
      );
    const quiet = await tell('The crossing, quietly', false);
    const named = await tell('The landing', true);
    const current = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', path(chapter.id)),
    );
    await ok(
      api.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
        params: {
          path: { tenant_id: tenant.id, id: chapter.id },
          header: { 'if-match': current.version },
        },
        body: { elements: [own.payloads[0].id, quiet.id, named.id] },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${chapter.id}&view=read`);
    const article = page.locator('article');
    await expect(article).toHaveText(
      /The ferry waited\..*Across the dark water\..*The landing.*Across the dark water\./s,
    );
    await expect(article.getByRole('heading', { name: 'The landing' })).toBeVisible();
    await expect(article.getByRole('heading', { name: 'The crossing, quietly' })).toHaveCount(0);
    // Its place is still there for links and Contents to land on.
    await expect(page.locator(`[id="element-${quiet.id}"]`)).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('a newspaper piece takes a slot on the page, and the Newspaper look sets the pieces side by side', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['Fire at the Mill', 'Weather', 'Notices']);
    await railRow(page, 'Fire at the Mill').click();
    await text.fill('The mill burned at dawn. The miller is safe.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // A piece of the issue says where it sits on the page; Column until told otherwise.
    const chip = page.locator('.work-meta').getByRole('button', { name: 'On the page: Column' });
    await expect(chip).toBeVisible();
    await chip.click();
    const menu = page.getByRole('menu', { name: 'On the page' });
    await expect(menu).toContainText('On the page (pieces flow in outline order)');
    // The work is still in Plain: the menu says where slots show.
    await expect(menu).toContainText('Slots show in the Newspaper look.');
    await menu.getByText('Lead: two columns wide', { exact: true }).click();
    const slot = page.locator('.slot-chip');
    await expect(slot).toHaveText('On the page: Lead');
    await expect(undoToast(page, 'On the page: Lead')).toBeVisible();
    // Undo puts it back, here and on the server.
    await undoToast(page, 'On the page: Lead').click();
    await expect(slot).toHaveText('On the page: Column');
    await slot.click();
    await menu.getByText('Lead: two columns wide', { exact: true }).click();
    await expect(slot).toHaveText('On the page: Lead');
    await page.reload();
    await expect(slot).toHaveText('On the page: Lead');
    await railRow(page, 'Notices').click();
    await page.locator('.slot-chip').click();
    await menu.getByText('Box: one column, ruled round', { exact: true }).click();
    await expect(page.locator('.slot-chip')).toHaveText('On the page: Box');

    // The Newspaper look is the Edition's to choose.
    await railRow(page, 'One page book').click();
    await page.keyboard.press('ControlOrMeta+e');
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await sheet.getByRole('radio', { name: /^Newspaper/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'newspaper');
    await expect(undoToast(page, 'Look: Newspaper')).toBeVisible();
    // Read sets the pieces on the grid, in outline order, each in its slot.
    const pieces = page.locator('article .np > .piece');
    await expect(pieces).toHaveCount(3);
    expect(
      await pieces.evaluateAll((all) => all.map((p) => (p as HTMLElement).dataset.slot)),
    ).toEqual(['lead', 'column', 'box']);
    await expect(pieces.first().locator('h2')).toHaveText('Fire at the Mill');
    await expect(pieces.first()).toContainText('The mill burned at dawn.');
    const lead = await pieces.nth(0).boundingBox();
    const next = await pieces.nth(1).boundingBox();
    expect(lead && next && lead.width > next.width * 1.8).toBe(true);
    expect(lead && next && Math.abs(lead.y - next.y) < 4).toBe(true);
    expect(await pieces.nth(2).evaluate((p) => getComputedStyle(p).borderTopStyle)).toBe('solid');
    expect(await new AxeBuilder({ page }).include('article').analyze()).toHaveProperty(
      'violations',
      [],
    );
    // In print the page keeps its three columns.
    await page.emulateMedia({ media: 'print' });
    const printedLead = await pieces.nth(0).boundingBox();
    const printedNext = await pieces.nth(1).boundingBox();
    expect(printedLead && printedNext && Math.abs(printedLead.y - printedNext.y) < 4).toBe(true);
    expect(await pieces.nth(0).evaluate((p) => getComputedStyle(p).columnCount)).toBe('2');
    await page.emulateMedia({ media: 'screen' });
    // On a phone, one column.
    await page.setViewportSize({ width: 390, height: 844 });
    const narrowLead = await pieces.nth(0).boundingBox();
    const narrowNext = await pieces.nth(1).boundingBox();
    expect(narrowLead && narrowNext && narrowNext.y > narrowLead.y + narrowLead.height - 1).toBe(
      true,
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    // Undo of the look goes back to Write, as every Undo does; Read then sets the pieces one
    // after another again.
    await undoToast(page, 'Look: Newspaper').click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'plain');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('article.ls-content > h2')).toHaveCount(3);
    await expect(page.locator('article .np')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a Newspaper work exports to Word with a Lead in two columns and the pieces after it in three', async ({
  browser,
}) => {
  // Word can't set pieces side by side: a Newspaper work's export says so, and its file sets a
  // Lead in two columns and the pieces after it in three (ADR 0544, N3).
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['Fire at the Mill', 'Notices']);
    await railRow(page, 'Fire at the Mill').click();
    await text.fill('The mill burned at dawn.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.locator('.slot-chip').click();
    const menu = page.getByRole('menu', { name: 'On the page' });
    await menu.getByText('Lead: two columns wide', { exact: true }).click();
    await expect(page.locator('.slot-chip')).toHaveText('On the page: Lead');
    await railRow(page, 'Notices').click();
    await page.locator('.slot-chip').click();
    await menu.getByText('Box: one column, ruled round', { exact: true }).click();
    await expect(page.locator('.slot-chip')).toHaveText('On the page: Box');
    await railRow(page, 'One page book').click();
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await sheet.getByRole('radio', { name: /^Newspaper/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'newspaper');
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await expect(
      exporting.getByText(
        'Word sets a Lead in two columns and the pieces after it in three, one after another: pieces side by side are for Read and print.',
      ),
    ).toBeVisible();
    await exporting.getByRole('button', { name: 'Preview saved writing' }).click();
    const downloading = page.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Download Word' }).click();
    const { readFileSync } = await import('node:fs');
    const { strFromU8, unzipSync } = await import('fflate');
    const files = unzipSync(new Uint8Array(readFileSync(await (await downloading).path())));
    const document = strFromU8(files['word/document.xml'] ?? new Uint8Array());
    expect([...document.matchAll(/<w:cols w:num="(\d)"/g)].map((m) => m[1])).toEqual(['2', '3']);
    expect(document).toContain('<w:pBdr>');
  } finally {
    await context.close();
  }
});

test('an issue keeps its own number and in-world date, Read sets them under its name, and New issue counts on', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context, owner, tenant } = await world(browser);
  try {
    // A calendar of the library, with the day this issue comes out.
    const calendar = await ok(
      owner.POST('/tenants/{tenant_id}/calendars', {
        params: { path: { tenant_id: tenant.id } },
        body: {
          name: 'Reckoning',
          is_public: true,
          definition: {
            format: 'lorenzo.calendar/1',
            moons: [],
            segments: [{ key: 'reaping', name: 'Reaping', days: 30, kind: 'month', in_week: true }],
          },
        },
      }),
    );
    await ok(
      owner.POST('/tenants/{tenant_id}/calendars/{calendar_id}/periods', {
        params: { path: { tenant_id: tenant.id, calendar_id: calendar.entity_id } },
        body: { year: 1347, segment: 'reaping', day: 14, is_public: true },
      }),
    );
    await bookWith(page, tenant.id, ['Fire at the Mill', 'Weather']);
    const top = page.locator('.rail-root');
    const topMenu = async (item: string) => {
      await top.hover();
      await top.locator('.more').click();
      await page.getByRole('menuitem', { name: item, exact: true }).click();
    };
    // Not a newspaper and without a number, the book offers no new issue.
    await top.hover();
    await top.locator('.more').click();
    await expect(page.getByRole('menuitem', { name: 'New issue from this one' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // The issue's number, in its settings: saved as it changes, with Undo.
    await railRow(page, 'One page book').click();
    await topMenu('Contents and numbering…');
    const issue = page.locator('[data-section="issue"]');
    await expect(issue.getByRole('heading', { name: 'This issue' })).toBeVisible();
    await expect(issue).toContainText(
      'The Newspaper look prints them under the masthead. Changing them changes only this issue.',
    );
    const number = issue.getByRole('spinbutton', { name: 'Number' });
    await number.fill('13');
    await number.press('Tab');
    await expect(top.locator('.rail-issue')).toHaveText('Issue 13');
    await undoToast(page, 'Number: Issue 13').click();
    await expect(top.locator('.rail-issue')).toHaveCount(0);
    await topMenu('Contents and numbering…');
    await number.fill('14');
    await number.press('Tab');
    await expect(top.locator('.rail-issue')).toHaveText('Issue 14');
    await expect(undoToast(page, 'Number: Issue 14')).toBeVisible();

    // Its date in the world, chosen with the period picker.
    await expect(issue.getByText('Not set', { exact: true })).toBeVisible();
    await issue.getByRole('button', { name: 'Set the date' }).click();
    const dialog = page.getByRole('dialog', { name: 'The date of this issue' });
    const year = dialog.getByRole('spinbutton', { name: 'Year' });
    await expect(year).toBeVisible();
    await year.fill('1347');
    await year.press('Tab');
    await dialog.getByRole('button', { name: /^14 Reaping 1347/ }).click();
    expect(await new AxeBuilder({ page }).include('dialog').analyze()).toHaveProperty(
      'violations',
      [],
    );
    await dialog.getByRole('button', { name: 'Save the date' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(issue.getByText('14 Reaping 1347', { exact: true })).toBeVisible();
    await expect(issue.getByRole('button', { name: 'Change the date' })).toBeFocused();
    await expect(undoToast(page, 'Date: 14 Reaping 1347')).toBeVisible();
    expect(
      await new AxeBuilder({ page }).include('[data-section="issue"]').analyze(),
    ).toHaveProperty('violations', []);

    // On its own page, the number under its title; in Read, the dateline under its name.
    await railRow(page, 'One page book').click();
    await expect(page.locator('.work-meta .work-issue')).toHaveText('Issue 14');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('.work')).toHaveAttribute('data-mode', 'read');
    const dated = page.locator('.read-dateline');
    await expect(dated).toHaveText('No. 14 · 14 Reaping 1347');
    await expect(dated).toHaveCSS('font-variant-caps', 'all-small-caps');
    // The Newspaper look sets it under the masthead, between rules.
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('.work')).toHaveAttribute('data-mode', 'write');
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await sheet.getByRole('radio', { name: /^Newspaper/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'newspaper');
    await page.keyboard.press('ControlOrMeta+e');
    await expect(page.locator('.work')).toHaveAttribute('data-mode', 'read');
    await expect(dated).toHaveText('No. 14 · 14 Reaping 1347');
    // The style is read again until it holds: the part drawn before may still be on the page.
    await expect(dated).toHaveCSS('border-bottom-style', 'solid');
    // The export says it too: in its preview and under the title in Markdown (ADR 0545, D3).
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await exporting.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(exporting.locator('.read-dateline')).toHaveText('No. 14 · 14 Reaping 1347');
    const downloading = page.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Download Markdown' }).click();
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(await (await downloading).path(), 'utf8')).toMatch(
      /^# One page book\n\n\*No\. 14 · 14 Reaping 1347\*\n\n/,
    );
    await exporting.getByRole('button', { name: 'Close' }).click();
    await expect(exporting).toHaveCount(0);

    // The next issue: numbered on, opened at its date, saying what it shares and copies.
    await topMenu('New issue from this one');
    // The issue is made, its pieces copied, and its page loaded: a whole page load.
    await expect(page.getByRole('heading', { name: 'Contents and numbering' })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('button', { name: 'Set the date' })).toBeFocused();
    await expect(page.locator('[data-section="issue"] .settings-arrival')).toHaveText(
      'Copied: 2 pieces, which you can change without touching Issue 14. It starts private. Set its date here.',
    );
    await expect(
      page.locator('[data-section="issue"]').getByRole('spinbutton', { name: 'Number' }),
    ).toHaveValue('15');
    // Named for its number, it doesn't say it twice.
    await expect(page.locator('.rail-root .t')).toHaveText('Issue 15');
    await expect(page.locator('.rail-root .rail-issue')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a part says who wrote it, in the world, from a chip under its title, and Read says so', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant, owner } = await world(browser);
  try {
    await ok(
      owner.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Orlea Vint', slug: 'orlea-vint', kinds: ['being'], parents: [] },
      }),
    );
    const text = await bookWith(page, tenant.id, ['North', 'South']);
    await railRow(page, 'North').click();
    await text.fill('North road. North ford.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // No byline yet: the chip says how to add one.
    const chip = page.locator('.work-meta').getByRole('button', { name: 'Add a byline' });
    await expect(chip).toBeVisible();
    await chip.click();
    const menu = page.getByRole('menu', { name: 'Byline' });
    await expect(menu).toContainText('Who wrote it, in the world');
    await menu.getByText('Find an entry…', { exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Who wrote it, in the world' });
    await picker.getByRole('searchbox').fill('Orlea');
    await picker.getByRole('button', { name: /Orlea Vint/ }).click();
    const signed = page.locator('.byline-chip');
    await expect(signed).toHaveText('by Orlea Vint');
    await expect(undoToast(page, 'Byline: Orlea Vint')).toBeVisible();
    // A name that is no entry.
    await signed.click();
    await menu.getByText('Type a name…', { exact: true }).click();
    const named = page.getByRole('dialog', { name: 'A name that is no entry' });
    await named.getByRole('textbox', { name: 'Name' }).fill('  A friend   of the paper ');
    await named.getByRole('button', { name: 'Add byline' }).click();
    await expect(signed).toHaveText('by Orlea Vint and A friend of the paper');
    // In order, and moved; Undo moves it back, here and on the server.
    await signed.click();
    await menu.getByText('Move “A friend of the paper” up', { exact: true }).click();
    await expect(signed).toHaveText('by A friend of the paper and Orlea Vint');
    await undoToast(page, 'Moved “A friend of the paper” up').click();
    await expect(signed).toHaveText('by Orlea Vint and A friend of the paper');
    await page.reload();
    await expect(signed).toHaveText('by Orlea Vint and A friend of the paper');
    // Another part of the work offers the entries its bylines name first.
    await railRow(page, 'South').click();
    await expect(page.locator('.byline-chip')).toHaveText('Add a byline');
    await page.locator('.byline-chip').click();
    await menu.getByText('Orlea Vint', { exact: true }).click();
    await expect(page.locator('.byline-chip')).toHaveText('by Orlea Vint');
    // Read sets them under each part's title, in the look's way.
    await railRow(page, 'One page book').click();
    await page.keyboard.press('ControlOrMeta+e');
    const article = page.locator('article');
    const lines = article.locator('.read-byline');
    await expect(lines).toHaveText(['by Orlea Vint and A friend of the paper', 'by Orlea Vint']);
    expect(await lines.first().evaluate((p) => getComputedStyle(p).fontStyle)).toBe('italic');
    expect(await new AxeBuilder({ page }).include('article').analyze()).toHaveProperty(
      'violations',
      [],
    );
    // An entry's name opens its card, which lists what it wrote.
    await lines.first().getByRole('button', { name: 'Orlea Vint' }).click();
    const card = page.getByRole('dialog', { name: 'Orlea Vint' });
    const wrote = card.getByRole('list', { name: 'Wrote' });
    await expect(wrote.getByRole('listitem')).toHaveCount(2);
    await expect(wrote).toContainText('North in One page book');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    // Tome: small capitals, centred, and the chapter's first letter is still dropped.
    await more(page, 'Look…');
    const sheet = page.getByRole('dialog', { name: 'Look' });
    await sheet.getByRole('radio', { name: /^Tome/ }).check();
    await sheet.getByRole('button', { name: 'Use this look', exact: true }).click();
    await expect(page.locator('.work')).toHaveAttribute('data-look', 'tome');
    expect(await lines.first().evaluate((p) => getComputedStyle(p).textAlign)).toBe('center');
    expect(
      await article
        .locator('h2 + .read-byline + section > p')
        .first()
        .evaluate((p) => getComputedStyle(p, '::first-letter').float),
    ).toBe('left');
    // In print, too, with the rail open beside it on screen.
    await page.emulateMedia({ media: 'print' });
    await expect(lines.first()).toBeVisible();
    expect(await article.evaluate((a) => a.getBoundingClientRect().width)).toBeGreaterThan(300);
    await page.emulateMedia({ media: 'screen' });
    // No byline takes them all away.
    await page.keyboard.press('ControlOrMeta+e');
    await railRow(page, 'North').click();
    await page.locator('.byline-chip').click();
    await menu.getByText('No byline', { exact: true }).click();
    await expect(page.locator('.byline-chip')).toHaveText('Add a byline');
    await expect(undoToast(page, 'No byline')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('Export opened just after switching parts stays open when the part is drawn again', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const { page, context, tenant } = await world(browser, { start: false });
  try {
    await bookWith(page, tenant.id, ['North', 'South']);
    await railRow(page, 'North').click();
    // A change the book's page last read without: opening it again shows what was kept, then
    // draws it again once the fresh read answers (ADR 0556).
    await page.locator('.byline-chip').click();
    await page.getByRole('menu', { name: 'Byline' }).getByText('Type a name…').click();
    const named = page.getByRole('dialog', { name: 'A name that is no entry' });
    await named.getByRole('textbox', { name: 'Name' }).fill('The Editor');
    await named.getByRole('button', { name: 'Add byline' }).click();
    await expect(page.locator('.byline-chip')).toHaveText('by The Editor');
    await railRow(page, 'One page book').click();
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await exporting.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(exporting.locator('article')).toContainText('South words here.');
    await expect(exporting.locator('article')).toContainText('by The Editor');
    const downloading = page.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Download LorenzoScript' }).click();
    expect((await downloading).suggestedFilename()).toBe('lorenzo-writing.zip');
    // Closed, it leaves the page; Export opens it again.
    await exporting.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(exporting).toHaveCount(0);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(exporting.getByRole('button', { name: 'Preview saved writing' })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a Writing archive comes back in: on Home as a new book, into a Book as an Edition, and elsewhere with Details', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant, owner, user } = await world(browser);
  try {
    await ok(
      owner.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: tenant.id } },
        body: { name: 'Orlea Vint', slug: 'orlea-vint', kinds: ['being'], parents: [] },
      }),
    );
    await bookWith(page, tenant.id, ['North', 'South']);
    await railRow(page, 'North').click();
    await page.locator('.work-meta').getByRole('button', { name: 'Add a byline' }).click();
    await page.getByRole('menu', { name: 'Byline' }).getByText('Find an entry…').click();
    const picker = page.getByRole('dialog', { name: 'Who wrote it, in the world' });
    await picker.getByRole('searchbox').fill('Orlea');
    await picker.getByRole('button', { name: /Orlea Vint/ }).click();
    await expect(page.locator('.byline-chip')).toHaveText('by Orlea Vint');
    // The archive, as Export downloads it, opened just after switching parts (#1625).
    await railRow(page, 'One page book').click();
    await openDetails(page);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const exporting = page.getByRole('dialog', { name: 'Export' });
    await exporting.getByRole('button', { name: 'Preview saved writing' }).click();
    await expect(exporting.locator('article')).toContainText('South words here.');
    const downloading = page.waitForEvent('download');
    await exporting.getByRole('button', { name: 'Download LorenzoScript' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('lorenzo-writing.zip');
    const archive = await download.path();
    await exporting.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(exporting).toHaveCount(0);

    /** Choose `archive` from `run`'s file chooser. */
    const choose = async (run: () => Promise<void>) => {
      const choosing = page.waitForEvent('filechooser');
      await run();
      await (await choosing).setFiles(archive);
    };
    const imported = page.getByRole('status').filter({ hasText: 'Imported “One page book”' });

    // On Home: a new Book, with its chapters, their texts and their byline.
    await page.goto(`/?tenant=${tenant.id}`);
    await choose(async () => {
      await page.getByRole('button', { name: 'Start something else', exact: true }).click();
      await page.getByRole('menu').getByText('Import a Writing archive (.zip)').click();
    });
    await expect(imported).toContainText('2 chapters', { timeout: 30000 });
    // All of it was found here: nothing to detail.
    await expect(imported.getByRole('button', { name: 'Details' })).toHaveCount(0);
    const first = new URL(page.url()).searchParams.get('entry');
    await railRow(page, 'North').click();
    await expect(page.getByRole('textbox', { name: 'Manuscript', exact: true })).toHaveValue(
      'North words here.',
    );
    await expect(page.locator('.byline-chip')).toHaveText('by Orlea Vint');

    // Into this Book: its newest Edition, which opens, and the first is still there.
    await railRow(page, 'One page book').click();
    await choose(() => more(page, 'Import an Edition…'));
    await expect(imported).toBeVisible({ timeout: 30000 });
    await expect.poll(() => new URL(page.url()).searchParams.get('entry')).not.toBe(first);
    await expect(railRow(page, 'South')).toBeVisible();
    const top = page.locator('.rail-root');
    await top.hover();
    await top.locator('.more').click();
    await expect(page.getByRole('menuitem', { name: 'Open One page book' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Import an Edition…' })).toBeVisible();
    await page.keyboard.press('Escape');

    // In another library Orlea isn't found: her byline keeps her name, and Details says so.
    const other = await ok(
      owner.POST('/tenants', { body: { name: `Another library ${randomUUID()}` } }),
    );
    await ok(
      owner.POST('/tenants/{tenant_id}/memberships', {
        params: { path: { tenant_id: other.id } },
        body: { user_id: user.id, role: 'author' },
      }),
    );
    await page.goto(`/?tenant=${other.id}`);
    await choose(async () => {
      await page.getByRole('button', { name: 'Start something else', exact: true }).click();
      await page.getByRole('menu').getByText('Import a Writing archive (.zip)').click();
    });
    await imported.getByRole('button', { name: 'Details' }).click({ timeout: 30000 });
    const details = page.getByRole('dialog', { name: 'What was not brought in as it was' });
    await expect(details).toContainText(
      'A byline names an entry that wasn’t found, so it keeps its name as text: “Orlea Vint”.',
    );
    await details.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(details).toHaveCount(0);
    await railRow(page, 'North').click();
    await expect(page.locator('.byline-chip')).toHaveText('by Orlea Vint');

    // What isn't an archive is refused in words, and nothing is made.
    await page.goto(`/?tenant=${other.id}`);
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Start something else', exact: true }).click();
    await page.getByRole('menu').getByText('Import a Writing archive (.zip)').click();
    await (await choosing).setFiles({
      name: 'notes.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('not a zip'),
    });
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText(
      "This isn't a Writing archive.",
    );
  } finally {
    await context.close();
  }
});

test('Home keeps the library or repository being written in', async ({ browser }) => {
  const { page, context, owner, user } = await world(browser, { start: false });
  try {
    // A second place to write, chosen by its address: Home goes back to it, not to the first one.
    const second = await ok(
      owner.POST('/tenants', { body: { name: `Second library ${randomUUID()}` } }),
    );
    await ok(
      owner.POST('/tenants/{tenant_id}/memberships', {
        params: { path: { tenant_id: second.id } },
        body: { user_id: user.id, role: 'author' },
      }),
    );
    await bookWith(page, second.id, ['North']);
    await page.getByRole('link', { name: 'Home', exact: true }).first().click();
    await expect(page).toHaveURL((url) => url.searchParams.get('tenant') === second.id);
    await expect(page.getByRole('list', { name: 'Your works' })).toContainText('One page book');
  } finally {
    await context.close();
  }
});

test('a Scene gets alternatives: one shown at a time, switched without choosing, and one used (ADR 0566)', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant, api } = await world(browser);
  try {
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'scene', 'Monologue');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Spare them, please.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'The villain');
    await addChapter(page, 'Act one');
    await placeHere(page, 'scene', 'Monologue');
    const scene = (name: string) => page.getByRole('textbox', { name: `Scene “${name}”` });
    await expect(scene('Monologue')).toHaveValue('Spare them, please.', { timeout: 20000 });
    // Nothing of alternatives shows on a page without one.
    await expect(page.locator('.slot-counter')).toHaveCount(0);

    // Its grip's menu adds one: shown in its place, the caret in it, the first still used.
    await page.getByRole('button', { name: 'Scene “Monologue”: move or more' }).click();
    await page.getByRole('menuitem', { name: 'Add an alternative' }).click();
    const counter = page.locator('.slot-counter');
    await expect(counter.locator('.slot-where')).toHaveText('2 of 2', { timeout: 20000 });
    await expect(counter.getByText('Not used', { exact: true })).toBeVisible();
    await expect(scene('Alternative 2')).toBeFocused({ timeout: 15000 });
    await page.keyboard.type('You were always going to lose.');
    await expect(scene('Monologue')).toHaveCount(0);

    // Ctrl+[ shows the other, to edit there: it doesn't choose it.
    await page.keyboard.press('Control+BracketLeft');
    await expect(counter.locator('.slot-where')).toHaveText('1 of 2');
    await expect(counter.getByText('Used', { exact: true })).toBeVisible();
    await expect(scene('Monologue')).toHaveValue('Spare them, please.');
    await expect(scene('Monologue')).toBeFocused();
    // ›, and the palette, switch too; the second's words were saved on the way.
    await page.getByRole('button', { name: /^Show the next alternative/ }).click();
    await expect(scene('Alternative 2')).toHaveValue('You were always going to lose.');

    // The rail lists the slot, its alternatives under it, and which one isn't used.
    await expect(page.locator('.rail-issue')).toHaveText(['2 alternatives', 'Not used'], {
      timeout: 20000,
    });

    // Use this one chooses it, said with Undo; the counter says it's used.
    await page.getByRole('button', { name: 'Use this one: readers get “Alternative 2”' }).click();
    await expect(counter.getByText('Used', { exact: true })).toBeVisible();
    const told = async () => {
      const slot = (
        await ok(
          api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: {
              path: {
                tenant_id: tenant.id,
                id: new URL(page.url()).searchParams.get('entry') as string,
              },
            },
          }),
        )
      ).elements.find((element) => element.kind === 'alternatives');
      return slot?.alternatives.indexOf(slot.chosen_id ?? '');
    };
    await expect.poll(told, { timeout: 15000 }).toBe(1);
    await expect(page.locator('.rail-issue')).toHaveText(['2 alternatives', 'Not used'], {
      timeout: 20000,
    });
    await undoToast(page, 'Readers now get “Alternative 2”').click();
    await expect.poll(told, { timeout: 15000 }).toBe(0);
    await expect(counter.getByText('Not used', { exact: true })).toBeVisible({ timeout: 15000 });

    // The page remembers which one it showed.
    await page.reload();
    await expect(counter.locator('.slot-where')).toHaveText('2 of 2', { timeout: 20000 });
    await expect(scene('Alternative 2')).toHaveValue('You were always going to lose.');

    // The palette adds one to the Scene the caret was last in.
    await scene('Alternative 2').click();
    await page.locator('[data-page-title]').click();
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog').getByRole('combobox').fill('Add an alternative');
    await page
      .getByRole('dialog')
      .getByRole('option', { name: /Add an alternative/ })
      .click();
    await expect(counter.locator('.slot-where')).toHaveText('3 of 3', { timeout: 20000 });
    await expect(scene('Alternative 3')).toBeFocused({ timeout: 15000 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

/** Share “title”, from the head: the table's one player reads it too. */
async function shareWithPlayer(page: Page, title: string) {
  await page.getByRole('button', { name: /Share$/ }).click();
  const dialog = page.getByRole('dialog', { name: `Share “${title}”` });
  await dialog.getByRole('radio', { name: /Some people/ }).check();
  await dialog.getByRole('checkbox', { name: /Player$/ }).check();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30000 });
}

test('an alternative is removed or kept alone, and a player reads only the one used (ADR 0566)', async ({
  browser,
}) => {
  test.setTimeout(240000);
  const { owner, user, page, context, tenant, api } = await world(browser, { start: false });
  try {
    const { reader, subject } = await tableWith(owner, tenant.id, user.id);
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'scene', 'Monologue');
    await page
      .getByRole('textbox', { name: 'Manuscript', exact: true })
      .fill('Spare them, please.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await shareWithPlayer(page, 'Monologue');
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'book', 'The villain');
    await addChapter(page, 'Act one');
    await placeHere(page, 'scene', 'Monologue');
    const scene = (name: string) => page.getByRole('textbox', { name: `Scene “${name}”` });
    await expect(scene('Monologue')).toHaveValue('Spare them, please.', { timeout: 20000 });
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const slotNow = async (client: Client = api) =>
      (
        await ok(
          client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
            params: { path: { tenant_id: tenant.id, id: entry } },
          }),
        )
      ).elements.find((element) => element.kind === 'alternatives');

    // Two more: one to keep, and one to remove.
    const counter = page.locator('.slot-counter');
    await page.getByRole('button', { name: 'Scene “Monologue”: move or more' }).click();
    await page.getByRole('menuitem', { name: 'Add an alternative' }).click();
    await expect(scene('Alternative 2')).toBeFocused({ timeout: 15000 });
    await page.keyboard.type('You were always going to lose.');
    await page.getByRole('button', { name: 'Alternatives: more' }).click();
    await page.getByRole('menuitem', { name: 'Add an alternative' }).click();
    await expect(counter.locator('.slot-where')).toHaveText('3 of 3', { timeout: 20000 });
    await expect(scene('Alternative 3')).toBeFocused({ timeout: 15000 });
    await page.keyboard.type('Run while you can.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved', {
      timeout: 15000,
    });

    // The used one can't be removed: its menu doesn't offer it.
    await page.keyboard.press('Control+BracketRight');
    await expect(counter.locator('.slot-where')).toHaveText('1 of 3');
    await page.getByRole('button', { name: 'Alternatives: more' }).click();
    await expect(page.getByRole('menuitem', { name: /^Remove this alternative/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Removing one asks first, naming who still reads its Scene; its Scene stays.
    await page.keyboard.press('Control+BracketLeft');
    await expect(counter.locator('.slot-where')).toHaveText('3 of 3');
    await page.getByRole('button', { name: 'Alternatives: more' }).click();
    await page.getByRole('menuitem', { name: /^Remove this alternative/ }).click();
    const ask = page.getByRole('dialog', { name: 'Remove “Alternative 3”?' });
    await expect(ask).toContainText('Who reads the Scene:');
    await ask.getByRole('button', { name: 'Remove this alternative', exact: true }).click();
    await expect(counter.locator('.slot-where')).toHaveText('1 of 2', { timeout: 20000 });
    await expect(scene('Alternative 3')).toHaveCount(0);
    await expect.poll(async () => (await slotNow())?.alternatives.length).toBe(2);
    // Undo puts it back where it was.
    await undoToast(page, 'Removed “Alternative 3” from the alternatives').click();
    await expect
      .poll(async () => (await slotNow())?.alternatives.length, { timeout: 15000 })
      .toBe(3);
    await expect(counter.locator('.slot-where')).toHaveText('3 of 3', { timeout: 20000 });
    await expect(scene('Alternative 3')).toHaveValue('Run while you can.');

    // Alternative 2 is used; the player reads it and nothing of the others.
    await page.keyboard.press('Control+BracketLeft');
    await counter.getByRole('button', { name: /^Use this one/ }).click();
    await expect
      .poll(async () => {
        const slot = await slotNow();
        return slot?.alternatives.indexOf(slot.chosen_id ?? '');
      })
      .toBe(1);
    // The work is shared once written, and the Scene it now uses on its own page, as any Scene's
    // text is its own (ADR 0552).
    await shareWithPlayer(page, 'The villain');
    const used = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant.id, id: (await slotNow())?.chosen_id as string } },
      }),
    );
    await page.goto(`/?tenant=${tenant.id}&entry=${used.scene_id}`);
    await shareWithPlayer(page, 'Alternative 2');
    await page.goto(`/?tenant=${tenant.id}&entry=${entry}`);
    await expect(counter.locator('.slot-where')).toHaveText('2 of 3', { timeout: 20000 });
    const theirs = await browser.newContext({
      storageState: {
        cookies: [],
        origins: [
          {
            origin: SITE_URL,
            localStorage: [{ name: REFRESH_TOKEN_KEY, value: await refreshTokenFor(subject) }],
          },
        ],
      },
    });
    try {
      // What the API gives them: the used one, as an ordinary Scene.
      const seen = await reaches(reader, tenant.id, entry);
      const words = seen.texts.map((t) => t.content).join(' ');
      expect(words).toContain('You were always going to lose.');
      expect(words).not.toContain('Spare them');
      expect(words).not.toContain('Run while you can');
      expect(seen.exported).not.toContain('Spare them');
      expect(seen.exported).not.toContain('Run while you can');
      const theirSlot = await slotNow(reader);
      expect(theirSlot?.alternatives).toHaveLength(1);

      const reading = await theirs.newPage();
      await reading.goto(`/?tenant=${tenant.id}&entry=${entry}&view=read`);
      const article = reading.locator('article');
      await expect(article).toContainText('You were always going to lose.', { timeout: 20000 });
      await expect(article).not.toContainText('Spare them');
      await expect(article).not.toContainText('Run while you can');
      await expect(article).not.toContainText(/alternative/i);
      await expect(reading.locator('.slot-counter, .work-slot')).toHaveCount(0);
      // Its count is of the words they read, and the rail marks nothing.
      await expect(reading.getByRole('treeitem', { name: /, 6 words$/ }).first()).toBeVisible();
      await expect(reading.locator('.rail-issue')).toHaveCount(0);
      await expect(reading.getByRole('treeitem', { name: /alternative|not used/i })).toHaveCount(0);
      // Print prints Read: the same.
      await reading.emulateMedia({ media: 'print' });
      await expect(article).toContainText('You were always going to lose.');
      await expect(article).not.toContainText('Spare them');
    } finally {
      await theirs.close();
    }

    // Keep only this one: the slot goes, the one shown in its place, used; Undo brings it back.
    await expect(counter.locator('.slot-where')).toHaveText('2 of 3');
    await page.getByRole('button', { name: 'Alternatives: more' }).click();
    await page.getByRole('menuitem', { name: 'Keep only this one' }).click();
    await expect(counter).toHaveCount(0, { timeout: 20000 });
    await expect(scene('Alternative 2')).toHaveValue('You were always going to lose.');
    await expect.poll(async () => await slotNow()).toBeUndefined();
    await undoToast(page, 'Kept only “Alternative 2”').click();
    await expect
      .poll(async () => (await slotNow())?.alternatives.length, { timeout: 15000 })
      .toBe(3);
    await expect(counter.locator('.slot-where')).toHaveText('2 of 3', { timeout: 20000 });
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
  } finally {
    await context.close();
  }
});

test('Read as a player shows their copy, with gaps where theirs has less, as their own sign-in reads it (ADR 0569)', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { owner, user, page, context, tenant } = await world(browser, { start: false });
  try {
    const { subject } = await tableWith(owner, tenant.id, user.id);
    await page.goto(`/?tenant=${tenant.id}`);
    await startAs(page, 'chapter', 'Letters home');
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('Everyone reads this.\n\nOnly the GMs know.\n\nAnd this, again.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.focus();
    await text.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(25, 30));
    await page.keyboard.press('Control+Alt+KeyV');
    const who = page.getByRole('dialog', { name: 'Who can see this passage' });
    await who.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Passage with readers of its own' })).toBeVisible(
      { timeout: 15000 },
    );
    const readAs = page.getByRole('button', { name: /^Reading as / });
    // Read as is Read's: not in Write, and not before the work has readers beyond GMs and Authors.
    await expect(readAs).toBeHidden();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('Only the GMs know.');
    await expect(readAs).toBeHidden();
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await page.getByRole('button', { name: /Share$/ }).click();
    const share = page.getByRole('dialog', { name: 'Share “Letters home”' });
    await share.getByRole('radio', { name: /Some people/ }).check();
    await share.getByRole('checkbox', { name: /Player$/ }).check();
    await share.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(share).toBeHidden();

    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(readAs).toHaveAccessibleName('Reading as you');
    await readAs.click();
    const menu = page.getByRole('menu', { name: 'Reading as' });
    await expect(
      menu.getByRole('menuitemradio', { name: 'You, the author: every passage' }),
    ).toHaveAttribute('aria-checked', 'true');
    const player = menu.getByRole('menuitemradio').nth(1);
    const name = (await player.textContent())?.trim() ?? '';
    expect(name).not.toBe('');
    await player.click();
    await expect(readAs).toHaveAccessibleName(`Reading as ${name}`);
    await expect(readAs).toBeFocused();

    // What the player's copy holds, and a quiet line where the writer's has more.
    const article = page.locator('article');
    await expect(article).not.toContainText('Only the GMs know.');
    await expect(article.locator('.read-gap')).toHaveText([`Not in ${name}’s copy`]);
    await expect(page.getByText(`6 words as ${name} reads it`)).toBeVisible();
    const mine = (await article.locator('section').allInnerTexts()).map((t) => t.trim());
    expect(mine).toEqual(['Everyone reads this.', 'And this, again.']);
    // In Focus a chip says whose copy it is; the gap isn't printed.
    await more(page, 'Focus');
    const chip = page.locator('.work-readas-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText(`Reading as ${name}`);
    await page.getByRole('button', { name: 'Leave focus', exact: true }).click();
    await expect(chip).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(article.locator('.read-gap')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    const audit = await new AxeBuilder({ page }).include('.work').analyze();
    expect(audit.violations).toEqual([]);

    // The player's own sign-in reads the same.
    const entry = new URL(page.url()).searchParams.get('entry') as string;
    const theirs = await browser.newContext({
      storageState: {
        cookies: [],
        origins: [
          {
            origin: SITE_URL,
            localStorage: [{ name: REFRESH_TOKEN_KEY, value: await refreshTokenFor(subject) }],
          },
        ],
      },
    });
    try {
      const reading = await theirs.newPage();
      await reading.goto(`/?tenant=${tenant.id}&entry=${entry}&view=read`);
      const own = reading.locator('article');
      await expect(own).toContainText('Everyone reads this.', { timeout: 15000 });
      expect((await own.locator('section').allInnerTexts()).map((t) => t.trim())).toEqual(mine);
      await expect(reading.getByRole('button', { name: /^Reading as / })).toBeHidden();
    } finally {
      await theirs.close();
    }

    // Write ends it: Read reads as you again.
    await page.getByRole('button', { name: 'Write', exact: true }).click();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(readAs).toHaveAccessibleName('Reading as you');
    await expect(article).toContainText('Only the GMs know.');
    await expect(article.locator('.read-gap')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a comment on selected words gets a mark in the margin, a reply, and is resolved and reopened (ADR 0567)', async ({
  browser,
}) => {
  test.setTimeout(150000);
  const { page, context } = await world(browser);
  try {
    const text = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await text.fill('The ferryman waits by the water.');
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    const select = (from: number, to: number) =>
      text.evaluate(
        (el: HTMLTextAreaElement, [a, z]) => {
          el.focus();
          el.setSelectionRange(a as number, z as number);
          el.dispatchEvent(new Event('select', { bubbles: true }));
        },
        [from, to],
      );

    // Comment in the formatting bar starts a thread on the selected words.
    await select(4, 12);
    const bar = page.getByRole('toolbar', { name: 'Formatting' });
    await bar.getByRole('button', { name: /^Comment/ }).click();
    const card = page.getByRole('dialog', { name: 'Comment', exact: true });
    await expect(card.locator('.comment-quote')).toHaveText('ferryman');
    await card.getByRole('textbox', { name: 'Comment' }).fill('Name him here?');
    await card.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(card).toHaveCount(0);
    const mark = page.locator('.comment-mark');
    await expect(mark).toHaveAccessibleName('1 comment on this block. Open');

    // The mark opens the thread; a reply joins it.
    await mark.click();
    await expect(card).toContainText('Name him here?');
    await card.getByRole('textbox', { name: 'Reply' }).fill('Yes, in the first line.');
    await card.getByRole('button', { name: 'Reply', exact: true }).click();
    // The card stays open, with the reply in it.
    await expect(card.locator('.comment-message')).toHaveCount(2);
    await expect(card).toContainText('Yes, in the first line.');
    await expect(mark).toHaveAccessibleName('1 comment on this block. Open');

    // One's own message is changed from its ⋯.
    await card.getByRole('button', { name: 'Your message: more' }).last().click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await card.getByRole('textbox', { name: 'Your comment' }).fill('Yes, in the opening line.');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card).toContainText('Yes, in the opening line.');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    // Resolved, it leaves the margin; Comments in ⋯ still lists it, and Reopen brings it back.
    await mark.click();
    await card.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(mark).toHaveCount(0);
    await more(page, 'Comments…');
    const list = page.getByRole('dialog', { name: 'Comments' });
    await expect(list).toContainText('“ferryman”');
    await expect(list.getByRole('heading', { name: 'Resolved' })).toBeVisible();
    await expect(list).toContainText('2 messages');
    await list.getByRole('button', { name: /ferryman/ }).click();
    const resolved = page.getByRole('dialog', { name: 'Comment, resolved' });
    await resolved.getByRole('button', { name: 'Reopen', exact: true }).click();
    await expect(mark).toHaveAccessibleName('1 comment on this block. Open');

    // The block menu comments on the whole block, and Ctrl+Alt+M on the words selected.
    await page.getByRole('button', { name: 'Block options' }).first().click();
    await page.getByRole('menuitem', { name: /^Comment/ }).click();
    await expect(card.locator('.comment-quote')).toHaveCount(0);
    await card.getByRole('textbox', { name: 'Comment' }).fill('The whole line is slow.');
    await card.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(mark).toHaveAccessibleName('2 comments on this block. Open');
    await expect(mark).toHaveText('2');
    await select(26, 31);
    await page.keyboard.press('Control+Alt+KeyM');
    await expect(card.locator('.comment-quote')).toHaveText('water');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    // A comment on the whole part has no mark, and Comments lists it with the others.
    await more(page, 'Comment on this part');
    await expect(card).toContainText('On the whole part');
    await card.getByRole('textbox', { name: 'Comment' }).fill('Too short for a chapter?');
    await card.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(card).toHaveCount(0);
    await more(page, 'Comments…');
    await expect(list.locator('.comments-thread')).toHaveCount(3);
    await list.getByRole('button', { name: 'Close' }).click();

    // Two threads on one block: the mark offers each.
    await mark.click();
    await expect(page.getByRole('menuitem')).toHaveCount(2);
    await page.getByRole('menuitem', { name: 'The whole line is slow.' }).click();
    await expect(card).toContainText('The whole line is slow.');
    expect((await new AxeBuilder({ page }).include('.comment-card').analyze()).violations).toEqual(
      [],
    );
    await page.keyboard.press('Escape');

    // On a phone the card is a sheet at the bottom.
    await page.setViewportSize({ width: 430, height: 900 });
    await mark.click();
    await page.getByRole('menuitem', { name: 'The whole line is slow.' }).click();
    const sheet = await card.boundingBox();
    expect(Math.round((sheet?.y ?? 0) + (sheet?.height ?? 0))).toBe(900);
    expect(sheet?.width).toBe(430);
    await page.keyboard.press('Escape');

    // Read shows none of them.
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('article')).toContainText('The ferryman waits by the water.');
    await expect(page.locator('.comment-mark')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a cross-reference names a part by its number: offered after [[#, linked from the palette, ?? where the work has no such part (ADR 0568)', async ({
  browser,
}) => {
  test.setTimeout(180000);
  const { page, context, tenant, api } = await world(browser);
  try {
    const text = await bookWith(page, tenant.id, ['The ford', 'The return']);
    // The book's Chapters numbered, as a work made on Home is.
    const here = await ok(
      api.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: {
          path: {
            tenant_id: tenant.id,
            id: new URL(page.url()).searchParams.get('entry') as string,
          },
        },
      }),
    );
    const edition = here.parent_id as string;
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
    await page.reload();
    await expect(text).toHaveValue('The return words here.', { timeout: 20000 });
    // After [[#, the parts of the work, by number and title; the chosen one is written by its id.
    await text.fill('See Chapter ');
    await text.press('End');
    await text.pressSequentially('[[#ford');
    await expect(page.getByRole('listbox', { name: 'Names' })).toBeVisible();
    await page.getByRole('option', { name: '1 · The ford' }).click();
    await expect(text).toHaveValue(/^See Chapter \[\[#[0-9a-f-]{36}\]\]$/);
    const ford = /#([0-9a-f-]{36})/.exec(await text.inputValue())?.[1] as string;
    // "Link to a part…" links the words selected, from the palette.
    await text.fill(`See Chapter [[#${ford}]], or go back by the crossing.`);
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    await text.evaluate((area: HTMLTextAreaElement) => {
      const at = area.value.indexOf('the crossing');
      area.focus();
      area.setSelectionRange(at, at + 'the crossing'.length);
    });
    // In the text, Ctrl+K is the editor's own link; the palette's is the page's.
    await page.locator('[data-page-title]').click();
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('dialog').getByRole('combobox').fill('Link to a part');
    await page
      .getByRole('dialog')
      .getByRole('option', { name: /Link to a part/ })
      .click();
    const linker = page.getByRole('dialog', { name: 'Link “the crossing” to a part' });
    await linker.getByRole('button', { name: '1 · The ford' }).click();
    await expect(linker).toBeHidden();
    await expect(text).toHaveValue(
      `See Chapter [[#${ford}]], or go back by [[#${ford}|the crossing]].`,
    );

    // One the work doesn't have reads ?? as print shows it.
    const gone = randomUUID();
    await text.fill(
      `See Chapter [[#${ford}]], or go back by [[#${ford}|the crossing]]. Not [[#${gone}]].`,
    );
    await expect(page.getByRole('status', { name: 'Save status' })).toHaveText('Saved');
    // Formatted while typing, out of the paragraph being written, it reads as the number the work
    // prints; one the work doesn't have is marked, and says so.
    await more(page, 'Show the source');
    await page.locator('[data-page-title]').click();
    const work = page.locator('.ls-semilive');
    const live = work.locator('a.ls-part', { hasText: /^1$/ });
    await expect(live).toBeVisible();
    await expect(live).toHaveAttribute('title', '1 The ford');
    const missing = work.locator('a.ls-part[href="#part-missing"]');
    await expect(missing).toHaveText('??');
    await expect(missing).toHaveAttribute('title', 'This part isn’t in this work');

    // A number follows the outline: with the ford moved down, it is 2.
    await rowMenu(page, 'The ford', 'Move down');
    await expect(work.locator('a.ls-part', { hasText: /^2$/ })).toBeVisible({ timeout: 20000 });
    await rowMenu(page, 'The ford', 'Move up');
    await expect(live).toBeVisible({ timeout: 20000 });

    // Read: the number, linked, and ?? unmarked; the link opens the part, in Read.
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    const read = page.locator('.work-body article.ls-content');
    await expect(read).toContainText('See Chapter 1, or go back by the crossing. Not ??.');
    await expect(read.locator('a.ls-part')).toHaveCount(2);
    expect((await new AxeBuilder({ page }).exclude('.shell-bottom').analyze()).violations).toEqual(
      [],
    );
    await read.getByRole('link', { name: '1', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`entry=${ford}`));
    await expect(page.locator('.work-body article.ls-content')).toContainText(
      'The ford words here.',
    );
  } finally {
    await context.close();
  }
});
