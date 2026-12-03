import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ok } from './support/api.ts';
import { signedIn, world } from './support/world.ts';

test('staff see doubled relationships and a chain whose ends do not meet; a library with none says so', async ({
  browser,
}) => {
  const w = await world();
  const page = await signedIn(browser, w.subject);
  await page.goto(`/problems/?tenant=${w.tenant.id}`);
  await expect(page.getByRole('heading', { name: 'Problems', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No problems found' })).toBeVisible();

  const wren = await w.entry('Wren Ashdown');
  const mara = await w.entry('Mara Quill');
  const tomas = await w.entry('Tomas Ashdown');
  const stranger = await w.entry('A Stranger');
  await w.tie('Old friends', wren.id, mara.id, true);
  await w.tie('Close friends', mara.id, wren.id, true);
  const grand = await w.tie('Wren and Tomas', wren.id, tomas.id, true);
  const up = await w.tie('Wren and Mara', wren.id, mara.id, true);
  const off = await w.tie('Stranger and Tomas', stranger.id, tomas.id, true);
  const path = { ...w.path, relationship_id: grand.id };
  const tag = (
    await w.gm.GET('/tenants/{tenant_id}/relationships/{relationship_id}/through', {
      params: { path },
    })
  ).response.headers.get('etag');
  await ok(
    w.gm.PUT('/tenants/{tenant_id}/relationships/{relationship_id}/through', {
      params: { path },
      headers: { 'If-Match': tag ?? '' },
      body: { via: [up.id, off.id] },
    }),
  );

  await page.reload();
  const chains = page.getByRole('list', { name: 'Chains whose ends do not meet' });
  await expect(chains.getByRole('link', { name: 'Wren and Tomas' })).toBeVisible();
  const twice = page.getByRole('list', { name: 'Doubled relationships' });
  await expect(twice.getByRole('link', { name: 'Old friends' })).toBeVisible();
  await expect(twice.getByRole('link', { name: 'Close friends' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('a player is told in one sentence that Problems are for those who manage relationships', async ({
  browser,
}) => {
  const w = await world();
  const page = await signedIn(browser, w.playerSubject);
  await page.goto(`/problems/?tenant=${w.tenant.id}`);
  await expect(
    page.getByText('Problems are for the people who manage relationships in this library.'),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Doubled relationships' })).toHaveCount(0);
});

test('a library names the tag that means membership, and Problems lists the group that does not hold the being', async ({
  browser,
}) => {
  const w = await world();
  const page = await signedIn(browser, w.subject);
  const group = await ok(
    w.gm.POST('/tenants/{tenant_id}/stat-groups', {
      params: { path: w.path },
      body: { name: 'Relationship tags', priority: 0, mandatory: false },
    }),
  );
  await ok(
    w.gm.POST('/tenants/{tenant_id}/stat-definitions', {
      params: { path: w.path },
      body: {
        name: 'is a membership',
        stat_group_id: group.id,
        value_type: 'bool',
        adjustable_in_play: false,
        pin: false,
        signed: false,
      },
    }),
  );
  const mara = await w.person('Mara Quill');
  const weavers = await w.entry('The Weavers');
  const memberOf = await w.entry('Member of');
  const stat = (
    await ok(w.gm.GET('/tenants/{tenant_id}/stat-definitions', { params: { path: w.path } }))
  ).items.find((s) => s.name === 'is a membership');
  await ok(
    w.gm.PUT('/tenants/{tenant_id}/entities/{entity_id}/stats/{stat_definition_id}', {
      params: {
        path: { ...w.path, entity_id: memberOf.id, stat_definition_id: stat?.id ?? '' },
      },
      body: { value: true, acquire_group: true },
    }),
  );
  await ok(
    w.gm.POST('/tenants/{tenant_id}/relationships', {
      params: { path: w.path },
      body: {
        name: 'Mara in the Weavers',
        end_a: mara.id,
        end_b: weavers.id,
        one_way: false,
        is_public: true,
        prototypes: [memberOf.id],
      },
    }),
  );

  // Until the library names the tag, nothing is a membership.
  await page.goto(`/problems/?tenant=${w.tenant.id}`);
  await expect(page.getByRole('heading', { name: 'No problems found' })).toBeVisible();

  await page.goto(`/types/?tenant=${w.tenant.id}`);
  await page.getByLabel('Means membership (a tag)').selectOption({ label: 'is a membership' });
  await page.getByRole('button', { name: 'Save how types read' }).click();
  await expect(page.getByText('Saved how types read.')).toBeVisible();

  await page.goto(`/problems/?tenant=${w.tenant.id}`);
  const disagree = page.getByRole('list', { name: 'Groups that disagree' });
  await expect(disagree.getByRole('link', { name: 'Mara in the Weavers' })).toBeVisible();
  await expect(disagree.getByText('Mara Quill is not a member of The Weavers.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Once the group holds her, the problem is gone.
  await ok(
    w.gm.PUT('/tenants/{tenant_id}/groups/{group_entity_id}/members/{character_entity_id}', {
      params: { path: { ...w.path, group_entity_id: weavers.id, character_entity_id: mara.id } },
    }),
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No problems found' })).toBeVisible();
});
