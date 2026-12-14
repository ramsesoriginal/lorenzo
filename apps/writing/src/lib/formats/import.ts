// Bring documents in as Chapters (ADR 0521): one Chapter for a single file, a new Book with a
// Chapter for each file for several, and nested Chapters for a folder of folders (ADR 0565). The
// writing is the file's own text; its [[links]] stay as they are, for the author to review with
// the link review. Front matter's description and notes become the Chapter's, private to Authors.
import { client, unwrap } from '../api';
import { fromDocx } from './docx-import';
import { chapterCount, type FolderPart, folderTree } from './folders';
import { countLinks, fromMarkdown, type Imported } from './markdown';

export type ImportResult = {
  /** The page to open: the Chapter, or the Book's first Edition. */
  entry: string;
  /** What was made, named for the author. */
  name: string;
  chapters: number;
  links: number;
  /** Front matter keys left out, each named once. */
  dropped: string[];
};

/** A file to import: its path under the folder chosen (or its name), and what it says. */
export type ImportFile = { path: string; doc: Imported };

/** The texts of `entity`: its manuscript, and the description and notes its front matter gave. */
async function writeTexts(tenant: string, entity: string, doc: Imported) {
  const texts = [
    { type: 'manuscript', title: 'Manuscript', content: doc.content },
    { type: 'description', title: 'Description', content: doc.description ?? '' },
    { type: 'note', title: 'Notes', content: doc.noteText ?? '' },
  ].filter((text) => text.content.length > 0);
  for (const text of texts)
    await unwrap(
      await client.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path: { tenant_id: tenant, entity_id: entity } },
        body: { ...text, is_public: false, locale: 'en' },
      }),
    );
}

/** Put `parts`, in order, at the end of the outline of `parent`. */
async function compose(tenant: string, parent: string, parts: string[]) {
  if (parts.length === 0) return;
  const outline = await unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
      params: { path: { tenant_id: tenant, id: parent } },
    }),
  );
  await unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
      params: { path: { tenant_id: tenant, id: parent }, header: { 'if-match': outline.version } },
      body: { elements: [...outline.elements.map((element) => element.id), ...parts] },
    }),
  );
}

/** Make a Chapter of `part`, with its texts, and the Chapters below it inside it. */
async function makeChapter(tenant: string, part: FolderPart): Promise<string> {
  const made = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/chapters', {
      params: { path: { tenant_id: tenant } },
      body: { id: crypto.randomUUID(), name: part.name },
    }),
  );
  if (part.doc) await writeTexts(tenant, made.id, part.doc);
  const below: string[] = [];
  for (const child of part.parts) below.push(await makeChapter(tenant, child));
  await compose(tenant, made.id, below);
  return made.id;
}

const keysLeftOut = (files: ImportFile[]) => [
  ...new Set(files.flatMap((file) => file.doc.dropped ?? [])),
];

/**
 * Make the files into Chapters: one file is a Chapter; several go into a new Book named `bookName`,
 * nested as their folders are.
 */
export async function importDocuments(
  tenant: string,
  files: ImportFile[],
  bookName = 'Imported writing',
): Promise<ImportResult> {
  if (files.length === 0) throw new Error('There is nothing to import.');
  const links = files.reduce((sum, file) => sum + countLinks(file.doc.content), 0);
  const dropped = keysLeftOut(files);
  const [only] = files;
  if (files.length === 1 && only) {
    const id = await makeChapter(tenant, { name: only.doc.title, doc: only.doc, parts: [] });
    return { entry: id, name: only.doc.title, chapters: 1, links, dropped };
  }
  const tree = folderTree(bookName.slice(0, 300), files);
  const book = await unwrap(
    await client.POST('/tenants/{tenant_id}/writing/books', {
      params: { path: { tenant_id: tenant } },
      body: {
        id: crypto.randomUUID(),
        first_edition_id: crypto.randomUUID(),
        name: tree.name,
      },
    }),
  );
  const edition = book.editions[0]?.id;
  if (!edition) throw new Error('The new Book has no Edition to place the Chapters in.');
  // The top folder's own file is the Edition's text.
  if (tree.doc) await writeTexts(tenant, edition, tree.doc);
  const chapters: string[] = [];
  for (const part of tree.parts) chapters.push(await makeChapter(tenant, part));
  await compose(tenant, edition, chapters);
  return { entry: edition, name: tree.name, chapters: chapterCount(tree), links, dropped };
}

const READABLE = /\.(md|markdown|txt|docx)$/i;

/** The files an import can read (Markdown, text and Word), in name order; the rest are named so they can be said. */
export function sortFiles(files: File[]): { readable: File[]; skipped: string[] } {
  const path = (file: File) => file.webkitRelativePath || file.name;
  const sorted = [...files].sort((a, b) =>
    path(a).localeCompare(path(b), undefined, { numeric: true, sensitivity: 'base' }),
  );
  return {
    readable: sorted.filter((file) => READABLE.test(file.name)),
    skipped: sorted.filter((file) => !READABLE.test(file.name)).map((file) => file.name),
  };
}

/** A file as the text of a Chapter: Word files are converted, Markdown and text are read as they are. */
export async function readDocument(file: File): Promise<Imported & { notes: string[] }> {
  if (/\.docx$/i.test(file.name))
    return fromDocx(file.name, new Uint8Array(await file.arrayBuffer()));
  return { ...fromMarkdown(file.name, await file.text()), notes: [] };
}
