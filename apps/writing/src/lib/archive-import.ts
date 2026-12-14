// A Writing archive comes back in (ADR 0565): the API reads the .zip in one step and makes a new
// copy, on Home as a new work or into an open Book as its newest Edition. The page it made opens,
// and a toast there says what was made, with Details for what was not found or was left out.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { client, unwrap } from './api';
import { type ImportSummary, importDetails, importedTitle } from './import-words';

const ARRIVAL = 'lorenzo:writing:imported';

export type Imported = { id: string; open_id: string; name: string; summary: ImportSummary };

/** Send `file` to be imported, into the Book `intoBook` if given; answers what was made. */
export async function importArchive(tenant: string, file: File, intoBook?: string) {
  return (await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/imports', {
      params: { path: { tenant_id: tenant } },
      // OpenAPI gives a file as a string: the serializer sends the File itself, as multipart data.
      body: { file: file.name, ...(intoBook ? { into_book_id: intoBook } : {}) },
      bodySerializer: () => {
        const data = new FormData();
        data.append('file', file);
        if (intoBook) data.append('into_book_id', intoBook);
        return data;
      },
    }),
  )) as Imported;
}

/** Ask for one .zip; answers it, or null once the chooser is closed without one. */
export function chooseArchive(): Promise<File | null> {
  return new Promise((resolve) => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.zip,application/zip';
    picker.hidden = true;
    picker.setAttribute('aria-label', 'Choose a Writing archive to import');
    let settled = false;
    const done = (file: File | null) => {
      if (settled) return;
      settled = true;
      picker.remove();
      resolve(file);
    };
    picker.addEventListener('change', () => done(picker.files?.[0] ?? null));
    picker.addEventListener('cancel', () => done(null));
    document.body.append(picker);
    picker.click();
  });
}

/** Keep what the toast on the page that opens says. */
export function rememberImport(made: Imported) {
  try {
    sessionStorage.setItem(
      ARRIVAL,
      JSON.stringify({
        id: made.open_id,
        title: importedTitle(made.name, made.summary),
        details: importDetails(made.summary),
      }),
    );
  } catch {
    // Without storage the page still opens; only its toast is lost.
  }
}

/** What the toast says on the page `id`, once, if that page is what an import opened. */
export function takeImport(id: string): { title: string; details: string[] } | null {
  try {
    const stored = JSON.parse(sessionStorage.getItem(ARRIVAL) ?? 'null') as {
      id: string;
      title: string;
      details: string[];
    } | null;
    if (stored?.id !== id) return null;
    sessionStorage.removeItem(ARRIVAL);
    return { title: stored.title, details: stored.details };
  } catch {
    return null;
  }
}

/** The import's Details: what was not found or was left out, one line each. */
export function showImportDetails(title: string, details: string[]) {
  const dialog = document.createElement('dialog');
  dialog.className = 'import-details-dialog';
  const body = document.createElement('div');
  body.className = 'stack-tight';
  const heading = document.createElement('h2');
  heading.textContent = 'What was not brought in as it was';
  heading.id = `import-details-${crypto.randomUUID()}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const intro = document.createElement('p');
  intro.className = 'caption';
  intro.textContent = `${title}.`;
  const list = document.createElement('ul');
  for (const line of details) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  const row = document.createElement('div');
  row.className = 'row';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn-primary';
  close.textContent = 'Close';
  close.addEventListener('click', () => closeDialog(dialog));
  row.append(close);
  body.append(heading, intro, list, row);
  dialog.append(body);
  document.body.append(dialog);
  fadeOnDismiss(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  openDialog(dialog);
  close.focus();
}
