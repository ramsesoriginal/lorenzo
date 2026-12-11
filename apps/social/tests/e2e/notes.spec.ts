import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { ok } from './support/api.ts';
import { signedIn, world } from './support/world.ts';

/**
 * What axe finds on the page, apart from one known thing outside this app: the "1." toolbar button
 * of packages/lorenzoscript-editor is named "Numbered list", which does not contain its visible text.
 */
async function violations(page: Page) {
  return (await new AxeBuilder({ page }).analyze()).violations.filter(
    (v) =>
      !(
        v.id === 'label-content-name-mismatch' &&
        v.nodes.every((n) => n.target.join(' ').includes('Numbered list'))
      ),
  );
}

test('a GM writes a note with a picture on a relationship, opens it to the library and changes it', async ({
  browser,
}) => {
  const w = await world();
  const a = await w.person('Mara Quill');
  const b = await w.person('Wren Ashdown');
  const tie = await w.tie('Mara is the parent of Wren', a.id, b.id, true);
  const page = await signedIn(browser, w.subject);
  await page.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = page.getByRole('region', { name: 'Notes' });
  await expect(notes.getByText('No notes are available to you here.')).toBeVisible();

  const png = await page.screenshot();
  await notes.getByRole('button', { name: 'Add note' }).click();
  const form = notes.locator('form');
  await form.getByLabel('Note title').fill('How the tie was sworn');
  await form.getByLabel('Note', { exact: true }).fill('It was sworn at **dawn**.');
  await form
    .locator('input[type=file]')
    .setInputFiles({ name: 'oath.png', mimeType: 'image/png', buffer: png });
  await form.getByRole('button', { name: 'Save note' }).click();

  const note = notes.getByRole('article').filter({ hasText: 'How the tie was sworn' });
  await expect(note.locator('strong', { hasText: 'dawn' })).toBeVisible();
  await expect(note.locator('img')).toBeVisible();
  await expect(note.getByText('Restricted')).toBeVisible();

  // The note's own audience: opened to the library.
  await note.getByText('Who can read this').click();
  await note.getByLabel('Everyone with access to the library').check();
  await note.getByRole('button', { name: 'Save audience' }).click();
  await expect(note.getByText('Everyone in this library')).toBeVisible();

  // Changed in place, keeping its audience.
  await note.getByRole('button', { name: 'Edit note' }).click();
  await notes.getByLabel('Note', { exact: true }).fill('It was sworn at **dusk**.');
  await notes.getByRole('button', { name: 'Save note' }).click();
  await expect(notes.locator('strong', { hasText: 'dusk' })).toBeVisible();
  await expect(notes.getByText('Everyone in this library')).toBeVisible();
  await page.reload();
  await expect(notes.locator('strong', { hasText: 'dusk' })).toBeVisible();
});

test('a GM writes a note on a web, and a player reads the shared one and changes nothing', async ({
  browser,
}) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const web = await ok(
    w.gm.POST('/tenants/{tenant_id}/social-webs', {
      params: { path: w.path },
      body: { name: 'The court', is_public: true, layout: 'circle', layout_seed: 1 },
    }),
  );
  await w.tie('Open friendship', a.id, (await w.entry('Wren Ashdown')).id, true);
  const gm = await signedIn(browser, w.subject);
  await gm.goto(`/web/?tenant=${w.tenant.id}&id=${web.id}`);
  await gm.getByRole('button', { name: 'Notes', exact: true }).click();
  const notes = gm.getByRole('region', { name: 'Notes' });
  await notes.getByRole('button', { name: 'Add note' }).click();
  await notes.getByLabel('Note title').fill('Who sits where');
  await notes.getByLabel('Note', { exact: true }).fill('The queen sits *last*.');
  await notes.getByRole('button', { name: 'Save note' }).click();
  const note = notes.getByRole('article').filter({ hasText: 'Who sits where' });
  await expect(note.locator('em', { hasText: 'last' })).toBeVisible();
  await note.getByText('Who can read this').click();
  await note.getByLabel('Everyone with access to the library').check();
  await note.getByRole('button', { name: 'Save audience' }).click();
  await expect(note.getByText('Everyone in this library')).toBeVisible();

  const player = await signedIn(browser, w.playerSubject);
  await player.goto(`/web/?tenant=${w.tenant.id}&id=${web.id}`);
  await player.getByRole('button', { name: 'Notes', exact: true }).click();
  const seen = player.getByRole('region', { name: 'Notes' });
  await expect(seen.locator('em', { hasText: 'last' })).toBeVisible();
  await expect(seen.getByRole('button', { name: 'Edit note' })).toHaveCount(0);
});

test('a restricted note is not shown to a player', async ({ browser }) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const b = await w.entry('Wren Ashdown');
  const tie = await w.tie('Open friendship', a.id, b.id, true);
  const gm = await signedIn(browser, w.subject);
  await gm.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = gm.getByRole('region', { name: 'Notes' });
  await notes.getByRole('button', { name: 'Add note' }).click();
  await notes.getByLabel('Note title').fill('For the GM only');
  await notes.getByLabel('Note', { exact: true }).fill('A secret.');
  await notes.getByRole('button', { name: 'Save note' }).click();
  await expect(notes.getByText('A secret.')).toBeVisible();

  const player = await signedIn(browser, w.playerSubject);
  await player.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const seen = player.getByRole('region', { name: 'Notes' });
  await expect(seen.getByText('No notes are available to you here.')).toBeVisible();
  await expect(player.getByText('A secret.')).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`a relationship with a note and its form has no axe violations in ${theme}`, async ({
    browser,
  }) => {
    const w = await world();
    const a = await w.entry('Mara Quill');
    const b = await w.entry('Wren Ashdown');
    const tie = await w.tie('Open friendship', a.id, b.id, true);
    const page = await signedIn(browser, w.subject, theme);
    await page.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
    const notes = page.getByRole('region', { name: 'Notes' });
    await notes.getByRole('button', { name: 'Add note' }).click();
    await notes.getByLabel('Note title').fill('A note');
    await notes.getByLabel('Note', { exact: true }).fill('Some words.');
    await notes.getByRole('button', { name: 'Save note' }).click();
    await expect(notes.getByText('Some words.')).toBeVisible();
    await notes.getByText('Who can read this').click();
    await expect(notes.getByLabel('Everyone with access to the library')).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await notes.getByRole('button', { name: 'Edit note' }).click();
    await expect(notes.getByRole('button', { name: 'Save note' })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
}

test('on a phone the notes fit the width', async ({ browser }) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const b = await w.entry('Wren Ashdown');
  const tie = await w.tie('Open friendship', a.id, b.id, true);
  const page = await signedIn(browser, w.subject);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = page.getByRole('region', { name: 'Notes' });
  await notes.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.getByLabel('Note title')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a note has a collapsed kind section after its text; a kind saves and an untouched one sends none', async ({
  browser,
}) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const b = await w.entry('Wren Ashdown');
  const tie = await w.tie('Open friendship', a.id, b.id, true);
  const page = await signedIn(browser, w.subject);
  await page.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = page.getByRole('region', { name: 'Notes' });
  await notes.getByRole('button', { name: 'Add note' }).click();
  const form = notes.locator('form');
  const section = form.locator('details.epistemic-section');
  await expect(section).toHaveCount(1);
  await expect(section).not.toHaveAttribute('open', '');
  // After the text field, before the buttons.
  expect(
    await form.evaluate((f) => {
      const text = f.querySelector('textarea') as Element;
      const details = f.querySelector('details.epistemic-section') as Element;
      return Boolean(text.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING);
    }),
  ).toBe(true);

  // Untouched: no epistemic_kind in the request.
  const bodies: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' || r.method() === 'PATCH')
      if (r.url().includes('/information')) bodies.push(r.postData() ?? '');
  });
  await form.getByLabel('Note title').fill('Plain');
  await form.getByLabel('Note', { exact: true }).fill('Plain words.');
  await form.getByRole('button', { name: 'Save note' }).click();
  await expect(notes.getByText('Plain words.')).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  for (const body of bodies) expect(body).not.toContain('epistemic_kind');

  // Set a kind on edit; it shows again on reopen.
  const note = notes.getByRole('article').filter({ hasText: 'Plain' });
  await note.getByRole('button', { name: 'Edit note' }).click();
  await notes.getByText('Kind and certainty').click();
  await notes.getByLabel('Kind', { exact: true }).fill('rumour');
  await notes.getByRole('button', { name: 'Save note' }).click();
  await expect(notes.getByRole('button', { name: 'Edit note' })).toBeVisible();
  expect(bodies.some((body) => body.includes('"epistemic_kind":"rumour"'))).toBe(true);
  await page.reload();
  await notes.getByRole('button', { name: 'Edit note' }).click();
  await notes.getByText('Kind and certainty').click();
  await expect(notes.getByLabel('Kind', { exact: true })).toHaveValue('rumour');
  expect(await violations(page)).toEqual([]);
});

test('a player sets how sure their character is of a GM note where they read it, and only for a note it knows', async ({
  browser,
}) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const b = await w.entry('Wren Ashdown');
  const tie = await w.tie('Open friendship', a.id, b.id, true);
  const pia = await w.being('Pia');
  const note = (title: string, content: string) =>
    ok(
      w.gm.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { ...w.path, entity_id: tie.id } },
        body: {
          title,
          type: 'note',
          locale: 'en-US',
          content,
          is_public: true,
          epistemic_kind: 'rumour',
        },
      }),
    );
  const known = await note('The hidden heir', 'Wren is the heir.');
  await note('The old debt', 'Mara owes the guild.');
  await ok(
    w.gm.PUT('/tenants/{tenant_id}/information/{information_id}/knowers/{knower_entity_id}', {
      params: {
        path: { ...w.path, information_id: known.id, knower_entity_id: pia.entity_id },
      },
    }),
  );

  const player = await signedIn(browser, w.playerSubject);
  await player.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = player.getByRole('region', { name: 'Notes' });
  const heir = notes.getByRole('article').filter({ hasText: 'The hidden heir' });
  await expect(heir.getByRole('button', { name: 'Edit note' })).toHaveCount(0);
  const section = heir.locator('details.epistemic-section');
  await expect(section).not.toHaveAttribute('open', '');
  await section.getByText('Kind and certainty').click();
  await expect(section.getByText('Kind: rumour')).toBeVisible();
  const sure = section.getByLabel('How sure Pia is', { exact: false });
  await expect(sure).toBeVisible();
  expect(await violations(player)).toEqual([]);
  await sure.fill('70');
  await section.getByRole('button', { name: 'Save how sure' }).click();
  await expect(section.getByText('Saved.')).toBeVisible();

  // A note Pia does not know shows its kind, and no confidence.
  const debt = notes.getByRole('article').filter({ hasText: 'The old debt' });
  await debt.getByText('Kind and certainty').click();
  await expect(debt.getByText('Kind: rumour')).toBeVisible();
  await expect(debt.getByText(/How sure/)).toHaveCount(0);

  await player.reload();
  await heir.getByText('Kind and certainty').click();
  await expect(heir.getByLabel('How sure Pia is', { exact: false })).toHaveValue('70');
});

test('a GM records a verdict on a note from its edit form, and it shows where the note is read', async ({
  browser,
}) => {
  const w = await world();
  const a = await w.entry('Mara Quill');
  const b = await w.entry('Wren Ashdown');
  const tie = await w.tie('Open friendship', a.id, b.id, true);
  const note = (title: string, content: string) =>
    ok(
      w.gm.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { ...w.path, entity_id: tie.id } },
        body: {
          title,
          type: 'note',
          locale: 'en-US',
          content,
          is_public: false,
          epistemic_kind: 'rumour',
        },
      }),
    );
  await note('The hidden heir', 'Wren is the heir.');
  await note('The birth record', 'Wren was born a commoner.');

  const page = await signedIn(browser, w.subject);
  await page.goto(`/relationship/?tenant=${w.tenant.id}&id=${tie.id}`);
  const notes = page.getByRole('region', { name: 'Notes' });
  const heir = notes.getByRole('article').filter({ hasText: 'The hidden heir' });
  await heir.getByRole('button', { name: 'Edit note' }).click();
  const form = notes.locator('form');
  await form.locator('details.epistemic-section > summary').click();
  await form.getByLabel('Verdict', { exact: true }).selectOption({ label: 'Refutes' });
  await form.getByLabel('Evidence note').selectOption({ label: 'The birth record' });
  await form.getByRole('button', { name: 'Add verdict' }).click();
  await expect(form.getByText('Verdict saved.')).toBeVisible();
  await expect(form.getByText('Outcome: Refuted')).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();

  const read = notes
    .getByRole('article')
    .filter({ hasText: 'The hidden heir' })
    .locator('details.epistemic-section');
  await read.locator('summary').click();
  await expect(read.getByText('Outcome: Refuted')).toBeVisible();
  await expect(read.getByText(/Refutes — judged by «The birth record»/)).toBeVisible();
  await expect(read.getByRole('button', { name: 'Add verdict' })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
});
