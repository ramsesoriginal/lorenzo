import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.ts';
import { packed } from './support/scenes.ts';

// RFC 0029 BL13, ADR 0547: a note's kind sits collapsed after its text, nothing chosen, and an
// untouched section sends no kind.

const notes = (page: Page) => page.getByRole('region', { name: 'Notes' });

/** The bodies of the note creates and edits the page sends. */
function recordWrites(page: Page): Array<Record<string, unknown>> {
  const bodies: Array<Record<string, unknown>> = [];
  page.on('request', (request) => {
    const url = request.url();
    if (
      (request.method() === 'POST' && /\/entities\/[^/]+\/information$/.test(url)) ||
      (request.method() === 'PATCH' && /\/information\/[^/]+$/.test(url))
    )
      bodies.push(request.postDataJSON() as Record<string, unknown>);
  });
  return bodies;
}

test('a note keeps the kind given to it, and an untouched section sends none', async ({
  world,
  as,
}) => {
  const { spellbook } = await packed(world, world.pia);
  const gm = await as(world.gm);
  const writes = recordWrites(gm);
  await gm.goto(`/item/?tenant=${world.tenantId}&id=${spellbook}`);

  // Untouched: the section is collapsed, after the text, and the save carries no kind.
  await notes(gm).getByRole('button', { name: 'Add a note' }).click();
  const text = notes(gm).getByRole('textbox', { name: 'Text' });
  const summary = notes(gm).getByText('Kind and certainty');
  await expect(summary).toBeVisible();
  await expect(notes(gm).locator('details.epistemic-section')).not.toHaveAttribute('open');
  await expect(notes(gm).getByLabel('Kind', { exact: true })).toBeHidden();
  const textBox = await text.boundingBox();
  const summaryBox = await summary.boundingBox();
  expect(summaryBox?.y ?? 0).toBeGreaterThan(textBox?.y ?? Infinity);

  const axe = await new AxeBuilder({ page: gm })
    .include('section, [role="region"]')
    .disableRules(['region'])
    .analyze();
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

  await text.fill('Plain.');
  await notes(gm).getByRole('button', { name: 'Save' }).click();
  await expect(notes(gm).getByRole('listitem').filter({ hasText: 'Plain.' })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toHaveProperty('epistemic_kind');

  // Given a kind, it is saved and shows again when the note is opened.
  await notes(gm).getByRole('button', { name: 'Add a note' }).click();
  await notes(gm).getByRole('textbox', { name: 'Text' }).fill('Hums at night.');
  await notes(gm).getByText('Kind and certainty').click();
  await notes(gm).getByLabel('Kind', { exact: true }).fill('rumour');
  await notes(gm).getByRole('button', { name: 'Save' }).click();
  const row = notes(gm).getByRole('listitem').filter({ hasText: 'Hums at night.' });
  await expect(row).toBeVisible();
  expect(writes.at(-1)).toMatchObject({ epistemic_kind: 'rumour' });

  await gm.reload();
  await notes(gm)
    .getByRole('listitem')
    .filter({ hasText: 'Hums at night.' })
    .getByRole('button', { name: 'Edit' })
    .click();
  await notes(gm).getByText('Kind and certainty').click();
  await expect(notes(gm).getByLabel('Kind', { exact: true })).toHaveValue('rumour');
});
