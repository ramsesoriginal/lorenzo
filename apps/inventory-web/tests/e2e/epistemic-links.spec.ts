import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ok } from './support/api.ts';
import { expect, test } from './support/fixtures.ts';
import { packed } from './support/scenes.ts';
import type { World } from './support/world.ts';

// ADR 0549, addendum: "Kind and certainty" also shows a note's verdicts and retellings; the edit
// form adds them, with the entry's own notes offered first, and where the note is read they are
// shown without the controls.

const notes = (page: Page) => page.getByRole('region', { name: 'Notes' });
const note = (page: Page, text: string) =>
  notes(page).getByRole('listitem').filter({ hasText: text });

/** A GM's note on `entityId`, with a kind so its section shows where it is read. */
async function gmNote(world: World, entityId: string, title: string, text: string) {
  return ok(
    world.gm.api.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
      params: { path: { tenant_id: world.tenantId, entity_id: entityId } },
      body: {
        title,
        type: 'note',
        is_public: false,
        content: text,
        locale: 'en',
        epistemic_kind: 'rumour',
      },
    }),
  );
}

test('a GM adds a verdict in the edit form, and it shows where the note is read', async ({
  world,
  as,
}) => {
  const { spellbook } = await packed(world, world.pia);
  await gmNote(world, spellbook, 'Claim', 'The binding is cursed.');
  const evidence = await gmNote(world, spellbook, 'Proof', 'The binding was blessed.');

  const gm = await as(world.gm);
  await gm.goto(`/item/?tenant=${world.tenantId}&id=${spellbook}`);

  await note(gm, 'The binding is cursed.').getByRole('button', { name: 'Edit' }).click();
  const form = notes(gm).locator('form');
  await form.getByText('Kind and certainty').click();
  const add = form.getByRole('group', { name: 'Add verdict' });
  await add.getByLabel('Verdict', { exact: true }).selectOption({ label: 'Refutes' });
  const picker = add.getByLabel('Evidence note');
  await expect(picker.locator(`option[value="${evidence.id}"]`).first()).toBeAttached();
  await picker.selectOption(evidence.id);
  await add.getByRole('button', { name: 'Add verdict' }).click();
  await expect(form.getByText('Verdict saved.')).toBeVisible();
  await expect(form.getByText('Outcome: Refuted')).toBeVisible();

  // Where the note is read: the outcome and the verdict, and no controls.
  await gm.reload();
  const read = note(gm, 'The binding is cursed.');
  await read.getByText('Kind and certainty').click();
  await expect(read.getByText('Outcome: Refuted')).toBeVisible();
  await expect(read.getByText(/Refutes — judged by «Proof»/)).toBeVisible();
  await expect(read.getByRole('button', { name: 'Add verdict' })).toHaveCount(0);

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
});
