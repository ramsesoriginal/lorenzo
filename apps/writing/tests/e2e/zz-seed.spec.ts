// Local only, not committed: a library with the prototype's novel, for comparing the two.
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import { apiAs, ok, refreshTokenFor } from './support/api.ts';
import { REFRESH_TOKEN_KEY, SITE_URL } from './support/env.ts';

const T = {
  'The ferry at Dunmore': `The ferry left [[Dunmore]] an hour before light, as it always had, and [[Taren Holt]] stood at the rail with his collar up against the salt wind.\n\nNobody spoke on the first crossing. The *Gull* was old, and her timbers complained in a voice the whole town knew.\n\nHe had not meant to come back. He had told **everyone** he would not come back.[^oath]\n\n[^oath]: He had told [[Wren]] twice, which in the Holt family counted as an oath.`,
  Taren: `[[Taren Holt]] had his father’s hands and, people said, his mother’s silences. His eyes were grey as the flats at low tide.\n\nAt the landing, [[Wren]] was waiting with a lantern she did not need. She looked at him the way you look at weather.\n\n## The ledger\n\nThe ledger was where it had always been, under the counter, behind the tins. The last entry was in his father’s hand, and it was not a fare.[^chalk]\n\nIt was a name: [[the Salt Guild]], and a sum large enough to buy the ferry twice.\n\n[^chalk]: The Holts kept fares in chalk on the cabin door; ink was for debts.`,
  'Grey water': 'The storm came in sideways, the way the old ones did.',
  'The crossing': 'Halfway across, the rope parted.',
  'The far bank': 'They came ashore a mile below the landing, in the reeds.',
  'The guild hall': 'The guild hall smelled of wax and old money.',
  Salt: 'In the end, it was the salt that kept the secret.',
};

test('seed the novel', async ({ browser }) => {
  test.setTimeout(600000);
  const subject = `maren-${randomUUID()}`;
  const owner = await apiAs(`owner-${randomUUID()}`, ['tenant_creator']);
  const tenant = await ok(owner.POST('/tenants', { body: { name: 'Thursday table' } }));
  const api = await apiAs(subject);
  const user = await ok(api.GET('/me'));
  await ok(
    owner.POST('/tenants/{tenant_id}/memberships', {
      params: { path: { tenant_id: tenant.id } },
      body: { user_id: user.id, role: 'author' },
    }),
  );
  for (const name of ['Dunmore', 'Taren Holt', 'Wren', 'the Salt Guild'])
    await ok(
      owner.POST('/tenants/{tenant_id}/entities', {
        params: { path: { tenant_id: tenant.id } },
        body: {
          name,
          slug: name.toLowerCase().replaceAll(' ', '-'),
          kinds: [name === 'Dunmore' || name === 'the Salt Guild' ? 'fact' : 'being'],
          parents: [],
        } as never,
      }),
    ).catch((e) => console.log('entity', name, String(e).slice(0, 160)));
  const book = await ok(
    api.POST('/tenants/{tenant_id}/writing/books', {
      params: { path: { tenant_id: tenant.id } },
      body: { name: 'The Salt Road' },
    }),
  );
  const edition = book.editions[0].id;
  const ch: Record<string, string> = {};
  for (const name of Object.keys(T))
    ch[name] = (
      await ok(
        api.POST('/tenants/{tenant_id}/writing/chapters', {
          params: { path: { tenant_id: tenant.id } },
          body: { name },
        }),
      )
    ).id;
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
  await arrange(
    edition,
    ['The ferry at Dunmore', 'Taren', 'Grey water', 'The guild hall', 'Salt'].map((n) => ch[n]),
  );
  await arrange(ch['Grey water'], [ch['The crossing'], ch['The far bank']]);
  const token = await refreshTokenFor(subject);
  const context = await browser.newContext({
    baseURL: SITE_URL,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: SITE_URL,
          localStorage: [
            { name: REFRESH_TOKEN_KEY, value: token },
            { name: 'lorenzo:writing:layout', value: 'source' },
          ],
        },
      ],
    },
  });
  const page = await context.newPage();
  for (const [name, text] of Object.entries(T)) {
    await page.goto(`/?tenant=${tenant.id}&entry=${ch[name]}`);
    const box = page.getByRole('textbox', { name: 'Manuscript', exact: true });
    await box.waitFor({ timeout: 30000 });
    await box.fill(text);
    await page
      .getByRole('status', { name: 'Save status' })
      .filter({ hasText: /^Saved$/ })
      .waitFor({ timeout: 30000 });
    console.log('wrote', name);
  }
  writeFileSync(
    'scratch/world.json',
    JSON.stringify({ tenant: tenant.id, subject, edition, chapters: ch }, null, 1),
  );
  await context.close();
});
