import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './support/fixtures.ts';

// ADR 0549, addendum: "Kind and certainty" also shows a note's verdicts and retellings. A GM adds
// one from the note's form, with the being's other note as evidence, and reads it where the note
// is read, with nothing to add there.

const url = (world: { tenantId: string }, id: string) =>
  `/being/?tenant=${world.tenantId}&id=${id}`;

test('a GM adds a verdict from a note form and reads it where the note is read', async ({
  world,
  as,
}) => {
  const target = world.pia.character.entity_id;
  await world.note(target, 'Rumour', 'The bridge is out.');
  await world.note(target, 'Witness', 'I crossed the bridge this morning.');
  const page = await as(world.gm);
  await page.goto(url(world, target));

  const row = page.locator('[data-being-notes] ul > li', { hasText: 'Rumour' });
  await row.getByRole('button', { name: 'Edit' }).click();
  const form = page.locator('[data-being-notes] form');
  const section = form.locator('details.epistemic-section');
  await section.locator('summary').click();

  await section.getByLabel('Verdict', { exact: true }).selectOption({ label: 'Refutes' });
  const evidence = section.getByLabel('Evidence note');
  const witness = evidence.locator('option', { hasText: 'Witness' }).first();
  await expect(witness).toBeAttached();
  await evidence.selectOption((await witness.getAttribute('value')) ?? '');
  await section.getByRole('button', { name: 'Add verdict' }).click();
  await expect(section.getByText('Verdict saved.', { exact: true })).toBeVisible();
  await expect(section).toContainText('Outcome: Refuted');

  // The read section shows only once there is a kind or a knowing character, so give it a kind.
  await section.getByLabel('Kind', { exact: true }).fill('rumour');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toHaveCount(0);

  const read = row.locator('details.epistemic-section');
  await read.locator('summary').click();
  await expect(read).toContainText('Outcome: Refuted');
  await expect(read.getByRole('listitem').filter({ hasText: 'Refutes' }).first()).toContainText(
    'Witness',
  );
  await expect(read.getByRole('button', { name: 'Add verdict' })).toHaveCount(0);

  const axe = await new AxeBuilder({ page })
    .include('[data-being-notes] details.epistemic-section')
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
});
