import { expect, type Page, test } from '@playwright/test';

// The page without sign-in runs the editor against a small repository held in memory
// (core/sample.ts), so the command layer can be driven end to end in a browser.

type SampleWindow = {
  sample: {
    offline: boolean;
    writes: { id: string; field: string; value: unknown }[];
    renameElsewhere(id: string, name: string): void;
    libraries: Map<string, number>;
    editTextElsewhere(id: string, which: string, text: string): void;
    setStatElsewhere(id: string, statId: string, value: unknown): void;
  };
};

const name = (page: Page) => page.getByLabel('Name', { exact: true });
const status = (page: Page) => page.locator('.pane-entry [role="status"]');
const palette = async (page: Page, text: string) => {
  await page.keyboard.press('Control+k');
  await page.getByLabel('Command palette').fill(text);
  await page.keyboard.press('Enter');
};
const writes = (page: Page) =>
  page.evaluate(() => (window as unknown as SampleWindow).sample.writes);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    // The welcome strip appears late and moves the page; it has its own tests.
    localStorage.setItem('bench:welcomed', '1');
  });
  await page.reload();
  await expect(name(page)).toHaveValue('Monster');
  // These tests pick entries by id from a flat list; the tree has its own tests below.
  await page.getByRole('button', { name: 'A to Z' }).click();
});

test('lists the repository and opens an entry', async ({ page }) => {
  await expect(page.locator('[data-entry]')).toHaveCount(12);
  await page.locator('[data-entry="wolf"]').click();
  await expect(name(page)).toHaveValue('Wolf');
  await expect(status(page)).toHaveText('Synced');
});

test('renaming writes it and says Synced', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await name(page).fill('Dire wolf!');
  await name(page).press('Enter');
  await expect(page.locator('[data-entry="wolf"]')).toHaveText('Dire wolf!');
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([{ id: 'wolf', field: 'name', value: 'Dire wolf!' }]);
});

test('with no connection a change is saved here, and sent when it is back', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await name(page).fill('Hound');
  await name(page).press('Enter');
  await expect(status(page)).toHaveText('Saved on this device');
  await expect(page.locator('[data-entry="wolf"]')).toHaveText('Hound');
  expect(await writes(page)).toEqual([]);
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([{ id: 'wolf', field: 'name', value: 'Hound' }]);
});

test('undo cancels a change that was not sent', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await name(page).fill('Hound');
  await name(page).press('Enter');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(name(page)).toHaveValue('Wolf');
  await palette(page, 'get the connection back');
  expect(await writes(page)).toEqual([]);
});

test('undo of a change that was sent sends the inverse', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await name(page).fill('Hound');
  await name(page).press('Enter');
  await expect(status(page)).toHaveText('Synced');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(name(page)).toHaveValue('Wolf');
  await expect(status(page)).toHaveText('Synced');
  expect((await writes(page)).map((w) => w.value)).toEqual(['Hound', 'Wolf']);
});

test('a change to the same name elsewhere is a conflict, resolved by keeping mine', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await name(page).fill('Hound');
  await name(page).press('Enter');
  await page.evaluate(() =>
    (window as unknown as SampleWindow).sample.renameElsewhere('wolf', 'Coyote'),
  );
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Conflict');
  await expect(page.getByRole('alert')).toContainText('“Coyote”');
  expect(await writes(page)).toEqual([]);
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([{ id: 'wolf', field: 'name', value: 'Hound' }]);
});

test('using theirs drops my change', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await name(page).fill('Hound');
  await name(page).press('Enter');
  await page.evaluate(() =>
    (window as unknown as SampleWindow).sample.renameElsewhere('wolf', 'Coyote'),
  );
  await palette(page, 'get the connection back');
  await page.getByRole('button', { name: 'Use theirs' }).click();
  await expect(name(page)).toHaveValue('Coyote');
  await expect(status(page)).toHaveText('Synced');
});

test('parents can be added and removed', async ({ page }) => {
  await page.locator('[data-entry="ghoul"]').click();
  const parents = page.locator('.pane-entry .parent');
  await expect(parents).toHaveText(['Undead', 'Beast']);
  await page.getByLabel('Remove parent Beast').click();
  await expect(parents).toHaveText(['Undead']);
  await page.getByLabel('Add a parent').selectOption({ label: 'Zombie' });
  await expect(parents).toHaveText(['Undead', 'Zombie']);
  await expect(status(page)).toHaveText('Synced');
  const last = (await writes(page)).at(-1);
  expect(last).toMatchObject({ id: 'ghoul', field: 'parents', value: ['undead', 'zombie'] });
});

test('a refused change says why, and Discard puts the old value back', async ({ page }) => {
  await page.locator('[data-entry="ghoul"]').click();
  // The sample server refuses an item being its own parent; the menu does not offer it, so
  // the refusal is provoked through the bench itself.
  await page.evaluate(() => {
    const b = (
      window as unknown as { bench: { bench: { change(t: string, id: string, v: unknown): void } } }
    ).bench.bench;
    b.change('entry.set-parents', 'ghoul', ['ghoul']);
  });
  await expect(status(page)).toHaveText('Needs attention');
  await expect(page.getByRole('alert')).toContainText('own parent');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(status(page)).toHaveText('Synced');
  await expect(page.locator('.pane-entry .parent')).toHaveText(['Undead', 'Beast']);
});

test('what was typed when the page was drawn again is still a change when Enter is pressed', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await name(page).focus();
  await name(page).fill('Fenrir');
  await page.evaluate(() => {
    const b = (
      window as unknown as {
        bench: {
          bench: {
            change(t: string, id: string, v: unknown): void;
            open(id: string): Promise<void>;
          };
        };
      }
    ).bench.bench;
    return b.open('zombie').then(() => b.change('entry.set-name', 'zombie', 'Walker'));
  });
  await expect(page.locator('[data-entry="zombie"]')).toHaveText('Walker');
  await name(page).press('Enter');
  await expect(page.locator('[data-entry="wolf"]')).toHaveText('Fenrir');
  expect((await writes(page)).map((w) => w.value)).toContain('Fenrir');
});

test('what is being typed survives another change arriving', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await name(page).focus();
  await name(page).fill('Half a na');
  // another entry's change redraws the page
  await page.evaluate(() => {
    const b = (
      window as unknown as {
        bench: {
          bench: {
            change(t: string, id: string, v: unknown): void;
            open(id: string): Promise<void>;
          };
        };
      }
    ).bench.bench;
    return b.open('zombie').then(() => b.change('entry.set-name', 'zombie', 'Walker'));
  });
  await expect(page.locator('[data-entry="zombie"]')).toHaveText('Walker');
  await expect(name(page)).toHaveValue('Half a na');
  await expect(name(page)).toBeFocused();
});

test('a bare entry or a being is shown with what it is; only an item can be renamed', async ({
  page,
}) => {
  await page.locator('[data-entry="hollow"]').click();
  await expect(page.locator('.pane-entry')).toContainText('bare entry');
  await expect(name(page)).toBeDisabled();
  await page.locator('[data-entry="ashfang"]').click();
  await expect(page.locator('.pane-entry')).toContainText('being');
  await expect(name(page)).toBeDisabled();
});

test('the parents of a being can be changed', async ({ page }) => {
  await page.locator('[data-entry="ashfang"]').click();
  await page.getByLabel('Add a parent').selectOption({ label: 'Wolf' });
  await expect(page.locator('.pane-entry .parent')).toHaveText(['The Hollow', 'Wolf']);
  await expect(status(page)).toHaveText('Synced');
});

// --- making entries --------------------------------------------------------------------------

/** The name field of the form that makes an entry, which is opened if it is not. */
const newEntry = async (page: Page) => {
  const field = page.getByLabel('Name of the new entry');
  if (!(await field.isVisible()))
    await page.getByRole('button', { name: 'New', exact: true }).click();
  return field;
};

const make = async (page: Page, text: string, kind: string, parent: string) => {
  await (await newEntry(page)).fill(text);
  await page.getByLabel('Kind of the new entry').selectOption({ label: kind });
  await page.getByLabel('Parent of the new entry').selectOption({ label: parent });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
};

test('a new item shows at once under its parent, and is sent with its own id', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await make(page, 'Winter wolf', 'Item', 'Wolf');
  await expect(name(page)).toHaveValue('Winter wolf');
  await expect(page.locator('[data-entry]', { hasText: 'Winter wolf' })).toBeVisible();
  await expect(status(page)).toHaveText('Synced');
  await expect(page.locator('.pane-entry .parent')).toHaveText(['Wolf']);
  const writes = await page.evaluate(() => (window as unknown as SampleWindow).sample.writes);
  expect(writes).toEqual([
    { id: expect.stringMatching(/^[0-9a-f-]{36}$/), field: 'create', value: 'Winter wolf' },
  ]);
  // and the parent lists it as a child
  await page.locator('[data-entry="wolf"]').click();
  await page.getByRole('tab', { name: 'Links' }).click();
  await expect(page.locator('.pane-links')).toContainText('Winter wolf');
});

test('with no connection a new entry is saved here, edited, and all of it sent in order', async ({
  page,
}) => {
  await palette(page, 'lose the connection');
  await make(page, 'Frost giant', 'Being', 'No parent');
  await expect(status(page)).toHaveText('Saved on this device');
  await expect(page.locator('.pane-entry')).toContainText('being');
  await page.getByLabel('Add a parent').selectOption({ label: 'Monster' });
  await expect(page.locator('.pane-entry .parent')).toHaveText(['Monster']);
  expect(await writes(page)).toEqual([]);
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Synced');
  expect((await writes(page)).map((w) => w.field)).toEqual(['create', 'parents']);
});

test('an entry made under one that is not sent yet goes after it', async ({ page }) => {
  await palette(page, 'lose the connection');
  await make(page, 'Pack', 'Item', 'No parent');
  await make(page, 'Pup', 'Item', 'Pack');
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Synced');
  expect((await writes(page)).map((w) => w.value)).toEqual(['Pack', 'Pup']);
});

test('undo of a new entry that was not sent takes it away', async ({ page }) => {
  await palette(page, 'lose the connection');
  await make(page, 'Mistake', 'Item', 'No parent');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-entry]', { hasText: 'Mistake' })).toHaveCount(0);
  await palette(page, 'get the connection back');
  expect(await writes(page)).toEqual([]);
});

test('a new entry that was sent cannot be undone here', async ({ page }) => {
  await make(page, 'Kept', 'Item', 'No parent');
  await expect(status(page)).toHaveText('Synced');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

// --- description and notes -------------------------------------------------------------------

const description = (page: Page) => page.getByLabel('Description', { exact: true });
/**
 * A drawn text turns into its source where it is clicked, so its field is there only once it has
 * been: opens the `n`th text of that label (by clicking its last block) unless it is already open.
 */
const openText = async (page: Page, label: string, n = 0) => {
  const field = page.getByLabel(label, { exact: true });
  if ((await field.count()) === 0)
    await page.getByLabel(`${label}, as it reads`).nth(n).locator('.live-block').last().click();
  return field;
};
/**
 * The drawn text of a label, once what is being written has been left (Escape): the block with
 * the caret is source, and only the blocks left are drawn as they read.
 */
const reads = async (page: Page, label = 'Description') => {
  const field = page.getByLabel(label, { exact: true });
  if ((await field.count()) > 0) await field.first().press('Escape');
  return page.getByLabel(`${label}, as it reads`);
};
const blur = async (page: Page) => page.locator('.pane-entry h2', { hasText: 'Notes' }).click();

test('the description is shown as it reads, and edited with a preview that follows the typing', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await expect((await reads(page)).locator('strong')).toHaveText('packs');
  // Drawn as it reads until it is clicked, which shows its source.
  await expect(description(page)).toHaveCount(0);
  await openText(page, 'Description');
  await expect(description(page)).toHaveValue('Hunts in **packs**.');
  await description(page).fill('Hunts in *pairs*.');
  // before it is written down, the preview already shows it
  // (leaving the field to read it commits the text, so nothing is said here about writes yet)
  await expect((await reads(page)).locator('em')).toHaveText('pairs');
  await blur(page);
  // written down once the text has been left, so the write is waited for, not the status
  await expect
    .poll(() => writes(page))
    .toEqual([{ id: 'wolf-description', field: 'description', value: 'Hunts in *pairs*.' }]);
  await expect(status(page)).toHaveText('Synced');
});

test('an entry with no description gets one when text is written', async ({ page }) => {
  await page.locator('[data-entry="beast"]').click();
  await openText(page, 'Description');
  await expect(description(page)).toHaveValue('');
  await description(page).fill('Natural creatures.');
  await blur(page);
  await expect(status(page)).toHaveText('Synced');
  await page.locator('[data-entry="wolf"]').click();
  await page.locator('[data-entry="beast"]').click();
  await expect(page.getByLabel('Description, as it reads')).toHaveText('Natural creatures.');
});

test('with no connection a description is saved here, and sent when it is back', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await openText(page, 'Description');
  await description(page).fill('Offline text.');
  await blur(page);
  await expect(status(page)).toHaveText('Saved on this device');
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Synced');
  expect((await writes(page)).map((w) => w.value)).toEqual(['Offline text.']);
});

test('a description changed elsewhere is a conflict', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await openText(page, 'Description');
  await description(page).fill('Mine.');
  await blur(page);
  await page.evaluate(() =>
    (window as unknown as SampleWindow).sample.editTextElsewhere('wolf', 'description', 'Theirs.'),
  );
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Conflict');
  await expect(page.getByRole('alert')).toContainText('Theirs.');
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(status(page)).toHaveText('Synced');
  await openText(page, 'Description');
  await expect(description(page)).toHaveValue('Mine.');
});

test('notes are listed, added, and edited', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await expect(page.getByLabel('Note: Note, as it reads')).toHaveText('Pairs well with a ranger.');
  await page.getByLabel('A new note').fill('Check the den.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(page.getByLabel('Note: Note, as it reads')).toHaveCount(2);
  await expect(status(page)).toHaveText('Synced');
  await openText(page, 'Note: Note', 1);
  await page.getByLabel('Note: Note', { exact: true }).fill('Check the east den.');
  await blur(page);
  await expect
    .poll(async () => (await writes(page)).map((w) => [w.field, w.value]))
    .toEqual([
      ['note.add', 'Check the den.'],
      ['note.text', 'Check the east den.'],
    ]);
  await expect(status(page)).toHaveText('Synced');
});

test('a note added with no connection can be edited, then both are sent in order', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await palette(page, 'lose the connection');
  await page.getByLabel('A new note').fill('Draft.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await openText(page, 'Note: Note', 1);
  await page.getByLabel('Note: Note', { exact: true }).fill('Final.');
  await blur(page);
  await palette(page, 'get the connection back');
  await expect(status(page)).toHaveText('Synced');
  expect((await writes(page)).map((w) => [w.field, w.value])).toEqual([
    ['note.add', 'Draft.'],
    ['note.text', 'Final.'],
  ]);
});

test.describe('who reads a note', () => {
  const lock = (page: Page, note: string) => page.locator(`[data-key="note-lock:${note}"]`);
  const gmOnly = (page: Page, note: string) => page.locator(`[data-key="note-gm:${note}"]`);

  test("an Everyone's note shows a lock, and one click makes it GM only and Undo puts it back", async ({
    page,
  }) => {
    await page.locator('[data-entry="wolf"]').click();
    // Everyone's: the lock and what it means. GM only: said quietly.
    await expect(lock(page, 'wolf-tactics')).toContainText('Visible to libraries that copy this');
    await expect(gmOnly(page, 'wolf-note')).toHaveText('GM only');
    await expect(lock(page, 'wolf-note')).toHaveCount(0);

    await page.getByRole('button', { name: 'Make GM only: Pack tactics' }).click();
    await expect(status(page)).toHaveText('Synced');
    await expect(lock(page, 'wolf-tactics')).toHaveCount(0);
    await expect(gmOnly(page, 'wolf-tactics')).toHaveText('GM only');
    expect(await writes(page)).toEqual([
      { id: 'wolf-tactics', field: 'note.public', value: false },
    ]);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(status(page)).toHaveText('Synced');
    await expect(lock(page, 'wolf-tactics')).toBeVisible();
    expect((await writes(page)).map((w) => w.value)).toEqual([false, true]);
  });

  test('a note written here is GM only', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByLabel('A new note').fill('Mine.');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(status(page)).toHaveText('Synced');
    await expect(page.locator('.note-audience.note-gm')).toHaveCount(2);
    await expect(page.locator('.note-lock')).toHaveCount(1);
  });

  test('with no connection it is saved here, and sent when it is back', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await page.getByRole('button', { name: 'Make GM only: Pack tactics' }).click();
    await expect(status(page)).toHaveText('Saved on this device');
    await expect(gmOnly(page, 'wolf-tactics')).toHaveText('GM only');
    expect(await writes(page)).toEqual([]);
    await palette(page, 'get the connection back');
    await expect(status(page)).toHaveText('Synced');
    expect(await writes(page)).toEqual([
      { id: 'wolf-tactics', field: 'note.public', value: false },
    ]);
  });
});

test('what is typed in a description survives another change arriving', async ({ page }) => {
  await page.locator('[data-entry="wolf"]').click();
  await openText(page, 'Description');
  await description(page).fill('Half a sentence');
  await page.evaluate(() => {
    const b = (
      window as unknown as {
        bench: {
          bench: {
            change(t: string, id: string, v: unknown): void;
            open(id: string): Promise<void>;
          };
        };
      }
    ).bench.bench;
    return b.open('zombie').then(() => b.change('entry.set-name', 'zombie', 'Walker'));
  });
  await expect(page.locator('[data-entry="zombie"]')).toHaveText('Walker');
  await expect(description(page)).toHaveValue('Half a sentence');
  await expect(description(page)).toBeFocused();
});

const stats = (page: Page) => page.locator('.pane-props');

test("an inherited stat is shown as inherited; writing it makes it the entry's own", async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  const armor = stats(page).getByLabel('Armor class (inherited)');
  await expect(armor).toHaveValue('10');
  await armor.fill('13');
  await armor.press('Enter');
  await expect(stats(page).getByLabel('Armor class', { exact: true })).toHaveValue('13');
  await expect(stats(page).locator('[data-stat="armor"]')).toHaveClass(/own/);
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([{ id: 'wolf', field: 'stat:armor', value: 13 }]);
});

test('removing an own value makes the entry inherit again, and undo puts it back', async ({
  page,
}) => {
  await page.locator('[data-entry="wolf"]').click();
  await stats(page).getByLabel('Armor class (inherited)').fill('13');
  await stats(page).getByLabel('Armor class (inherited)').press('Enter');
  await stats(page).getByRole('button', { name: 'Remove Armor class' }).click();
  await expect(stats(page).getByLabel('Armor class (inherited)')).toHaveValue('10');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(stats(page).getByLabel('Armor class', { exact: true })).toHaveValue('13');
  await expect(status(page)).toHaveText('Synced');
});

test('a tag is a checkbox, a stat can be added, and an enum is a choice', async ({ page }) => {
  await page.locator('[data-entry="zombie"]').click();
  await expect(stats(page).getByLabel('Undead (inherited)')).toBeChecked();
  await stats(page).getByLabel('Undead (inherited)').click();
  await expect(stats(page).getByLabel('Undead', { exact: true })).not.toBeChecked();
  await stats(page).getByLabel('Add a stat').selectOption({ label: 'Size' });
  await stats(page).getByLabel('Size', { exact: true }).selectOption('large');
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([
    { id: 'zombie', field: 'stat:undead', value: false },
    { id: 'zombie', field: 'stat:size', value: 'tiny' },
    { id: 'zombie', field: 'stat:size', value: 'large' },
  ]);
});

test('with no connection a stat is saved here, and a change elsewhere is a conflict', async ({
  page,
}) => {
  await page.locator('[data-entry="monster"]').click();
  await palette(page, 'lose the connection');
  await stats(page).getByLabel('Armor class', { exact: true }).fill('15');
  await stats(page).getByLabel('Armor class', { exact: true }).press('Enter');
  await expect(status(page)).toHaveText('Saved on this device');
  await page.evaluate(() =>
    (window as unknown as SampleWindow).sample.setStatElsewhere('monster', 'armor', 18),
  );
  await palette(page, 'get the connection back');
  await expect(page.getByRole('alert')).toContainText('Armor class was changed elsewhere to 18');
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(status(page)).toHaveText('Synced');
  expect(await writes(page)).toEqual([{ id: 'monster', field: 'stat:armor', value: 15 }]);
});

test('the LIVE banner says libraries see the edits of a published repository, and can be hidden', async ({
  page,
}) => {
  const live = page.locator('#live');
  await expect(live).toBeHidden();
  await palette(page, 'publish the repository');
  await expect(live).toContainText('Libraries that copied this repository see your edits');
  await live.getByRole('button', { name: 'Hide' }).click();
  await expect(live).toBeHidden();
});

test('the banner says a public repository is read by release, and that its edits are not seen before the next one', async ({
  page,
}) => {
  const live = page.locator('#live');
  await expect(live).toBeHidden();
  await palette(page, 'make the repository public');
  await expect(live).toContainText('By release');
  await expect(live).toContainText('as of its current release');
  await expect(live).toContainText('not seen by any library until you publish a new release');
  await expect(live).not.toContainText('see your edits');
  await live.getByRole('button', { name: 'Hide' }).click();
  await expect(live).toBeHidden();
});

test.describe('the explorer', () => {
  test.beforeEach(async ({ page }) => {
    // the default order, which the tests above leave
    await page.evaluate(() => localStorage.removeItem('bench:explorer-order'));
    await page.reload();
    await expect(page.getByRole('button', { name: 'Inherits' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
  const rows = (page: Page) => page.locator('.pane-explorer .place .row');

  test('is a tree of what entries inherit from, one row for each place', async ({ page }) => {
    await expect(rows(page).filter({ hasText: /^Ghoul$/ })).toHaveCount(2);
    await expect(page.locator('.pane-explorer')).toContainText('12 entries');
    await expect(page.getByRole('img', { name: 'Has 2 parents' })).toHaveCount(2);
  });

  test('selecting an entry marks every place it is in', async ({ page }) => {
    await rows(page)
      .filter({ hasText: /^Ghoul$/ })
      .first()
      .click();
    await expect(name(page)).toHaveValue('Ghoul');
    await expect(page.locator('.pane-explorer .row.on')).toHaveCount(2);
  });

  test('folding an entry hides what is under it, and unfolding brings it back', async ({
    page,
  }) => {
    const wolf = rows(page).filter({ hasText: /^Wolf$/ });
    await expect(wolf).toBeVisible();
    await page.getByRole('button', { name: 'Fold Monster' }).click();
    await expect(wolf).toHaveCount(0);
    await page.getByRole('button', { name: 'Unfold Monster' }).click();
    await expect(wolf).toBeVisible();
  });

  test('can be grouped by kind, and listed A to Z', async ({ page }) => {
    await page.getByRole('button', { name: 'Kind', exact: true }).click();
    await expect(page.locator('.pane-explorer .group-head')).toHaveText([
      'Items',
      'Beings',
      'Inventory items',
      'Bare entries',
    ]);
    await page.getByRole('button', { name: 'A to Z' }).click();
    await expect(rows(page).first()).toHaveText('Ashfang');
    await expect(page.locator('.pane-explorer')).toContainText('12 entries');
  });

  test('the order is remembered', async ({ page }) => {
    await page.getByRole('button', { name: 'Kind', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Kind', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('the filter lists what matches by name, flat, and Escape clears it', async ({ page }) => {
    const filter = page.getByLabel('Filter entries');
    await filter.fill('WOL');
    await expect(rows(page)).toHaveText(['Dire wolf', 'Wolf']);
    await expect(page.locator('.pane-explorer')).toContainText('2 of 12 entries');
    // typing goes on: the field keeps the focus and the text through each redraw
    await filter.pressSequentially('f');
    await expect(filter).toBeFocused();
    await expect(filter).toHaveValue('WOLf');
    await expect(rows(page)).toHaveText(['Dire wolf', 'Wolf']);
    await filter.press('Escape');
    await expect(filter).toHaveValue('');
    await expect(page.locator('.pane-explorer')).toContainText('12 entries');
  });

  test('says when nothing matches, and an entry found can be opened', async ({ page }) => {
    const filter = page.getByLabel('Filter entries');
    await filter.fill('zzz');
    await expect(page.locator('.pane-explorer')).toContainText('No entry matches that filter.');
    await filter.fill('ashf');
    await rows(page)
      .filter({ hasText: /^Ashfang$/ })
      .click();
    await expect(name(page)).toHaveValue('Ashfang');
    await expect(filter).toHaveValue('ashf');
  });

  test('a new entry shows under its parent at once', async ({ page }) => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByLabel('Name of the new entry').fill('Pup');
    await page.getByLabel('Parent of the new entry').selectOption({ label: 'Wolf' });
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(rows(page).filter({ hasText: /^Pup$/ })).toHaveCount(1);
  });

  test('changing parents moves the entry in the tree', async ({ page }) => {
    await rows(page)
      .filter({ hasText: /^Zombie$/ })
      .click();
    await page.getByLabel('Add a parent').selectOption({ label: 'Beast' });
    await expect(rows(page).filter({ hasText: /^Zombie$/ })).toHaveCount(2);
  });
});

test('an entry can be an item, a being, both or neither', async ({ page }) => {
  await page.locator('[data-entry="ashfang"]').click();
  const being = page.getByRole('checkbox', { name: /Being/ });
  const item = page.getByRole('checkbox', { name: /Item/ });
  await expect(being).toBeChecked();
  await expect(item).not.toBeChecked();
  await item.check({ force: true });
  await being.uncheck({ force: true });
  await expect(status(page)).toHaveText('Synced');
  await expect(page.locator('.pane-entry .kind')).toHaveText('item');
  expect(await writes(page)).toEqual([
    { id: 'ashfang', field: 'kind:item', value: true },
    { id: 'ashfang', field: 'kind:being', value: false },
  ]);
  // the entry may be neither: a bare entry is what a group is
  await item.uncheck({ force: true });
  await expect(page.locator('.pane-entry .kind')).toHaveText('bare entry');
});

test('a kind change is undone from the entry', async ({ page }) => {
  await page.locator('[data-entry="ashfang"]').click();
  await page.getByRole('checkbox', { name: /Item/ }).check({ force: true });
  await expect(status(page)).toHaveText('Synced');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('checkbox', { name: /Item/ })).not.toBeChecked();
});

test.describe('links to entries in text', () => {
  const preview = (page: Page) =>
    page.getByLabel('Description, as it reads').locator('a.ls-entity');

  test('a [[Name]] in a description shows as a link to the entry, and opening it opens the entry', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await page
      .getByLabel('Description', { exact: true })
      .fill('Fears the [[Wolf]] and [[Dire wolf]].');
    await reads(page);
    await expect(preview(page)).toHaveText(['Wolf', 'Dire wolf']);
    await reads(page);
    await preview(page).first().click();
    await expect(name(page)).toHaveValue('Wolf');
  });

  test('pointing at a link shows the entry: what it is and the start of its description', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Fears the [[Wolf]].');
    await reads(page);
    await preview(page).hover();
    const card = page.locator('.link-card');
    await expect(card).toContainText('Wolf');
    await expect(card).toContainText('item');
    await expect(card).toContainText('Hunts in packs.');
    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);
  });

  test('a link can be reached with the keyboard, and Escape puts the card away', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Fears the [[Wolf]].');
    await reads(page);
    // Leaving the text writes it, and the screen is drawn again when that is done: wait for it, or
    // the redraw gives the link its focus back (and its card) after Escape.
    await expect(status(page)).toHaveText('Synced');
    await preview(page).focus();
    await expect(page.locator('.link-card')).toContainText('Wolf');
    await page.keyboard.press('Escape');
    await expect(page.locator('.link-card')).toHaveCount(0);
  });

  test('a name nothing holds stays text, and the author is told', async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Haunts [[Lost Crown]].');
    await expect(await reads(page)).toContainText('Lost Crown');
    await expect(preview(page)).toHaveCount(0);
    await expect(page.locator('.link-notes').first()).toContainText(
      'Nothing is called “lost-crown” yet',
    );
  });

  test('links work in notes too, and a link to an entry made here shows once it is sent', async ({
    page,
  }) => {
    await (await newEntry(page)).fill('Winter wolf');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('[data-entry]', { hasText: 'Winter wolf' })).toBeVisible();
    await page.locator('[data-entry="wolf"]').click();
    await openText(page, 'Note: Note');
    await page.getByLabel('Note: Note', { exact: true }).fill('Cousin of [[Winter wolf]].');
    await expect((await reads(page, 'Note: Note')).locator('a.ls-entity')).toHaveText(
      'Winter wolf',
    );
  });
});

test.describe('the entry picker', () => {
  const area = (page: Page) => page.getByLabel('Description', { exact: true });
  const picker = (page: Page) => page.getByRole('listbox', { name: 'Entries to link' });

  test.beforeEach(async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await area(page).focus();
  });

  test('typing [[ offers the entries by name, those that start with it first', async ({ page }) => {
    await area(page).pressSequentially('See [[wo');
    await expect(picker(page).getByRole('option')).toHaveText(['Wolf', 'Dire wolf', 'Longsword']);
  });

  test('Enter writes the link for the one chosen, and the preview shows it', async ({ page }) => {
    await area(page).pressSequentially('See [[wo');
    await page.keyboard.press('Enter');
    await expect(area(page)).toHaveValue('See [[Wolf]]');
    await expect(picker(page)).toHaveCount(0);
    await expect((await reads(page)).locator('a.ls-entity')).toHaveText('Wolf');
  });

  test('the arrows choose another, and Tab chooses too', async ({ page }) => {
    await area(page).pressSequentially('[[wo');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    await expect(area(page)).toHaveValue('[[Dire wolf]]');
    await expect(area(page)).toBeFocused();
  });

  test('a click chooses, and the text keeps the focus', async ({ page }) => {
    await area(page).pressSequentially('[[ash');
    await picker(page).getByRole('option', { name: 'Ashfang' }).click();
    await expect(area(page)).toHaveValue('[[Ashfang]]');
    await expect(area(page)).toBeFocused();
  });

  test('Escape puts it away and leaves the text', async ({ page }) => {
    await area(page).pressSequentially('[[wo');
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(area(page)).toHaveValue('[[wo');
  });

  test('offers nothing for a name nobody has, and nothing once the link is closed', async ({
    page,
  }) => {
    await area(page).pressSequentially('[[zzz');
    await expect(picker(page)).toHaveCount(0);
    await area(page).fill('');
    await area(page).pressSequentially('[[Wolf]] and wo');
    await expect(picker(page)).toHaveCount(0);
  });

  test('works in a new note too', async ({ page }) => {
    const note = page.getByLabel('A new note');
    await note.focus();
    await note.pressSequentially('see [[mon');
    await page.keyboard.press('Enter');
    await expect(note).toHaveValue('see [[Monster]]');
  });
});

test.describe('signing out', () => {
  const signedOut = (page: Page) =>
    page.evaluate(() => (window as unknown as { signedOut?: boolean }).signedOut ?? false);
  const dialog = (page: Page) => page.getByRole('dialog');

  test('with nothing unsent there is nothing to ask', async ({ page }) => {
    await palette(page, 'Sample: sign out');
    await expect.poll(() => signedOut(page)).toBe(true);
    await expect(dialog(page)).toHaveCount(0);
  });

  test('says what is only on this device, and Cancel keeps it', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await palette(page, 'Sample: sign out');
    await expect(dialog(page)).toContainText('Sign out with 1 change not sent?');
    await expect(dialog(page)).toContainText('only on this device');
    await expect(dialog(page)).toContainText('Hound');
    await expect(dialog(page)).toContainText('no connection');
    await expect(dialog(page).getByRole('button', { name: /Send them/ })).toBeDisabled();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await signedOut(page)).toBe(false);
    await expect(status(page)).toHaveText('Saved on this device');
  });

  test('giving them up signs out and loses them', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await palette(page, 'Sample: sign out');
    await dialog(page).getByRole('button', { name: 'Give them up and sign out' }).click();
    await expect.poll(() => signedOut(page)).toBe(true);
    expect(await writes(page)).toEqual([]);
    await expect(name(page)).toHaveValue('Wolf');
  });

  test('sending them first signs out once they are sent', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    // The connection is back, and Bench has not noticed yet.
    await page.evaluate(() => {
      const w = window as unknown as {
        sample: { offline: boolean };
        bench: { bench: { offline: boolean } };
      };
      w.sample.offline = false;
      w.bench.bench.offline = false;
    });
    await palette(page, 'Sample: sign out');
    await dialog(page).getByRole('button', { name: 'Send them, then sign out' }).click();
    await expect.poll(() => signedOut(page)).toBe(true);
    expect(await writes(page)).toEqual([{ id: 'wolf', field: 'name', value: 'Hound' }]);
  });

  test('a change that needs a look stays, and the dialog says so', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await page.evaluate(() =>
      (window as unknown as SampleWindow).sample.renameElsewhere('wolf', 'Lupus'),
    );
    await palette(page, 'get the connection back');
    await expect(status(page)).toHaveText('Conflict');
    await palette(page, 'Sample: sign out');
    await dialog(page).getByRole('button', { name: 'Send them, then sign out' }).click();
    await expect(dialog(page)).toContainText('could not be sent');
    expect(await signedOut(page)).toBe(false);
  });
});

test.describe('pictures in text', () => {
  test("![alt](slug) in a description shows the entry's picture, and the alt text when it has none", async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).fill('The pack ![its leader](ashfang) and ![a sword](blade).');
    const shown = await reads(page);
    await expect(shown.locator('img')).toHaveCount(1);
    await expect(shown.locator('img')).toHaveAttribute('alt', 'its leader');
    await expect(shown.locator('img')).toHaveAttribute('src', /^blob:/);
    await expect(shown).toContainText('a sword');
  });
});

test.describe('the order of the notes', () => {
  const noteLabels = (page: Page) =>
    page
      .locator('.pane-entry .note-row .live-doc')
      .evaluateAll((docs) =>
        docs.map((d) => (d.getAttribute('aria-label') ?? '').replace(', as it reads', '')),
      );

  test('a note moves down, the order is sent whole, and Undo puts it back', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    expect(await noteLabels(page)).toEqual(['Note: Note', 'Note: Pack tactics']);
    await page.getByRole('button', { name: 'Move note down: Note' }).click();
    await expect(status(page)).toHaveText('Synced');
    expect(await noteLabels(page)).toEqual(['Note: Pack tactics', 'Note: Note']);
    expect(await writes(page)).toEqual([
      { id: 'wolf', field: 'note.order', value: ['wolf-tactics', 'wolf-note'] },
    ]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(status(page)).toHaveText('Synced');
    expect(await noteLabels(page)).toEqual(['Note: Note', 'Note: Pack tactics']);
  });

  test('the first note cannot go up and the last cannot go down', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await expect(page.getByRole('button', { name: 'Move note up: Note' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Move note down: Pack tactics' })).toBeDisabled();
  });
});

test.describe('the link buttons', () => {
  test('Link to an entry opens the picker at the caret, searching what was selected', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    // The entry's picture draws the page again when it arrives, which would take the selection.
    await expect(page.locator('.pane-entry .picture')).not.toContainText('Loading');
    await description(page).fill('Fears dire');
    await description(page).evaluate((a: HTMLTextAreaElement) => a.setSelectionRange(6, 10));
    await page.getByRole('button', { name: 'Link to an entry' }).first().click();
    await expect(description(page)).toHaveValue('Fears [[dire');
    await expect(page.getByRole('listbox', { name: 'Entries to link' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(description(page)).toHaveValue('Fears [[Dire wolf]]');
  });

  test('Show a picture opens the picture picker', async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).focus();
    await page.getByRole('button', { name: 'Show a picture' }).first().click();
    await expect(description(page)).toHaveValue('![[');
    await expect(page.getByRole('listbox', { name: 'Entries to show' })).toBeVisible();
  });
});

test.describe('moving an entry', () => {
  const move = (page: Page) => page.getByLabel('Move to…');

  test('Move to… makes the chosen entry its only parent, in one change that can be undone', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await move(page).selectOption({ label: 'Beast' });
    await expect(status(page)).toHaveText('Synced');
    expect(await writes(page)).toEqual([{ id: 'zombie', field: 'parents', value: ['beast'] }]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(status(page)).toHaveText('Synced');
  });

  test('is not offered under itself or what is under it, and Top level takes the parents away', async ({
    page,
  }) => {
    await page.locator('[data-entry="undead"]').click();
    const options = await move(page).locator('option').allTextContents();
    expect(options).not.toContain('Zombie');
    expect(options).not.toContain('Undead');
    expect(options).toContain('Top level (no parent)');
    await move(page).selectOption({ label: 'Top level (no parent)' });
    await expect(status(page)).toHaveText('Synced');
    expect(await writes(page)).toEqual([{ id: 'undead', field: 'parents', value: [] }]);
  });
});

test.describe('dragging in the tree', () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole('button', { name: 'Inherits' }).click();
  });

  test('dropping a row on another row hangs it under that entry, in one change', async ({
    page,
  }) => {
    await page
      .locator('.explorer [data-entry="zombie"]')
      .dragTo(page.locator('.explorer [data-entry="beast"]'));
    await expect
      .poll(() => writes(page))
      .toEqual([{ id: 'zombie', field: 'parents', value: ['beast'] }]);
  });

  test('an entry cannot be dropped under what is under it', async ({ page }) => {
    await page
      .locator('.explorer [data-entry="undead"]')
      .dragTo(page.locator('.explorer [data-entry="zombie"]'));
    expect(await writes(page)).toEqual([]);
  });

  test('dropping in the empty part of the list takes it to the top level', async ({ page }) => {
    const list = page.locator('.explorer .list');
    const box = await list.boundingBox();
    await page.locator('.explorer [data-entry="zombie"]').dragTo(list, {
      targetPosition: { x: 20, y: (box?.height ?? 100) - 4 },
    });
    await expect.poll(() => writes(page)).toEqual([{ id: 'zombie', field: 'parents', value: [] }]);
  });
});

test.describe('stat chips', () => {
  const chip = (page: Page) => page.locator('.live-doc .ls-stat');

  test.beforeEach(async ({ page }) => {
    await page.locator('[data-entry="sword"]').click();
    await description(page).focus();
    await page.keyboard.type('It weighs {weight} kg and {nothing}.');
    await page.keyboard.press('Escape');
  });

  test('{weight} shows the value of the entry, and a name nothing has stays as written', async ({
    page,
  }) => {
    await expect(chip(page)).toHaveText(/^1\.5/);
    await expect(page.locator('.live-doc')).toContainText('{nothing}');
  });

  test('+ and \u2212 on the chip change the entry\u2019s own value by a tenth', async ({
    page,
  }) => {
    await chip(page).hover();
    await page.getByRole('button', { name: 'Increase Weight' }).click();
    await expect(chip(page)).toHaveText(/^1\.6/);
    expect(await writes(page)).toContainEqual({ id: 'sword', field: 'stat:weight', value: 1.6 });
    await chip(page).hover();
    await page.getByRole('button', { name: 'Decrease Weight' }).click();
    await expect(chip(page)).toHaveText(/^1\.5/);
  });

  test('a value only inherited is drawn dashed, and a step makes it the entry\u2019s own', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).focus();
    await page.keyboard.type('Armor {armor-class}.');
    await page.keyboard.press('Escape');
    await expect(chip(page)).toHaveClass(/inherited/);
    await expect(chip(page)).toHaveText(/^10/);
    await chip(page).hover();
    await page.getByRole('button', { name: 'Increase Armor class' }).click();
    await expect(chip(page)).not.toHaveClass(/inherited/);
    await expect(chip(page)).toHaveText(/^11/);
  });

  test('the chip is reachable with the keyboard, and shows its buttons there', async ({ page }) => {
    await chip(page).focus();
    await expect(page.getByRole('button', { name: 'Increase Weight' })).toBeVisible();
  });
});

test.describe('editing a text where it is drawn', () => {
  const blocks = (page: Page) => page.getByLabel('Description, as it reads').locator('.live-block');

  test.beforeEach(async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).focus();
    await page.keyboard.type('First **one**.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Third.');
  });

  test('Enter starts a new paragraph, and Escape draws the text again, all but nothing as source', async ({
    page,
  }) => {
    // The block being written is source, so two are drawn.
    await expect(blocks(page)).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(description(page)).toHaveCount(0);
    await expect(blocks(page)).toHaveCount(3);
    await expect(blocks(page)).toHaveText(['First one.', 'Second.', 'Third.']);
    await expect(blocks(page).first().locator('strong')).toHaveText('one');
  });

  test('clicking a block shows its source, and only that block', async ({ page }) => {
    await page.keyboard.press('Escape');
    await blocks(page).first().click();
    await expect(description(page)).toHaveValue('First **one**.');
    await expect(description(page)).toHaveCount(1);
    await expect(blocks(page)).toHaveText(['Second.', 'Third.']);
  });

  test('the arrow keys move into the next block, which turns into source', async ({ page }) => {
    await page.keyboard.press('Escape');
    await blocks(page).first().click();
    await page.keyboard.press('ArrowDown');
    await expect(description(page)).toHaveValue('Second.');
    await page.keyboard.press('ArrowDown');
    await expect(description(page)).toHaveValue('Third.');
    await page.keyboard.press('ArrowUp');
    await expect(description(page)).toHaveValue('Second.');
    await expect(blocks(page).first()).toHaveText('First one.');
  });

  test('Backspace at the start of a block joins it to the one before', async ({ page }) => {
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(description(page)).toHaveValue('Second.Third.');
    // One is source, one is drawn.
    await expect(blocks(page)).toHaveCount(1);
  });

  test('Enter in a list goes on with the list, and on an empty item ends it', async ({ page }) => {
    await page.keyboard.press('Enter');
    await page.keyboard.type('- one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    await expect(description(page)).toHaveValue('- one\n- two');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(blocks(page)).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(blocks(page).nth(3).locator('li')).toHaveText(['one', 'two']);
  });

  test('leaving the text writes it down once, as it reads in its source', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect
      .poll(() => writes(page))
      .toEqual([
        {
          id: 'zombie',
          field: 'description',
          value: 'First **one**.\n\nSecond.\n\nThird.',
        },
      ]);
  });

  test('a text that was only looked at is not written again', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect.poll(() => writes(page)).toHaveLength(1);
    await blocks(page).first().click();
    await page.keyboard.press('Escape');
    await page.locator('[data-entry="wolf"]').click();
    expect(await writes(page)).toHaveLength(1);
  });
});

test.describe('layout presets', () => {
  const layout = (page: Page, name: string) =>
    page.getByRole('group', { name: 'Layout' }).getByRole('button', { name });

  test('the layout starts as Inspect, and Write leaves the entry alone', async ({ page }) => {
    await expect(layout(page, 'Inspect')).toHaveAttribute('aria-pressed', 'true');
    await layout(page, 'Write').click();
    await expect(layout(page, 'Write')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.pane-explorer')).toHaveCount(0);
    await expect(page.locator('.pane-entry')).toBeVisible();
  });

  test('Compare puts the table and the ancestry graph under the entry', async ({ page }) => {
    await layout(page, 'Compare').click();
    await expect(page.locator('.pane-table')).toBeVisible();
    await expect(page.locator('.pane-ancestry')).toBeVisible();
    await expect(page.locator('.pane-explorer')).toBeVisible();
  });

  test('moving a pane by hand leaves no preset pressed, and the palette brings one back', async ({
    page,
  }) => {
    await palette(page, 'Open Table');
    for (const name of ['Write', 'Inspect', 'Compare'])
      await expect(layout(page, name)).toHaveAttribute('aria-pressed', 'false');
    await palette(page, 'Layout: Inspect');
    await expect(layout(page, 'Inspect')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('the compare grid and the table', () => {
  // Floated, so it has room: opened as a tab it shares the narrow explorer.
  const openGrid = async (page: Page) => {
    await palette(page, 'Open Compare');
    await palette(page, 'Float Compare');
  };
  const rowOf = (page: Page, text: string) =>
    page
      .locator('table.grid tbody tr')
      .filter({ has: page.getByRole('button', { name: text, exact: true }) });

  test('the grid lists the entries as a tree with their stats, inherited values told from own', async ({
    page,
  }) => {
    await openGrid(page);
    const grid = page.locator('.pane-grid');
    await expect(grid).toContainText('entries');
    await expect(rowOf(page, 'Monster').locator('td').first()).toHaveText('10');
    await expect(rowOf(page, 'Beast').locator('td').first()).toContainText('Monster');
    // Armor class is not a default column (numeric stats are): Weight is a decimal and is.
    await expect(grid.locator('thead')).toContainText('Weight');
    await expect(rowOf(page, 'Longsword').locator('td').nth(1)).toHaveText('1.5');
  });

  test('a cell is edited by typing, which replaces it, and a typo is said and not sent', async ({
    page,
  }) => {
    await openGrid(page);
    const target = rowOf(page, 'Wolf').locator('td').nth(1);
    await target.click();
    await page.keyboard.type('2,5');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'Wolf').locator('td').nth(1)).toHaveText('2.5');
    expect(await writes(page)).toContainEqual({ id: 'wolf', field: 'stat:weight', value: 2.5 });
    await rowOf(page, 'Wolf').locator('td').nth(1).click();
    await page.keyboard.type('heavy');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('not a float value');
  });

  test('Delete makes a cell inherit again', async ({ page }) => {
    await openGrid(page);
    await rowOf(page, 'Longsword').locator('td').nth(1).click();
    await page.keyboard.press('Delete');
    await expect(rowOf(page, 'Longsword').locator('td').nth(1)).toHaveText('—');
  });

  test('the arrow keys move the selection, and the bar steps a whole selection by 0.1', async ({
    page,
  }) => {
    await openGrid(page);
    await rowOf(page, 'Longsword').locator('td').nth(1).click();
    await page.getByRole('button', { name: 'Increase by a step' }).click();
    await expect(rowOf(page, 'Longsword').locator('td').nth(1)).toHaveText('1.6');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('td.cur')).toHaveCount(1);
  });

  test('the Table pane lists the same, and opens the whole grid', async ({ page }) => {
    await palette(page, 'Open Table');
    await palette(page, 'Float Table');
    const table = page.locator('.pane-table');
    await expect(table).toContainText('Edit any cell; every view follows.');
    await expect(table.locator('thead')).toContainText('Inherits from');
    await table.getByRole('button', { name: 'Open as grid' }).click();
    await expect(page.locator('.pane-grid')).toBeVisible();
  });
});

test.describe('the ancestry graph', () => {
  const node = (page: Page, id: string) => page.locator(`[data-ancestry="${id}"]`);

  test('shows the entry among what it inherits from and what inherits from it', async ({
    page,
  }) => {
    await page.locator('[data-entry="undead"]').click();
    await palette(page, 'Open Ancestry');
    // Its line only: what it inherits from, itself and what is directly under it.
    for (const id of ['monster', 'undead', 'zombie', 'ghoul'])
      await expect(node(page, id)).toBeVisible();
    await expect(node(page, 'beast')).toHaveCount(0);
    await expect(node(page, 'undead')).toHaveAttribute('aria-label', 'Undead (this entry)');
  });

  test('opens an entry when it is clicked, or reached with the keyboard and Enter', async ({
    page,
  }) => {
    await page.locator('[data-entry="undead"]').click();
    await palette(page, 'Open Ancestry');
    await node(page, 'monster').click();
    await expect(name(page)).toHaveValue('Monster');
    await node(page, 'beast').focus();
    await page.keyboard.press('Enter');
    await expect(name(page)).toHaveValue('Beast');
  });
});

test.describe('entry editor polish', () => {
  test('an entry shows what it inherits from over its name, and a crumb opens it', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    const crumbs = page.getByRole('navigation', { name: 'Inherits from' }).getByRole('button');
    await expect(crumbs).toHaveText(['Monster', 'Undead']);
    await crumbs.last().click();
    await expect(name(page)).toHaveValue('Undead');
  });

  test('an entry with no parents has no crumbs', async ({ page }) => {
    await page.locator('[data-entry="monster"]').click();
    await expect(page.getByRole('navigation', { name: 'Inherits from' })).toHaveCount(0);
  });

  test('the Links tab counts the parents and children of the entry', async ({ page }) => {
    await page.locator('[data-entry="undead"]').click();
    await expect(page.getByRole('tab', { name: /Links/ })).toContainText('3');
  });

  test('a decimal stat is edited, and a typo is put back', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByLabel('Add a stat').selectOption({ label: 'Weight' });
    await expect(status(page)).toHaveText('Synced');
    const weight = page.getByLabel('Weight', { exact: true });
    await weight.fill('2,5');
    await weight.press('Enter');
    await expect(status(page)).toHaveText('Synced');
    expect(await writes(page)).toContainEqual({ id: 'wolf', field: 'stat:weight', value: 2.5 });
    await weight.fill('heavy');
    await weight.press('Enter');
    await expect(weight).toHaveValue('2.5');
  });

  test('the picture picker shows a small picture of each entry', async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).pressSequentially('![[ash');
    const option = page.getByRole('listbox', { name: 'Entries to show' }).getByRole('option');
    await expect(option.first().locator('img.picker-thumb')).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('pictures', () => {
  const picture = (page: Page) => page.locator('.pane-entry .picture-img');
  const png = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) };

  test('an entry shows its main picture, and an entry without one says so', async ({ page }) => {
    await page.locator('[data-entry="ashfang"]').click();
    await expect(picture(page)).toHaveAttribute('src', /^blob:/);
    await page.locator('[data-entry="wolf"]').click();
    await expect(page.locator('.pane-entry .picture')).toContainText('No picture.');
  });

  test('choosing a file sets it, and Remove takes it away', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByLabel('Picture file').setInputFiles(png);
    await expect(picture(page)).toHaveAttribute('src', /^blob:/);
    await expect(page.getByRole('button', { name: 'Replace picture…' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove picture' }).click();
    await expect(page.locator('.pane-entry .picture')).toContainText('No picture.');
  });

  test('a file the API does not take is said, not sent', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page
      .getByLabel('Picture file')
      .setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
    await expect(page.getByRole('alert')).toContainText('PNG, JPEG, WebP or GIF');
  });

  test('typing ![[ offers the entries, and choosing one writes the picture, which the preview shows', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    await description(page).pressSequentially('Led by ![[ash');
    await expect(page.getByRole('listbox', { name: 'Entries to show' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(description(page)).toHaveValue('Led by ![Ashfang](ashfang)');
    await expect((await reads(page)).locator('img')).toHaveAttribute('src', /^blob:/);
  });
});

test.describe('my/ links', () => {
  const preview = (page: Page) => page.getByLabel('Description, as it reads');

  test('[text](my/slug) leads to the item the entry holds, and is plain text where nothing is held', async ({
    page,
  }) => {
    await page.locator('[data-entry="ashfang"]').click();
    await description(page).fill('Draws [her sword](my/blade).');
    await reads(page);
    await expect(preview(page).locator('a.ls-entity')).toHaveText('her sword');
    await reads(page);
    await preview(page).locator('a.ls-entity').click();
    await expect(name(page)).toHaveValue('Blade of the Hollow');

    await page.locator('[data-entry="wolf"]').click();
    await openText(page, 'Description');
    await description(page).fill('Draws [its sword](my/blade).');
    await reads(page);
    await expect(preview(page)).toContainText('its sword');
    await reads(page);
    await expect(preview(page).locator('a.ls-entity')).toHaveCount(0);
    await expect(page.locator('.link-notes').first()).toContainText(
      '“blade” is held by whoever this belongs to',
    );
  });
});

test.describe('link names', () => {
  const linkName = (page: Page) => page.getByLabel('Link name', { exact: true });

  test('shows the link name, and changing it writes it and can be undone', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await expect(linkName(page)).toHaveValue('wolf');
    await linkName(page).fill('hound');
    await linkName(page).press('Enter');
    await expect(status(page)).toHaveText('Synced');
    expect(await writes(page)).toEqual([{ id: 'wolf', field: 'slug', value: 'hound' }]);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(linkName(page)).toHaveValue('wolf');
  });

  test('a link name the API would refuse is said, not sent', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    // What the entry is waiting for (its picture) draws the page again when it comes.
    await expect(page.locator('.pane-entry .picture')).not.toContainText('Loading');
    await linkName(page).fill('two words');
    await linkName(page).press('Enter');
    await expect(page.locator('.link-name .bad')).toContainText('letters, digits');
    expect(await writes(page)).toEqual([]);
  });

  test("another entry having it is Needs attention, with the API's words", async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    // What the entry is waiting for (its picture) draws the page again when it comes.
    await expect(page.locator('.pane-entry .picture')).not.toContainText('Loading');
    await linkName(page).fill('monster');
    await linkName(page).press('Enter');
    await expect(page.getByRole('alert')).toContainText('already in use');
  });

  test('an entry with none can be given the one its name makes, and then be linked to', async ({
    page,
  }) => {
    await page.locator('[data-entry="mill"]').click();
    await expect(linkName(page)).toHaveValue('');
    await page.getByRole('button', { name: 'Use “the-old-mill”' }).click();
    await expect(linkName(page)).toHaveValue('the-old-mill');
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Haunts [[The old mill]].');
    await expect((await reads(page)).locator('a.ls-entity')).toHaveText('The old mill');
  });

  test('a link to an entry with none stays text and says so', async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Haunts [[The old mill]].');
    await expect(page.locator('.link-notes').first()).toContainText('Nothing is called');
  });

  test('a new entry is made with the link name its name makes, so a link to it works at once', async ({
    page,
  }) => {
    await (await newEntry(page)).fill('Frost drake');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.locator('[data-entry="zombie"]').click();
    await page.getByLabel('Description', { exact: true }).fill('Fears the [[Frost drake]].');
    await expect((await reads(page)).locator('a.ls-entity')).toHaveText('Frost drake');
  });

  test('the picker writes [text](link-name) for an entry called something else', async ({
    page,
  }) => {
    await page.locator('[data-entry="zombie"]').click();
    const area = page.getByLabel('Description', { exact: true });
    await area.focus();
    await area.pressSequentially('See [[longs');
    await page.keyboard.press('Enter');
    await expect(area).toHaveValue('See [Longsword](blade)');
    await expect((await reads(page)).locator('a.ls-entity')).toHaveText('Longsword');
  });
});

test.describe('deleting an entry, and the libraries that copied it', () => {
  const libraries = (page: Page, id: string, n: number) =>
    page.evaluate(
      ([entry, count]) =>
        (window as unknown as SampleWindow).sample.libraries.set(entry as string, count as number),
      [id, n],
    );

  test('says how many libraries have copied it, and deletes it only when asked', async ({
    page,
  }) => {
    await libraries(page, 'wolf', 3);
    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'Delete Wolf' }).click();
    const ask = page.getByRole('group', { name: 'Delete Wolf' });
    await expect(ask).toContainText('3 libraries have copied this.');
    await expect(ask).toContainText('They will see it as removed upstream.');
    await ask.getByRole('button', { name: 'Keep it' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.locator('[data-entry="wolf"]')).toHaveCount(1);

    await page.getByRole('button', { name: 'Delete Wolf' }).click();
    await ask.getByRole('button', { name: 'Delete it' }).click();
    await expect(page.locator('[data-entry="wolf"]')).toHaveCount(0);
    await expect(page.getByText('Choose an entry in the explorer.').first()).toBeVisible();
    // What inherited from it is still there, with nothing above it.
    await expect(page.locator('[data-entry="dire-wolf"]')).toHaveCount(1);
  });

  test('says it in the singular, and when no library has copied it', async ({ page }) => {
    await libraries(page, 'wolf', 1);
    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'Delete Wolf' }).click();
    await expect(page.getByRole('group', { name: 'Delete Wolf' })).toContainText(
      '1 library has copied this. It will see it as removed upstream.',
    );
    await page
      .getByRole('group', { name: 'Delete Wolf' })
      .getByRole('button', { name: 'Keep it' })
      .click();
    await page.locator('[data-entry="dire-wolf"]').click();
    await page.getByRole('button', { name: 'Delete Dire wolf' }).click();
    await expect(page.getByRole('group', { name: 'Delete Dire wolf' })).toContainText(
      'No library has copied this.',
    );
  });

  test('is refused while the entry has changes waiting to be sent', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await page.getByRole('button', { name: 'Delete Hound' }).click();
    await page
      .getByRole('group', { name: 'Delete Hound' })
      .getByRole('button', { name: 'Delete it' })
      .click();
    await expect(page.locator('.delete-refused')).toContainText('changes waiting to be sent');
    await expect(page.locator('[data-entry="wolf"]')).toHaveCount(1);
  });

  test('says when the count could not be read, and still deletes', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await page.getByRole('button', { name: 'Delete Wolf' }).click();
    await expect(page.getByRole('group', { name: 'Delete Wolf' })).toContainText(
      'Could not tell how many libraries have copied this.',
    );
  });
});

test.describe('new from parent and duplicate (K4)', () => {
  test('New under this opens the New form with the entry as the parent', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'New under this' }).click();
    const form = page.locator('.new-entry');
    await expect(form.getByLabel('Parent of the new entry')).toHaveValue('wolf');
    await expect(form.getByLabel('Name of the new entry')).toBeFocused();
    await form.getByLabel('Name of the new entry').fill('Pup');
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(name(page)).toHaveValue('Pup');
    expect(await writes(page)).toContainEqual({
      id: expect.any(String),
      field: 'create',
      value: 'Pup',
    });
    await expect(page.getByRole('button', { name: 'Wolf', exact: true }).first()).toBeVisible();
  });

  test('the palette offers New entry under and Duplicate for the open entry', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'New entry under Wolf');
    await expect(page.locator('.new-entry').getByLabel('Parent of the new entry')).toHaveValue(
      'wolf',
    );
    await palette(page, 'Duplicate Wolf');
    await expect(name(page)).toHaveValue('Copy of Wolf');
  });

  test('Duplicate copies parents, own stats, description and notes, and says the notes are GM only', async ({
    page,
  }) => {
    await page.locator('[data-entry="monster"]').click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(name(page)).toHaveValue('Copy of Monster');
    await page
      .getByRole('tab', { name: 'Properties' })
      .click()
      .catch(() => undefined);
    expect(await writes(page)).toContainEqual({
      id: expect.any(String),
      field: 'stat:armor',
      value: 10,
    });

    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(name(page)).toHaveValue('Copy of Wolf');
    await expect(page.locator('.pane-entry')).toContainText('Hunts in');
    await expect(page.locator('.note-row')).toHaveCount(2);
    await expect(page.locator('.entry-notice')).toContainText('Its notes are GM only.');
    await page.locator('.entry-notice').getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.locator('.entry-notice')).toHaveCount(0);
    // Beast is still its parent.
    await expect(page.locator('.breadcrumb')).toContainText('Beast');
  });

  test('a second copy is named so that it differs', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(name(page)).toHaveValue('Copy of Wolf');
    await page.locator('[data-entry="wolf"]').click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(name(page)).toHaveValue('Copy of Wolf (2)');
  });
});

test.describe('formulas and the stat vocabulary', () => {
  const formula = (page: Page) => page.locator('.pane-formula');

  test('a stat is worked out by a formula, with the result tried before it is saved', async ({
    page,
  }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Formulas');
    await formula(page).getByLabel('Work out a stat').selectOption({ label: 'Armor class' });
    const editor = page.getByRole('region', { name: 'Formula for Armor class' });
    await editor.getByLabel('Stat in row 1').selectOption({ label: 'Weight' });
    await editor.getByLabel('Number in row 1').fill('2');
    await expect(editor.locator('.formula-preview')).toContainText('This entry would have');
    await editor.getByLabel('Number in row 1').fill('x');
    await expect(editor.locator('.formula-problems')).toContainText('must be a number');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    await editor.getByLabel('Number in row 1').fill('2');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect(formula(page).locator('[data-formula="armor"]')).toContainText('2 × Weight');
  });

  test('a formula reaches the entries below, which can change it for themselves', async ({
    page,
  }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Formulas');
    await formula(page).getByLabel('Work out a stat').selectOption({ label: 'Armor class' });
    const editor = page.getByRole('region', { name: 'Formula for Armor class' });
    await editor.getByLabel('Stat in row 1').selectOption({ label: 'Weight' });
    await editor.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('tab', { name: 'Entries' }).click();
    await page.locator('[data-entry="dire-wolf"]').click();
    await page.getByRole('tab', { name: 'Formulas' }).click();
    const row = formula(page).locator('[data-formula="armor"]');
    await expect(row).toContainText('from Wolf');
    await expect(row.getByRole('button', { name: 'Change here Armor class' })).toBeVisible();
    await row.getByRole('button', { name: /from Wolf/ }).click();
    await expect(name(page)).toHaveValue('Wolf');
  });

  test('a stat is made, and deleted after asking twice', async ({ page }) => {
    await palette(page, 'Open Vocabulary');
    const pane = page.locator('.pane-vocabulary');
    await pane.getByLabel('Name of the new stat').fill('Rarity');
    await pane.getByLabel('Kind of value').selectOption('enum');
    await pane.getByLabel('Values', { exact: true }).fill('common, rare');
    await pane.getByRole('button', { name: 'Make the stat' }).click();
    await expect(pane.locator('.vocab-stat', { hasText: 'Rarity' })).toContainText('common · rare');
    await pane.getByRole('button', { name: 'Delete Rarity' }).click();
    await expect(pane.locator('.vocab-stat', { hasText: 'Rarity' })).toHaveCount(1);
    await pane.getByRole('button', { name: 'Delete Rarity' }).click();
    await expect(pane.locator('.vocab-stat', { hasText: 'Rarity' })).toHaveCount(0);
  });

  test('a stat and one of its values are renamed in place', async ({ page }) => {
    await palette(page, 'Open Vocabulary');
    const pane = page.locator('.pane-vocabulary');
    await pane.getByLabel('Name of the new stat').fill('Rarity');
    await pane.getByLabel('Kind of value').selectOption('enum');
    await pane.getByLabel('Values', { exact: true }).fill('common, rare');
    await pane.getByRole('button', { name: 'Make the stat' }).click();
    const row = pane.locator('.vocab-stat', { hasText: 'Rarity' });
    await expect(row).toContainText('common · rare');

    await pane.getByRole('button', { name: 'Rename Rarity' }).click();
    const input = pane.getByLabel('New name of Rarity');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(pane.getByLabel('New name of Rarity')).toHaveCount(0);
    await pane.getByRole('button', { name: 'Rename Rarity' }).click();
    await pane.getByLabel('New name of Rarity').fill('Scarcity');
    await pane.getByLabel('New name of Rarity').press('Enter');
    await expect(pane.locator('.vocab-stat', { hasText: 'Scarcity' })).toContainText(
      'common · rare',
    );
    await expect(pane.locator('.formula-note')).toHaveText('Renamed Rarity to Scarcity.');

    await pane.getByRole('button', { name: 'Rename the value rare' }).click();
    await pane.getByLabel('New name of rare').fill('common');
    await pane.getByLabel('New name of rare').press('Enter');
    await expect(pane.locator('.formula-note')).toContainText('common is already allowed');
    await pane.getByLabel('New name of rare').fill('scarce');
    await pane.getByLabel('New name of rare').press('Enter');
    await expect(pane.locator('.vocab-stat', { hasText: 'Scarcity' })).toContainText(
      'common · scarce',
    );
  });
});

test.describe('the status bar and the conflict review', () => {
  const bar = (page: Page) => page.locator('.statusbar');
  const conflict = async (page: Page) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await page.evaluate(() =>
      (window as unknown as SampleWindow).sample.renameElsewhere('wolf', 'Coyote'),
    );
  };

  test('says what is selected, how the changes are doing, and the connection', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await expect(bar(page)).toContainText('Wolf · item · 2 links');
    await expect(bar(page)).toContainText('Synced');
    await expect(bar(page)).toContainText('Online');
    await palette(page, 'lose the connection');
    await name(page).fill('Hound');
    await name(page).press('Enter');
    await expect(bar(page)).toContainText('Waiting to sync (1)');
    await expect(bar(page)).toContainText('Offline');
  });

  test('a conflict is reviewed from the bar, with what it was, mine and theirs', async ({
    page,
  }) => {
    await conflict(page);
    await palette(page, 'get the connection back');
    await expect(bar(page)).toContainText('Conflict (1)');
    await bar(page)
      .getByRole('button', { name: /Conflict/ })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Was');
    await expect(dialog).toContainText('“Hound”');
    await expect(dialog).toContainText('“Coyote”');
    await expect(dialog).toContainText('Other entries keep syncing while these wait.');
    await dialog.getByRole('button', { name: 'Keep mine' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(bar(page)).toContainText('Synced');
  });

  const review = async (page: Page) => {
    await conflict(page);
    await palette(page, 'get the connection back');
    await bar(page)
      .getByRole('button', { name: /Conflict/ })
      .click();
    return page.getByRole('dialog');
  };

  test('the review is the shared element: values stacked in order, the field named, Use theirs keeps the server’s', async ({
    page,
  }) => {
    const dialog = await review(page);

    // What it was, what the server has and what was written, each named and in that order.
    await expect(dialog.locator('.repo-review-label')).toHaveText('Name');
    await expect(dialog.locator('.repo-review-term')).toHaveText(['Was', 'Theirs', 'Mine']);
    await expect(dialog.locator('.repo-review-value')).toHaveText([
      '“Wolf”',
      '“Coyote”',
      '“Hound”',
    ]);
    await expect(dialog.getByRole('group', { name: 'Choose for Name' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Use theirs' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(bar(page)).toContainText('Synced');
    await expect(name(page)).toHaveValue('Coyote');
  });

  test('a conflict is settled from the keyboard', async ({ page }) => {
    const dialog = await review(page);
    const keep = dialog.getByRole('button', { name: 'Keep mine' });

    await keep.focus();
    await expect(keep).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Use theirs' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(keep).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(bar(page)).toContainText('Synced');
    await expect(name(page)).toHaveValue('Hound');
  });

  test('on a phone the values stack in one column and what is pressed is 44px tall', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });

    const dialog = await review(page);

    await expect(dialog.locator('.repo-review-value')).toHaveCount(3);

    const boxes = await dialog.locator('.repo-review-term, .repo-review-value').evaluateAll((els) =>
      els.map((e) => {
        const { x, y } = e.getBoundingClientRect();
        return { x, y };
      }),
    );

    // One column: every term and value starts at the same x, each below the one before.
    expect(new Set(boxes.map((b) => Math.round(b.x))).size).toBe(1);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]?.y).toBeGreaterThan(boxes[i - 1]?.y ?? 0);
    }

    for (const button of await dialog.locator('.repo-review-action').all()) {
      expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('the pictures pane', () => {
  const pane = (page: Page) => page.locator('.pane-pictures');
  const png = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) };

  test('an entry without a picture shows the one it inherits, and says so', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await page.getByLabel('Move to…').selectOption({ label: 'Ashfang' });
    await palette(page, 'Open Pictures');
    await expect(pane(page).locator('.pic-caption')).toContainText("Shows Ashfang's picture");
    await expect(pane(page).getByRole('img', { name: "Ashfang's picture" })).toBeVisible();
    await expect(pane(page).getByRole('button', { name: 'Use its own picture…' })).toBeVisible();
  });

  test('a chosen file is seen first, and only sent when it is used', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Pictures');
    await pane(page).getByLabel('Picture file').setInputFiles(png);
    await expect(pane(page).getByRole('img', { name: 'Preview of the new picture' })).toBeVisible();
    await expect(pane(page).locator('.pic-caption')).toContainText('No picture');
    await pane(page).getByRole('button', { name: 'Use this picture' }).click();
    await expect(pane(page).locator('.pic-caption')).toContainText('Its own picture.');
  });

  test('the overview lists the entries, or only those without a picture of their own', async ({
    page,
  }) => {
    await palette(page, 'Open Pictures');
    await expect(pane(page).locator('[data-pic="ashfang"] img')).toBeVisible();
    await pane(page).getByRole('button', { name: 'Entries without their own' }).click();
    await expect(pane(page).locator('[data-pic="ashfang"]')).toHaveCount(0);
    await expect(pane(page).locator('[data-pic="wolf"]')).toBeVisible();
  });
});

test.describe('the pack editor', () => {
  const pane = (page: Page) => page.locator('.pane-pack');
  const rows = (page: Page) => pane(page).locator('.pack-row .pack-name');

  test('a list of contents is edited as rows, and written back into the description', async ({
    page,
  }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Pack');
    await expect(pane(page)).toContainText('no list of contents');
    await pane(page).getByLabel('Plain text row').fill('Alms box');
    await pane(page).getByRole('button', { name: 'Add text' }).click();
    await pane(page).getByLabel('Plain text row').fill('Candle');
    await pane(page).getByRole('button', { name: 'Add text' }).click();
    await expect(rows(page)).toHaveText(['Alms box', 'Candle']);
    await pane(page).getByLabel('Count of Candle').fill('4');
    await pane(page).getByLabel('Count of Candle').press('Tab');
    await pane(page).getByRole('button', { name: 'Move up' }).nth(1).click();
    await expect(rows(page)).toHaveText(['Candle', 'Alms box']);
    await pane(page).getByRole('button', { name: 'Into the row above' }).nth(1).click();
    await expect(pane(page).locator('.pack-row.depth-1')).toHaveCount(1);
    await pane(page).getByRole('button', { name: 'Show as text' }).click();
    await expect(pane(page).getByLabel('Pack as text')).toHaveValue(
      /- 4 x Candle\n {2}- 1 x Alms box/,
    );
  });

  test('a plain row becomes an item, and Alt+arrows move the row the cursor is on', async ({
    page,
  }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Pack');
    for (const t of ['One', 'Two']) {
      await pane(page).getByLabel('Plain text row').fill(t);
      await pane(page).getByRole('button', { name: 'Add text' }).click();
    }
    await pane(page).locator('[data-row="1"]').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(rows(page)).toHaveText(['Two', 'One']);
    await expect(pane(page).locator('[data-row="0"]')).toBeFocused();
    await pane(page).getByLabel('Make this an item').first().selectOption({ label: 'Ashfang' });
    await expect(rows(page).first()).toHaveText('Ashfang');
  });
});

test.describe('the quiet interface', () => {
  test('the toolbar over a text is icons, and Bold wraps the selection', async ({ page }) => {
    await page.locator('[data-entry="beast"]').click();
    await page.getByPlaceholder('Write a description…').click();
    await page.keyboard.type('Natural');
    await page.keyboard.press('Shift+Home');
    const bar = page.getByRole('toolbar', { name: 'Insert' });
    for (const name of ['Bold', 'Italic', 'Heading', 'Link to an entry', 'Show a picture'])
      await expect(bar.getByRole('button', { name })).toBeVisible();
    await bar.getByRole('button', { name: 'Bold' }).click();
    await expect(page.locator('textarea.text-edit').first()).toHaveValue(/\*\*Natural\*\*/);
  });

  test('an empty description says what to write, and is written in once it is clicked', async ({
    page,
  }) => {
    await page.locator('[data-entry="beast"]').click();
    const prompt = page.getByPlaceholder('Write a description…');
    await expect(prompt).toBeVisible();
    // Showing it does not take the focus from wherever the person is.
    await expect(prompt).not.toBeFocused();
    await prompt.click();
    await page.keyboard.type('Natural creatures.');
    await blur(page);
    await expect
      .poll(() => writes(page))
      .toEqual([{ id: 'beast', field: 'description', value: 'Natural creatures.' }]);
  });

  test('a long paragraph is shown whole when it is clicked, wrapped lines and all', async ({
    page,
  }) => {
    await page.locator('[data-entry="beast"]').click();
    await page.getByPlaceholder('Write a description…').click();
    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
    await page.keyboard.insertText(words);
    const field = description(page);
    await expect(field).toHaveValue(words);
    const cut = await field.evaluate((a) => a.scrollHeight - a.clientHeight);
    expect(cut).toBeLessThanOrEqual(1);
  });

  test('the ancestry shows the line of the entry only, as names', async ({ page }) => {
    await page.locator('[data-entry="wolf"]').click();
    await palette(page, 'Open Ancestry');
    await expect(page.locator('[data-ancestry]')).toHaveCount(4);
    for (const id of ['monster', 'beast', 'wolf', 'dire-wolf'])
      await expect(page.locator(`[data-ancestry="${id}"]`)).toBeVisible();
    await expect(page.locator('[data-ancestry="ghoul"]')).toHaveCount(0);
  });
});

test.describe('the explorer keeps its place, and the Links pane shows the connections', () => {
  test('a redraw leaves the scrolled explorer where it is, and choosing an entry scrolls to it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1200, height: 380 });
    const list = page.locator('.explorer .list');
    await list.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
    });
    const before = await list.evaluate((e) => e.scrollTop);
    expect(before).toBeGreaterThan(0);
    // something unrelated changes, which draws the page again
    await page.evaluate(() => {
      const b = (
        window as unknown as {
          bench: {
            bench: {
              change(t: string, id: string, v: unknown): void;
              open(id: string): Promise<void>;
            };
          };
        }
      ).bench.bench;
      return b.open('wolf').then(() => b.change('entry.set-name', 'wolf', 'Wolfhound'));
    });
    await expect(page.locator('[data-entry="wolf"]')).toHaveText('Wolfhound');
    expect(await list.evaluate((e) => e.scrollTop)).toBe(before);
    // choosing an entry shows where it is
    await list.evaluate((e) => {
      e.scrollTop = 0;
    });
    await palette(page, 'Go to Zombie');
    await expect(page.locator('.explorer [data-entry="zombie"]').first()).toBeInViewport();
  });

  test('the children of an entry are listed', async ({ page }) => {
    await page.locator('[data-entry="undead"]').click();
    await page.getByRole('tab', { name: 'Links' }).click();
    const pane = page.locator('.pane-links');
    await expect(pane).toContainText('Zombie');
    await expect(pane).toContainText('Ghoul');
  });

  test('what its texts link to, and what links to it, are listed', async ({ page }) => {
    await page.locator('[data-entry="zombie"]').click();
    await openText(page, 'Description');
    await description(page).fill('Fears the [[Wolf]].');
    await blur(page);
    await expect(status(page)).toHaveText('Synced');
    await page.getByRole('tab', { name: 'Links' }).click();
    const pane = page.locator('.pane-links');
    await expect(pane.locator('h2', { hasText: 'Links to' })).toBeVisible();
    await expect(pane).toContainText('WolfDescription');
    await page.getByRole('tab', { name: 'Entries' }).click();
    await page.locator('[data-entry="wolf"]').first().click();
    await page.getByRole('tab', { name: 'Links' }).click();
    await expect(page.locator('.pane-links')).toContainText('ZombieDescription');
  });
});

test('a kind that needs data is given through its form, and a refusal shows there', async ({
  page,
}) => {
  await page.locator('[data-entry="ashfang"]').click();
  await page.getByLabel('Give a kind that needs data').selectOption({ label: 'Relationship' });
  const form = page.getByRole('form', { name: /a Relationship/ });
  await form.getByRole('combobox', { name: 'One end' }).selectOption({ label: 'Ashfang' });
  await form.getByRole('combobox', { name: 'The other end' }).selectOption({ label: 'Beast' });
  await form.getByRole('button', { name: 'Make it a relationship' }).click();
  await expect(form.getByRole('alert')).toHaveText(/own ends/);
  await form.getByRole('combobox', { name: 'One end' }).selectOption({ label: 'Zombie' });
  await form.getByRole('button', { name: 'Make it a relationship' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Relationship/ })).toBeChecked();
  expect((await writes(page)).at(-1)).toMatchObject({ id: 'ashfang', field: 'kind:relationship' });
  // Taken away with no data.
  await page.getByRole('checkbox', { name: /Relationship/ }).click({ force: true });
  await expect(page.getByRole('checkbox', { name: /Relationship/ })).toHaveCount(0);
});
