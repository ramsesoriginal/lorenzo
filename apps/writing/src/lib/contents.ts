import { client, unwrap } from './api';

/** A part's Contents, as the caller reads its tree, or as one of the work's readers does. */
export const contentsOf = async (tenant: string, id: string, reader?: string) =>
  unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}/contents', {
      params: { path: { tenant_id: tenant, id }, query: reader ? { as: reader } : {} },
    }),
  );
export type Contents = Awaited<ReturnType<typeof contentsOf>>;
type Row = Contents['rows'][number];

export function contentsNavigation(rows: Row[], address: (id: string) => string, heading = true) {
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Contents');
  if (heading) {
    const title = document.createElement('h2');
    title.textContent = 'Contents';
    nav.append(title);
  }
  const list = document.createElement('ul');
  nav.append(list);
  const ancestors: { depth: number; item: HTMLLIElement; children?: HTMLUListElement }[] = [];
  for (const row of rows) {
    while (ancestors.length && ancestors[ancestors.length - 1].depth >= row.depth) ancestors.pop();
    const parent = ancestors.at(-1);
    let into = list;
    if (parent) {
      if (!parent.children) {
        parent.children = document.createElement('ul');
        parent.item.append(parent.children);
      }
      into = parent.children;
    }
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = row.label;
    link.href = address(row.id);
    item.append(link);
    into.append(item);
    ancestors.push({ depth: row.depth, item });
  }
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No Chapters are included at this depth.';
    nav.replaceChildren(empty);
  }
  return nav;
}
