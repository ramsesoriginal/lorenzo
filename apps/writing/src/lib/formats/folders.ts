// A folder of folders as nested Chapters (ADR 0565): each folder is a Chapter named for it, holding
// its files and folders in name order, numbers compared as numbers. A file named like its folder, or
// `index`, gives the folder's Chapter its own text, before its children; the top folder is the Book.
import type { Imported } from './markdown';

export type FolderPart = { name: string; doc?: Imported; parts: FolderPart[] };

const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;
const stem = (file: string) => file.replace(/\.[^.]+$/, '');

type Node = { name: string; doc?: Imported; entries: { key: string; node: Node }[] };

/** `files` by their path under the top folder `top` (`Part 1/Dawn.md`), as the Book's parts. */
export function folderTree(top: string, files: { path: string; doc: Imported }[]): FolderPart {
  const root: Node = { name: top, entries: [] };
  const folders = new Map<string, Node>([['', root]]);
  const folder = (segments: string[]): Node => {
    const key = segments.join('/');
    const known = folders.get(key);
    if (known) return known;
    const name = segments.at(-1) ?? '';
    const made: Node = { name, entries: [] };
    folder(segments.slice(0, -1)).entries.push({ key: name, node: made });
    folders.set(key, made);
    return made;
  };
  for (const { path, doc } of files) {
    const segments = path.split('/').filter(Boolean);
    const file = segments.pop() ?? '';
    const home = folder(segments);
    // The folder's own text: a file named like it, or index; the first one found.
    if (!home.doc && (same(stem(file), home.name) || same(stem(file), 'index'))) {
      home.doc = doc;
      if (doc.named && home !== root) home.name = doc.title;
      continue;
    }
    home.entries.push({ key: file, node: { name: doc.title, doc, entries: [] } });
  }
  const done = (node: Node): FolderPart => ({
    name: node.name.slice(0, 300),
    ...(node.doc ? { doc: node.doc } : {}),
    parts: [...node.entries].sort((a, b) => byName(a.key, b.key)).map((entry) => done(entry.node)),
  });
  return done(root);
}

/** How many Chapters a tree makes, the top folder (the Book) aside. */
export const chapterCount = (tree: FolderPart): number =>
  tree.parts.reduce((sum, part) => sum + 1 + chapterCount(part), 0);
