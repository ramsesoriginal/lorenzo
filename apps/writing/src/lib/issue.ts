// An Edition's own number and in-world date (ADR 0545): the writes, the dialog that sets the date
// with the period picker (ADR 0323), and "New issue from this one". The words are issue-words.ts.
import { createLibraryDirectory } from '@lorenzo/api-client';
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { createPeriodPicker } from '@lorenzo/period-picker';
import '@lorenzo/period-picker/period-picker.css';
import { client, unwrap } from './api';
import { outlineOf, writingAddress } from './composition';
import { issueName, newIssueMessage, nextIssueName } from './issue-words';

const libraries = createLibraryDirectory(client);
const ARRIVAL = 'lorenzo:writing:new-issue';

/** Set the number of the Edition `id`, read first for its version; answers the number it has. */
export async function setIssueNumber(tenant: string, id: string, number: number | null) {
  const current = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
      params: { path: { tenant_id: tenant, id } },
    }),
  );
  const saved = await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/issue-number', {
      params: { path: { tenant_id: tenant, id }, header: { 'if-match': current.version } },
      body: { issue_number: number },
    }),
  );
  return saved.issue_number ?? null;
}

/** The ids of the Edition's dates, as far as the writer may see them. */
export async function issueDates(tenant: string, id: string) {
  const dates = await unwrap(
    await client.GET('/tenants/{tenant_id}/entities/{entity_id}/dates', {
      params: { path: { tenant_id: tenant, entity_id: id } },
      cache: 'no-store',
    }),
  );
  return dates.map((date) => date.entity_id);
}

/** Make `periods` the Edition's dates. */
export async function setIssueDates(tenant: string, id: string, periods: string[]) {
  const path = { tenant_id: tenant, entity_id: id };
  const entry = await client.GET('/tenants/{tenant_id}/entities/{entity_id}', {
    params: { path },
    cache: 'no-store',
  });
  await unwrap(entry);
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/entities/{entity_id}/dates', {
      params: { path, header: { 'if-match': entry.response.headers.get('etag') ?? '' } },
      body: { period_ids: periods },
    }),
  );
}

/**
 * The dialog "The date of this issue": the period picker, for one day, month or year. Resolves the
 * periods chosen, created where they are new, or null when dismissed.
 */
export function askIssueDate(tenant: string, current: string[]): Promise<string[] | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'issue-date-dialog';
    const form = document.createElement('form');
    form.className = 'stack-tight';
    const heading = document.createElement('h2');
    heading.textContent = 'The date of this issue';
    heading.id = `issue-date-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    const intro = document.createElement('p');
    intro.className = 'caption';
    intro.textContent = 'A day, a month or a year of a calendar in this library.';
    const host = document.createElement('div');
    const problem = document.createElement('p');
    problem.className = 'caption';
    problem.setAttribute('role', 'alert');
    const row = document.createElement('div');
    row.className = 'row';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-secondary';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'btn btn-primary';
    ok.textContent = 'Save the date';
    row.append(cancel, ok);
    form.append(heading, intro, host, problem, row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);
    let answer: string[] | null = null;
    const picking = libraries.canWriteIn(tenant).then((canCreate) => {
      const picker = createPeriodPicker({
        client,
        tenantId: tenant,
        mode: 'single',
        canCreate,
        initial: current,
        label: 'The date of this issue',
      });
      host.append(picker.element);
      return picker;
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      ok.disabled = true;
      void (async () => {
        try {
          answer = await (await picking).resolve();
          closeDialog(dialog);
        } catch (error) {
          problem.textContent =
            error instanceof Error ? error.message : 'The date could not be saved.';
          ok.disabled = false;
        }
      })();
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    void picking.then((picker) =>
      picker.ready.then(() => host.querySelector<HTMLElement>('button, select, input')?.focus()),
    );
  });
}

type Part = Awaited<ReturnType<typeof outlineOf>>;

/**
 * Make the issue after `source`, as "Make another edition" copies, and open its settings at "Set
 * the date", saying what it shares and what it copies. `below` are the parts in its outline, the
 * tellings among them by kind.
 */
export async function newIssue(
  tenant: string,
  source: Part,
  below: { id: string; kind: string | undefined }[],
) {
  // A telling that reads its Scene's own text is shared; every other part is copied.
  const tellings = await Promise.all(
    below
      .filter((part) => part.kind === 'scene_telling')
      .map((part) => outlineOf(tenant, part.id).catch(() => null)),
  );
  const shared = tellings.filter((telling) => telling?.uses_scene_manuscript).length;
  const made = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/editions', {
      params: { path: { tenant_id: tenant } },
      body: {
        id: crypto.randomUUID(),
        name: nextIssueName(source),
        source_edition_id: source.id,
      },
    }),
  );
  try {
    sessionStorage.setItem(
      ARRIVAL,
      JSON.stringify({
        id: made.id,
        text: newIssueMessage(issueName(source), shared, below.length - shared),
      }),
    );
  } catch {
    // Without it, the issue opens at "Set the date" all the same.
  }
  location.assign(`${writingAddress(tenant, made.id, 'outline')}#issue-date`);
}

/** What "New issue from this one" said for the issue `id`, answered once. */
export function takeArrival(id: string): string | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(ARRIVAL) ?? 'null') as {
      id: string;
      text: string;
    } | null;
    if (stored?.id !== id) return null;
    sessionStorage.removeItem(ARRIVAL);
    return stored.text;
  } catch {
    return null;
  }
}
